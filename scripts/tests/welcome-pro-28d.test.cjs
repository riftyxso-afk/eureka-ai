const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function loadPremiumWithDb(fakeDb) {
  const source = fs.readFileSync(path.join(process.cwd(), "lib/premium.ts"), "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const periodSrc = fs.readFileSync(path.join(process.cwd(), "lib/free-pro-period.ts"), "utf8");
  const periodMod = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(periodSrc, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    { module: periodMod, exports: periodMod.exports, Date }
  );

  const mod = { exports: {} };
  vm.runInNewContext(transpiled, {
    module: mod,
    exports: mod.exports,
    require: (id) => {
      if (id === "./supabase/admin") return { db: () => fakeDb };
      if (id === "./free-pro-period") return periodMod.exports;
      return require(id);
    },
    process: { env: { NODE_ENV: "production" } },
    Date,
    console,
  });
  return { ...mod.exports, ...periodMod.exports };
}

test("ensureWelcomeProTrial persists 28-day Pro trial atomically for newly registered users only", async () => {
  const updates = [];
  const row = {
    id: "u-new",
    is_premium: false,
    premium_tier: null,
    premium_until: null,
    trial_claimed_at: null,
    created_at: new Date().toISOString(),
  };

  const fakeDb = {
    from: (table) => ({
      update: (patch) => {
        const filters = {};
        const chain = {
          eq(col, val) { filters[col] = val; return chain; },
          is(col, val) { filters[`is:${col}`] = val; return chain; },
          then(resolve) {
            if (
              table === "users" &&
              filters.id === row.id &&
              filters.is_premium === false &&
              filters["is:trial_claimed_at"] === null &&
              filters["is:premium_until"] === null &&
              row.is_premium === false &&
              row.trial_claimed_at === null &&
              row.premium_until === null
            ) {
              Object.assign(row, patch);
              updates.push(patch);
            }
            return Promise.resolve({ error: null }).then(resolve);
          },
        };
        return chain;
      },
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { ...row }, error: null }),
        }),
      }),
    }),
    auth: {
      admin: {
        getUserById: async () => ({ data: { user: { id: row.id, created_at: row.created_at } }, error: null }),
      },
    },
  };

  const { ensureWelcomeProTrial, getPremiumStatus, WELCOME_PRO_DAYS } = loadPremiumWithDb(fakeDb);

  const grantedUntil = await ensureWelcomeProTrial(row.id, row.created_at);
  assert.ok(grantedUntil, "New user must receive 28-day Welcome Pro expiry timestamp");
  assert.equal(updates.length, 1);
  assert.equal(row.is_premium, true);
  assert.equal(row.premium_tier, "trial");
  assert.equal(row.premium_until, grantedUntil);
  assert.ok(row.trial_claimed_at);

  const diffDays = (Date.parse(row.premium_until) - Date.parse(row.created_at)) / 86_400_000;
  assert.ok(Math.abs(diffDays - WELCOME_PRO_DAYS) < 0.001, `Expected 28 days, got ${diffDays}`);

  // Calling again on subsequent logins must be idempotent (zero duplicate writes)
  await ensureWelcomeProTrial(row.id, row.created_at);
  assert.equal(updates.length, 1, "Second login must not overwrite existing trial");

  const status = await getPremiumStatus(row.id);
  assert.equal(status.isPremium, true);
  assert.equal(status.tier, "trial");
  assert.equal(status.welcomeTrialUntil, grantedUntil);
});

test("ensureWelcomeProTrial excludes older accounts created before WELCOME_PRO_START", async () => {
  let updated = false;
  const fakeDb = {
    from: () => ({
      update: () => {
        updated = true;
        return { eq() { return this; }, is() { return this; }, then(r) { return Promise.resolve({ error: null }).then(r); } };
      },
    }),
  };
  const { ensureWelcomeProTrial } = loadPremiumWithDb(fakeDb);
  const res = await ensureWelcomeProTrial("u-old", "2026-09-01T00:00:00.000Z");
  assert.equal(res, null);
  assert.equal(updated, false);
});

test("TESTING_PRO_FOR_ALL opens all Pro features for existing Free accounts without altering DB rows", async () => {
  const fakeDb = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              id: "u-old-free",
              is_premium: false,
              premium_tier: null,
              premium_until: null,
              trial_claimed_at: null,
              created_at: "2025-01-01T00:00:00.000Z",
            },
            error: null,
          }),
        }),
      }),
    }),
  };
  const { getPremiumStatus, hasPremiumAccess, TESTING_PRO_FOR_ALL } = loadPremiumWithDb(fakeDb);
  assert.equal(TESTING_PRO_FOR_ALL, true);
  assert.equal((await getPremiumStatus("")).isPremium, false);
  const status = await getPremiumStatus("u-old-free");
  assert.equal(status.isPremium, true);
  assert.equal(status.testingOpenAccess, true);
  assert.equal(await hasPremiumAccess({ userId: "u-old-free", createdAt: "2025-01-01T00:00:00.000Z" }), true);
});

test("register, login, status, history, profile, and DB trigger all enforce 28-day Welcome Pro", () => {
  const patchSql = fs.readFileSync("supabase_patch_032_welcome_pro_28d.sql", "utf8");
  assert.match(patchSql, /INTERVAL '28 days'/i);
  assert.match(patchSql, /is_premium,\s*premium_tier,\s*premium_until,\s*trial_claimed_at/i);

  for (const route of [
    "app/api/auth/otp/route.ts",
    "app/api/auth/notify/route.ts",
    "app/api/payments/status/route.ts",
    "app/api/payments/history/route.ts",
    "app/api/profile/route.ts",
  ]) {
    const src = fs.readFileSync(route, "utf8");
    assert.ok(src.includes("ensureWelcomeProTrial"), `${route} must call ensureWelcomeProTrial`);
  }
});
