BEGIN;

CREATE TYPE "PracticeExamStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'LIVE', 'ENDED', 'RESULTS_RELEASED');
CREATE TYPE "PracticeExamCandidateStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'SUBMITTED', 'AUTO_SUBMITTED', 'DISQUALIFIED');
CREATE TYPE "PracticeExamEventType" AS ENUM ('FULLSCREEN_EXIT', 'TAB_HIDDEN', 'FOCUS_LOST', 'PASTE', 'COPY', 'RECONNECT', 'DEVTOOLS_SUSPECT');

CREATE TABLE "practice_exams" (
  "id" UUID PRIMARY KEY,
  "owner_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "university_id" UUID NOT NULL REFERENCES "universities"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "class_ids" UUID[] NOT NULL,
  "title" TEXT NOT NULL,
  "instructions" TEXT NOT NULL,
  "starts_at" TIMESTAMPTZ(3) NOT NULL,
  "ends_at" TIMESTAMPTZ(3) NOT NULL,
  "ended_early_at" TIMESTAMPTZ(3),
  "duration_minutes" INTEGER NOT NULL,
  "late_join_minutes" INTEGER NOT NULL,
  "status" "PracticeExamStatus" NOT NULL DEFAULT 'DRAFT',
  "require_fullscreen" BOOLEAN NOT NULL,
  "block_paste" BOOLEAN NOT NULL,
  "max_focus_losses" INTEGER NOT NULL,
  "auto_disqualify" BOOLEAN NOT NULL DEFAULT false,
  "auto_submit_drafts" BOOLEAN NOT NULL DEFAULT true,
  "allowed_languages" TEXT[] NOT NULL,
  "show_results" BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX "practice_exams_status_starts_at_idx" ON "practice_exams"("status", "starts_at");
CREATE INDEX "practice_exams_status_ends_at_idx" ON "practice_exams"("status", "ends_at");
CREATE INDEX "practice_exams_university_id_starts_at_idx" ON "practice_exams"("university_id", "starts_at");
CREATE INDEX "practice_exams_owner_id_starts_at_idx" ON "practice_exams"("owner_id", "starts_at");

CREATE TABLE "practice_exam_problems" (
  "exam_id" UUID NOT NULL REFERENCES "practice_exams"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "problem_id" UUID NOT NULL REFERENCES "problems"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "position" INTEGER NOT NULL,
  "marks" INTEGER NOT NULL,
  "content_version" INTEGER NOT NULL,
  PRIMARY KEY ("exam_id", "problem_id")
);
CREATE UNIQUE INDEX "practice_exam_problems_exam_id_position_key" ON "practice_exam_problems"("exam_id", "position");
CREATE INDEX "practice_exam_problems_problem_id_idx" ON "practice_exam_problems"("problem_id");

CREATE TABLE "practice_exam_candidates" (
  "exam_id" UUID NOT NULL REFERENCES "practice_exams"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "class_names" TEXT[] NOT NULL,
  "joined_at" TIMESTAMPTZ(3),
  "started_at" TIMESTAMPTZ(3),
  "deadline" TIMESTAMPTZ(3),
  "extension_minutes" INTEGER NOT NULL DEFAULT 0,
  "submitted_at" TIMESTAMPTZ(3),
  "status" "PracticeExamCandidateStatus" NOT NULL DEFAULT 'NOT_STARTED',
  "prior_status" "PracticeExamCandidateStatus",
  "score" DECIMAL(24,12) NOT NULL DEFAULT 0,
  "best_score_at" TIMESTAMPTZ(3),
  "problems_solved" INTEGER NOT NULL DEFAULT 0,
  "event_count" INTEGER NOT NULL DEFAULT 0,
  "focus_losses" INTEGER NOT NULL DEFAULT 0,
  "ip" TEXT,
  "user_agent" TEXT,
  PRIMARY KEY ("exam_id", "user_id")
);
CREATE INDEX "practice_exam_candidates_user_id_status_deadline_idx" ON "practice_exam_candidates"("user_id", "status", "deadline");
CREATE INDEX "practice_exam_candidates_status_deadline_idx" ON "practice_exam_candidates"("status", "deadline");

CREATE TABLE "practice_exam_events" (
  "id" UUID PRIMARY KEY,
  "exam_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "type" "PracticeExamEventType" NOT NULL,
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "detail" VARCHAR(200),
  FOREIGN KEY ("exam_id", "user_id") REFERENCES "practice_exam_candidates"("exam_id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "practice_exam_events_exam_id_user_id_at_idx" ON "practice_exam_events"("exam_id", "user_id", "at");

CREATE TABLE "practice_exam_drafts" (
  "exam_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "problem_id" UUID NOT NULL,
  "language" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY ("exam_id", "user_id", "problem_id", "language"),
  FOREIGN KEY ("exam_id", "user_id") REFERENCES "practice_exam_candidates"("exam_id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "practice_exam_attempts" (
  "id" UUID PRIMARY KEY,
  "exam_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "problem_id" UUID NOT NULL,
  "language" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "request_key" UUID NOT NULL,
  "digest" TEXT NOT NULL,
  "automatic" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "available_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lease" UUID,
  "lease_until" TIMESTAMPTZ(3),
  "failures" INTEGER NOT NULL DEFAULT 0,
  "completed_at" TIMESTAMPTZ(3),
  "failed" BOOLEAN NOT NULL DEFAULT false,
  FOREIGN KEY ("exam_id", "user_id") REFERENCES "practice_exam_candidates"("exam_id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "practice_exam_attempts_exam_id_user_id_request_key_key" ON "practice_exam_attempts"("exam_id", "user_id", "request_key");
CREATE INDEX "practice_exam_attempts_exam_id_user_id_completed_at_idx" ON "practice_exam_attempts"("exam_id", "user_id", "completed_at");
CREATE INDEX "practice_exam_attempts_completed_at_available_at_created_at_idx" ON "practice_exam_attempts"("completed_at", "available_at", "created_at");

ALTER TABLE "practice_submissions"
  ADD COLUMN "exam_id" UUID REFERENCES "practice_exams"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD COLUMN "hidden_total" INTEGER,
  ADD CONSTRAINT "practice_submissions_exam_hidden_counts" CHECK (
    "exam_id" IS NULL OR ("hidden_total" IS NOT NULL AND "hidden_total" > 0 AND "hidden_passed" BETWEEN 0 AND "hidden_total")
  );
CREATE INDEX "practice_exam_submission_best_idx" ON "practice_submissions"("exam_id", "user_id", "problem_id", "hidden_passed" DESC, "created_at", "id");

COMMIT;
