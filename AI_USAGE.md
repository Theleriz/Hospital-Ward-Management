# AI Usage — Hospital Ward Management System

## 1. Purpose

This document records how Team MedBase used AI for the BIS end-term project. Each member describes their own work, what AI helped with, and how the results were checked. Links point to project evidence. Individual disclosures and work records identify the AI tool used for a task.

## 2. AI Tools Used

- **ChatGPT** supported planning, writing technical task briefs, independently reviewing GitHub changes, spotting potential issues, and suggesting follow-up actions. This use is based on Kazbekio's disclosure.
- **Codex** inspected the local repository, drafted and implemented changes, ran tests, wrote documentation, and helped prepare PRs. Codex work records identify its role in the tasks below.

## 3. Individual AI Usage

### Architecture & Security — Kazbekio (24B032123)

GitHub recorded Kazbekio as the author of all eight PRs listed here. On 2 December 2026, #6, #17, #21, #22, and #23 were merged. #38, #39, #46, and #48 were open. GitHub links document changes and results. The tool column reflects the assistance recorded for each task.

| Task | AI tool | How AI was used | Verification | Evidence |
| --- | --- | --- | --- | --- |
| T-30 architecture and threat model | Codex | Traced components, data flows, and access rules, then drafted the architecture and threat model. | Checked the docs against the repository. The PR reports a successful database check, 42 backend tests, and successful Docker builds. | [PR #6][pr6], [architecture][architecture] |
| API permissions and transaction tests | Codex | Added role-based access control (RBAC) tests and sequence diagrams. The tests cover allowed and denied requests, unchanged data after failed writes, and role reset after commit and rollback. | Used an isolated PostgreSQL database. The initial report records 76 permission cases. The final PR report records 89 permission cases and 204 backend tests passed. | [PR #17][pr17], [API test report][api] |
| T-36 polling architecture and T-29 alert timing | Codex | Documented the one-second polling decision and built a Playwright timing check for the real Chromium app. | Parsed seven Mermaid diagrams for #21. For #22, all 12 alerts reached the UI within two seconds, and first and repeat HIGH and CRITICAL escalations met the 30–35 second target in the measured setup. Negative controls passed. | [PR #21][pr21], [PR #22][pr22], [timing report][timing] |
| T-48 persistent PIN lockout | Codex | Moved PIN attempt tracking into PostgreSQL and added per-badge locking, a migration, and tests. | The report records 256 backend tests, concurrent login checks, two backend restarts, and preservation of data in eight tables during migration. | [PR #23][pr23], [T-48 report][lockout] |
| T-50/T-59 security review | Codex | Reviewed merged team changes and updated the architecture, sequence diagrams, and security decisions. Covered escalation, nurse assignments, the corridor board, badge login, HTTPS, and doctor review requests. | Ran 280 selected pytest cases on a synthetic database and checked the session cookie in Chromium over HTTPS. The review records what was implemented and what remained planned at each snapshot. | [PR #38][pr38], [T-50/T-59 review][boundaries] |
| T-52 migration safety, RBAC, and transactions | Codex | Reviewed Nurali-Zhanserik's merged T-52 database work. Investigated a possible data-loss issue and documented permission, concurrency, and rollback checks. | In isolated PostgreSQL, the first migration preserved existing records. A repeat run removed T-52 data and dependent objects. The review records two SQL suite runs of 232 passes each, 324 role-matrix operations across nine roles, and concurrent and forced-rollback checks. Kazbekio's contribution was the review and documentation. | [PR #38][pr38], [T-52 review][migration], [Nurali-Zhanserik's PR #47][pr47] |
| T-44 backup and restore verification | Codex | Reviewed the team's backup scripts and ran backup and restore against disposable PostgreSQL instances. | Checked restored data, roles, and access rights. A missing view and an extra grant both caused the earlier check to fail as expected. A later T-52 restore verified data and database objects and documented gaps in the automated check. | [PR #38][pr38], [T-44 follow-up][backup] |
| PIN lockout feedback fix | Codex | Fixed the threshold response so the API returns 429 and the HeroUI warning appears on the configured failed attempt, which is the fifth by default. Added SQL, API, and browser coverage. | Verified migration repeat and rollback, two backend restarts, 671 pytest tests, 56 Vitest tests, and 8 Playwright tests in the standard setup. The Vitest run included existing team tests. | [PR #39][pr39], [lockout fix report][feedback] |
| Environment configuration and secrets | Codex | Added an environment template, excluded local secret files from Git and Docker build contexts, and updated configuration and board token handling. | Checked Compose overrides and ran 687 pytest, 58 Vitest, and 7 Playwright tests. Used synthetic values for browser and log checks. PostgreSQL credential rotation was documented for follow-up. | [PR #46][pr46], [environment guide][environment] |
| HTTP security headers | Codex | Added nginx response headers for the staff app and a CI check. Kept same-origin camera access for badge scanning. | The check passed on 12 responses. A negative control detected a missing header. Chromium exercised Swagger UI, badge printing, and scanning with a virtual camera. Physical scanners still need verification. | [PR #48][pr48], [headers guide][headers], [PR CI run][ci48] |

## 4. AI mistakes and corrections

- **Decision numbers and HeroUI.** After updates to `main`, Codex resolved overlapping decision numbers in #38 and checked the cross-references. In #39 it reapplied the lockout feedback to the updated HeroUI login screen and ran regression checks. Both conflicts came from changes made in parallel. [PR #38][pr38], [PR #39][pr39]
- **Test environment.** The first #39 SQL run shared a database with the background worker. The worker changed test rows during the run. Codex repeated the SQL checks on a database without the worker and recorded 214 passes before and 214 after setup was run again. [PR #39][pr39]
- **CI evidence.** For #38, all four jobs passed on the PR head in a manual `workflow_dispatch` run. The PR check summary was still empty and GitHub showed `BLOCKED`. The run confirms the jobs worked on that commit. GitHub still showed no required checks in the PR summary. [PR #38][pr38], [manual run][ci38]
- **Scope and findings.** #46 left PostgreSQL credential rotation for a coordinated change because existing database roles, new installations, and restore all need to work with the new credentials. For T-52, the migration report records data loss only after a repeat run confirmed it on synthetic data. [Environment guide][environment], [T-52 review][migration]

## 5. Verification and Quality Control

- **Codex** reviewed code and documentation, checked Git authorship and history, and ran applicable SQL, pytest, Vitest, and Playwright checks. The tests used isolated environments and synthetic data. Negative controls checked whether the tests could detect a known failure. Concurrent tests and rollback checks covered state changes that a single successful request could miss.
- **GitHub Actions** provided build and test results for specific revisions. The review checked the head SHA, workflow event, and job results. The repository's four current required jobs are `db-check`, `backend-tests`, `frontend-build`, and `system-start`. [Repository rules][contributing]
- **People** set the scope and acceptance criteria. Git history records the maintainer merges for #6, #17, #21, #22, and #23. The automated results above came from Codex runs or GitHub Actions. Any additional manual checks or approvals should be recorded with the person who performed them.
- **ChatGPT** provided an independent reading of GitHub changes and proposed checks. Repository evidence and test results were used to assess those suggestions.

## 6. Responsible AI Usage

- Developers must review and test AI-generated code before accepting it.
- Keep real patient data and credentials out of AI tools. Use synthetic data for examples and tests.
- Verify AI output against the source and relevant tests before relying on it.
- Mark unverified findings as potential.
- Developers retain final responsibility for the work.
- Credit the people who wrote the original implementation, tests, or documentation. Record reviews, changes, and reruns under the contributor who performed them.

## 7. Other Team Members

Add your own subsection under **Individual AI Usage** with your role, GitHub username, and student ID. Use the same table. Describe your actual AI use and link to relevant PRs, tests, or documents. Say who performed each check, and mark any details that still need confirmation. If you used no AI, state that in your section.

[pr6]: https://github.com/Theleriz/Hospital-Ward-Management/pull/6
[pr17]: https://github.com/Theleriz/Hospital-Ward-Management/pull/17
[pr21]: https://github.com/Theleriz/Hospital-Ward-Management/pull/21
[pr22]: https://github.com/Theleriz/Hospital-Ward-Management/pull/22
[pr23]: https://github.com/Theleriz/Hospital-Ward-Management/pull/23
[pr38]: https://github.com/Theleriz/Hospital-Ward-Management/pull/38
[pr39]: https://github.com/Theleriz/Hospital-Ward-Management/pull/39
[pr46]: https://github.com/Theleriz/Hospital-Ward-Management/pull/46
[pr47]: https://github.com/Theleriz/Hospital-Ward-Management/pull/47
[pr48]: https://github.com/Theleriz/Hospital-Ward-Management/pull/48
[architecture]: https://github.com/Theleriz/Hospital-Ward-Management/blob/174105768f285bbe5cfdc2293c04b8e6b18cabb1/docs/architecture.md
[api]: https://github.com/Theleriz/Hospital-Ward-Management/blob/b4d4f85b6bc4b9d111b081213ac752e67d8d6f87/docs/testing/api-permissions-report.md
[timing]: https://github.com/Theleriz/Hospital-Ward-Management/blob/d4c6235552c9b2bfe874c2227f6eaa9400da357b/docs/testing/alert-timing-report.md
[lockout]: https://github.com/Theleriz/Hospital-Ward-Management/blob/785075e351fb19c13763e2a05cd3c3bec79c9efc/docs/testing/login-lockout-report.md
[boundaries]: https://github.com/Theleriz/Hospital-Ward-Management/blob/50cf33c1554ae26a176573b15c155c1e874880b4/docs/reviews/t50-t59-security-review.md
[migration]: https://github.com/Theleriz/Hospital-Ward-Management/blob/50cf33c1554ae26a176573b15c155c1e874880b4/docs/reviews/t52-reserve-surcharge-security-review.md
[backup]: https://github.com/Theleriz/Hospital-Ward-Management/blob/50cf33c1554ae26a176573b15c155c1e874880b4/docs/reviews/t44-backup-followup.md
[feedback]: https://github.com/Theleriz/Hospital-Ward-Management/blob/419afe76eccde19d3544811e933d5d7fcd55e459/docs/testing/login-lockout-report.md
[environment]: https://github.com/Theleriz/Hospital-Ward-Management/blob/019d6b47c7c5ae9d03e76077433b8bbdb11d9e7d/docs/security/environment-configuration.md
[headers]: https://github.com/Theleriz/Hospital-Ward-Management/blob/c2e4ed382908c67d5e18f29e9cdf91f018d29353/docs/security/http-security-headers.md
[ci38]: https://github.com/Theleriz/Hospital-Ward-Management/actions/runs/46934233847
[ci48]: https://github.com/Theleriz/Hospital-Ward-Management/actions/runs/46931169125
[contributing]: https://github.com/Theleriz/Hospital-Ward-Management/blob/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2/CONTRIBUTING.md
