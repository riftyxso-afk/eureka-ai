const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function transpileTsFile(relPath, sandboxExtras = {}) {
  const fullPath = path.join(process.cwd(), relPath);
  const source = fs.readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(transpiled, {
    module: mod,
    exports: mod.exports,
    require: (id) => {
      if (sandboxExtras.require) return sandboxExtras.require(id);
      return require(id);
    },
    process: sandboxExtras.process ?? process,
    URL,
    Headers,
    Request,
    Response,
    AbortController,
    AbortSignal,
    Buffer,
    setTimeout,
    clearTimeout,
    setInterval: () => ({ unref() {} }),
    clearInterval,
    console: { warn() {}, error() {}, log() {} },
    ...sandboxExtras.globals,
  });
  return mod.exports;
}

test("publicUrl SSRF guard blocks loopback, private RFC1918, NAT 10.20.12.10, metadata, CGNAT, and IPv6-mapped private IPs", () => {
  const pub = transpileTsFile("lib/security/publicUrl.ts");
  for (const blocked of [
    "127.0.0.1",
    "10.20.12.10",
    "10.0.0.1",
    "172.16.0.5",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.10",
    "0.0.0.0",
    "::1",
    "fe80::1",
    "fc00::1",
    "fd12:3456::1",
    "::ffff:127.0.0.1",
    "::ffff:10.20.12.10",
  ]) {
    assert.equal(pub.isBlockedIp(blocked), true, `Expected ${blocked} to be blocked`);
  }

  for (const allowed of ["8.8.8.8", "1.1.1.1", "172.15.0.1", "172.32.0.1", "31.58.103.5"]) {
    assert.equal(pub.isBlockedIp(allowed), false, `Expected ${allowed} to be public`);
  }

  assert.equal(pub.isBlockedHostname("localhost"), true);
  assert.equal(pub.isBlockedHostname("api.localhost"), true);
  assert.equal(pub.isBlockedHostname("nas.local"), true);
  assert.equal(pub.isBlockedHostname("redis.internal"), true);
  assert.equal(pub.isBlockedHostname("metadata.google.internal"), true);
  assert.equal(pub.isBlockedHostname("eureka.kapibara.ai.id"), false);
});

test("isValidWebPushEndpoint enforces HTTPS default port and known Web Push vendor allowlist", () => {
  const { isValidWebPushEndpoint } = transpileTsFile("lib/security/publicUrl.ts");
  assert.equal(isValidWebPushEndpoint("https://fcm.googleapis.com/fcm/send/token-123"), true);
  assert.equal(isValidWebPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc"), true);
  assert.equal(isValidWebPushEndpoint("https://web.push.apple.com/QD123"), true);
  assert.equal(isValidWebPushEndpoint("https://wns2-sin1p.notify.windows.com/w/?token=abc"), true);

  assert.equal(isValidWebPushEndpoint("http://fcm.googleapis.com/fcm/send/token-123"), false);
  assert.equal(isValidWebPushEndpoint("https://fcm.googleapis.com:8443/fcm/send/token-123"), false);
  assert.equal(isValidWebPushEndpoint("https://user:pass@fcm.googleapis.com/fcm/send/token-123"), false);
  assert.equal(isValidWebPushEndpoint("https://10.20.12.10/push"), false);
  assert.equal(isValidWebPushEndpoint("https://attacker.example.com/push"), false);
});

test("rateLimit getClientIp resists X-Forwarded-For leftmost spoofing and prioritizes socket IP", () => {
  const rl = transpileTsFile("lib/rateLimit.ts", {
    process: { env: { TRUST_CLOUDFLARE_HEADERS: "false" } },
  });

  // Socket-injected x-eureka-real-ip wins over spoofed headers
  const reqWithSocket = {
    headers: new Headers({
      "x-eureka-real-ip": "203.0.113.50",
      "x-forwarded-for": "1.2.3.4, 5.6.7.8",
      "cf-connecting-ip": "9.9.9.9",
    }),
  };
  assert.equal(rl.getClientIp(reqWithSocket), "203.0.113.50");

  // Without socket header or trusted CF, rightmost XFF entry wins over attacker-prepended leftmost entry
  const reqSpoofedXff = {
    headers: new Headers({
      "x-forwarded-for": "198.51.100.1, 203.0.113.99",
      "cf-connecting-ip": "198.51.100.2",
    }),
  };
  assert.equal(rl.getClientIp(reqSpoofedXff), "203.0.113.99");

  // Quota enforcement
  assert.equal(rl.checkRateLimit("unit:ip1", 2, 60_000).ok, true);
  assert.equal(rl.checkRateLimit("unit:ip1", 2, 60_000).ok, true);
  assert.equal(rl.checkRateLimit("unit:ip1", 2, 60_000).ok, false);
});

test("auth sanitizeRelativePath and sanitizeAuthQueryError block open-redirect and reflected phishing text", () => {
  const authMod = transpileTsFile("lib/auth.ts", {
    require: () => ({ supabase: null }),
  });

  assert.equal(authMod.sanitizeRelativePath("/dashboard-v2/catatan?q=biologi"), "/dashboard-v2/catatan?q=biologi");
  assert.equal(authMod.sanitizeRelativePath("//evil.com/phish", "/dashboard-v2"), "/dashboard-v2");
  assert.equal(authMod.sanitizeRelativePath("/\\evil.com/phish", "/dashboard-v2"), "/dashboard-v2");
  assert.equal(authMod.sanitizeRelativePath("https://evil.com", "/dashboard-v2"), "/dashboard-v2");
  assert.equal(authMod.sanitizeRelativePath("javascript:alert(1)", "/dashboard-v2"), "/dashboard-v2");
  assert.equal(authMod.sanitizeRelativePath("/\t/evil.com", "/dashboard-v2"), "/dashboard-v2");
  assert.equal(authMod.sanitizeRelativePath(null, "/dashboard-v2"), "/dashboard-v2");
  assert.equal(authMod.sanitizeRelativePath("//evil.com/phish"), "");

  const mapped = authMod.sanitizeAuthQueryError("access_denied");
  assert.ok(mapped && mapped.includes("dibatalkan"));
  const spoofed = authMod.sanitizeAuthQueryError("Akun Anda diblokir! Hubungi https://evil.example/support");
  assert.ok(spoofed && !spoofed.includes("evil.example"));
  assert.equal(authMod.sanitizeAuthQueryError(null), "");
});

test("image-gen rejects SVG/HTML XSS payloads, HTTP URLs, and private IPs while allowing safe PNGs", async () => {
  function loadImageGen(fetcher) {
    return transpileTsFile("lib/image-gen.ts", {
      require: () => ({ OPENAGENTIC_API_KEY: "test", OPENAGENTIC_BASE_URL: "https://test.invalid" }),
      process: { env: { CIORA_API_KEY: "test" } },
      globals: { fetch: fetcher },
    });
  }

  // Disguised SVG at .png URL must be rejected
  const svgApi = loadImageGen(async (url) => {
    if (url.endsWith("/images/generations")) {
      return Response.json({ data: [{ url: "https://test.invalid/xss.png" }] });
    }
    return new Response("<svg onload=alert(1)>", {
      headers: { "content-type": "image/svg+xml" },
    });
  });
  assert.equal(await svgApi.generateImageViaCiora("diagram"), null);

  // Private IP / non-HTTPS URL must be blocked before fetching
  let privateFetched = 0;
  const ssrfApi = loadImageGen(async (url) => {
    if (url.endsWith("/images/generations")) {
      return Response.json({ data: [{ url: "https://10.20.12.10/secret.png" }] });
    }
    privateFetched++;
    return new Response("png", { headers: { "content-type": "image/png" } });
  });
  assert.equal(await ssrfApi.generateImageViaCiora("diagram"), null);
  assert.equal(privateFetched, 0);

  // Valid raster PNG succeeds
  const pngBytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const okApi = loadImageGen(async (url) => {
    if (url.endsWith("/images/generations")) {
      return Response.json({ data: [{ url: "https://test.invalid/good.png" }] });
    }
    return new Response(pngBytes, { headers: { "content-type": "image/png" } });
  });
  const dataUrl = await okApi.generateImageViaCiora("diagram");
  assert.ok(typeof dataUrl === "string" && dataUrl.startsWith("data:image/png;base64,"));
});

test("critical route security, logic fixes, and JKT-CYBER NAT VPS migration invariants hold", () => {
  const extractSrc = fs.readFileSync("lib/rag/extract.ts", "utf8");
  assert.ok(extractSrc.includes("path.basename"), "extract.ts must sanitize filename with path.basename");
  assert.ok(extractSrc.includes("os.tmpdir()"), "extract.ts must write temp files inside os.tmpdir()");

  const otpSrc = fs.readFileSync("app/api/auth/otp/route.ts", "utf8");
  assert.ok(!otpSrc.includes("eureka-extension"), "OTP route must not allow header-based CAPTCHA bypass");
  assert.ok(!otpSrc.includes(".listUsers("), "OTP route must not use 1000-user listUsers scan");
  assert.ok(otpSrc.includes("timingSafeEqual"), "OTP route must compare hashes in constant time");
  assert.ok(otpSrc.includes('.is("used_at", null)'), "OTP route must atomically claim unused OTP rows");

  const safetySrc = fs.readFileSync("app/api/safety/metrics/route.ts", "utf8");
  assert.ok(safetySrc.includes("requireAuth"), "safety/metrics must verify JWT via requireAuth");

  for (const sub of ["collab", "versions", "board", "chat", "presence"]) {
    const routeSrc = fs.readFileSync(`app/api/notes/[id]/${sub}/route.ts`, "utf8");
    assert.ok(routeSrc.includes("authorizeNoteAccess"), `notes/[id]/${sub} must enforce authorizeNoteAccess`);
  }

  const loopSrc = fs.readFileSync("app/api/agents/loop/route.ts", "utf8");
  assert.ok(loopSrc.includes("getAssistantSession(chatSessionId, userId)"), "agents/loop must verify session ownership");

  const studyAgentSrc = fs.readFileSync("app/api/study-agent/route.ts", "utf8");
  assert.ok(studyAgentSrc.includes("chunk.text"), "study-agent must read chunk.text from note chunks");

  for (const vpsFile of [
    "backend/src/server.ts",
    "scripts/deploy-vps.sh",
    "scripts/setup-nginx-ssl.sh",
    "scripts/vps-run.py",
    "scripts/vps-env-sync.py",
    "scripts/vps-env-copy.py",
  ]) {
    const content = fs.readFileSync(vpsFile, "utf8");
    assert.ok(!content.includes("103.92.214.253"), `${vpsFile} must not reference old VPS IP`);
    if (vpsFile !== "scripts/vps-run.py") {
      assert.ok(content.includes("21172"), `${vpsFile} must configure NAT port 21172`);
    } else {
      assert.ok(content.includes("31.58.103.5") && content.includes("21171"), "vps-run.py must target 31.58.103.5:21171");
    }
  }
});
