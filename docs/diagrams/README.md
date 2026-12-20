# MedBase end-term diagrams

Hospital Ward Management System · Team MedBase

Architecture & Security · Kazbekio (24B032123)

Implementation baseline: [`origin/main` at `dc7950601acccabc522122733c7c948f3db51232`](https://github.com/Theleriz/Hospital-Ward-Management/commit/dc7950601acccabc522122733c7c948f3db51232)

## Figures for the group report

| Figure | Editable source | SVG viewBox size | PNG size | A4 placement |
| --- | --- | --- | --- | --- |
| 1. System Architecture | [Mermaid](system-architecture.mmd) | [997.9 × 1224.5](system-architecture.svg) | [2994 × 3675 px](system-architecture.png) | Architecture section, 16–17 cm wide |
| 2. UML Use Cases | [PlantUML](use-case.puml) | [764 × 1336](use-case.svg) | [2292 × 4008 px](use-case.png) | Requirements section, full portrait page, about 14 cm wide |
| 3. Security and Trust Boundaries | [Mermaid](security-boundaries.mmd) | [1239.7 × 1779.8](security-boundaries.svg) | [3720 × 5340 px](security-boundaries.png) | Security section, full portrait page, 15–16 cm wide |
| 4. ER Diagram | [Mermaid](er-diagram.mmd) | [2998.1 × 1232.8](er-diagram.svg) | [5998 × 2466 px](er-diagram.png) | Analysis and design section, full width (landscape figure) |

Use the SVGs for GitHub and vector-capable PDF workflows. Use the PNGs in Word with the aspect ratio locked. At the recommended widths, each PNG supplies about 416 pixels per inch or more.

## Architecture traceability

| Connection | Protocol and ports in Compose | Source |
| --- | --- | --- |
| Staff browser → nginx | HTTP host `127.0.0.1:8080` → container `:80`. HTTPS host `127.0.0.1:8443` by default → container `:443`. `MEDBASE_HTTPS_BIND` and `MEDBASE_HTTPS_PORT` control the HTTPS publication. nginx terminates TLS 1.2/1.3 with a self-signed certificate generated on first start unless a certificate is already provided. | [Compose](../../docker-compose.yml), [nginx](../../frontend/nginx.conf), [certificate setup](../../frontend/docker/10-medbase-cert.sh) |
| Corridor browser → nginx | HTTP host `127.0.0.1:8081` by default → container `:81`. `MEDBASE_BOARD_PORT` changes the host port. The board listener serves the board page and assets and proxies only `GET /api/board/summary`. Staff listeners reject the board API path. | [Compose](../../docker-compose.yml), [nginx](../../frontend/nginx.conf), [staff routing](../../frontend/nginx/staff-app.conf) |
| nginx → FastAPI | HTTP/1.1 to `backend:8000` on the Compose network. Direct host access is published on `127.0.0.1:8000`. | [staff routing](../../frontend/nginx/staff-app.conf), [board routing](../../frontend/nginx.conf), [backend image](../../backend/Dockerfile) |
| FastAPI and worker → PostgreSQL | PostgreSQL wire protocol over TCP to `db:5432`, using the shared psycopg pool. Direct host access is published on `127.0.0.1:55440`. | [Compose](../../docker-compose.yml), [pool](../../backend/app/db.py), [app lifespan](../../backend/app/main.py) |

- nginx serves both Vite entry points from the build copied into the frontend image. The staff app uses HeroUI. The simulator is a staff screen and a set of FastAPI endpoints. It models a patient monitor and call button with educational inputs. The badge reader sends keyboard input or decodes the barcode locally in the browser. Camera capture requires a secure browser context. [Frontend image](../../frontend/Dockerfile) · [Vite configuration](../../frontend/vite.config.ts) · [camera scanner](../../frontend/src/CameraScanner.tsx) · [simulator API](../../backend/app/routers/simulator.py)
- Nurse Post polls `GET /api/alerts` every 1 s. The corridor board waits 1.5 s by default after a summary request completes, with a server-configured delay of 1–2 s. Decision 10 retains polling for the MVP. The nginx buffering setting alone does not create an SSE endpoint or client. The 1 s polling interval is distinct from the 2 s end-to-end delivery target. [Nurse Post](../../frontend/src/NursePost.tsx) · [Corridor Board](../../frontend/src/board/CorridorBoard.tsx) · [settings](../../backend/app/config.py) · [decision log](../decisions.md) · [historical timing report](../testing/alert-timing-report.md)
- FastAPI starts the escalation worker as an in-process thread. It checks every 2 s by default and uses database time to find unacknowledged HIGH and CRITICAL alerts eligible after 30 s from creation or the last escalation. It skips already contacted and off-shift staff and calls a stored procedure to recheck and apply the change. [Lifespan](../../backend/app/main.py) · [worker](../../backend/app/escalation.py) · [procedures](../../db/02_procedures.sql)
- T-52 adds the nurse reserve, off-shift callouts and the append-only surcharge log at the SQL layer. The Head Nurse role manages callouts and surcharges. Nurse can read the active roster and rules, and Alert Service can rank candidates. The registered routers, frontend navigation and escalation worker have no T-52 integration at the baseline. The corridor board's `outside_call` flag reports escalation outside the ward's assignments. [T-52 SQL](../../db/08_reserve_surcharges.sql) · [routing](../../backend/app/main.py) · [navigation](../../frontend/src/App.tsx) · [corridor views](../../db/03_security.sql)
- PR #49 adds alert repeat counting and shift handover. `sp_RaiseAlert` increments `RepeatCount` on an open alert for the same ward, patient, source and priority within two minutes of creation or the last repeat. The simulator responds with HTTP 201 for a new alert and 200 for a counted repeat. Nurse Post shows the count. The repeat does not restart the escalation clock. [Procedures](../../db/02_procedures.sql) · [simulator API](../../backend/app/routers/simulator.py) · [Nurse Post](../../frontend/src/NursePost.tsx) · [decisions 21–22](../decisions.md)

## UML scope and role checks

The figure groups admissions and occupancy first, then nursing workflows, head-nurse oversight, the assigned doctor queue and the corridor summary. The two UC-10 ovals show the distinct actions available to the requesting nurse and the assigned doctor. UC-7 runs inside the system. Its associations identify the recipients of the escalation. Staff actors use the same sign-in mechanism. UC-6 reflects the nursing workflow defined in the SRS. [SRS](../requirements.md) · [navigation](../../frontend/src/App.tsx) · [authentication](../../backend/app/auth.py)

| Use cases | Staff UI and role | Endpoint and database authorization |
| --- | --- | --- |
| UC-1–UC-3 | **Admissions** uses Admissions. | `/api/admissions` uses `role_db(Admissions)`, mapped to `medbase_admissions`. [Admissions router](../../backend/app/routers/admissions.py) |
| UC-4 | **Admissions, Nurse, Head Nurse, Other Hospital Staff** use Wards. | `GET /api/wards` uses `user_db`. Those roles can read `vw_WardCapacity`, including Other Hospital Staff via `PublicStaff` / `medbase_public_staff`. [Wards router](../../backend/app/routers/wards.py) · [grants](../../db/03_security.sql) |
| UC-5–UC-7 | **Nurse and Head Nurse** use Simulator and Nurse Post. UC-7 recipients are selected automatically. | Alerts use `require_roles` and `role_db` for nursing roles. Acknowledgement requires an on-shift nurse and an eligible alert. Simulator routes check the nursing roles and feature flag before database work. Worker and simulator database actions use `medbase_alert_service`. [Alerts](../../backend/app/routers/alerts.py) · [simulator](../../backend/app/routers/simulator.py) · [worker](../../backend/app/escalation.py) |
| UC-8 | **Head Nurse** uses Report, with charts for alert volume, response time and nurse workload. | `/api/reports/alerts` and its event history use `role_db(HeadNurse)`. [Reports router](../../backend/app/routers/reports.py) · [charts](../../frontend/src/ReportCharts.tsx) |
| UC-9 | **Nurse and Head Nurse** use the NEWS2, inpatient PEWS and maternal MEWS simulator modes. | Protected `/api/simulator` assessment routes calculate results. Raising a NEWS2 alert and submitting a review request are separate actions. [Simulator router](../../backend/app/routers/simulator.py) · [staff review router](../../backend/app/routers/staff_reviews.py) |
| UC-10 | **Nurse and Head Nurse** submit from Simulator. **Doctor** opens Reviews and marks requests reviewed. | POST uses nursing roles. GET and mark-reviewed use `role_db(Doctor)`. Database functions use the session-derived doctor ID and enforce current patient assignment. [Staff review router](../../backend/app/routers/staff_reviews.py) · [assignment checks](../../db/migrations/20261124_staff_review_requests.sql) |
| UC-11–UC-12 | **Head Nurse** uses Assignments and Badges. Badge printing is a browser action. | `/api/assignments` and `/api/badges` are HeadNurse-only. `POST /api/assignments/handover` runs `sp_HandOverShift` in one transaction to update the incoming shift, affected primary assignments and pending alerts for the outgoing shift. Assignment changes are audited. Reissue invalidates the old badge ID for later sign-ins. [Assignments](../../backend/app/routers/assignments.py) · [procedure grants](../../db/03_security.sql) · [badges](../../backend/app/routers/badges.py) · [printing](../../frontend/src/BadgesPage.tsx) |
| UC-13 | **Corridor Display** requests the summary on its dedicated board origin. | The board checks source network or recognized screen token. `medbase_board` can read the two restricted views. [Board router](../../backend/app/routers/board.py) · [view grants](../../db/03_security.sql) |

Head Nurse inherits `medbase_nurse` database permissions. The diagram uses explicit associations because application routes and each action's checks define the visible workflow. Administrator is an operational responsibility outside the UC-1–UC-13 application boundary. The repository documents doctor provisioning through SQL and provides CLI backup and restore. [Database roles](../../db/00_roles.sql) · [doctor provisioning](../../README.md#демо-очереди-врача) · [restore](../../scripts/restore-db.sh)

## Data crossing trust boundaries

| Boundary | Request data | Return data and enforcement |
| --- | --- | --- |
| Staff browser ↔ nginx ↔ FastAPI | Untrusted path, headers, bodies and cookies. Sign-in sends badge ID and PIN. Subsequent staff requests carry the signed `medbase_session` cookie. nginx terminates HTTPS and forwards API traffic over internal HTTP/1.1. | Static assets, a signed session containing staff identity and role, and authorized response data. FastAPI validates inputs and uses `current_user` and endpoint-specific checks, including `require_roles` and `role_db`. The cookie is HttpOnly and SameSite=Lax, with a configured default age of 12 hours. `Secure` is configurable and off by default. Compose accepts the session signing secret as an environment override. [Routes](../../frontend/nginx/staff-app.conf) · [session middleware](../../backend/app/main.py) · [authorization](../../backend/app/auth.py) · [settings](../../backend/app/config.py) |
| Corridor display ↔ nginx ↔ FastAPI | Optional `X-Board-Screen` token. The browser reads it from `#screen=…` with a legacy `?screen=…` fallback. nginx supplies `X-Real-IP`, clears forwarding chains and strips cookies on the summary route. The board access log omits the query string and referrer. | Ward-level capacity, alert priority, status, waiting time and routing indicators, without patient or nurse identities, alert IDs or free-text descriptions. nginx limits summary requests to 5 per second per source address with a burst of 10. FastAPI accepts the forwarded IP only from configured trusted peers and requires an allowed network or a known token. The default token list is empty. [Client](../../frontend/src/board/api.ts) · [nginx](../../frontend/nginx.conf) · [board router](../../backend/app/routers/board.py) |
| FastAPI ↔ PostgreSQL | The pool connects as `medbase_api` (`NOINHERIT`). Login calls the restricted SQL function with badge ID and PIN. Other paths use parameterized SQL and `SET LOCAL ROLE` to select the server-mapped staff role, `medbase_board` or `medbase_alert_service` inside a transaction. | The login functions return an account or an outcome. PostgreSQL verifies the PIN with bcrypt and writes per-badge lockout state, which persists across backend restarts. For other requests, grants, views and procedures control what can be read or changed. The corridor role reads `vw_WardCapacity` and `vw_CorridorAlerts`. DB-side audit includes `AlertEvent` and `NurseAssignmentLog`. [Pool](../../backend/app/db.py) · [roles](../../db/00_roles.sql) · [grants](../../db/03_security.sql) · [PIN lockout](../../db/06_login_security.sql) · [audit schema](../../db/01_schema.sql) |
| Administrative host ↔ PostgreSQL | A privileged operator runs backup and restore scripts through Docker. Restore recreates cluster roles from `db/00_roles.sql` as needed and applies the dump using `psql`. | `pg_dump` exports database schema, data and object grants to a file on the host. The dump can contain patient records and authentication data. `pg_dump` does not export cluster roles. [Backup](../../scripts/backup-db.sh) · [restore](../../scripts/restore-db.sh) · [CI restore check](../../scripts/check-backup.sh) |

The default PIN threshold is five failures for 300 seconds. The threshold attempt and subsequent attempts during lockout return HTTP 429 with `Retry-After`. The staff login shows the lockout warning. Both staff listeners send `nosniff`, frame-denial, no-referrer and permissions headers that allow same-origin camera access. The corridor listener has its own CSP and headers. [Auth router](../../backend/app/routers/auth.py) · [PIN lockout](../../db/06_login_security.sql) · [login UI](../../frontend/src/LoginScreen.tsx) · [headers guide](../security/http-security-headers.md)

## Security status at the implementation baseline

| Status | Scope |
| --- | --- |
| Implemented | Persistent PIN lockout with immediate HTTP 429 and UI feedback ([#39](https://github.com/Theleriz/Hospital-Ward-Management/pull/39)), configurable deployment settings and fragment-based board links ([#46](https://github.com/Theleriz/Hospital-Ward-Management/pull/46)), and response headers for both staff listeners ([#48](https://github.com/Theleriz/Hospital-Ward-Management/pull/48)). The merged security review and backup follow-up record evidence from their original snapshots ([#38](https://github.com/Theleriz/Hospital-Ward-Management/pull/38)). |
| Planned | Reserve dispatch through the phone simulator and separate arrival confirmation. The production profile still requires decisions and configuration for trusted TLS, Secure cookies, session revocation and credential rotation. [Security review](../reviews/t50-t59-security-review.md) · [environment guide](../security/environment-configuration.md) |
| Known limitations | T-52 is implemented in SQL. Its historical review documents data loss when the migration is run again on a database with existing T-52 records. The automated restore check lacks T-52-specific assertions. Physical camera and printer checks remain pending. [T-52 review](../reviews/t52-reserve-surcharge-security-review.md) · [backup follow-up](../reviews/t44-backup-followup.md) · [headers guide](../security/http-security-headers.md) |

## Documentation and implementation gaps

- **UC-6 / FR-23.** The SRS lists Available and Busy. The API and Nurse Post also support OffShift. [SRS](../requirements.md) · [alerts router](../../backend/app/routers/alerts.py) · [Nurse Post](../../frontend/src/NursePost.tsx)
- **UC-5 / FR-18.** The sound requirement is stated without conditions. The frontend allows muting and only plays a sound for newly observed HIGH/CRITICAL alerts after the initial successful poll. [SRS](../requirements.md) · [Nurse Post](../../frontend/src/NursePost.tsx)
- **UC-4 / Doctor.** The wards router describes occupancy as available to every signed-in role. The Doctor menu contains only Reviews, and `medbase_doctor` lacks a grant on `vw_WardCapacity`. [Wards router](../../backend/app/routers/wards.py) · [navigation](../../frontend/src/App.tsx) · [grants](../../db/03_security.sql)
- **UC-1 / FR-01.** The current SRS records phone as required and flags an earlier optional-phone baseline for team review. The frontend and admission API require it and use it to identify returning patients. [SRS](../requirements.md) · [admissions router](../../backend/app/routers/admissions.py) · [admissions UI](../../frontend/src/AdmissionsPage.tsx)

## Technology stack

The rationale column identifies inferences where the recorded decisions do not explain the selection. Tags and dependency pins reflect the baseline.

| Technology | Used for | Why selected |
| --- | --- | --- |
| PostgreSQL 17 | Relational data, stored procedures, role grants and audit records. | The team assigned transactional integrity checks and independent authorization to the database (decisions 4–5). [Compose](../../docker-compose.yml) |
| FastAPI 0.150.0 | REST endpoints, validation, dependencies and API docs. | Less application code per scenario and automatic Swagger documentation (decision 4). [Requirements](../../backend/requirements.txt) |
| React 19.3.1 | Staff screens and corridor display. | Inferred from the implementation. Components support reusable UI and stateful screens. [Package manifest](../../frontend/package.json) |
| TypeScript 7.0.2 | Typed browser code, component props and API contracts. | Build-time checks for API response types (decision 6). [Package manifest](../../frontend/package.json) |
| Vite 8.3.4 | Dev server and production bundles for the staff and board entries. | Inferred from the implementation. One frontend build handles both HTML entry points. [Vite configuration](../../frontend/vite.config.ts) |
| HeroUI 3.2.8 | Staff UI components, including the login and application shell. | Inferred from the implementation. Shared controls and styles keep screens consistent. [Package manifest](../../frontend/package.json) |
| nginx 1.29-alpine | Static hosting, TLS termination and reverse proxy. | Same-origin staff requests to the API without a separate browser CORS setup (decision 6). [Frontend image](../../frontend/Dockerfile) |
| Docker Compose | Builds and starts the three services with health-based dependencies. CLI version unpinned in CI. | One-command setup with startup ordered by dependency health (decision 6). [Compose](../../docker-compose.yml) · [CI](../../.github/workflows/ci.yml) |
| pytest 9.1.1 | Backend tests, including PostgreSQL integration. | Easier for team members with limited programming experience to write tests (decision 4). [Dev requirements](../../backend/requirements-dev.txt) |
| Vitest 5.1.2 | Frontend component tests with Testing Library and jsdom. | Inferred from the implementation. Runs component behavior checks with mocked API responses. [Package manifest](../../frontend/package.json) · [CI](../../.github/workflows/ci.yml) |
| Playwright 1.65.1 | Browser end-to-end tests with Chromium. | Inferred from the implementation. Verifies workflows through the same nginx entry points used in the demo. [Package manifest](../../frontend/package.json) · [CI](../../.github/workflows/ci.yml) |
| GitHub Actions | Pull request and main-branch checks for SQL, backend, frontend and full startup. | Inferred from the workflow and team rules. Automated checks enforce the demo-ready policy. [CI](../../.github/workflows/ci.yml) · [contributing rules](../../CONTRIBUTING.md) |

[Recorded technology decisions](../decisions.md)

## ER diagram

[`er-diagram.png`](er-diagram.png) shows the 11 tables of [db/01_schema.sql](../../db/01_schema.sql): `Patient`, `Ward`, `Admission`, `Nurse`, `NurseAssignment`, `NurseAssignmentLog`, `WardAlert`, `AlertEvent`, `StaffAccount`, `StaffReviewRequest` and `DoctorPatientAssignment`, with primary keys (PK), foreign keys (FK), unique keys (UK) and the key columns. The many-to-many links are `NurseAssignment` (nurse ↔ ward) and `DoctorPatientAssignment` (doctor ↔ patient). Column meanings and constraints are in the [data dictionary](../data-dictionary.md). The group report links to this file.

## Regenerate the exports

Verified on Linux with Node.js **24.13.0**, npm **11.6.2**, Mermaid **11.12.2**, PlantUML **1.2025.10** (Smetana), OpenJDK **21.0.13.1**, Playwright **1.65.1**, Chrome Headless Shell **159.0.8154.6** (Playwright revision **1255**) and DejaVu Sans **2.37**. The browser needs the usual Chromium system libraries. Generation uses a temporary npm directory and requires Node.js, npm, Java and the font on the rendering machine.

Run from the repository root. The script checks Mermaid and PlantUML syntax, writes vector SVGs and rasterizes the SVGs at 3× scale.

```bash
diagram_dir="$(pwd)/docs/diagrams"
render_dir="$(mktemp -d)"
npm install --prefix "$render_dir" --no-audit --no-fund --save-exact \
  mermaid@11.12.2 playwright@1.65.1
export PLAYWRIGHT_BROWSERS_PATH="$render_dir/browsers"
node "$render_dir/node_modules/playwright/cli.js" install chromium --only-shell
curl -fsSL \
  'https://repo.maven.apache.org/maven2/net/sourceforge/plantuml/plantuml/1.2025.10/plantuml-1.2025.10.jar' \
  -o "$render_dir/plantuml.jar"
printf '%s  %s\n' \
  '4a01ea09b317180fb8e7eef712dfdca725409d2ee1919e4b5adfe9d8362b6fe5' "$render_dir/plantuml.jar" \
  | sha256sum --check
cp "$diagram_dir/render.mjs" "$render_dir/"
node "$render_dir/render.mjs" "$diagram_dir" "$render_dir/plantuml.jar"
```

## Defense summary

> MedBase is a web system for one hospital ward. Staff use a browser to manage admissions, see alerts, and review reports. nginx serves the web pages and sends API requests to FastAPI. FastAPI checks the user's session and role. PostgreSQL checks permissions again and stores patient data and alert history. The nurse station asks for new alerts every second. A background worker in FastAPI can escalate urgent alerts after 30 seconds if nobody responds. The corridor screen shows bed availability and alert status without patient names. The device simulator uses educational inputs.
