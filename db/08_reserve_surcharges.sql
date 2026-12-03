-- =============================================================================
-- Hospital Ward Management System (Team MedBase)
-- 08. On-call nurse reserve, off-shift callouts & surcharge system (T-52)
-- Requires: 01_schema.sql, 02_procedures.sql, 03_security.sql
-- =============================================================================

-- Cleanup existing objects if re-running setup.sql
DROP VIEW IF EXISTS "vw_NurseSurchargeSummary";
DROP VIEW IF EXISTS "vw_NurseReserveRoster";
DROP PROCEDURE IF EXISTS sp_CompleteCalloutAndAccrueSurcharge(INT, NUMERIC, VARCHAR, VARCHAR, NUMERIC);
DROP PROCEDURE IF EXISTS sp_CallOutOffShiftNurse(VARCHAR, INT, VARCHAR, TEXT, VARCHAR, BOOLEAN, INT);
DROP PROCEDURE IF EXISTS sp_RemoveFromNurseReserve(VARCHAR, VARCHAR);
DROP PROCEDURE IF EXISTS sp_AddToNurseReserve(VARCHAR, VARCHAR, VARCHAR, INT, VARCHAR, TEXT);
DROP FUNCTION IF EXISTS fn_GetAvailableReserveNurses(VARCHAR);
DROP TABLE IF EXISTS "SurchargeLog" CASCADE;
DROP FUNCTION IF EXISTS fn_SurchargeLogIsAppendOnly();
DROP TABLE IF EXISTS "OffShiftCallout" CASCADE;
DROP TABLE IF EXISTS "NurseReserve" CASCADE;
DROP TABLE IF EXISTS "SurchargeRule" CASCADE;

-- -----------------------------------------------------------------------------
-- Table: NurseReserve (on-call standby roster managed by the head nurse)
-- -----------------------------------------------------------------------------
CREATE TABLE "NurseReserve" (
    "ReserveID" SERIAL PRIMARY KEY,
    "NurseID" VARCHAR(20) NOT NULL REFERENCES "Nurse"("NurseID") ON DELETE RESTRICT,
    "Specialty" VARCHAR(50) NOT NULL DEFAULT 'General',
    "ShiftWindow" VARCHAR(30) NOT NULL DEFAULT '24/7',
    "PriorityOrder" INT NOT NULL DEFAULT 10 CHECK ("PriorityOrder" > 0),
    "IsActive" BOOLEAN NOT NULL DEFAULT TRUE,
    "AddedByNurseID" VARCHAR(20) NOT NULL REFERENCES "Nurse"("NurseID") ON DELETE RESTRICT,
    "Notes" TEXT,
    "CreatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "UpdatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- A nurse can have at most one active reserve roster entry at a time
CREATE UNIQUE INDEX "UX_NurseReserve_OneActivePerNurse"
    ON "NurseReserve" ("NurseID")
    WHERE "IsActive";

CREATE INDEX "IX_NurseReserve_Active_Priority"
    ON "NurseReserve" ("IsActive", "PriorityOrder", "NurseID");

-- -----------------------------------------------------------------------------
-- Table: SurchargeRule (configurable rates and multipliers for off-shift work)
-- -----------------------------------------------------------------------------
CREATE TABLE "SurchargeRule" (
    "RuleCode" VARCHAR(30) PRIMARY KEY,
    "RuleName" VARCHAR(100) NOT NULL,
    "CalloutType" VARCHAR(30) NOT NULL CHECK ("CalloutType" IN (
        'EMERGENCY_CALLOUT',
        'NIGHT_SHIFT',
        'WEEKEND_HOLIDAY',
        'ICU_CRITICAL'
    )),
    "HourlyBaseRate" NUMERIC(10, 2) NOT NULL DEFAULT 2500.00 CHECK ("HourlyBaseRate" > 0),
    "RateMultiplier" NUMERIC(4, 2) NOT NULL CHECK ("RateMultiplier" >= 1.00),
    "FlatBonus" NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK ("FlatBonus" >= 0),
    "IsActive" BOOLEAN NOT NULL DEFAULT TRUE,
    "Description" TEXT
);

-- -----------------------------------------------------------------------------
-- Table: OffShiftCallout (record of calling an OffShift nurse into duty)
-- -----------------------------------------------------------------------------
CREATE TABLE "OffShiftCallout" (
    "CalloutID" SERIAL PRIMARY KEY,
    "NurseID" VARCHAR(20) NOT NULL REFERENCES "Nurse"("NurseID") ON DELETE RESTRICT,
    "WardID" INT NOT NULL REFERENCES "Ward"("WardID") ON DELETE RESTRICT,
    "ReserveID" INT REFERENCES "NurseReserve"("ReserveID") ON DELETE RESTRICT,
    "CalloutType" VARCHAR(30) NOT NULL CHECK ("CalloutType" IN (
        'EMERGENCY_CALLOUT',
        'NIGHT_SHIFT',
        'WEEKEND_HOLIDAY',
        'ICU_CRITICAL'
    )),
    "Reason" TEXT NOT NULL CHECK (length(btrim("Reason")) BETWEEN 1 AND 1000),
    "Status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK ("Status" IN ('ACTIVE', 'COMPLETED', 'CANCELLED')),
    "CalledByNurseID" VARCHAR(20) NOT NULL REFERENCES "Nurse"("NurseID") ON DELETE RESTRICT,
    "CalledAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "CompletedAt" TIMESTAMPTZ,
    "WorkedHours" NUMERIC(5, 2) CHECK ("WorkedHours" IS NULL OR "WorkedHours" > 0),
    CONSTRAINT "CK_OffShiftCallout_Completion"
        CHECK ((("Status" = 'COMPLETED') = ("CompletedAt" IS NOT NULL AND "WorkedHours" IS NOT NULL))
               AND ("CompletedAt" IS NULL OR "CompletedAt" >= "CalledAt"))
);

-- A nurse cannot have two simultaneous active off-shift callouts
CREATE UNIQUE INDEX "UX_OffShiftCallout_OneActivePerNurse"
    ON "OffShiftCallout" ("NurseID")
    WHERE "Status" = 'ACTIVE';

CREATE INDEX "IX_OffShiftCallout_Ward_Status"
    ON "OffShiftCallout" ("WardID", "Status");

-- -----------------------------------------------------------------------------
-- Table: SurchargeLog (append-only payroll surcharge audit journal)
-- -----------------------------------------------------------------------------
CREATE TABLE "SurchargeLog" (
    "SurchargeID" BIGSERIAL PRIMARY KEY,
    "CalloutID" INT NOT NULL REFERENCES "OffShiftCallout"("CalloutID") ON DELETE RESTRICT,
    "NurseID" VARCHAR(20) NOT NULL REFERENCES "Nurse"("NurseID") ON DELETE RESTRICT,
    "RuleCode" VARCHAR(30) NOT NULL REFERENCES "SurchargeRule"("RuleCode") ON DELETE RESTRICT,
    "BaseAmount" NUMERIC(10, 2) NOT NULL CHECK ("BaseAmount" >= 0),
    "BonusAmount" NUMERIC(10, 2) NOT NULL CHECK ("BonusAmount" >= 0),
    "TotalSurcharge" NUMERIC(10, 2) NOT NULL CHECK ("TotalSurcharge" = "BaseAmount" + "BonusAmount"),
    "CalculationNote" TEXT NOT NULL,
    "ApprovedByNurseID" VARCHAR(20) NOT NULL REFERENCES "Nurse"("NurseID") ON DELETE RESTRICT,
    "CreatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Each callout can be accrued at most once
CREATE UNIQUE INDEX "UX_SurchargeLog_OnePerCallout"
    ON "SurchargeLog" ("CalloutID");

CREATE INDEX "IX_SurchargeLog_Nurse_Time"
    ON "SurchargeLog" ("NurseID", "CreatedAt" DESC);

CREATE FUNCTION fn_SurchargeLogIsAppendOnly()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'SurchargeLog is append-only: % is not allowed.', TG_OP;
END;
$$;

CREATE TRIGGER "TR_SurchargeLog_AppendOnly"
    BEFORE UPDATE OR DELETE ON "SurchargeLog"
    FOR EACH ROW EXECUTE FUNCTION fn_SurchargeLogIsAppendOnly();

-- -----------------------------------------------------------------------------
-- Views (safe reporting without PIN hashes or patient data)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW "vw_NurseReserveRoster" AS
SELECT
    r."ReserveID",
    r."NurseID",
    n."FullName" AS "NurseName",
    n."Role",
    n."Status" AS "NurseStatus",
    r."Specialty",
    r."ShiftWindow",
    r."PriorityOrder",
    r."IsActive",
    r."AddedByNurseID",
    r."Notes",
    r."CreatedAt",
    r."UpdatedAt"
FROM "NurseReserve" r
JOIN "Nurse" n ON n."NurseID" = r."NurseID"
WHERE r."IsActive";

CREATE OR REPLACE VIEW "vw_NurseSurchargeSummary" AS
SELECT
    sl."SurchargeID",
    sl."CalloutID",
    sl."NurseID",
    n."FullName" AS "NurseName",
    c."WardID",
    w."WardName",
    c."CalloutType",
    c."WorkedHours",
    sl."RuleCode",
    sr."RuleName",
    sr."RateMultiplier",
    sl."BaseAmount",
    sl."BonusAmount",
    sl."TotalSurcharge",
    sl."CalculationNote",
    sl."ApprovedByNurseID",
    sl."CreatedAt"
FROM "SurchargeLog" sl
JOIN "OffShiftCallout" c ON c."CalloutID" = sl."CalloutID"
JOIN "Nurse" n ON n."NurseID" = sl."NurseID"
JOIN "Ward" w ON w."WardID" = c."WardID"
JOIN "SurchargeRule" sr ON sr."RuleCode" = sl."RuleCode";

-- -----------------------------------------------------------------------------
-- Function: fn_GetAvailableReserveNurses
-- Ranks active reserve nurses: OffShift (ready for callout) first, matching
-- specialty first, then by PriorityOrder and NurseID.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_GetAvailableReserveNurses(
    p_Specialty VARCHAR DEFAULT NULL
)
RETURNS TABLE (
    "ReserveID" INT,
    "NurseID" VARCHAR,
    "FullName" VARCHAR,
    "Role" VARCHAR,
    "Status" VARCHAR,
    "Specialty" VARCHAR,
    "ShiftWindow" VARCHAR,
    "PriorityOrder" INT,
    "Rank" INT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT
        r."ReserveID",
        n."NurseID",
        n."FullName",
        n."Role",
        n."Status",
        r."Specialty",
        r."ShiftWindow",
        r."PriorityOrder",
        ROW_NUMBER() OVER (
            ORDER BY
                CASE WHEN n."Status" = 'OffShift' THEN 1 ELSE 2 END ASC,
                CASE WHEN p_Specialty IS NOT NULL AND r."Specialty" = p_Specialty THEN 1 ELSE 2 END ASC,
                r."PriorityOrder" ASC,
                n."NurseID" ASC
        )::INT AS "Rank"
    FROM "NurseReserve" r
    JOIN "Nurse" n ON n."NurseID" = r."NurseID"
    WHERE r."IsActive"
    ORDER BY "Rank";
$$;

-- -----------------------------------------------------------------------------
-- Procedure: sp_AddToNurseReserve
-- Adds a nurse to the active on-call reserve roster (or updates her active entry).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE sp_AddToNurseReserve(
    p_NurseID VARCHAR,
    p_Specialty VARCHAR,
    p_ShiftWindow VARCHAR,
    p_PriorityOrder INT,
    p_ActorNurseID VARCHAR,
    p_Notes TEXT DEFAULT NULL
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ActorRole VARCHAR(20);
BEGIN
    IF p_ActorNurseID IS NULL THEN
        RAISE EXCEPTION 'ActorNurseID is required to manage the nurse reserve.';
    END IF;

    SELECT "Role" INTO v_ActorRole FROM "Nurse" WHERE "NurseID" = p_ActorNurseID;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Nurse % does not exist.', p_ActorNurseID;
    END IF;
    IF v_ActorRole <> 'HeadNurse' THEN
        RAISE EXCEPTION 'Only a HeadNurse can manage the nurse reserve (got %).', v_ActorRole;
    END IF;

    PERFORM 1 FROM "Nurse" WHERE "NurseID" = p_NurseID;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Nurse % does not exist.', p_NurseID;
    END IF;

    UPDATE "NurseReserve"
    SET "Specialty" = COALESCE(NULLIF(btrim(p_Specialty), ''), 'General'),
        "ShiftWindow" = COALESCE(NULLIF(btrim(p_ShiftWindow), ''), '24/7'),
        "PriorityOrder" = COALESCE(p_PriorityOrder, 10),
        "AddedByNurseID" = p_ActorNurseID,
        "Notes" = p_Notes,
        "UpdatedAt" = CURRENT_TIMESTAMP
    WHERE "NurseID" = p_NurseID AND "IsActive";

    IF NOT FOUND THEN
        INSERT INTO "NurseReserve" (
            "NurseID", "Specialty", "ShiftWindow", "PriorityOrder", "AddedByNurseID", "Notes"
        )
        VALUES (
            p_NurseID,
            COALESCE(NULLIF(btrim(p_Specialty), ''), 'General'),
            COALESCE(NULLIF(btrim(p_ShiftWindow), ''), '24/7'),
            COALESCE(p_PriorityOrder, 10),
            p_ActorNurseID,
            p_Notes
        );
    END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- Procedure: sp_RemoveFromNurseReserve
-- Deactivates a nurse's active entry on the reserve roster.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE sp_RemoveFromNurseReserve(
    p_NurseID VARCHAR,
    p_ActorNurseID VARCHAR
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ActorRole VARCHAR(20);
BEGIN
    IF p_ActorNurseID IS NULL THEN
        RAISE EXCEPTION 'ActorNurseID is required to manage the nurse reserve.';
    END IF;

    SELECT "Role" INTO v_ActorRole FROM "Nurse" WHERE "NurseID" = p_ActorNurseID;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Nurse % does not exist.', p_ActorNurseID;
    END IF;
    IF v_ActorRole <> 'HeadNurse' THEN
        RAISE EXCEPTION 'Only a HeadNurse can manage the nurse reserve (got %).', v_ActorRole;
    END IF;

    UPDATE "NurseReserve"
    SET "IsActive" = FALSE,
        "UpdatedAt" = CURRENT_TIMESTAMP
    WHERE "NurseID" = p_NurseID AND "IsActive";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Nurse % is not currently in the active reserve.', p_NurseID;
    END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- Procedure: sp_CallOutOffShiftNurse
-- Calls an OffShift nurse into duty for p_WardID, transitions her status to
-- Available, optionally assigns her as an additional nurse to the ward (logging
-- into NurseAssignmentLog), and creates an ACTIVE OffShiftCallout record.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE sp_CallOutOffShiftNurse(
    p_NurseID VARCHAR,
    p_WardID INT,
    p_CalloutType VARCHAR,
    p_Reason TEXT,
    p_CalledByNurseID VARCHAR,
    p_AssignToWard BOOLEAN DEFAULT TRUE,
    INOUT p_CalloutID INT DEFAULT NULL
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ActorRole VARCHAR(20);
    v_NurseStatus VARCHAR(20);
    v_ReserveID INT;
BEGIN
    IF p_CalledByNurseID IS NULL THEN
        RAISE EXCEPTION 'CalledByNurseID is required to call out an off-shift nurse.';
    END IF;

    SELECT "Role" INTO v_ActorRole FROM "Nurse" WHERE "NurseID" = p_CalledByNurseID;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Nurse % does not exist.', p_CalledByNurseID;
    END IF;
    IF v_ActorRole <> 'HeadNurse' THEN
        RAISE EXCEPTION 'Only a HeadNurse can call out off-shift nurses (got %).', v_ActorRole;
    END IF;

    PERFORM 1 FROM "Ward" WHERE "WardID" = p_WardID FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Ward ID % does not exist.', p_WardID;
    END IF;

    SELECT "Status" INTO v_NurseStatus
    FROM "Nurse"
    WHERE "NurseID" = p_NurseID
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Nurse % does not exist.', p_NurseID;
    END IF;

    IF v_NurseStatus <> 'OffShift' THEN
        RAISE EXCEPTION 'Nurse % is already on shift (status %) and does not need an off-shift callout.',
            p_NurseID, v_NurseStatus;
    END IF;

    SELECT "ReserveID" INTO v_ReserveID
    FROM "NurseReserve"
    WHERE "NurseID" = p_NurseID AND "IsActive";

    INSERT INTO "OffShiftCallout" (
        "NurseID", "WardID", "ReserveID", "CalloutType", "Reason", "Status", "CalledByNurseID"
    )
    VALUES (
        p_NurseID, p_WardID, v_ReserveID, p_CalloutType, p_Reason, 'ACTIVE', p_CalledByNurseID
    )
    RETURNING "CalloutID" INTO p_CalloutID;

    -- Transition nurse onto active duty
    UPDATE "Nurse"
    SET "Status" = 'Available'
    WHERE "NurseID" = p_NurseID;

    -- Optionally assign as additional nurse in the target ward (audited in NurseAssignmentLog)
    IF p_AssignToWard THEN
        CALL sp_AssignWardNurse(
            p_WardID,
            p_NurseID,
            FALSE,
            p_CalledByNurseID,
            format('Off-shift callout #%s (%s): %s', p_CalloutID, p_CalloutType, p_Reason)
        );
    END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- Procedure: sp_CompleteCalloutAndAccrueSurcharge
-- Closes an ACTIVE OffShiftCallout with worked hours, calculates the surcharge
-- from SurchargeRule, and writes an immutable record to SurchargeLog.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE sp_CompleteCalloutAndAccrueSurcharge(
    p_CalloutID INT,
    p_WorkedHours NUMERIC,
    p_RuleCode VARCHAR,
    p_ApprovedByNurseID VARCHAR,
    INOUT p_TotalSurcharge NUMERIC DEFAULT NULL
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ActorRole VARCHAR(20);
    v_Callout "OffShiftCallout"%ROWTYPE;
    v_Rule "SurchargeRule"%ROWTYPE;
    v_BaseAmount NUMERIC(10, 2);
    v_BonusAmount NUMERIC(10, 2);
BEGIN
    IF p_ApprovedByNurseID IS NULL THEN
        RAISE EXCEPTION 'ApprovedByNurseID is required to accrue surcharges.';
    END IF;

    SELECT "Role" INTO v_ActorRole FROM "Nurse" WHERE "NurseID" = p_ApprovedByNurseID;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Nurse % does not exist.', p_ApprovedByNurseID;
    END IF;
    IF v_ActorRole <> 'HeadNurse' THEN
        RAISE EXCEPTION 'Only a HeadNurse can approve callout surcharges (got %).', v_ActorRole;
    END IF;

    IF p_WorkedHours IS NULL OR p_WorkedHours <= 0 THEN
        RAISE EXCEPTION 'WorkedHours must be greater than 0.';
    END IF;

    SELECT * INTO v_Callout
    FROM "OffShiftCallout"
    WHERE "CalloutID" = p_CalloutID
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Callout ID % does not exist.', p_CalloutID;
    END IF;

    IF v_Callout."Status" <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Callout ID % is not ACTIVE (status %).', p_CalloutID, v_Callout."Status";
    END IF;

    SELECT * INTO v_Rule
    FROM "SurchargeRule"
    WHERE "RuleCode" = p_RuleCode;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Surcharge rule % does not exist.', p_RuleCode;
    END IF;

    IF NOT v_Rule."IsActive" THEN
        RAISE EXCEPTION 'Surcharge rule % is inactive.', p_RuleCode;
    END IF;

    v_BaseAmount := ROUND(v_Rule."HourlyBaseRate" * p_WorkedHours * (v_Rule."RateMultiplier" - 1.00), 2);
    v_BonusAmount := v_Rule."FlatBonus";
    p_TotalSurcharge := v_BaseAmount + v_BonusAmount;

    UPDATE "OffShiftCallout"
    SET "Status" = 'COMPLETED',
        "CompletedAt" = CURRENT_TIMESTAMP,
        "WorkedHours" = p_WorkedHours
    WHERE "CalloutID" = p_CalloutID;

    INSERT INTO "SurchargeLog" (
        "CalloutID", "NurseID", "RuleCode", "BaseAmount", "BonusAmount",
        "TotalSurcharge", "CalculationNote", "ApprovedByNurseID"
    )
    VALUES (
        p_CalloutID,
        v_Callout."NurseID",
        v_Rule."RuleCode",
        v_BaseAmount,
        v_BonusAmount,
        p_TotalSurcharge,
        format(
            '%s h * %s KZT * (x%s - 1) + %s KZT flat bonus (%s)',
            p_WorkedHours, v_Rule."HourlyBaseRate", v_Rule."RateMultiplier", v_Rule."FlatBonus", v_Rule."RuleCode"
        ),
        p_ApprovedByNurseID
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- Permissions (RBAC: principle of least privilege)
-- -----------------------------------------------------------------------------
REVOKE ALL ON TABLE "NurseReserve", "SurchargeRule", "OffShiftCallout", "SurchargeLog" FROM PUBLIC;
REVOKE ALL ON TABLE "vw_NurseReserveRoster", "vw_NurseSurchargeSummary" FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_GetAvailableReserveNurses(VARCHAR) FROM PUBLIC;
REVOKE EXECUTE ON PROCEDURE sp_AddToNurseReserve(VARCHAR, VARCHAR, VARCHAR, INT, VARCHAR, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON PROCEDURE sp_RemoveFromNurseReserve(VARCHAR, VARCHAR) FROM PUBLIC;
REVOKE EXECUTE ON PROCEDURE sp_CallOutOffShiftNurse(VARCHAR, INT, VARCHAR, TEXT, VARCHAR, BOOLEAN, INT) FROM PUBLIC;
REVOKE EXECUTE ON PROCEDURE sp_CompleteCalloutAndAccrueSurcharge(INT, NUMERIC, VARCHAR, VARCHAR, NUMERIC) FROM PUBLIC;

-- Head nurse manages reserve, callouts and surcharge accruals
GRANT SELECT ON "NurseReserve", "SurchargeRule", "OffShiftCallout", "SurchargeLog",
                "vw_NurseReserveRoster", "vw_NurseSurchargeSummary"
    TO medbase_head_nurse;
GRANT EXECUTE ON FUNCTION fn_GetAvailableReserveNurses(VARCHAR)
    TO medbase_head_nurse, medbase_alert_service;
GRANT EXECUTE ON PROCEDURE sp_AddToNurseReserve(VARCHAR, VARCHAR, VARCHAR, INT, VARCHAR, TEXT)
    TO medbase_head_nurse;
GRANT EXECUTE ON PROCEDURE sp_RemoveFromNurseReserve(VARCHAR, VARCHAR)
    TO medbase_head_nurse;
GRANT EXECUTE ON PROCEDURE sp_CallOutOffShiftNurse(VARCHAR, INT, VARCHAR, TEXT, VARCHAR, BOOLEAN, INT)
    TO medbase_head_nurse;
GRANT EXECUTE ON PROCEDURE sp_CompleteCalloutAndAccrueSurcharge(INT, NUMERIC, VARCHAR, VARCHAR, NUMERIC)
    TO medbase_head_nurse;

-- Ward nurses can view the active reserve roster and surcharge rules (read-only)
GRANT SELECT ON "SurchargeRule", "vw_NurseReserveRoster" TO medbase_nurse;