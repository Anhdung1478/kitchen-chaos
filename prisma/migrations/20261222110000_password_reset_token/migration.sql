-- The right code is exchanged for a token: a row holds either the hash of a code or of a token.
-- Rows that exist hold a code and stay valid.

-- AlterTable
ALTER TABLE "PasswordReset" ALTER COLUMN "codeHash" DROP NOT NULL,
ADD COLUMN     "tokenHash" CHAR(64);

-- CreateIndex
CREATE UNIQUE INDEX "PasswordReset_tokenHash_key" ON "PasswordReset"("tokenHash");

-- Check constraint (database-schema.md §3), added by hand: Prisma can't express it.
ALTER TABLE "PasswordReset"
  ADD CONSTRAINT password_reset_secret_chk CHECK (num_nonnulls("codeHash", "tokenHash") = 1);
