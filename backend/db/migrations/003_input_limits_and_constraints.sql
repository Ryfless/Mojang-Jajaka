-- Migrasi 003: Batasan panjang, digit, nominal, dan format input pada PostgreSQL (idempotent).
-- Menyelaraskan constraint database dengan src/utils/inputGuard.js dan frontend/src/lib/input-guards.ts.

-- Normalisasi baris uji lama agar valid sebelum constraint dipasang.
UPDATE applications
SET phone = LEFT(regexp_replace(phone, '[^0-9]', '', 'g'), 15)
WHERE phone IS NOT NULL AND char_length(phone) > 15;

UPDATE settings
SET event_year = '2026'
WHERE event_year IS NULL OR event_year !~ '^[0-9]{4}$' OR event_year::int NOT BETWEEN 2024 AND 2035;

UPDATE timelines
SET sort_order = 1
WHERE sort_order IS NULL OR sort_order < 1;

UPDATE timelines
SET sort_order = 50
WHERE sort_order > 50;

-- Ganti constraint tinggi & berat badan pada applications.
ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_height_check;
ALTER TABLE applications ADD CONSTRAINT applications_height_check
  CHECK (height IS NULL OR (height >= 130 AND height <= 220)) NOT VALID;
ALTER TABLE applications VALIDATE CONSTRAINT applications_height_check;

ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_weight_check;
ALTER TABLE applications ADD CONSTRAINT applications_weight_check
  CHECK (weight IS NULL OR (weight >= 30 AND weight <= 180)) NOT VALID;
ALTER TABLE applications VALIDATE CONSTRAINT applications_weight_check;

-- Helper idempotent untuk menambahkan & memvalidasi CHECK constraint.
DO $$
DECLARE
  item RECORD;
BEGIN
  FOR item IN
    SELECT * FROM (VALUES
      -- users
      ('users', 'users_name_len_check', 'char_length(name) BETWEEN 3 AND 60'),
      ('users', 'users_email_len_check', 'char_length(email) <= 50'),
      -- applications
      ('applications', 'applications_full_name_len_check', 'full_name IS NULL OR char_length(full_name) BETWEEN 3 AND 60'),
      ('applications', 'applications_phone_format_check', 'phone IS NULL OR phone ~ ''^08[0-9]{8,13}$'''),
      ('applications', 'applications_address_len_check', 'address IS NULL OR char_length(address) <= 250'),
      ('applications', 'applications_review_note_len_check', 'review_note IS NULL OR char_length(review_note) <= 500'),
      -- documents
      ('documents', 'documents_original_name_len_check', 'char_length(original_name) <= 100'),
      -- interviews
      ('interviews', 'interviews_location_len_check', 'char_length(location) <= 150'),
      ('interviews', 'interviews_link_len_check', 'link IS NULL OR char_length(link) <= 200'),
      ('interviews', 'interviews_note_len_check', 'note IS NULL OR char_length(note) <= 500'),
      -- timelines
      ('timelines', 'timelines_title_len_check', 'char_length(title) BETWEEN 1 AND 80'),
      ('timelines', 'timelines_description_len_check', 'description IS NULL OR char_length(description) <= 300'),
      ('timelines', 'timelines_sort_order_check', 'sort_order BETWEEN 1 AND 50'),
      -- settings
      ('settings', 'settings_event_year_check', 'event_year ~ ''^[0-9]{4}$'' AND event_year::int BETWEEN 2024 AND 2035'),
      ('settings', 'settings_registration_note_len_check', 'registration_note IS NULL OR char_length(registration_note) <= 250'),
      ('settings', 'settings_whatsapp_url_len_check', 'whatsapp_group_url IS NULL OR char_length(whatsapp_group_url) <= 200'),
      ('settings', 'settings_cp_name_len_check', 'contact_person_name IS NULL OR char_length(contact_person_name) <= 80'),
      ('settings', 'settings_cp_info_len_check', 'contact_person_info IS NULL OR char_length(contact_person_info) <= 200'),
      ('settings', 'settings_interview_req_len_check', 'interview_requirements_note IS NULL OR char_length(interview_requirements_note) <= 800')
    ) AS c(tbl, cname, expr)
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE conname = item.cname
        AND conrelid = format('public.%I', item.tbl)::regclass
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (%s) NOT VALID',
        item.tbl, item.cname, item.expr
      );
    END IF;
    EXECUTE format(
      'ALTER TABLE public.%I VALIDATE CONSTRAINT %I',
      item.tbl, item.cname
    );
  END LOOP;
END $$;
