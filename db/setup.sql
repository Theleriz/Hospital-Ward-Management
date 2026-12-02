-- =============================================================================
-- Hospital Ward Management System (Team MedBase)
-- Full database setup: schema -> procedures -> security -> seed data
-- Run:  psql -f setup.sql   (re-runnable: drops and recreates everything)
-- =============================================================================

\set ON_ERROR_STOP on

\echo '>> 01_schema.sql'
\ir 01_schema.sql
\echo '>> 02_procedures.sql'
\ir 02_procedures.sql
\echo '>> 03_security.sql'
\ir 03_security.sql

\echo '>> 06_login_security.sql'
\ir 06_login_security.sql
\echo '>> 20261124_staff_review_requests.sql'
\ir migrations/20261124_staff_review_requests.sql
\echo '>> 20261125_pews_pediatric_ward_types.sql'
\ir migrations/20261125_pews_pediatric_ward_types.sql
\echo '>> 07_badges.sql'
\ir 07_badges.sql
\echo '>> 08_reserve_surcharges.sql'
\ir 08_reserve_surcharges.sql
\echo '>> 04_seed.sql'
\ir 04_seed.sql
\echo '>> 20261125_add_paediatrics_ward.sql'
\ir migrations/20261125_add_paediatrics_ward.sql

\echo '>> Database ready'
