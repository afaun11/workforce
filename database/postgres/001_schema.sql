-- =====================================================================================================
-- 001_schema.sql — skema awal WFM Medika (PostgreSQL 16). Idempoten: aman dijalankan ulang.
-- Pengganti penyimpanan aplikasi lama (legacy/index.html): Supabase (wfm_users, wfm_attendance, wfm_leaves,
-- wfm_overtime), Firestore (_metadata: gps_config, inactive_registry, master_snapshot), Realtime DB (audio, coords)
-- dan localStorage browser.
--
-- Konvensi:
--   - id teks = id dari aplikasi lama dipertahankan (mis. 'att-mbi-1794556670822'); data baru memakai pola sama.
--   - Waktu kejadian (jam masuk/pulang, persetujuan) = timestamptz(3) -> API mengirim ISO UTC "....000Z",
--     sama persis dengan format aplikasi lama. Kolom tanggal (date) = tanggal kalender WIB.
--   - legacy_extra = sisa field objek lama yang tidak punya kolom sendiri (tanpa password), untuk jejak migrasi.
-- =====================================================================================================

CREATE TABLE IF NOT EXISTS app_settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_by  text,
  updated_at  timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Titik GPS & radius presensi per gudang (aplikasi lama: _metadata/gps_config, wfm_<wh>_coords, wfm_gps_radius_<wh>)
CREATE TABLE IF NOT EXISTS warehouses (
  code        text PRIMARY KEY CHECK (code IN ('MBI', 'MAI')),
  name        text NOT NULL,
  company     text NOT NULL,
  lat         double precision,
  lng         double precision,
  radius_m    integer NOT NULL DEFAULT 30 CHECK (radius_m BETWEEN 5 AND 5000),
  updated_by  text,
  updated_at  timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Master karyawan + akun (aplikasi lama: wfm_users / wfm_<wh>_users)
CREATE TABLE IF NOT EXISTS users (
  id                    text PRIMARY KEY,
  nik                   text NOT NULL,
  name                  text NOT NULL,
  warehouse             text NOT NULL REFERENCES warehouses(code),
  role                  text NOT NULL DEFAULT 'staff'
                        CHECK (role IN ('superadmin', 'admin', 'manager', 'supervisor', 'coordinator', 'scanner', 'staff')),
  dept                  text NOT NULL DEFAULT 'Staff',
  outsource             text NOT NULL DEFAULT 'Internal',
  phone                 text NOT NULL DEFAULT '',
  email                 text NOT NULL DEFAULT '',
  join_date             date,
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  barcode_value         text,
  has_account           boolean NOT NULL DEFAULT false,
  password_hash         text,                       -- bcrypt; NULL = belum punya password sendiri
  must_change_password  boolean NOT NULL DEFAULT false,
  permissions           jsonb,                      -- hanya izin yang DIATUR EKSPLISIT; sisanya bawaan peran
  accessible_warehouses text[],
  is_multi_warehouse    boolean,                    -- NULL = ikut bawaan peran (aplikasi lama: undefined)
  legacy_extra          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at            timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS users_nik_uq ON users (upper(nik));
CREATE INDEX IF NOT EXISTS users_wh_idx ON users (warehouse, status);

-- Sesi login (token acak; yang disimpan hanya SHA-256-nya)
CREATE TABLE IF NOT EXISTS sessions (
  token_hash        text PRIMARY KEY,
  user_id           text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  active_warehouse  text NOT NULL REFERENCES warehouses(code),
  created_at        timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at      timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at        timestamptz(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

-- Presensi: satu baris per karyawan per hari per gudang (sama dengan hasil dedup aplikasi lama).
-- user_* / dept / outsource = salinan saat scan (riwayat tetap ada walau karyawan dihapus/berubah).
CREATE TABLE IF NOT EXISTS attendance (
  id                  text PRIMARY KEY,
  warehouse           text NOT NULL REFERENCES warehouses(code),
  user_id             text,
  user_nik            text NOT NULL,
  user_name           text NOT NULL DEFAULT '',
  dept                text NOT NULL DEFAULT '',
  outsource           text NOT NULL DEFAULT 'Internal',
  date                date NOT NULL,
  check_in_time       timestamptz(3),
  check_out_time      timestamptz(3),
  check_in_status     text NOT NULL DEFAULT 'on_time',
  notes               text NOT NULL DEFAULT '',
  corrected_by_admin  boolean NOT NULL DEFAULT false,
  manual_input        boolean NOT NULL DEFAULT false,
  legacy_extra        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at          timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS attendance_day_uq ON attendance (warehouse, upper(user_nik), date);
CREATE INDEX IF NOT EXISTS attendance_wh_date_idx ON attendance (warehouse, date DESC);
CREATE INDEX IF NOT EXISTS attendance_open_idx ON attendance (warehouse, upper(user_nik)) WHERE check_out_time IS NULL;

-- Pengajuan sakit / izin / cuti (alur: pending -> pending_manager -> approved | rejected)
CREATE TABLE IF NOT EXISTS leaves (
  id                text PRIMARY KEY,
  warehouse         text NOT NULL REFERENCES warehouses(code),
  user_id           text,
  user_nik          text NOT NULL,
  user_name         text NOT NULL DEFAULT '',
  outsource         text,
  type              text NOT NULL,
  start_date        date NOT NULL,
  end_date          date NOT NULL,
  reason            text NOT NULL DEFAULT '',
  status            text NOT NULL DEFAULT 'pending',
  spv_approved_by   text,
  spv_approved_at   timestamptz(3),
  mgr_approved_by   text,
  mgr_approved_at   timestamptz(3),
  approved_by       text,
  approved_at       timestamptz(3),
  rejected_by       text,
  rejected_at       timestamptz(3),
  legacy_extra      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at        timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS leaves_wh_idx ON leaves (warehouse, start_date DESC);

-- Lembur (alur persetujuan sama dengan leaves)
CREATE TABLE IF NOT EXISTS overtime (
  id                text PRIMARY KEY,
  warehouse         text NOT NULL REFERENCES warehouses(code),
  user_id           text,
  user_nik          text NOT NULL,
  user_name         text NOT NULL DEFAULT '',
  dept              text NOT NULL DEFAULT '',
  outsource         text,
  date              date NOT NULL,
  day_type          text NOT NULL DEFAULT 'hari_kerja',
  start_time        text,            -- 'HH:MM' seperti aplikasi lama
  end_time          text,
  total_hours       numeric(6,2) NOT NULL DEFAULT 0,
  effective_hours   numeric(6,2) NOT NULL DEFAULT 0,
  nominal           integer NOT NULL DEFAULT 0,   -- rupiah
  reason            text NOT NULL DEFAULT '',
  status            text NOT NULL DEFAULT 'pending',
  spv_approved_by   text,
  spv_approved_at   timestamptz(3),
  mgr_approved_by   text,
  mgr_approved_at   timestamptz(3),
  approved_by       text,
  approved_at       timestamptz(3),
  rejected_by       text,
  rejected_at       timestamptz(3),
  legacy_extra      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at        timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS overtime_wh_idx ON overtime (warehouse, date DESC);

-- Data awal gudang (koordinat diisi dari impor data lama / menu Pengaturan)
INSERT INTO warehouses (code, name, company) VALUES
  ('MBI', 'Gudang MBI', 'PT Medika Bina Investama'),
  ('MAI', 'Gudang MAI', 'PT Medika Akses Investama')
ON CONFLICT (code) DO NOTHING;

INSERT INTO app_settings (key, value) VALUES ('schema_version', '1'::jsonb)
ON CONFLICT (key) DO NOTHING;
