-- Study bot: daily usage, "looks wrong" reports, optional saved questions. Safe to run more than once.
CREATE TABLE IF NOT EXISTS "bot_usage" (
  "id" SERIAL NOT NULL,
  "studentId" INTEGER NOT NULL,
  "day" TEXT NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 0,
  "costMicros" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "bot_usage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "bot_usage_studentId_day_key" ON "bot_usage"("studentId", "day");

CREATE TABLE IF NOT EXISTS "bot_reports" (
  "id" SERIAL NOT NULL,
  "studentId" INTEGER,
  "className" TEXT NOT NULL,
  "subject" TEXT,
  "question" TEXT NOT NULL,
  "answer" TEXT NOT NULL,
  "note" TEXT,
  "status" TEXT NOT NULL DEFAULT 'open',
  "teacherAnswer" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "bot_reports_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "bot_chats" (
  "id" SERIAL NOT NULL,
  "studentId" INTEGER NOT NULL,
  "className" TEXT NOT NULL,
  "question" TEXT NOT NULL,
  "answer" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "bot_chats_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "bot_chats_createdAt_idx" ON "bot_chats"("createdAt");
