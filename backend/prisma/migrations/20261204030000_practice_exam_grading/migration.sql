BEGIN;

CREATE TYPE "PracticeExamDecision" AS ENUM ('PASS', 'FAIL');

ALTER TABLE "practice_exams"
  ADD COLUMN "submit_grace_seconds" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN "results_released_at" TIMESTAMPTZ(3),
  ADD CONSTRAINT "practice_exams_submit_grace_seconds_check" CHECK ("submit_grace_seconds" BETWEEN 0 AND 300);

ALTER TABLE "practice_exam_candidates"
  ADD COLUMN "late_added_at" TIMESTAMPTZ(3),
  ADD COLUMN "added_by_user_id" UUID REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "decision" "PracticeExamDecision",
  ADD COLUMN "comment" VARCHAR(2000),
  ADD COLUMN "reviewed_at" TIMESTAMPTZ(3),
  ADD COLUMN "reviewed_by_user_id" UUID REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "practice_exam_marks" (
  "exam_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "problem_id" UUID NOT NULL,
  "marks" DECIMAL(24,12) NOT NULL,
  "updated_by" UUID REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY ("exam_id", "user_id", "problem_id"),
  FOREIGN KEY ("exam_id", "user_id") REFERENCES "practice_exam_candidates"("exam_id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("exam_id", "problem_id") REFERENCES "practice_exam_problems"("exam_id", "problem_id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "practice_exam_marks_nonnegative" CHECK ("marks" >= 0)
);
CREATE INDEX "practice_exam_marks_user_id_idx" ON "practice_exam_marks"("user_id");

ALTER TABLE "practice_competitions"
  ADD COLUMN "submit_grace_seconds" INTEGER NOT NULL DEFAULT 5,
  ADD CONSTRAINT "practice_competitions_submit_grace_seconds_check" CHECK ("submit_grace_seconds" BETWEEN 0 AND 300);

COMMIT;
