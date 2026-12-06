-- 20260310122517_add_codewindow_roadmap added is_published with a false default and no
-- backfill, so every problem that already existed (all legacy native exercises) disappeared from
-- the catalogue on upgrade. Republish only rows that predate that migration; rows created later
-- carry an explicit publication decision and must not be touched.
UPDATE "problems"
SET "is_published" = TRUE
WHERE "is_published" = FALSE
  AND "created_at" < TIMESTAMPTZ '2026-03-10 12:25:17+00';
