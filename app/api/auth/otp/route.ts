import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { Resend } from "resend";
import { db } from "@/lib/supabase/admin";
import { verifyTurnstileToken } from "@/lib/captcha";
import { checkRateLimit, ensureRateLimitPrune, getClientIp } from "@/lib/rateLimit";
import { applyReferral } from "@/lib/referral";
import { ensureWelcomeProTrial } from "@/lib/premium";

const CODE_TTL_SECONDS = 5 * 60;
const MIN_INTERVAL_SECONDS = 60;
const MAX_ATTEMPTS = 5;
const FROM_ADDRESS =
  process.env.RESEND_FROM_EMAIL ?? "Eureka.AI <onboarding@resend.dev>";

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}$/i;

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function hashCode(salt: string, code: string): string {
  return createHash("sha256").update(`${salt}:${code}`).digest("hex");
}

function safeHashEqual(expectedHex: string, actualHex: string): boolean {
  if (!expectedHex || expectedHex.length !== actualHex.length) return false;
  try {
    const a = Buffer.from(expectedHex, "hex");
    const b = Buffer.from(actualHex, "hex");
    if (a.length === 0 || a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function isResendConfigured(): boolean {
  const key = process.env.RESEND_API_KEY ?? "";
  return key.length > 10 && key.startsWith("re_") && !key.includes("xxx");
}

const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

function buildOtpEmailHtml(code: string, email: string): string {
  const safeEmail = escapeHtml(email);
  const digits = code.replace(/\D/g, "").slice(0, 6).split("");
  const digitBoxes = digits
    .map(
      (d) =>
        `<td align="center" style="width:48px;height:58px;background:#fffdf8;border:1.5px solid #e3c48f;border-radius:10px;color:#1c1917;font-size:28px;font-weight:800;font-family:${FONT};">${d}</td>`
    )
    .join("");

  const dark = `
    .dark, div[data-ogsc] .main, div[data-ogsb] .main { background-color:#211d16 !important; border-color:#3a332a !important; }
    .dark, div[data-ogsc] .cardtext, div[data-ogsb] .cardtext, div[data-ogsc] .headline, div[data-ogsb] .headline { color:#f5f0e8 !important; }
    div[data-ogsc] .subtext, div[data-ogsb] .subtext, div[data-ogsc] .foottext, div[data-ogsb] .foottext { color:#a8a29e !important; }
    div[data-ogsc] .codebox, div[data-ogsb] .codebox { background:#2a241c !important; border-color:#5a4a30 !important; color:#ffc061 !important; }
    div[data-ogsc] .infobox, div[data-ogsb] .infobox { background:#2a221a !important; border-color:#4d3f2c !important; }
    div[data-ogsc] .divider, div[data-ogsb] .divider { border-top-color:#3a332a !important; }
    div[data-ogsc] .brandmark, div[data-ogsb] .brandmark { background:linear-gradient(135deg,#f59e0b,#b45309) !important; }
  `;

  return `
  <!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
  <html xmlns="http://www.w3.org/1999/xhtml">
  <head>
    <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Kode Verifikasi Eureka.AI</title>
    <style>${dark}</style>
  </head>
  <body style="margin:0;padding:0;background-color:#f6f0e4;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f6f0e4;padding:32px 16px;">
      <tr>
        <td align="center">
          <table class="main" role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;background-color:#ffffff;border:1px solid #efdbbe;border-radius:22px;overflow:hidden;box-shadow:0 14px 44px rgba(94,64,22,0.12);">
            <tr>
              <td style="background:linear-gradient(135deg,#d97706,#b45309);padding:30px 40px 26px;">
                <table role="presentation" cellpadding="0" cellspacing="0">
                  <tr>
                    <td class="brandmark" style="width:42px;height:42px;background:rgba(255,255,255,0.18);border-radius:12px;text-align:center;vertical-align:middle;font-family:${FONT};font-size:22px;font-weight:800;color:#ffffff;">E</td>
                    <td style="padding-left:14px;font-family:${FONT};font-size:20px;font-weight:800;color:#ffffff;letter-spacing:0.3px;">Eureka<span style="color:#ffd9a0;">.AI</span></td>
                  </tr>
                </table>
                <p style="margin:22px 0 4px;font-family:${FONT};font-size:11px;font-weight:700;color:#ffe3bd;letter-spacing:2.5px;">VERIFIKASI AKUN</p>
                <h1 class="headline" style="margin:0;font-family:${FONT};font-size:24px;font-weight:800;color:#ffffff;line-height:1.35;">Kode Verifikasi Kamu</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 40px 0;">
                <p class="cardtext" style="margin:0;font-family:${FONT};font-size:14.5px;line-height:1.7;color:#44403c;">
                  Halo! Gunakan kode di bawah ini untuk <b>masuk</b> atau <b>membuat akun</b> di Eureka.AI.
                  Jangan bagikan kode ini kepada siapa pun.
                </p>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:22px 40px 0;">
                <img src="https://www.eureka-ai.web.id/email/hero.webp" alt="Ilustrasi Eureka.AI" width="460" style="display:block;width:100%;max-width:460px;height:auto;border:0;border-radius:14px;" />
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:24px 40px 6px;">
                <a href="https://www.eureka-ai.web.id/login" style="text-decoration:none;">
                  <table class="codebox" role="presentation" cellpadding="0" cellspacing="6" style="background-color:#fffbf3;border:1px solid #f0e0c2;border-radius:16px;padding:14px;">
                    <tr>${digitBoxes}</tr>
                  </table>
                </a>
                <p class="subtext" style="margin:10px 0 0;font-family:${FONT};font-size:11.5px;color:#a8a29e;">
                  Ketuk kode untuk membuka halaman verifikasi, atau tekan lama untuk menyalin.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 40px 6px;">
                <table class="infobox" role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#fbf6ec;border:1px solid #f0e2c8;border-radius:12px;">
                  <tr>
                    <td style="padding:14px 18px;font-family:${FONT};font-size:12.5px;line-height:1.7;color:#706957;">
                      <div style="margin-bottom:2px;"><span style="display:inline-block;width:7px;height:7px;background-color:#d97706;border-radius:50%;vertical-align:middle;"></span>&nbsp; Kode berlaku selama <b>5 menit</b> dan hanya bisa dipakai <b>satu kali</b>.</div>
                      <div><span style="display:inline-block;width:7px;height:7px;background-color:#d97706;border-radius:50%;vertical-align:middle;"></span>&nbsp; Dikirim ke: <b style="color:#44403c;">${safeEmail}</b></div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td class="divider" style="padding:24px 40px 0;border-top:1px solid #f0e6d2;"></td>
            </tr>
            <tr>
              <td style="padding:0 40px 30px;text-align:center;">
                <p class="foottext" style="margin:18px 0 0;font-family:${FONT};font-size:12px;line-height:1.8;color:#a8a29e;">
                  Tidak meminta kode ini? Abaikan saja — akunmu tetap aman.<br />
                  Eureka.AI tidak akan pernah meminta kode verifikasi melalui telepon atau chat.
                </p>
                <p style="margin:16px 0 0;font-family:${FONT};font-size:13px;font-weight:700;color:#57534e;">
                  Eureka.AI <span style="color:#d97706;">·</span> Belajar lebih cepat dengan AI
                </p>
                <a href="https://www.eureka-ai.web.id" style="font-family:${FONT};font-size:12px;font-weight:700;color:#d97706;text-decoration:none;">www.eureka-ai.web.id</a>
              </td>
            </tr>
          </table>
          <p style="margin:16px 0 0;font-family:${FONT};font-size:11px;color:#a8a29e;">© ${new Date().getFullYear()} Eureka.AI — Semua hak dilindungi.</p>
        </td>
      </tr>
    </table>
  </body>
  </html>`;
}

async function sendOtpEmail(to: string, code: string): Promise<void> {
  const resend = new Resend(process.env.RESEND_API_KEY!);
  const { error } = await resend.emails.send({
    from: FROM_ADDRESS,
    to,
    subject: `${code} adalah kode verifikasi Eureka.AI kamu`,
    html: buildOtpEmailHtml(code, to),
  });
  if (error) throw new Error(`Kirim email gagal: ${error.message}`);
}

export async function POST(req: NextRequest) {
  ensureRateLimitPrune();
  const ip = getClientIp(req);

  let body: {
    action?: string;
    email?: string;
    name?: string;
    code?: string;
    captchaToken?: string;
    ref?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Body tidak valid." }, { status: 400 });
  }

  const action = body.action;
  const email = String(body.email ?? "").trim().toLowerCase();

  if (action !== "request" && action !== "verify") {
    return NextResponse.json({ ok: false, error: "Aksi tidak dikenal." }, { status: 400 });
  }
  if (email.length > 254 || !EMAIL_RE.test(email)) {
    return NextResponse.json({ ok: false, error: "Format email tidak valid." }, { status: 400 });
  }

  // Rate limit berbasis IP (mencegah email bombing & brute-force paralel).
  const ipLimit =
    action === "request"
      ? checkRateLimit(`otp-req-ip:${ip}`, 6, 10 * 60_000)
      : checkRateLimit(`otp-ver-ip:${ip}`, 15, 10 * 60_000);
  if (!ipLimit.ok) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak percobaan. Silakan tunggu beberapa menit." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(ipLimit.retryAfterMs / 1000)) } }
    );
  }

  // Wajib lolos Turnstile CAPTCHA untuk semua klien (tanpa bypass header).
  const captcha = await verifyTurnstileToken(String(body.captchaToken ?? ""));
  if (!captcha.ok) {
    return NextResponse.json(
      { ok: false, error: captcha.error ?? "Verifikasi keamanan gagal." },
      { status: 400 }
    );
  }

  if (action === "request") {
    return handleRequest(email, String(body.name ?? "").trim().slice(0, 60));
  }
  return handleVerify(
    email,
    String(body.code ?? "").trim(),
    String(body.name ?? "").trim().slice(0, 60),
    String(body.ref ?? "").trim().slice(0, 32)
  );
}

async function handleRequest(email: string, name: string) {
  if (!isResendConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Layanan email belum dikonfigurasi. Silakan coba lagi nanti." },
      { status: 503 }
    );
  }
  const now = new Date();
  const recent = await db()
    .from("otp_codes")
    .select("id, created_at, used_at")
    .eq("email", email)
    .is("used_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (recent.error) {
    return NextResponse.json(
      { ok: false, error: "Layanan verifikasi belum siap. Silakan coba lagi sebentar." },
      { status: 500 }
    );
  }
  if (recent.data && !recent.data.used_at) {
    const elapsed = Math.floor(
      (now.getTime() - new Date(recent.data.created_at).getTime()) / 1000
    );
    if (elapsed < MIN_INTERVAL_SECONDS) {
      const wait = MIN_INTERVAL_SECONDS - elapsed;
      return NextResponse.json(
        { ok: false, error: `Kode sudah terkirim. Kirim ulang dalam ${wait}s.` },
        { status: 429 }
      );
    }
  }

  await db()
    .from("otp_codes")
    .delete()
    .eq("email", email)
    .or(`used_at.not.is.null,expires_at.lt.${now.toISOString()}`);

  const code = String(randomBytes(4).readUInt32BE(0) % 1_000_000).padStart(6, "0");
  const salt = randomBytes(16).toString("hex");
  const expiresAt = new Date(now.getTime() + CODE_TTL_SECONDS * 1000).toISOString();

  const { error: insertError } = await db().from("otp_codes").insert({
    email,
    code_hash: `${salt}:${hashCode(salt, code)}`,
    expires_at: expiresAt,
  });
  if (insertError) {
    return NextResponse.json(
      { ok: false, error: "Gagal mengirim kode verifikasi. Coba lagi." },
      { status: 500 }
    );
  }

  try {
    await sendOtpEmail(email, code);
  } catch (err) {
    console.error("[api/auth/otp] kirim email:", err);
    await db().from("otp_codes").delete().eq("email", email).is("used_at", null);
    return NextResponse.json(
      { ok: false, error: "Gagal mengirim email. Coba lagi." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, name: name || null });
}

async function handleVerify(email: string, code: string, name: string, ref = "") {
  if (!/^\d{6}$/.test(code)) {
    return NextResponse.json({ ok: false, error: "Kode harus 6 digit angka." }, { status: 400 });
  }

  // Batas percobaan per email di memori proses untuk mencegah race paralel pada percobaan salah.
  const emailAttemptGuard = checkRateLimit(`otp-ver-email:${email}`, MAX_ATTEMPTS + 2, CODE_TTL_SECONDS * 1000);
  if (!emailAttemptGuard.ok) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak percobaan kode. Minta kode baru." },
      { status: 429 }
    );
  }

  const client = db();
  const { data: row, error } = await client
    .from("otp_codes")
    .select("*")
    .eq("email", email)
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !row || (row.attempts ?? 0) >= MAX_ATTEMPTS) {
    return NextResponse.json(
      { ok: false, error: "Kode salah atau sudah kedaluwarsa. Minta kode baru." },
      { status: 400 }
    );
  }

  const [storedSalt, storedHash] = String(row.code_hash ?? "").split(":");
  const match = Boolean(storedSalt && storedHash) && safeHashEqual(storedHash, hashCode(storedSalt, code));

  if (!match) {
    const attempts = (row.attempts ?? 0) + 1;
    if (attempts >= MAX_ATTEMPTS) {
      await client
        .from("otp_codes")
        .update({ attempts, used_at: new Date().toISOString() })
        .eq("id", row.id)
        .is("used_at", null);
    } else {
      await client
        .from("otp_codes")
        .update({ attempts })
        .eq("id", row.id)
        .is("used_at", null);
    }
    return NextResponse.json(
      { ok: false, error: "Kode salah atau sudah kedaluwarsa. Minta kode baru." },
      { status: 400 }
    );
  }

  // Klaim OTP secara atomik (hanya satu request yang bisa mengubah used_at dari NULL).
  const { data: claimed } = await client
    .from("otp_codes")
    .update({ used_at: new Date().toISOString() })
    .eq("id", row.id)
    .is("used_at", null)
    .select("id")
    .maybeSingle();

  if (!claimed) {
    return NextResponse.json(
      { ok: false, error: "Kode sudah pernah dipakai. Minta kode baru." },
      { status: 400 }
    );
  }

  // Pastikan akun Supabase Auth ada tanpa memanggil listUsers(perPage:1000) yang gagal >1.000 user.
  let isNewUser = false;
  const { data: existingProfile } = await client
    .from("users")
    .select("id")
    .eq("email", email)
    .maybeSingle();

  if (!existingProfile?.id) {
    const created = await client.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: name ? { name: name.slice(0, 60) } : {},
    });
    if (!created.error && created.data?.user) {
      isNewUser = true;
    } else if (
      created.error &&
      !/already|registered|exists|duplicate/i.test(created.error.message)
    ) {
      return NextResponse.json(
        { ok: false, error: "Gagal menyiapkan akun. Coba lagi." },
        { status: 500 }
      );
    }
  }

  const link = await client.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = link.data?.properties?.hashed_token;
  let user = link.data?.user ?? null;

  if (!tokenHash || !user) {
    return NextResponse.json(
      { ok: false, error: "Gagal membuat sesi masuk. Coba lagi." },
      { status: 500 }
    );
  }

  if (!user.email_confirmed_at) {
    const updated = await client.auth.admin.updateUserById(user.id, { email_confirm: true });
    if (!updated.error && updated.data?.user) {
      user = updated.data.user;
    }
  }

  const displayName =
    String(user.user_metadata?.name ?? "").trim() || name || email.split("@")[0];

  // Pastikan akun baru langsung terisi free paket Pro 28 hari di public.users (idempoten).
  const welcomeProUntil = await ensureWelcomeProTrial(user.id, user.created_at).catch(() => null);

  if (isNewUser && ref) {
    try {
      await applyReferral(user.id, email, ref);
    } catch (e) {
      console.warn("[otp] atribusi referral dilewati:", e);
    }
  }

  try {
    const { sendWelcomeEmail, sendLoginNotificationEmail } = await import("@/lib/email");
    if (isNewUser) {
      void sendWelcomeEmail(email, displayName).catch((e) =>
        console.error("[otp] gagal kirim email selamat datang:", e)
      );
    } else {
      void sendLoginNotificationEmail(email, displayName).catch((e) =>
        console.error("[otp] gagal kirim notifikasi login:", e)
      );
    }
  } catch (e) {
    console.warn("[otp] email otomatis dilewati:", e);
  }

  return NextResponse.json({
    ok: true,
    tokenHash,
    welcomeProUntil,
    user: {
      id: user.id,
      email: user.email,
      name: displayName.slice(0, 60),
      createdAt: user.created_at,
    },
  });
}
