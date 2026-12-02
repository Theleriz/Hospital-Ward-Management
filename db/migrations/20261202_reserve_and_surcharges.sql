-- =============================================================================
-- Hospital Ward Management System (Team MedBase)
-- Additive migration: on-call nurse reserve, off-shift callouts & surcharges (T-52)
-- =============================================================================

BEGIN;

\ir ../08_reserve_surcharges.sql

INSERT INTO "SurchargeRule" ("RuleCode", "RuleName", "CalloutType", "HourlyBaseRate", "RateMultiplier", "FlatBonus", "IsActive", "Description")
VALUES
    ('RULE-EMERG', 'Emergency Off-Shift Callout', 'EMERGENCY_CALLOUT', 2500.00, 1.50, 3000.00, TRUE,
     'Urgent off-shift callout (+50% hourly premium plus 3,000 KZT callout bonus)'),
    ('RULE-NIGHT', 'Night Shift Reserve Callout', 'NIGHT_SHIFT', 2500.00, 1.75, 4000.00, TRUE,
     'Nighttime off-shift callout (+75% hourly premium plus 4,000 KZT night bonus)'),
    ('RULE-WKND', 'Weekend / Holiday Callout', 'WEEKEND_HOLIDAY', 2500.00, 2.00, 5000.00, TRUE,
     'Double-rate weekend/holiday off-shift duty plus 5,000 KZT bonus'),
    ('RULE-ICU', 'ICU Critical Care Callout', 'ICU_CRITICAL', 3000.00, 2.00, 6000.00, TRUE,
     'Intensive care emergency callout (3,000 KZT base, 2.0x multiplier, 6,000 KZT bonus)')
ON CONFLICT ("RuleCode") DO NOTHING;

COMMIT;