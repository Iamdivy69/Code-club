CREATE TYPE "PracticePublicationScope" AS ENUM ('DRAFT', 'UNIVERSITY', 'PLATFORM');
CREATE TYPE "PracticeVerificationState" AS ENUM ('NOT_RUN', 'PENDING', 'VERIFIED', 'UNVERIFIED', 'FAILED');

ALTER TABLE "practice_problem_contracts"
  ADD COLUMN "publication_scope" "PracticePublicationScope",
  ADD COLUMN "bank_university_id" UUID REFERENCES "universities"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "bank_examples" JSONB,
  ADD COLUMN "reference_solutions" JSONB,
  ADD COLUMN "verification_state" "PracticeVerificationState",
  ADD COLUMN "verification" JSONB,
  ADD COLUMN "verification_requested_at" TIMESTAMPTZ(3),
  ADD COLUMN "verification_lease_until" TIMESTAMPTZ(3),
  ADD COLUMN "verification_lease" UUID,
  ADD CONSTRAINT "practice_bank_publication_scope_check" CHECK (
    publication_scope IS NULL OR publication_scope = 'DRAFT' OR
    (publication_scope = 'UNIVERSITY' AND bank_university_id IS NOT NULL) OR
    (publication_scope = 'PLATFORM' AND bank_university_id IS NULL)
  );

CREATE INDEX "practice_bank_scope_idx" ON "practice_problem_contracts" ("publication_scope", "bank_university_id");
CREATE INDEX "practice_bank_verification_idx" ON "practice_problem_contracts" ("verification_state", "verification_requested_at");

ALTER TABLE "practice_assignments" ADD COLUMN "problem_versions" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
