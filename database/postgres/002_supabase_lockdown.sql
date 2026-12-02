-- =====================================================================================================
-- 002_supabase_lockdown.sql — hanya berefek bila database ini milik Supabase (role "anon" ada).
-- Idempoten. Di PostgreSQL biasa (Docker lokal / server Tech) blok ini tidak melakukan apa-apa.
--
-- Supabase membuka setiap tabel di schema public lewat REST API (PostgREST) untuk role anon/authenticated.
-- Aplikasi ini TIDAK memakai API Supabase — semua akses lewat backend Express — jadi tabel-tabel kita ditutup
-- total dari role tersebut (cabut hak akses + RLS tanpa policy sebagai lapis kedua). Backend terhubung sebagai
-- pemilik tabel (user postgres), sehingga tidak terpengaruh RLS.
-- Jalankan ulang file ini setiap kali ada tabel baru (tambahkan namanya ke daftar di bawah).
-- =====================================================================================================

DO $$
DECLARE
  t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    RETURN;
  END IF;
  FOREACH t IN ARRAY ARRAY['app_settings', 'warehouses', 'users', 'sessions', 'attendance', 'leaves', 'overtime'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', t);
  END LOOP;
END
$$;
