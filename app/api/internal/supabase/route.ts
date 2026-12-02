import { createHash, timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FAIL_BUCKETS = new Map<string, { count: number; resetAt: number }>();
const MAX_FAIL_BUCKETS = 10_000;

function getRelayClientIp(req: Request): string {
  const realIp = req.headers.get("x-eureka-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  const xri = req.headers.get("x-real-ip")?.trim();
  if (xri) return xri.slice(0, 64);
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const last = xff.split(",").map((s) => s.trim()).filter(Boolean).at(-1);
    if (last) return last.slice(0, 64);
  }
  return "unknown";
}

function recordAuthFailureAndCheckBlocked(ip: string, recordFailure: boolean): boolean {
  const now = Date.now();
  const cur = FAIL_BUCKETS.get(ip);
  if (!cur || cur.resetAt <= now) {
    if (recordFailure) {
      if (!cur && FAIL_BUCKETS.size >= MAX_FAIL_BUCKETS) {
        const oldest = FAIL_BUCKETS.keys().next().value;
        if (oldest !== undefined) FAIL_BUCKETS.delete(oldest);
      }
      FAIL_BUCKETS.set(ip, { count: 1, resetAt: now + 60_000 });
    }
    return false;
  }
  if (recordFailure) cur.count += 1;
  return cur.count > 15;
}

function verifyRelaySecret(expected: string | undefined, supplied: string): boolean {
  if (!expected) return false;
  const a = createHash("sha256").update(expected).digest();
  const b = createHash("sha256").update(supplied).digest();
  return timingSafeEqual(a, b);
}

/** Private server-to-server transport. Never mounted on the VPS itself. */
async function relay(req: Request) {
  const ip = getRelayClientIp(req);
  if (recordAuthFailureAndCheckBlocked(ip, false)) {
    return Response.json({ error: "Too many requests" }, { status: 429 });
  }

  const secret = process.env.SUPABASE_RELAY_SECRET;
  const supplied = req.headers.get("x-eureka-relay-secret") ?? "";

  if (!verifyRelaySecret(secret, supplied)) {
    recordAuthFailureAndCheckBlocked(ip, true);
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const path = new URL(req.url).searchParams.get("path") ?? "";
  const project = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
  const target = new URL(path, project);
  if (
    target.origin !== project.origin ||
    !/^\/(auth|rest|storage)\/v1\//.test(target.pathname) ||
    target.hash
  ) {
    return Response.json({ error: "Invalid destination" }, { status: 400 });
  }
  const headers = new Headers();
  for (const name of [
    "authorization",
    "apikey",
    "content-type",
    "prefer",
    "range",
    "range-unit",
    "accept",
    "accept-profile",
    "content-profile",
    "x-client-info",
    "x-supabase-api-version",
    "x-upsert",
  ]) {
    const value = req.headers.get(name);
    if (value) headers.set(name, value);
  }
  const body =
    req.method === "GET" || req.method === "HEAD"
      ? undefined
      : await req.arrayBuffer();
  if (body && body.byteLength > 25 * 1024 * 1024) {
    return new Response(null, { status: 413 });
  }
  try {
    const upstream = await fetch(target, {
      method: req.method,
      headers,
      body,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    });
    const output = new Headers({ "Cache-Control": "private, no-store" });
    for (const name of [
      "content-type",
      "content-range",
      "range-unit",
      "preference-applied",
      "x-total-count",
    ]) {
      const value = upstream.headers.get(name);
      if (value) output.set(name, value);
    }
    return new Response(upstream.body, {
      status: upstream.status,
      headers: output,
    });
  } catch {
    return Response.json({ error: "Upstream unavailable" }, { status: 503 });
  }
}

export {
  relay as GET,
  relay as POST,
  relay as PUT,
  relay as PATCH,
  relay as DELETE,
  relay as HEAD,
};
