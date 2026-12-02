/**
 * Fitur Referral Eureka.AI.
 *
 * - Setiap user punya kode referral unik (dibuat lazy saat pertama dibutuhkan).
 * - Pendaftaran baru yang membuka link `?ref=CODE` dicatat sebagai rujukan.
 * - Setelah 5 rujukan valid → pengundang mendapat premium 30 hari SEKALI PAKAI
 *   (diklaim secara atomik agar tidak bisa double-claim pada request paralel).
 */
import { randomBytes } from "crypto";
import { db } from "./supabase/admin";
import { activatePremium } from "./premium";

export const REFERRAL_GOAL = 5;
export const REFERRAL_REWARD_DAYS = 30;

const REFERRAL_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const REFERRAL_CODE_LENGTH = 8;

export function generateReferralCode(): string {
  const bytes = randomBytes(REFERRAL_CODE_LENGTH);
  let code = "";
  for (let i = 0; i < REFERRAL_CODE_LENGTH; i++) {
    code += REFERRAL_ALPHABET[bytes[i] % REFERRAL_ALPHABET.length];
  }
  return code;
}

export async function getOrCreateReferralCode(userId: string): Promise<string> {
  const client = db();
  const { data } = await client
    .from("users")
    .select("referral_code")
    .eq("id", userId)
    .maybeSingle();
  if (data?.referral_code) return String(data.referral_code);

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateReferralCode();
    const { error } = await client
      .from("users")
      .update({ referral_code: code })
      .eq("id", userId);
    if (!error) return code;
  }
  throw new Error("Gagal membuat kode referral.");
}

async function findReferrerByCode(
  code: string
): Promise<{ id: string; email: string | null } | null> {
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,16}$/.test(normalized)) return null;
  const { data } = await db()
    .from("users")
    .select("id, email")
    .eq("referral_code", normalized)
    .maybeSingle();
  if (!data) return null;
  return { id: String(data.id), email: data.email ? String(data.email) : null };
}

export async function countReferrals(userId: string): Promise<number> {
  try {
    const { count, error } = await db()
      .from("users")
      .select("id", { count: "exact", head: true })
      .eq("referred_by", userId);
    return error ? 0 : (count ?? 0);
  } catch {
    return 0;
  }
}

export async function applyReferral(
  newUserId: string,
  newUserEmail: string,
  refCode: string
): Promise<void> {
  const code = String(refCode ?? "").trim();
  if (code.length < 4) return;

  try {
    const referrer = await findReferrerByCode(code);
    if (!referrer) return;
    if (referrer.id === newUserId) return;
    if (
      referrer.email &&
      referrer.email.toLowerCase() === String(newUserEmail ?? "").toLowerCase()
    ) {
      return;
    }

    const client = db();

    const { data: updatedNewUser } = await client
      .from("users")
      .update({ referred_by: referrer.id })
      .eq("id", newUserId)
      .is("referred_by", null)
      .select("id")
      .maybeSingle();

    if (!updatedNewUser) return;

    const count = await countReferrals(referrer.id);
    if (count >= REFERRAL_GOAL) {
      // Klaim flag secara atomik SEBELUM activatePremium agar request paralel tidak memberi ganda.
      const { data: claimed } = await client
        .from("users")
        .update({ referral_rewarded: true })
        .eq("id", referrer.id)
        .eq("referral_rewarded", false)
        .select("id")
        .maybeSingle();

      if (!claimed) return;

      const result = await activatePremium({
        userId: referrer.id,
        tier: "normal",
        days: REFERRAL_REWARD_DAYS,
      });
      if (!result.ok) {
        await client
          .from("users")
          .update({ referral_rewarded: false })
          .eq("id", referrer.id);
      }
    }
  } catch (e) {
    console.warn("[referral] atribusi dilewati (pendaftaran tetap berhasil):", e);
  }
}

export interface ClaimReferralResult {
  ok: boolean;
  alreadyClaimed?: boolean;
  premiumUntil?: string;
  error?: string;
}

export async function claimReferralReward(
  userId: string
): Promise<ClaimReferralResult> {
  try {
    const client = db();
    const { data } = await client
      .from("users")
      .select("referral_rewarded")
      .eq("id", userId)
      .maybeSingle();
    if (data?.referral_rewarded) {
      return { ok: true, alreadyClaimed: true };
    }

    const count = await countReferrals(userId);
    if (count < REFERRAL_GOAL) {
      return {
        ok: false,
        error: `Belum mencapai ${REFERRAL_GOAL} rujukan valid (sekarang ${count}).`,
      };
    }

    // Klaim atomik lebih dulu agar klik/request paralel tidak menggandakan reward 30 hari.
    const { data: claimed } = await client
      .from("users")
      .update({ referral_rewarded: true })
      .eq("id", userId)
      .eq("referral_rewarded", false)
      .select("id")
      .maybeSingle();

    if (!claimed) {
      return { ok: true, alreadyClaimed: true };
    }

    const result = await activatePremium({
      userId,
      tier: "normal",
      days: REFERRAL_REWARD_DAYS,
    });
    if (!result.ok || !result.premiumUntil) {
      await client
        .from("users")
        .update({ referral_rewarded: false })
        .eq("id", userId);
      return { ok: false, error: result.error ?? "Gagal mengaktifkan reward." };
    }

    return { ok: true, premiumUntil: result.premiumUntil };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Gagal klaim reward.",
    };
  }
}

export interface ReferralStatus {
  code: string;
  count: number;
  goal: number;
  rewarded: boolean;
  link: string;
}

export async function getReferralStatus(
  userId: string,
  origin: string
): Promise<ReferralStatus> {
  const code = await getOrCreateReferralCode(userId);
  const [{ data }, count] = await Promise.all([
    db()
      .from("users")
      .select("referral_rewarded")
      .eq("id", userId)
      .maybeSingle(),
    countReferrals(userId),
  ]);
  const base = String(origin ?? "").replace(/\/+$/, "");
  return {
    code,
    count,
    goal: REFERRAL_GOAL,
    rewarded: data?.referral_rewarded === true,
    link: `${base}/register?ref=${encodeURIComponent(code)}`,
  };
}
