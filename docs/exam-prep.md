# Final exam prep — Team MedBase (Hospital Ward Management)

Checked against the final-exam requirements on 2026-12-09, using `main` (87a87a0) and the end-term group report.

## 1. Readiness by requirement

| Item | Points | Status | Where it is / what is missing |
|---|---|---|---|
| Project topic | 1 | Ready | Hospital Ward Management |
| Aim | 2 | Ready | Group report §2: one ward, bed occupancy in one place, alert to a nurse in ≤2 s, escalation after 30 s. Measurable. |
| Objectives | 2 | Ready | Group report §2: 5 objectives, each with a check (UC-1–4, ≤2 s measured 0.1–1.33 s, 30 s escalation, report, badge+PIN+lockout). |
| Competitive analysis | 3 | Ready | Epic, Vocera Engage, Damumed. **Add a criteria table** (see §2 below): graders want "clear criteria", the report has free-text columns. |
| SWOT | 2 | **Partly** | 4 quadrants exist. **Missing the final decision line** (draft in §2). Remove "Russian only" from Weaknesses: the EN/RU switch is built (branch `feature/i18n`). |
| Use-case diagram | 2.5 | Ready | `docs/diagrams/use-case.png` on main: 6 actors, UC-1–UC-13. |
| ER diagram | 2.5 | Ready | `docs/diagrams/er-diagram.png`: 11 entities with PK/FK. |
| Core features (>5) | 6 | Ready | 11 working functions (list in group report §5). |
| Multilanguage | 3 | Ready (branch `feature/i18n`, not merged yet) | RU/EN switch on the login screen, in the sidebar, in Ctrl+K and on the corridor board. Every screen, date format, plural form and backend error message changes language; the choice is remembered. Kazakh is not done (see Q11). |
| Search (2–3 data types) | 3 | Ready | Patients (name/phone, Admissions), staff badges (name/badge/role, Badges), screens and actions (Ctrl+K), plus period filter in the report. |
| Admin panel CRUD + roles | 3 | Ready | Head nurse → Assignments: Create (add nurse), Read (board + log), Update (set primary, handover), Delete (remove nurse). Badges: read, reissue. Only `HeadNurse` gets these endpoints (403 otherwise). Say "CRUD" explicitly in the demo. |
| Backup video 2–3 min | — | To do | Record after `feature/i18n` is merged; show the language switch. |
| 10-minute slot | — | To do | Suggested split below. |

## 2. Slide text to add

**Competitors — criteria table**

| Criterion | Epic (inpatient EHR) | Vocera Engage | Damumed | MedBase |
|---|---|---|---|---|
| Bed / admission management | Yes | No | Yes | Yes |
| Real-time monitor & call alerts | Partly | Yes | No | Yes (≤2 s measured) |
| Automatic escalation | Yes | Yes | No | Yes (30 s) |
| Response-time report | Yes | Yes | No | Yes |
| Special hardware needed | No | Yes (badges) | No | No (browser) |
| Cost / setup time | Very high, months | High | National system | Free, one command |
| Kazakh/Russian UI | No | No | Yes | RU + EN (KZ: add one dictionary file) |

**SWOT — final decision (draft):**
> Decision: continue as a focused single-ward system. Use the strengths (beds + alerts in one place, measured ≤2 s delivery, two-layer security) to answer the main threats (reliability and data rules), fix the weaknesses that block a pilot first (language switch, push instead of polling), and only then take the opportunity of real device integration (HL7/FHIR) and more wards.

**Suggested 10-minute split**

| Time | What | Who |
|---|---|---|
| 0:00–3:30 | Slides: topic, aim, objectives, competitors, SWOT, use-case, ER | 2 speakers |
| 3:30–9:00 | Live demo (video ready in a second tab) | 1 driver + 1 narrator |
| 9:00–10:00 | Buffer / questions start | — |

**Demo order** (one pass covers every graded item):
1. Login by badge + PIN (`BADGE-2001` / `2001`), show a wrong PIN error.
2. **Switch language** EN ↔ RU — show the whole screen changes.
3. Admissions: admit a patient, search by name and by phone, transfer, discharge.
4. Ward board: occupancy updates.
5. Log out → nurse `BADGE-1001` / `1111`. Simulator: raise a HIGH alert → nurse post gets it in about a second → acknowledge.
6. Raise another HIGH and wait 30 s → escalation.
7. Log out → head nurse `BADGE-1010` / `1010` (**admin**). Assignments: add nurse (C), list + log (R), set primary (U), remove (D). Badges: search, reissue.
8. As the nurse, try to open the head-nurse API → 403 (role-based access).
9. Report with charts; Ctrl+K search of screens.

## 3. Answers to the sample questions

Short versions to say out loud; file references are for preparation.

### Block 1 — Idea and analysis

**1. Problem and users.** In a hospital ward, beds and patient calls are tracked on paper and by phone. Nobody sees free beds at once, a monitor alarm can be missed when the nurse is busy, and nobody measures response time. Users: admissions desk, nurses, head nurse, doctors, other ward staff.

**2. Different from competitors.** Epic is a full hospital EHR: expensive, months to deploy. Vocera does alerts but needs special badges and has no beds/admissions. Damumed is records and forms, no real-time alerts. We do exactly the two daily ward tasks — beds and alerts — in one free browser system that starts with `docker compose up`, with measured delivery (0.1–1.33 s) and automatic escalation.

**3. Biggest risk (SWOT).** A missed alert — it is dangerous for the patient. We handle it with automatic escalation after 30 s and again every 30 s until someone acknowledges; the escalation worker checks every ~2 s; delivery time is measured in a real browser; 1,066 automated tests and 4 required CI checks on every PR.

**4. Why these features.** Each one comes from a step of the real ward process: admit → place in a bed → monitor alarms → respond → escalate if nobody responds → head nurse checks response times → shift handover. The simulator replaces real devices, which we cannot connect in a university project.

### Block 2 — Diagrams and database

**5. Relationships.**
- 1:N — `Ward` → `Admission`, `Patient` → `Admission` (a patient can have many admissions over time, but only one active: unique index `UX_Admission_OneActivePerPatient`).
- 1:N — `WardAlert` → `AlertEvent` (every alert has its event log).
- M:N — `Nurse` ↔ `Ward` through `NurseAssignment` (composite PK `NurseID, WardID`; one primary nurse per ward via `UX_NurseAssignment_OnePrimaryPerWard`).
- M:N — doctor (`StaffAccount`) ↔ `Patient` through `DoctorPatientAssignment`.
- 0..1:N — `Nurse` → `WardAlert` (assigned / escalated to / acknowledged by; nullable FKs).

**6. PK vs FK.** PK uniquely identifies a row and cannot be NULL or repeat: `Admission.AdmissionID`. FK points to a PK in another table and the database refuses a value that does not exist there: `Admission.WardID → Ward.WardID`, so an admission to a non-existent ward is impossible.

**7. Normalization.** Patient data is stored once in `Patient`; admissions keep only `PatientID`. Ward name and capacity live only in `Ward`; free beds are not stored but calculated in the view `vw_WardCapacity`. Phone is `UNIQUE`, so a returning patient is found by phone instead of being created again. Badge numbers are unique across nurses and staff (trigger `fn_BadgeIsUnique`). Alert history is a separate table `AlertEvent` instead of repeated columns.

**8. Use case step by step — UC-1 Admit a patient.**
1. Admissions desk opens Admissions, enters name, birth date, phone, ward.
2. Frontend sends `POST /api/admissions`.
3. Backend checks the role (Admissions only), validates the date, checks the ward has a free bed, checks the phone is not already in a ward (409 → use transfer).
4. Backend calls `sp_RegisterAndAdmitPatient` as DB role `medbase_admissions`; the procedure locks the patient and ward rows (`FOR UPDATE`), so two desks cannot take the last bed at once.
5. Returns the new admission; the ward board shows one bed fewer.

### Block 3 — Features and architecture

**9. Role-based access.** Two layers.
- Backend: every endpoint has a dependency like `require_roles(Role.HEAD_NURSE)` (`backend/app/auth.py`); a nurse calling `/api/assignments` gets 403; without a session cookie — 401. The frontend also hides menu items, but that is only convenience; the backend is the real check.
- PostgreSQL: each request runs `SET LOCAL ROLE medbase_head_nurse` (or nurse, admissions…), and the database grants only what that role needs (`db/03_security.sql`). Even if the backend had a bug, the DB refuses.
- Tested by a permission matrix of every role × endpoint (`docs/testing/api-permissions-report.md`).

**10. Search under the hood.**
- Patients: `GET /api/admissions/active` returns active admissions (SQL join of Patient, Admission, Ward); the screen filters by name or phone case-insensitively as you type.
- Returning patient: on admission the backend runs `SELECT … FROM "Patient" WHERE "Phone" = %s` (parameterized, no SQL injection; phone has a unique index).
- Staff: badges list filtered by name + badge number + role.
- Screens and actions: Ctrl+K command palette filters by label.
- Report: period filter is sent to the API (`?hours=`) and applied in SQL (`CreatedAt >= now() - hours`).
- Why client-side for lists: one ward is small (tens of rows), so filtering is instant and needs no extra requests.

**11. Multilanguage.** Russian and English, switched with one click (login screen, sidebar, Ctrl+K command, corridor board; `?lang=en` for a wall screen). The choice is kept in `localStorage`, so it survives reloads.
- Frontend: our own small layer, no library (`frontend/src/i18n.ts`). The Russian text is the key and `locales/en.ts` holds the English text for it. TypeScript checks every key: a text missing from the dictionary does not compile. The switch re-renders the app without a reload, so the form you are filling stays.
- Not only words: plural forms (Russian has 3: 1 пациент / 3 пациента / 5 пациентов, English 2), dates and times via `Intl` in the chosen locale, ward names from the data (e.g. "Детская палата" → "Paediatric Ward").
- Backend: every request carries `X-MedBase-Lang`; a small middleware puts it into a context variable and `tr(ru, en)` picks the error text, e.g. a wrong PIN gives "Wrong badge or PIN". Without the header it stays Russian, so old clients and tests do not change.
- Tested: every dictionary entry is checked for English text and the same `{placeholders}`; the corridor board is rendered in English and must contain no Cyrillic; backend tests check the header, the default and that the language does not leak between requests.
- Kazakh: add `locales/kk.ts` with the same keys and `kk` to the language list — TypeScript then shows every missing text. We chose EN first because the course is in English; KZ is the next step.

**12. Passwords and private data.**
- PINs are stored as bcrypt hashes (`PinHash`, pgcrypto `crypt()`), compared inside the database (`crypt(pin, PinHash)`), so the hash never leaves PostgreSQL; a CHECK constraint (`CK_Nurse_PinIsBcrypt`) rejects any value that is not a bcrypt hash, so a plain PIN cannot be stored even by mistake.
- 5 wrong PINs → badge locked for 5 minutes; the counter is in PostgreSQL (`LoginThrottle`), so restarting the backend does not reset it.
- Session: signed cookie, `httponly`, `SameSite=Lax`, `Secure` on HTTPS, 12 h (one shift).
- All SQL is parameterized; DB roles limit what each user can read; the corridor board shows no patient data; HTTP security headers in nginx; secrets come from `.env`, not code.

### Block 4 — Integration and process

**13. Data flow — login.**
1. Browser (React) sends `POST /api/auth/login` with badge + PIN.
2. nginx proxies `/api` to FastAPI.
3. FastAPI calls `fn_LoginStaff` in PostgreSQL: it checks the lockout, compares the bcrypt hash, updates the failure counter in one transaction.
4. On success the backend puts the user and role into the signed session cookie and returns the user.
5. Every next request carries the cookie; the backend reads the role and opens a DB connection with `SET LOCAL ROLE` for that role.

**14. Hardest bug.** Duplicate alerts: one device signal created 2–3 identical cards on the nurse post (D-2). We made a repeat within 2 minutes count on the open alert (`RepeatCount`, "×N"). Then two simultaneous repeats broke the time-order check `CK_WardAlert_Timeline` (D-3): `CURRENT_TIMESTAMP` in PostgreSQL is the start of the transaction, not the moment of writing. Fixed with `GREATEST(clock_timestamp(), "CreatedAt")` and a lock on the alert key; covered by a test that sends two devices at the same moment. *(Alternative: D-4 — the primary nurse could not be replaced because "exactly one primary" fired in the middle of the swap; fixed with a two-step swap and a deferred check.)*

## 4. Other likely questions

- **Why PostgreSQL roles and not only backend checks?** Defense in depth: a backend bug cannot expose more than the role's grants.
- **Why polling, not WebSockets?** Simpler and reliable; measured 0.1–1.33 s is under the 2 s target. Push is in the weaknesses / future plan.
- **How is "last free bed" protected from two desks at once?** Row locks `FOR UPDATE` in `sp_AdmitPatient`.
- **What is a stored procedure / view / trigger here?** Procedure: `sp_AdmitPatient`; view: `vw_WardCapacity`; triggers: badge uniqueness across two tables (`TR_Nurse_BadgeIsUnique`), automatic alert event log (`TR_WardAlert_LogEvents`), append-only logs that refuse UPDATE/DELETE (`TR_AlertEvent_AppendOnly`).
- **How is the system tested?** 253 SQL checks, 731 pytest, 73 Vitest, 9 Playwright; 4 required CI checks on each PR.
- **How is it deployed?** One `docker compose up -d --build`: PostgreSQL, FastAPI backend and nginx serving the React build and proxying `/api` (same origin, so no CORS); the corridor board has its own local port (8081). See README → «Запуск».
