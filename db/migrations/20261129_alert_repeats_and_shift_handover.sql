-- Repeated alerts and shift handover (decisions.md, records 17 and 18).
-- Run as DB owner on an existing database, then start the new backend.
-- Re-runnable: columns and constraints are added only when missing; procedures
-- and rights are recreated from 02_procedures.sql and 03_security.sql.
\set ON_ERROR_STOP on
BEGIN;

-- 1. Repeat counter of an open alert
ALTER TABLE "WardAlert" ADD COLUMN IF NOT EXISTS "RepeatCount" INT NOT NULL DEFAULT 1;
ALTER TABLE "WardAlert" ADD COLUMN IF NOT EXISTS "LastRepeatAt" TIMESTAMPTZ;

ALTER TABLE "WardAlert" DROP CONSTRAINT IF EXISTS "CK_WardAlert_RepeatCount";
ALTER TABLE "WardAlert" ADD CONSTRAINT "CK_WardAlert_RepeatCount" CHECK ("RepeatCount" >= 1);

ALTER TABLE "WardAlert" DROP CONSTRAINT IF EXISTS "CK_WardAlert_Repeat";
ALTER TABLE "WardAlert" ADD CONSTRAINT "CK_WardAlert_Repeat"
    CHECK (("RepeatCount" = 1) = ("LastRepeatAt" IS NULL));

ALTER TABLE "WardAlert" DROP CONSTRAINT IF EXISTS "CK_WardAlert_Timeline";
ALTER TABLE "WardAlert" ADD CONSTRAINT "CK_WardAlert_Timeline"
    CHECK (("EscalatedAt" IS NULL OR "EscalatedAt" >= "CreatedAt")
           AND ("AcknowledgedAt" IS NULL OR "AcknowledgedAt" >= "CreatedAt")
           AND ("LastRepeatAt" IS NULL OR "LastRepeatAt" >= "CreatedAt"));

-- 2. sp_RaiseAlert counts repeats; sp_HandOverShift is new
\ir ../02_procedures.sql

-- 3. Only the head nurse may run the handover
\ir ../03_security.sql

COMMIT;
