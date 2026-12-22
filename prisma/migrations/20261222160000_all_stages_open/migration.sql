-- One account can have every stage open, for testing (milestone-11.md). Off for every row that
-- exists, and code that does not know the column keeps working: the database fills it in.

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "allStagesOpen" BOOLEAN NOT NULL DEFAULT false;
