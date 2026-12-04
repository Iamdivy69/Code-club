CREATE INDEX "practice_submissions_percentile_idx" ON "practice_submissions"
  ("problem_id", "problem_version", "language", "verdict", "user_id", "runtime_ms", "created_at" DESC, "id" DESC);
