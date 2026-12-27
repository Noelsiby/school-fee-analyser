-- Subjects the admin took out of one exam on purpose (so they are not added back automatically).
ALTER TABLE "exams" ADD COLUMN IF NOT EXISTS "skippedSubjectIds" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
