-- Keep import audit ownership required; user erasure uses the existing soft-delete flow.
ALTER TABLE "bulk_imports" DROP CONSTRAINT "bulk_imports_created_by_fkey";
ALTER TABLE "bulk_imports" ADD CONSTRAINT "bulk_imports_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- These ordinary indexes duplicate unique indexes with exactly the same key columns.
-- Preserve class-code and register-number indexes: their uniqueness is now composite.
DROP INDEX IF EXISTS "users_email_idx";
DROP INDEX IF EXISTS "problems_slug_idx";
DROP INDEX IF EXISTS "sessions_refresh_token_hash_idx";
DROP INDEX IF EXISTS "email_verification_tokens_token_idx";
DROP INDEX IF EXISTS "password_reset_tokens_token_idx";
