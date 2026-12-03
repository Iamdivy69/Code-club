ALTER TYPE "PracticeComparison" ADD VALUE 'UNORDERED_NESTED';
ALTER TYPE "PracticeVerdict" ADD VALUE 'MEMORY_LIMIT_EXCEEDED';
ALTER TABLE "practice_problem_contracts" ADD COLUMN "checker" TEXT;
