-- Migrasi 004: Batas keras tinggi badan minimum per kategori pada applications (idempotent).
-- Mojang: 165–220 cm, Jajaka: 170–220 cm.

ALTER TABLE public.applications DROP CONSTRAINT IF EXISTS applications_height_check;

ALTER TABLE public.applications ADD CONSTRAINT applications_height_check CHECK (
  height IS NULL OR (
    height <= 220 AND (
      (category = 'Mojang' AND height >= 165) OR
      (category = 'Jajaka' AND height >= 170) OR
      (category IS NULL AND height >= 165)
    )
  )
) NOT VALID;

ALTER TABLE public.applications VALIDATE CONSTRAINT applications_height_check;
