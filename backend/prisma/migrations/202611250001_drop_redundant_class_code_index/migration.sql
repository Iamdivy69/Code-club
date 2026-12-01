-- Class codes remain reserved within a university, including soft-deleted classes.
-- The existing classes_university_id_code_key enforces that policy and matches
-- Class.@@unique([universityId, code]). This partial index adds no constraint.
DROP INDEX IF EXISTS "unique_active_class_code";
