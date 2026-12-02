/** Server-side Eureka Pro entitlement. */
import { db } from "./supabase/admin";
import { getFreeProUntil, getWelcomeProUntil, TESTING_PRO_FOR_ALL } from "./free-pro-period";

export type PremiumTier = "promo" | "normal" | "trial" | null;

export interface PremiumStatus {
  isPremium: boolean;
  tier: PremiumTier;
  premiumUntil: string | null;
  freeAccessUntil?: string;
  welcomeTrialUntil?: string;
  testingOpenAccess?: boolean;
}

export type PremiumFeature =
  | "assistant-chat"
  | "note-generate"
  | "assistant-image"
  | "web-search"
  | "assistant-quiz"
  | "assistant-flashcards"
  | "bab-regenerate"
  | "solve-then-guide";

export const UPGRADE_URL = "/dashboard-v2/pricing";

/** Durasi trial gratis (7 hari). */
export const TRIAL_DAYS = 7;

export interface ActivatePremiumInput {
  userId: string;
  tier: "promo" | "normal" | "trial";
  /** Lama premium aktif dalam hari (biasanya 30). */
  days: number;
  /** Dicatat di users.pakasir_invoice_number (bila ada). */
  invoiceNumber?: string | null;
  /** Dicatat di users.pakasir_transaction_id (bila ada). */
  transactionId?: string | null;
}

export interface ActivatePremiumResult {
  ok: boolean;
  premiumUntil?: string;
  error?: string;
}

/**
 * Aktivasi premium — satu-satunya jalur untuk menyalakan premium (dipakai
 * webhook Pakasir, trial, dan reward referral). Perpanjangan bersifat aditif:
 * bila user masih premium, durasi ditambahkan dari premium_until yang ada.
 * Mengembalikan premiumUntil bila berhasil.
 */
export async function activatePremium(
  input: ActivatePremiumInput
): Promise<ActivatePremiumResult> {
  let client;
  try {
    client = db();
  } catch {
    return { ok: false, error: "Supabase belum dikonfigurasi." };
  }

  const { data: row } = await client
    .from("users")
    .select("premium_until")
    .eq("id", input.userId)
    .maybeSingle();

  const now = Date.now();
  const existing = row?.premium_until
    ? new Date(row.premium_until).getTime()
    : 0;
  const base = existing > now ? existing : now;
  const premiumUntil = new Date(
    base + input.days * 24 * 60 * 60 * 1000
  ).toISOString();

  const patch: Record<string, unknown> = {
    is_premium: true,
    premium_tier: input.tier,
    premium_until: premiumUntil,
  };
  if (input.invoiceNumber !== undefined) {
    patch.pakasir_invoice_number = input.invoiceNumber;
  }
  if (input.transactionId !== undefined) {
    patch.pakasir_transaction_id = input.transactionId;
  }

  const { error } = await client
    .from("users")
    .update(patch)
    .eq("id", input.userId);
  if (error) {
    console.error("[premium] aktivasi premium gagal:", error);
    return { ok: false, error: error.message };
  }
  return { ok: true, premiumUntil };
}

export interface PremiumCheck {
  ok: boolean;
  error?: string;
  status?: number;
  upgradeUrl?: string;
}

const NOT_CONFIGURED: PremiumStatus = {
  isPremium: false,
  tier: null,
  premiumUntil: null,
};

/** Bypass eksplisit untuk mencoba semua fitur chat saat development. */
export function isDevAllAccessEnabled(): boolean {
  return (
    process.env.EUREKA_DEV_ALL_ACCESS === "true" &&
    process.env.NODE_ENV === "development"
  );
}

/**
 * Pastikan user baru (terdaftar >= WELCOME_PRO_START dan masih dalam 28 hari)
 * langsung terisi kolom Pro gratis (tier "trial") selama 28 hari di public.users.
 *
 * Aman & idempoten: hanya mengisi jika is_premium=false, trial_claimed_at IS NULL,
 * dan premium_until IS NULL — tidak pernah menimpa langganan berbayar,
 * memperpanjang ulang trial, atau menghidupkan kembali trial yang dibatalkan.
 */
export async function ensureWelcomeProTrial(
  userId: string,
  authCreatedAt?: string | null
): Promise<string | null> {
  if (!userId) return null;
  let client;
  try {
    client = db();
  } catch {
    return null;
  }

  let createdIso = typeof authCreatedAt === "string" && authCreatedAt ? authCreatedAt : null;
  if (!createdIso) {
    try {
      const { data: authData, error: authErr } = await client.auth.admin.getUserById(userId);
      if (!authErr && authData?.user?.created_at) {
        createdIso = authData.user.created_at;
      }
    } catch {
      return null;
    }
  }
  if (!createdIso) return null;

  const createdMs = Date.parse(createdIso);
  if (!Number.isFinite(createdMs)) return null;

  // Toleransi clock skew kecil (<= 60 detik) antara DB auth.users dan server Node saat baru daftar.
  const now = Date.now();
  const effectiveNow = createdMs > now && createdMs - now <= 60_000 ? createdMs : now;
  const welcomeUntil = getWelcomeProUntil(createdIso, effectiveNow);
  if (!welcomeUntil) return null;

  try {
    const { error } = await client
      .from("users")
      .update({
        is_premium: true,
        premium_tier: "trial",
        premium_until: welcomeUntil,
        trial_claimed_at: new Date(createdMs).toISOString(),
      })
      .eq("id", userId)
      .eq("is_premium", false)
      .is("trial_claimed_at", null)
      .is("premium_until", null);
    if (error) {
      console.warn("[premium] ensureWelcomeProTrial update dilewati:", error.message);
      return null;
    }
    return welcomeUntil;
  } catch (e) {
    console.warn("[premium] ensureWelcomeProTrial gagal:", e);
    return null;
  }
}

/** Read the stored entitlement used by billing and payment confirmation. */
async function readSubscriptionStatus(userId: string, includeWelcomeTrial: boolean): Promise<PremiumStatus> {
  let client;
  try {
    client = db();
  } catch {
    return NOT_CONFIGURED;
  }

  const { data, error } = await client
    .from("users")
    .select("is_premium, premium_until, premium_tier, trial_claimed_at, created_at")
    .eq("id", userId)
    .maybeSingle();

  if (error || !data) return NOT_CONFIGURED;

  const now = Date.now();
  const untilMs = data.premium_until
    ? new Date(data.premium_until).getTime()
    : 0;

  // Profile dates only skip the extra lookup for older accounts. Auth owns the actual signup timestamp.
  const createdMs = Date.parse(data.created_at ?? "");
  const effectiveNow = Number.isFinite(createdMs) && createdMs > now && createdMs - now <= 60_000 ? createdMs : now;
  const eligibleProfile = includeWelcomeTrial && getWelcomeProUntil(data.created_at, effectiveNow);
  const activePaid = data.is_premium === true && data.premium_tier !== "trial" &&
    (!data.premium_until || untilMs > now);
  if (eligibleProfile && !activePaid) {
    // Jika kolom DB sudah terisi trial aktif dari trigger/ensureWelcomeProTrial, langsung gunakan tanpa extra lookup auth.
    if (data.is_premium === true && data.premium_tier === "trial" && Number.isFinite(untilMs) && untilMs > now) {
      const persistedUntil = new Date(untilMs).toISOString();
      return { isPremium: true, tier: "trial", premiumUntil: persistedUntil, welcomeTrialUntil: persistedUntil };
    }
    const { data: auth, error: authError } = await client.auth.admin.getUserById(userId);
    if (authError) throw authError;
    const authCreatedMs = Date.parse(auth.user?.created_at ?? "");
    const authNow = Number.isFinite(authCreatedMs) && authCreatedMs > now && authCreatedMs - now <= 60_000 ? authCreatedMs : now;
    const welcomeTrialUntil = getWelcomeProUntil(auth.user?.created_at, authNow);
    if (welcomeTrialUntil) {
      if (data.is_premium !== true && !data.trial_claimed_at && !data.premium_until) {
        void ensureWelcomeProTrial(userId, auth.user?.created_at);
      }
      return { isPremium: true, tier: "trial", premiumUntil: welcomeTrialUntil, welcomeTrialUntil };
    }
  }

  // Kedaluwarsa lokal → nonaktifkan.
  if (data.is_premium !== true || (data.premium_until && (!Number.isFinite(untilMs) || untilMs <= now))) {
    return {
      isPremium: false,
      tier: (data.premium_tier as PremiumTier) ?? null,
      premiumUntil: data.premium_until ?? null,
    };
  }

  return {
    isPremium: true,
    tier: (data.premium_tier as PremiumTier) ?? null,
    premiumUntil: data.premium_until ?? null,
  };
}

/** Read the persisted subscription used to confirm payments. */
export async function getSubscriptionStatus(userId: string): Promise<PremiumStatus> {
  return readSubscriptionStatus(userId, false);
}

/** True bila sakelar buka-semua-Pro tahap testing sedang aktif (bisa di-override env). */
export function isTestingProForAllEnabled(): boolean {
  if (process.env.EUREKA_TESTING_PRO_ALL === "false") return false;
  if (process.env.EUREKA_TESTING_PRO_ALL === "true") return true;
  return Boolean(TESTING_PRO_FOR_ALL);
}

/** Feature access includes the welcome trial, testing open access, and the shared free period. */
export async function getPremiumStatus(userId: string): Promise<PremiumStatus> {
  if (!userId) return NOT_CONFIGURED;
  if (isDevAllAccessEnabled()) return { isPremium: true, tier: "normal", premiumUntil: null };

  const subscription = await readSubscriptionStatus(userId, true);
  if (isTestingProForAllEnabled()) {
    return subscription.isPremium
      ? { ...subscription, testingOpenAccess: true }
      : { isPremium: true, tier: "trial", premiumUntil: null, testingOpenAccess: true };
  }

  const freeAccessUntil = getFreeProUntil();
  if (!freeAccessUntil) return subscription;

  return subscription.isPremium
    ? { ...subscription, freeAccessUntil }
    : { isPremium: true, tier: "trial", premiumUntil: freeAccessUntil, freeAccessUntil };
}

/** Feature gates already hold a verified Supabase session, including its signup time. */
export async function hasPremiumAccess(account: { userId: string; createdAt?: string }): Promise<boolean> {
  if (!account.userId) return false;
  if (isDevAllAccessEnabled() || isTestingProForAllEnabled() || getFreeProUntil() || getWelcomeProUntil(account.createdAt)) return true;
  return (await getSubscriptionStatus(account.userId)).isPremium;
}

/** Catat satu pemakaian fitur (dipanggil setelah berhasil). */
export async function recordFeatureUsage(
  userId: string,
  feature: PremiumFeature
): Promise<void> {
  try {
    await db()
      .from("feature_usage")
      .insert({ user_id: userId, feature });
  } catch (e) {
    console.error("[premium] catat pemakaian gagal:", e);
  }
}

/** Kuota wajar untuk pengguna paket Gratis (Pro = tanpa batas). */
export const FREE_FEATURE_LIMITS: Partial<
  Record<PremiumFeature, { max: number; windowDays: number; unit: string }>
> = {
  "assistant-chat": { max: 25, windowDays: 1, unit: "hari" },
  "note-generate": { max: 5, windowDays: 30, unit: "bulan" },
  "assistant-quiz": { max: 5, windowDays: 1, unit: "hari" },
  "assistant-flashcards": { max: 5, windowDays: 1, unit: "hari" },
  "bab-regenerate": { max: 3, windowDays: 30, unit: "bulan" },
};

async function countRecentFeatureUsage(
  userId: string,
  feature: PremiumFeature,
  windowDays: number
): Promise<number> {
  const sinceIso = new Date(
    Date.now() - windowDays * 24 * 60 * 60 * 1000
  ).toISOString();
  try {
    const client = db();
    if (feature === "note-generate") {
      const { count, error } = await client
        .from("notes")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .gte("created_at", sinceIso);
      if (error) return 0;
      return count ?? 0;
    }
    const { count, error } = await client
      .from("feature_usage")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("feature", feature)
      .gte("used_at", sinceIso);
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

export async function enforcePremium(
  userId: string,
  feature: PremiumFeature,
  alreadyPremium?: boolean
): Promise<PremiumCheck> {
  const isPro =
    alreadyPremium !== undefined
      ? alreadyPremium
      : (await getPremiumStatus(userId)).isPremium;
  if (isPro) return { ok: true };

  const quota = FREE_FEATURE_LIMITS[feature];
  if (!quota || quota.max <= 0) {
    return {
      ok: false,
      error: `${premiumFeatureLabel(feature)} tersedia di Eureka Pro.`,
      status: 402,
      upgradeUrl: UPGRADE_URL,
    };
  }

  const used = await countRecentFeatureUsage(userId, feature, quota.windowDays);
  if (used < quota.max) return { ok: true };

  return {
    ok: false,
    error: `Kuota gratis ${premiumFeatureLabel(feature).toLowerCase()} (${quota.max}x per ${quota.unit}) sudah terpakai. Upgrade ke Eureka Pro untuk akses tanpa batas!`,
    status: 402,
    upgradeUrl: UPGRADE_URL,
  };
}

function premiumFeatureLabel(feature: PremiumFeature): string {
  switch (feature) {
    case "assistant-chat":
      return "Chat asisten AI";
    case "note-generate":
      return "Generate catatan AI";
    case "assistant-image":
      return "Generate gambar AI";
    case "web-search":
      return "Pencarian web";
    case "assistant-quiz":
      return "Kuis AI";
    case "assistant-flashcards":
      return "Flashcards AI";
    case "bab-regenerate":
      return "Tulis ulang bab";
    case "solve-then-guide":
      return "Solve-then-Guide (verifikasi soal sulit)";
  }
}

export interface TrialResult {
  ok: boolean;
  error?: string;
  status?: number;
  premiumUntil?: string;
}

/**
 * Klaim trial gratis — 7 hari premium, SEKALI seumur hidup.
 * Bila user sudah pernah claim (trial_claimed_at terisi) atau sedang
 * premium, tolak. Return status premium_until bila berhasil.
 */
export async function claimTrial(userId: string): Promise<TrialResult> {
  let client;
  try {
    client = db();
  } catch {
    return {
      ok: false,
      error: "Supabase belum dikonfigurasi.",
      status: 503,
    };
  }

  const { data: user, error } = await client
    .from("users")
    .select("is_premium, premium_until, trial_claimed_at")
    .eq("id", userId)
    .maybeSingle();
  if (error || !user) {
    return { ok: false, error: "Data user tidak ditemukan.", status: 404 };
  }

  const entitlement = await readSubscriptionStatus(userId, true);
  if (entitlement.welcomeTrialUntil) {
    return { ok: true, premiumUntil: entitlement.welcomeTrialUntil };
  }

  // Sudah pernah claim trial → tolak (sekali seumur hidup).
  if (user.trial_claimed_at) {
    return {
      ok: false,
      error: "Kamu sudah pernah memakai trial gratis.",
      status: 409,
    };
  }

  // Sedang premium aktif → tidak perlu trial.
  const now = Date.now();
  const untilMs = user.premium_until
    ? new Date(user.premium_until).getTime()
    : 0;
  if (user.is_premium === true && untilMs > now) {
    return {
      ok: false,
      error: "Kamu sudah berlangganan aktif.",
      status: 409,
    };
  }

  const activated = await activatePremium({
    userId,
    tier: "trial",
    days: TRIAL_DAYS,
  });
  if (!activated.ok || !activated.premiumUntil) {
    console.error("[premium] claim trial gagal:", activated.error);
    return { ok: false, error: "Gagal mengaktifkan trial.", status: 500 };
  }

  const { error: claimErr } = await client
    .from("users")
    .update({ trial_claimed_at: new Date().toISOString() })
    .eq("id", userId);
  if (claimErr) {
    console.error("[premium] catat trial_claimed_at gagal:", claimErr);
  }

  return { ok: true, premiumUntil: activated.premiumUntil };
}

export interface CancelResult {
  ok: boolean;
  error?: string;
  status?: number;
}

/**
 * Batalkan langganan — nonaktifkan premium segera di DB (tanpa refund).
 * Tanpa panggilan API ke provider pembayaran (Pakasir one-time).
 */
export async function cancelSubscription(userId: string): Promise<CancelResult> {
  let client;
  try {
    client = db();
  } catch {
    return { ok: false, error: "Supabase belum dikonfigurasi.", status: 503 };
  }

  const { data: user, error } = await client
    .from("users")
    .select("is_premium")
    .eq("id", userId)
    .maybeSingle();
  if (error || !user) {
    return { ok: false, error: "Data user tidak ditemukan.", status: 404 };
  }
  if (user.is_premium !== true) {
    return { ok: false, error: "Kamu tidak punya langganan aktif.", status: 409 };
  }

  // Nonaktifkan premium segera di DB — tanpa panggilan API ke provider
  // pembayaran (Pakasir one-time, tidak ada lisensi yang perlu dimatikan).
  const { error: updErr } = await client
    .from("users")
    .update({ is_premium: false })
    .eq("id", userId);
  if (updErr) {
    console.error("[premium] batalkan langganan gagal:", updErr);
    return { ok: false, error: "Gagal membatalkan langganan.", status: 500 };
  }

  return { ok: true };
}
