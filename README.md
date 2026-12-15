# MedAxis

MedAxis is a hospital management SaaS foundation. The project roadmap and approval status are in [PROJECT_STATUS.md](PROJECT_STATUS.md).

## Local development

Use Node.js 22.13 or later in the 22.x line, or Node.js 24 or later, with npm. Copy `.env.example` to `.env` to change the default ports or connect to an authorized MongoDB instance. Keep database credentials in the local environment.

```powershell
npm ci
npm run dev
```

Open [the web app](http://127.0.0.1:5173). The development proxy forwards `/api` to the API on port 3001. `GET /api/v1/health` reports process liveness. `GET /api/v1/ready` returns 200 after a successful database ping or 503 when the database is unavailable. Development can start without a database URI. A production API requires `NODE_ENV=production` and a valid `MONGODB_URI`.

## Checks

```powershell
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
```

After the build, `npm start` runs the compiled API. `npm run preview -w @medaxis/web` serves the compiled web app for local review. Serve `apps/web/dist` with a same-origin API proxy and SPA fallback in a deployed environment.

## Design system preview

With the development server running, open [the component preview](http://127.0.0.1:5173/design-system). The table uses synthetic sample records. The form and confirmation actions run locally in the preview.

Run the browser tests with a Playwright Chromium installation. The test runner starts its own Vite server.

```powershell
npm exec -w @medaxis/web -- playwright install chromium
npm run test:e2e -w @medaxis/web
```

To use an installed Microsoft Edge browser, set `$env:PLAYWRIGHT_CHANNEL = 'msedge'` before running the tests.

## Super Admin demo

With the development server running, open the [Super Admin workspace](http://127.0.0.1:5173/platform). The overview, hospital directory and details, registration form, subscription plans, platform users, audit logs, and settings use synthetic records. Creating hospitals, changing their status, and applying settings update the preview in memory. Reloading the page restores the original sample data. The demo sends no registration, invitation, or audit data to the API.

## Hospital Admin demo

Open the [hospital workspace](http://127.0.0.1:5173/hospital). Use the demo profile selector to compare the Hospital Administrator and Front Desk permissions. The administrator can review clinical operations through workload and document status summaries. Front Desk can add sample patient and appointment drafts.

Each record screen supports search, status filtering, sorting, pagination and a detail drawer. The sample data state menu demonstrates loading, empty and error conditions. Staff, department, patient and appointment drafts and hospital settings are held in memory for the current session. Demo profiles exercise navigation independently of the live account service.

## Account services

Open the [clinical workspace](http://127.0.0.1:5173/clinical) from a signed-in clinician account. An authorized database operator can build and run `npm run clinical:enable -w @medaxis/api -- <doctor-membership-id>` for an active doctor on a dedicated custom role. Use `--revoke <doctor-membership-id>` to remove those clinical grants. Visits open from assigned appointments after check-in.

To enable attachments, set `CLINICAL_ATTACHMENT_KEY` to a base64-encoded 32-byte secret and `CLINICAL_CLAMD_PORT` to a loopback ClamAV listener that accepts 2 MiB streams. Keep the key in secret storage and retain it for restoring existing files. Uploads require a clean scan. Authorized downloads require the key.

Open the [scheduling workspace](http://127.0.0.1:5173/scheduling) from a signed-in hospital account with scheduling permissions. For an existing hospital, an authorized database operator can build and run `npm run scheduling:enable -w @medaxis/api -- <hospital-id>` to grant scheduling permissions to its protected administrator role. Add doctor employees and department assignments through the workforce API before creating doctor profiles and weekly schedules.

Open the live patient workspace from the signed-in account page after selecting a hospital with patient permissions. For a hospital onboarded before Phase 7, an authorized database operator can build the app and run `npm run patients:enable -w @medaxis/api -- <hospital-id>`. The command adds only the patient grants to that hospital’s protected administrator role and records the grant in its audit log.

Workforce operations use the authenticated `/api/v1/tenant` endpoints. The staff invitation page uses the live API and accepts a current password for existing users or a new password for newly invited users. Staff invitation delivery uses the same SMTP configuration as hospital onboarding.

Hospital management writes require MongoDB Atlas or a replica set. To add the Phase 5 grants to a previously bootstrapped active owner, an authorized operator can run `npm run bootstrap:platform -w @medaxis/api -- --grant-hospital-management` after building. New bootstrap accounts already receive the grants. The hospital management API uses the configured SMTP relay for initial administrator invitations.

Open [MedAxis sign-in](http://127.0.0.1:5173/auth/sign-in) with an active account in the configured MongoDB database. Account pages use the real API. The two workspace demos still use synthetic data independently.

- Set `MONGODB_URI` and set `PUBLIC_ORIGIN` to the exact browser origin. In production, use an HTTPS origin and a same-origin reverse proxy. Set `TRUST_PROXY_HOPS` only when direct connections are blocked and every request follows the configured proxy path.
- Set `SMTP_URL` and `SMTP_FROM` to enable password reset delivery through an authorized SMTP relay. Missing SMTP configuration makes reset requests unavailable. Reset emails use a link whose token is carried in the URL fragment. Delivery is best effort, and a user can request another link.
- For an authorized empty Atlas or replica-set database, build first with `npm run build`. Supply `MEDAXIS_BOOTSTRAP_EMAIL`, `MEDAXIS_BOOTSTRAP_NAME` and `MEDAXIS_BOOTSTRAP_PASSWORD` through the operator environment, then run `npm run bootstrap:platform -w @medaxis/api`. The command creates the first platform account with the platform context grant and refuses another bootstrap after a platform administrator exists. Clear the bootstrap environment variables after use.
- The auth integration suite launches a fresh, loopback-only MongoDB database when `TEST_MONGOD_BIN` points to a local `mongod` executable. Run `npm test` with that variable set to include the database-backed access checks. The account browser tests use controlled API responses to verify form and navigation behavior.

## Laboratory workspace

Open the [laboratory workspace](http://127.0.0.1:5173/laboratory) with an explicitly granted account. Build the API before using the operator commands. For a verified active staff membership, run `npm run lab:access -w @medaxis/api -- <catalog|doctor|coordinator|technician|verifier> <membership-id>`. Select one profile per membership. Run `npm run lab:access -w @medaxis/api -- --revoke <membership-id>` to revoke access before changing the profile.

After verifying ownership of a patient's email and matching the patient record to the hospital, an authorized database operator can run `npm run lab:patient -w @medaxis/api -- <hospital-id> <patient-id> <verified-email>`. New accounts use the existing password reset flow to set their first password and require configured mail delivery. Existing dedicated patient accounts can be linked with `npm run lab:access -w @medaxis/api -- patient <membership-id> <patient-id>`.

Lab orders open against assigned clinical visits. Staff use the specimen accession to track collection, then assign a technician. A separate verifier locks the result and finalizes the report. The finalized result is readable in the workspace. The current PDF font covers Latin text and returns an explicit error for unsupported characters so a partial report is never issued.

## Pharmacy workspace

Open the [pharmacy workspace](http://127.0.0.1:5173/pharmacy) with an explicitly granted staff account. After building the API, an authorized database operator can run `npm run pharmacy:access -w @medaxis/api -- <inventory|adjustment|pharmacist> <membership-id>`. Use `npm run pharmacy:access -w @medaxis/api -- --revoke <membership-id>` to revoke access before changing profiles.

Set up the medicine catalog and suppliers before receiving purchases. Record prices and costs in the hospital currency's minor units. An inventory operator must review catalog prices if the hospital currency changes. All posted movements have a batch and a durable ledger record. Returns create quarantine stock. The adjustment profile can record removal of expired stock or disposal of quarantined stock.

When authoring or amending a clinical prescription, use **Choose pharmacy product** and enter the authorized stock units for each linked item. The signed print view includes the prescription ID for pharmacy lookup. Existing free-text prescriptions require a signed amendment with a catalog link and quantity before stock dispensing. Prior fills count against the signed quantity across revisions, including fills whose stock was later returned. Sales and returns here record stock movements. Payment and refund workflows are part of Billing and Accounting.

## Billing workspace

Open the [billing workspace](http://127.0.0.1:5173/billing) with an explicitly granted finance account. After building the API, a database operator can run `npm run billing:access -w @medaxis/api -- <cashier|refund|viewer> <membership-id>`. The selected staff account requires a dedicated non-administrator role. Run `npm run billing:access -w @medaxis/api -- --revoke <membership-id>` to remove the billing grants.

Find the patient by patient number and select the services to invoice. Enter consultation and laboratory charges and any discount in the hospital currency's minor units. Medicine amounts come from the dispensing ledger. Record payments and refunds after they have been completed externally, using a transaction reference where available. A refund reopens the corresponding balance. The receipt is printable from the payment row. Daily revenue reports payments less refunds by currency for the selected hospital business date.

## Signed-in administration

Platform staff with hospital-directory permission open [platform administration](http://127.0.0.1:5173/admin/platform) from their account. The workspace connects hospital registration, profile and status changes, subscription assignment, hospital settings, and initial invitation reissue to the platform API.

Hospital staff open [hospital administration](http://127.0.0.1:5173/admin/hospital) after selecting an active membership. The account's permissions control access to the staff directory, invitations, departments, role permissions, settings, and membership preferences. The API independently verifies grants and tenant scope. Invitation creation and reissue confirm server acceptance. Mail delivery requires the existing SMTP configuration.

The synthetic previews at `/platform`, `/hospital`, and `/design-system` are development-only. For the live browser regression, set `MEDAXIS_ADMIN_SMOKE=1`, `TEST_MONGOD_BIN` to a local MongoDB executable, and `PLAYWRIGHT_CHANNEL=msedge` before running `npm run test:e2e -w @medaxis/web`. The fixture uses a temporary replica set, loopback ports 3199 and 5176, and synthetic accounts. It stubs invitation delivery.

## Role workspaces and nursing care

Open [role workspaces](http://127.0.0.1:5173/workspace) from the signed-in account page. The available landings are Super Admin, Hospital Admin, Doctor, Receptionist, Nurse, Pharmacist, Lab Technician, and Accountant. A membership can qualify for more than one landing. Each workflow continues to enforce its own API permissions. Super Admin and hospital overview counts come from the API.

A database operator can grant nursing access to a verified active staff membership on a dedicated non-administrator role with `npm run nursing:access -w @medaxis/api -- nurse <membership-id>`. Use `--revoke <membership-id>` to remove the grants. The assigned doctor can open **Nursing care** in a clinical visit and add or remove an eligible nurse. In the Nurse workspace, the nurse opens an assigned visit and records observations in the units shown. Removing the assignment clears the visit from that nurse's queue and preserves previously recorded observations in the doctor’s chart.

## Reporting and notification inbox

Open [reports](http://127.0.0.1:5173/reports) or [notifications](http://127.0.0.1:5173/notifications) from the signed-in account page. Hospital reports include daily registrations, appointments by doctor, daily revenue, laboratory workload, current medicine stock, and hospital performance. Platform reports show fleet totals and active subscriptions by plan. Historical hospital reports default to the past seven hospital business dates and accept up to 31 dates. Stock is a current snapshot. Revenue uses the business date and currency recorded when the payment or refund posted.

An authorized database operator grants hospital report access with `npm run reporting:access -w @medaxis/api -- <viewer|exporter> <membership-id>` after building the API. The active staff membership needs a dedicated non-administrator role. The exporter profile can download hospital CSV files. The platform overview uses the existing `platform.reports.view` grant. The same operator command accepts `--revoke <membership-id>`.

The API process starts the notification worker when MongoDB is connected. Each pass leases a hospital job, verifies recipient access, and creates deduplicated inbox entries. Failed scans retry with backoff. Appointment reminders cover the following 24 hours. Subscription expiry alerts cover the following seven days. Stock alerts are daily. Lab finalization and administrative alerts come from persisted activity. Suspension alerts go to the platform inbox. Notifications use the in-app inbox, with no external delivery provider configured by this phase.

## Security remediation

Production requires a verified passkey for privileged access. Sensitive mutations and CSV exports require verification within 15 minutes. Enrollment and recovery use short-lived, account-bound codes issued by an authorized operator. The [security verification runbook](docs/SECURITY_VERIFICATION.md) describes setup, historical attachment key retention, reference ingress and the evidence required from staging.
