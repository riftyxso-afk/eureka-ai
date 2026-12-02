-- ============================================================
-- Eureka.AI — Patch 032: Free Paket Pro 28 Hari Otomatis untuk User Baru
--
-- 1. Memperbarui trigger public.sync_user() agar setiap akun baru yang
--    mendaftar (Google OAuth, Email/Password, atau Email OTP) langsung
--    terisi paket Pro gratis (tier 'trial') selama 28 hari di public.users.
-- 2. ON CONFLICT tidak pernah menimpa status langganan/trial yang sudah ada.
-- 3. Backfill idempoten untuk user baru (terdaftar sejak 2026-11-17T05:46:36Z)
--    yang masih dalam masa 28 hari namun kolom Pro di DB-nya belum terisi.
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.sync_user()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_created TIMESTAMPTZ := COALESCE(NEW.created_at, NOW());
    v_welcome_until TIMESTAMPTZ := v_created + INTERVAL '28 days';
    v_name TEXT := COALESCE(
        NULLIF(TRIM(NEW.raw_user_meta_data->>'name'), ''),
        NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), '')
    );
BEGIN
    INSERT INTO public.users (
        id,
        email,
        name,
        user_number,
        is_premium,
        premium_tier,
        premium_until,
        trial_claimed_at
    )
    VALUES (
        NEW.id,
        NEW.email,
        v_name,
        nextval('public.users_number_seq'),
        TRUE,
        'trial',
        v_welcome_until,
        v_created
    )
    ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        name = COALESCE(EXCLUDED.name, public.users.name),
        updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_user();

-- Backfill user baru yang sudah terdaftar di periode Welcome Pro 28 hari
-- namun kolom Pro di public.users masih kosong (belum pernah klaim/bayar).
UPDATE public.users p
SET
    is_premium = TRUE,
    premium_tier = 'trial',
    premium_until = u.created_at + INTERVAL '28 days',
    trial_claimed_at = u.created_at,
    updated_at = NOW()
FROM auth.users u
WHERE p.id = u.id
  AND u.created_at >= '2026-11-17T05:46:36.000Z'::timestamptz
  AND u.created_at + INTERVAL '28 days' > NOW()
  AND p.is_premium = FALSE
  AND p.trial_claimed_at IS NULL
  AND p.premium_until IS NULL;

COMMIT;
