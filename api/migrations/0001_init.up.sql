CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  name text NOT NULL,
  phone_enc bytea, -- PII: pgp_sym_encrypt
  disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  totp_secret text,
  totp_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash bytea PRIMARY KEY,
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  admin_id uuid REFERENCES admins(id) ON DELETE CASCADE,
  mfa_ok boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL,
  CHECK ((user_id IS NULL) <> (admin_id IS NULL))
);

CREATE TABLE packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  price bigint NOT NULL CHECK (price >= 0),
  active_days int NOT NULL CHECK (active_days > 0),
  guest_limit int,   -- NULL = tanpa batas
  wa_quota int NOT NULL DEFAULT 0,
  gallery_limit int, -- NULL = tanpa batas
  features jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','retired')),
  sort int NOT NULL DEFAULT 0,
  version int NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE promos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('percent','fixed')),
  value bigint NOT NULL CHECK (value > 0),
  max_uses int,
  used int NOT NULL DEFAULT 0,
  valid_until timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  event_types text[] NOT NULL DEFAULT '{}',
  tier text NOT NULL DEFAULT 'standard' CHECK (tier IN ('standard','premium')),
  theme jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE spaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  slug_changed boolean NOT NULL DEFAULT false,
  event_type text NOT NULL CHECK (event_type IN ('pernikahan','aqiqah','khitanan','ulang_tahun','wisuda','gathering')),
  title text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','finished','archived','suspended')),
  package_code text NOT NULL,
  package jsonb NOT NULL, -- salinan paket aktif
  paid boolean NOT NULL DEFAULT false,
  active_until timestamptz NOT NULL,
  template_id uuid REFERENCES templates(id),
  content jsonb NOT NULL DEFAULT '{}',
  content_version int NOT NULL DEFAULT 1,
  gift jsonb NOT NULL DEFAULT '{}', -- rekening/QRIS penerima; hanya pemilik yang boleh mengubah
  pin_hash text,
  lock_device boolean NOT NULL DEFAULT false,
  checkin_key text NOT NULL UNIQUE,
  checkin_pin_hash text,
  suspended_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE space_members (
  space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner','coadmin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (space_id, user_id)
);

CREATE TABLE space_invites (
  token_hash bytea PRIMARY KEY,
  space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);

CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES users(id),
  space_id uuid NOT NULL REFERENCES spaces(id),
  kind text NOT NULL CHECK (kind IN ('new','upgrade')),
  package jsonb NOT NULL, -- salinan paket saat dibeli
  promo_code text,
  subtotal bigint NOT NULL,
  discount bigint NOT NULL DEFAULT 0,
  total bigint NOT NULL CHECK (total >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','cancelled','refunded')),
  payment_method text,
  payment_ref text,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);

CREATE TABLE event_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  venue text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  map_url text NOT NULL DEFAULT '',
  capacity int,
  sort int NOT NULL DEFAULT 0
);
CREATE INDEX ON event_sessions (space_id);

CREATE TABLE guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  name text NOT NULL,             -- PII
  phone_enc bytea,                -- PII: pgp_sym_encrypt
  phone_hash bytea,               -- HMAC untuk deteksi nomor ganda
  grp text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT '',
  vip boolean NOT NULL DEFAULT false,
  pax_limit int NOT NULL DEFAULT 1 CHECK (pax_limit BETWEEN 1 AND 20),
  session_ids uuid[] NOT NULL DEFAULT '{}', -- kosong = semua sesi
  table_name text NOT NULL DEFAULT '',
  token text NOT NULL UNIQUE,
  device_id text,
  source text NOT NULL DEFAULT 'list' CHECK (source IN ('list','public','walkin')),
  sent_at timestamptz,
  opened_at timestamptz,
  rsvp_status text NOT NULL DEFAULT 'pending' CHECK (rsvp_status IN ('pending','yes','no')),
  rsvp_pax int NOT NULL DEFAULT 0,
  rsvp_session_ids uuid[] NOT NULL DEFAULT '{}',
  rsvp_virtual boolean NOT NULL DEFAULT false,
  rsvp_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON guests (space_id);
CREATE INDEX ON guests (space_id, phone_hash);

CREATE TABLE wishes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  guest_id uuid REFERENCES guests(id) ON DELETE SET NULL,
  name text NOT NULL,
  message text NOT NULL,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON wishes (space_id);

CREATE TABLE gifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  guest_id uuid REFERENCES guests(id) ON DELETE SET NULL,
  name text NOT NULL,
  method text NOT NULL,
  amount bigint,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON gifts (space_id);

CREATE TABLE checkins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  guest_id uuid NOT NULL REFERENCES guests(id) ON DELETE CASCADE,
  client_id uuid NOT NULL UNIQUE, -- dibuat perangkat; mencegah duplikasi saat sinkronisasi
  device text NOT NULL DEFAULT '',
  pax int NOT NULL DEFAULT 1,
  practice boolean NOT NULL DEFAULT false,
  duplicate boolean NOT NULL DEFAULT false,
  scanned_at timestamptz NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON checkins (space_id, guest_id);

CREATE TABLE faqs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question text NOT NULL,
  answer text NOT NULL,
  sort int NOT NULL DEFAULT 0,
  published boolean NOT NULL DEFAULT true
);

CREATE TABLE pages (
  slug text PRIMARY KEY,
  title text NOT NULL,
  body text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE abuse_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

CREATE TABLE audit_logs (
  id bigserial PRIMARY KEY,
  actor_type text NOT NULL,
  actor_id uuid,
  action text NOT NULL,
  target_type text NOT NULL DEFAULT '',
  target_id text NOT NULL DEFAULT '',
  meta jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION audit_logs_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'audit_logs is append-only'; END $$;
CREATE TRIGGER audit_logs_no_change BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION audit_logs_append_only();

INSERT INTO packages (code, name, price, active_days, guest_limit, wa_quota, gallery_limit, features, status, sort) VALUES
 ('gratis', 'Coba Gratis', 0, 7, 10, 0, 5, '{"watermark":"full"}', 'active', 0),
 ('akrab', 'Akrab', 199000, 365, NULL, 50, 15, '{"watermark":"small","coadmin":true}', 'active', 1),
 ('hadir', 'Hadir', 399000, 365, NULL, 150, 30, '{"watermark":"small","coadmin":true,"gift":true,"pin":true,"checkin":true,"reminder":true}', 'active', 2),
 ('meriah', 'Meriah', 699000, 730, NULL, 400, NULL, '{"watermark":"none","coadmin":true,"gift":true,"pin":true,"checkin":true,"reminder":true,"premium":true,"tables":true}', 'draft', 3);

INSERT INTO templates (name, event_types, tier, theme, status) VALUES
 ('Sekar Jingga', '{pernikahan}', 'standard', '{"primary":"#B45309","bg":"#FFF8F1","text":"#3B2A1A","font":"Cormorant Garamond"}', 'published'),
 ('Hening Putih', '{pernikahan}', 'standard', '{"primary":"#334155","bg":"#F8FAFC","text":"#0F172A","font":"Playfair Display"}', 'published'),
 ('Zamrud', '{pernikahan,aqiqah,khitanan}', 'standard', '{"primary":"#0F766E","bg":"#F0FDFA","text":"#134E4A","font":"Lora"}', 'published'),
 ('Ceria', '{ulang_tahun,aqiqah,khitanan}', 'standard', '{"primary":"#C2410C","bg":"#FFF7ED","text":"#431407","font":"Fredoka"}', 'published'),
 ('Toga', '{wisuda,gathering}', 'standard', '{"primary":"#1E3A8A","bg":"#EFF6FF","text":"#172554","font":"Montserrat"}', 'published'),
 ('Senja Malam', '{pernikahan,gathering,ulang_tahun,wisuda}', 'premium', '{"primary":"#F59E0B","bg":"#1C1917","text":"#FAFAF9","font":"Cinzel"}', 'published');

INSERT INTO faqs (question, answer, sort) VALUES
 ('Apa itu invitation space?', 'Satu invitation space adalah satu acara: undangan, daftar tamu, RSVP, ucapan, dan check-in dalam satu tempat. Sekali bayar, aktif sesuai paket.', 1),
 ('Apakah hadiah tamu lewat datengin.id?', 'Tidak. Amplop digital langsung menuju rekening atau QRIS milik Anda; datengin.id tidak memegang dana.', 2),
 ('Bagaimana check-in di hari acara?', 'Petugas membuka tautan pemindai di HP masing-masing dan memasukkan PIN. Pemindai tetap berjalan saat sinyal hilang dan menyinkronkan data otomatis.', 3);

INSERT INTO pages (slug, title, body) VALUES
 ('syarat', 'Syarat dan Ketentuan', 'Isi syarat dan ketentuan dapat diubah dari panel admin.'),
 ('privasi', 'Kebijakan Privasi', 'Isi kebijakan privasi dapat diubah dari panel admin.');
