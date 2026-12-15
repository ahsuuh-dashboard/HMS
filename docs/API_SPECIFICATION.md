# API specification

Planned contract under `/api/v1`. Tenant paths use the active verified membership. Platform paths begin with `/platform`. Resource IDs are opaque. Standard errors carry `code`, `message`, `requestId` and optional field errors. Use 401 for missing sessions, 403 for disallowed actions, 404 for missing scoped records, 409 for conflicts, 422 for invalid input and 429 for rate limits. Validate bodies, paths and query strings using Zod. Lists use bounded page size, allowlisted sort and filters, and stable cursor pagination.

| Module | Planned routes | Validation and constraints |
| --- | --- | --- |
| Foundation (implemented) | `GET /health`, `GET /ready` | Liveness returns 200 with `status: "ok"`. Readiness returns 200 with `status: "ready"` when the database ping succeeds and 503 with `status: "unavailable"` otherwise. The ping has a bounded timeout. |
| Identity | `POST /auth/login`, `GET /auth/session`, `POST /auth/membership`, `POST /auth/logout`, `POST /auth/password-reset`, `POST /auth/password-reset/complete`, `POST /auth/invitations/accept` | Normalize email. Validate token expiry and single use. Verify membership ownership and rotate credentials when authority changes. |
| Platform | `GET/POST /platform/hospitals`, `GET/PATCH /platform/hospitals/{id}`, `POST /platform/hospitals/{id}/status`, `PUT /platform/hospitals/{id}/subscription`, `GET/POST /platform/plans`, `GET/POST /platform/users`, `GET /platform/audit-events`, `GET /platform/overview`, `GET/PATCH /platform/settings` | Enforce normalized hospital code uniqueness, lifecycle transitions, plan validity, minimal aggregate projections and retry-safe onboarding. |
| Workforce | `GET/POST /staff`, `PATCH /staff/{id}`, `POST /staff/invitations`, `GET/POST /departments`, `PATCH /departments/{id}`, `GET/POST /roles`, `PUT /roles/{id}/permissions`, `GET/PATCH /settings` | Restrict role delegation, safeguard remaining administrators, and validate department and staff references within the tenant. |
| Patients | `GET/POST /patients`, `GET/PATCH /patients/{id}`, `POST /patients/{id}/status`, `GET /patients/{id}/history` | Validate name, birth date, contact fields, accepted states and unique patient number. Project minimal directory fields. |
| Scheduling | `GET/POST /doctors`, `PATCH /doctors/{id}`, `GET/PUT /doctors/{id}/availability`, `GET/POST /appointments`, `GET /appointments/{id}`, `POST /appointments/{id}/transitions` | Check patient and doctor scope, schedule, time zone, state transitions and slot overlap. |
| Clinical | `GET/POST /encounters`, `GET /encounters/{id}`, `POST /encounters/{id}/notes`, `POST /encounters/{id}/vitals`, `POST /notes/{id}/sign`, `POST /notes/{id}/amendments`, `POST /encounters/{id}/prescriptions`, `POST /prescriptions/{id}/sign`, `GET /prescriptions/{id}/print`, `POST /encounters/{id}/attachments`, `GET /attachments/{id}/download` | Enforce care relationship, authorship, signing authority, revision rules, typed vitals and approved upload metadata. |
| Laboratory | `GET/POST /lab/tests`, `GET/POST /lab/orders`, `POST /lab/orders/{id}/samples`, `POST /lab/orders/{id}/results`, `POST /lab/orders/{id}/verify`, `POST /lab/orders/{id}/finalize`, `GET /lab/orders/{id}/report` | Validate workflow state, test snapshot, units, ranges, verifier permission and report access. |
| Pharmacy and inventory | `GET/POST /medicines`, `GET/POST /suppliers`, `GET/POST /purchases`, `GET /stock/batches`, `GET/POST /stock/movements`, `GET/POST /dispenses`, `GET /stock/alerts` | Check eligible prescriptions, batch expiry, positive quantities, available stock and valid movement types. |
| Billing | `GET/POST /invoices`, `GET /invoices/{id}`, `GET/POST /invoices/{id}/payments`, `POST /payments/{id}/refunds`, `GET /payments/{id}/receipt` | Recalculate financial totals on the server. Check currency, refund ceilings, state and idempotency. |
| Reporting and notifications | `GET /reports/{kind}`, `POST /reports/{kind}/exports`, `GET /exports/{id}`, `GET /exports/{id}/download`, `GET /notifications`, `PATCH /notifications/{id}`, `GET/PATCH /notification-preferences`, `GET /audit-events` | Allowlist reports, filters and date ranges. Authorize artifacts at access time. Validate recipient preferences and audit visibility. |

Use idempotency keys on retry-sensitive creates and external callbacks. Audit request outcomes without retaining raw credentials or clinical payloads. File downloads authorize through an application record before streaming or returning a short-lived private URL.

## Implemented account and authorization endpoints

| Endpoint | Contract |
| --- | --- |
| `POST /auth/login` | Makes an eight-hour session after verifying credentials. Returns account identity, available memberships, the active tenant if selected, grants and a per-session CSRF token. Authentication failure returns 401 with one generic message. |
| `GET /auth/session` | Returns current account and membership state. Expired, revoked or disabled sessions return 401. |
| `POST /auth/membership` | Accepts a candidate `membershipId`, verifies ownership, hospital status and hospital role, and rotates the session cookie and CSRF token. |
| `POST /auth/rotate` | Replaces the session token and CSRF token within the original expiry. |
| `POST /auth/logout` | Revokes the session and clears its cookie. Returns 204. |
| `POST /auth/password-reset` | Returns a generic 202 when delivery is configured. Issues a 30-minute password reset token for eligible accounts. Returns 503 when delivery is unconfigured. |
| `POST /auth/password-reset/complete` | Consumes one valid token, updates the password, and invalidates previously issued sessions. Returns 204. |
| `GET /tenant/context` | Requires the active membership and `workspace.view`. |
| `GET/PATCH /tenant/memberships/{id}/preferences` | Reads or updates the caller’s own `preferredName` in the active hospital with `workspace.preferences.view` or `workspace.preferences.manage`. |
| `GET /platform/context` | Requires a platform account and `platform.reports.view`. Returns the platform grants with no hospital context. |

Unsafe requests require the configured `Origin` and `X-MedAxis-Request: 1`. Authenticated state changes also require the current `X-CSRF-Token`. Membership selection is a server-verified candidate. Tenant routes derive the active hospital from the cookie session. Login and reset redemption use MongoDB-backed rate limits.

## Hospital management endpoints

| Endpoint | Platform permission and behavior |
| --- | --- |
| `GET /platform/hospitals` | `platform.hospitals.view`. Lists hospitals with optional `status`, `after`, and `limit` (1–50). |
| `POST /platform/hospitals` | Hospital and subscription management grants. Accepts the hospital registration fields and a 16–100 character `Idempotency-Key`. Identical retries return the existing hospital. Reusing a key with changed data returns 409. |
| `GET /platform/hospitals/{id}` | `platform.hospitals.view`. Returns profile, subscription, settings and invitation timing. |
| `PATCH /platform/hospitals/{id}` | `platform.hospitals.manage`. Updates supplied profile fields. |
| `POST /platform/hospitals/{id}/status` | `platform.hospitals.manage`. Accepts `ACTIVE` or `SUSPENDED`. Suspension revokes sessions currently selected in that hospital. |
| `PUT /platform/hospitals/{id}/subscription` | `platform.subscriptions.manage`. Assigns a supported `planId`. |
| `PUT /platform/hospitals/{id}/settings` | `platform.hospitals.manage`. Sets `timeZone`, `locale` and `currency`. |
| `POST /platform/hospitals/{id}/invitation` | `platform.hospitals.manage`. Reissues a pending invitation for an active hospital and supersedes its previous link. |
| `POST /auth/invitations/accept` | Same-origin, rate-limited endpoint. Accepts a valid invitation token and a new password and activates the invited account and membership together. |

Initial onboarding requires an unused administrator email and configured invitation delivery. The initial role has hospital administration and workspace grants. Invitation delivery is attempted after the transaction and can be retried by reissuing the invitation. The 24-hour token is sent in the URL fragment and stored only as a digest.

## Workforce endpoints

| Endpoint | Contract |
| --- | --- |
| `GET/POST /tenant/departments`, `PATCH /tenant/departments/{id}` | `departments.manage`. List, create or rename departments. |
| `GET/POST /tenant/roles`, `PUT /tenant/roles/{id}/permissions` | `roles.manage`. List or create roles and replace a custom role’s grants. Delegation is limited to approved hospital permissions the caller holds. |
| `GET /tenant/staff`, `PATCH /tenant/staff/{id}` | `staff.manage`. List staff profiles and update display name, job title, kind, department or active/suspended status. Role reassignment additionally requires `roles.manage`. |
| `POST /tenant/staff/invitations` | `staff.manage` and `roles.manage`. Create a staff profile and invite the selected role by email. |
| `POST /tenant/staff/{id}/invitation` | `staff.manage`. Reissue a pending invitation and invalidate the previous link. |
| `POST /auth/staff-invitations/accept` | Same-origin, rate-limited endpoint. Accepts a token and password. Existing users prove their current password. New users set a password of at least 12 characters. |

All workforce list endpoints accept `after` and `limit` (1–50). Staff kind is `DOCTOR` or `STAFF`. The API derives hospital scope from the selected membership. Department and role references must belong to that hospital. The initial administrator role is protected from delegation and editing. Suspension revokes sessions selected in the employee’s affected membership.

## Patient endpoints

All patient endpoints require an active hospital membership and its ID in `X-MedAxis-Membership`. This header is compared with the cookie session as a stale-context check. The server derives hospital scope from verified membership.

| Endpoint | Permission and behavior |
| --- | --- |
| `GET /tenant/patients` | `patients.view`. Prefix search with `q` over name or number, optional `status`, and cursor paging with `after` and `limit` (1–50). Returns ID, number, name and status. |
| `POST /tenant/patients` | `patients.create`. Registers an active record and generates a patient number. Requires `Idempotency-Key`. A retry with matching inputs returns the existing record. |
| `GET /tenant/patients/{id}` | `patients.profile.view`. Audited administrative profile including contact and emergency contact fields. |
| `PATCH /tenant/patients/{id}` | `patients.update`. Replaces administrative fields using the current record `version`. Stale writes return 409. |
| `POST /tenant/patients/{id}/status` | `patients.status.manage`. Sets `ACTIVE` or `INACTIVE` using the current `version`. |
| `GET /tenant/patients/{id}/history` | `patients.history.view`. Audited, paginated registration, update and status events. Updates list changed field names. |

For registration and edit, submit `fullName`, `birthDate`, `sex`, `phone`, `address`, `emergencyName` and `emergencyPhone`. Use JSON null for optional values. Patient changes, history events and mutation audit entries commit together.

## Scheduling endpoints

All scheduling endpoints are under `/tenant` and use the same verified-membership assertion header as the patient API.

| Endpoint | Permission and behavior |
| --- | --- |
| `GET /doctors`, `GET /doctors/{id}` | `doctors.view`. Returns qualifications, specialization, department, employee status, and weekly hours. |
| `GET /doctors/candidates`, `POST /doctors`, `PATCH /doctors/{id}` | `doctors.manage`. Lists doctor employees and creates or updates a profile. |
| `PUT /doctors/{id}/availability` | `doctors.manage`. Replaces weekly hours. Rules use Sunday = 0 and local minutes since midnight. |
| `GET /doctors/{id}/availability` | `doctors.view`. Takes `departmentId`, a UTC calendar `date`, and `durationMinutes`. Optional `appointmentId` excludes that record’s own slots and also requires `appointments.manage`. |
| `GET /appointments`, `GET /appointments/{id}`, `GET /appointments/{id}/history` | `appointments.view`. Directory supports optional UTC date, doctor, status, and cursor pagination. Details and history reads are audited. |
| `POST /appointments` | `appointments.create`. Takes patient, doctor, and department IDs, a UTC `startsAt`, and duration. Requires `Idempotency-Key`. |
| `POST /appointments/{id}/reschedule` | `appointments.manage`. Requires the current version and replacement doctor, department, start and duration. Only scheduled or confirmed appointments can move. |
| `POST /appointments/{id}/transitions` | `appointments.manage`. Takes a supported status and the current version. No-show is available once the scheduled start has passed. |

Appointment starts align to a 15-minute grid and durations are 15–120 minutes in 15-minute increments. Weekly working hours use the hospital’s time zone, with UTC as the default. The API checks availability at the time of the write. Cancellation and no-show release reservations, while rescheduling swaps them within the same transaction.

## Clinical endpoints

All clinical endpoints are under `/tenant/clinical` and require `X-MedAxis-Membership`, an active clinical grant, and the doctor assignment associated with the visit or appointment.

| Endpoint | Permission and behavior |
| --- | --- |
| `GET /queue`, `GET /visits` | `medical_records.view`. Lists eligible assigned appointments or visits. Supports `after` and `limit`. Visits also accept `patientId` for the clinician’s patient visit history. |
| `POST /visits` | `medical_records.create`. Opens one visit per assigned checked-in, in-progress or completed appointment. Retrying the same appointment returns the existing visit. |
| `GET /visits/{id}` | `medical_records.view`. Returns notes, prescriptions and attachment metadata, with independent `entriesAfter` and `filesAfter` cursors. |
| `POST /visits/{id}/notes`, `POST /visits/{id}/prescriptions` | `medical_records.create`. Records authorship and time. Requires explicit signing. |
| `POST /visits/{id}/entries/{entryId}/sign` | `medical_records.sign`. Allows the author to sign an unsigned entry. |
| `POST /visits/{id}/notes/amendments`, `POST /visits/{id}/prescriptions/amendments` | `medical_records.amend`. Requires `predecessorId`, `reason` and complete `revision` content. Creates a new draft under the signed predecessor. |
| `GET /visits/{id}/prescriptions/{entryId}/print` | `medical_records.view`. Returns a signed, effective prescription for printing. A signed successor supersedes the prior print version. |
| `POST /visits/{id}/attachments` | `medical_records.attachments.manage`. Accepts raw `application/octet-stream` data up to 2 MiB with percent-encoded `X-Clinical-Filename` and an approved `X-Clinical-Media-Type`. Files must pass scanning. |
| `GET /visits/{id}/attachments/{fileId}` | `medical_records.view`. Returns the authenticated attachment as a private download. |

Visit, entry and attachment access that returns sensitive data is audited through IDs, timestamps and event names.

## Laboratory endpoints

The base path is `/tenant/laboratory`. All endpoints require `X-MedAxis-Membership`. Catalog, order directory and report reads also require `X-MedAxis-Lab-View` with an eligible permission. Mutations use the standard origin and CSRF checks.

| Endpoint | Permission and behavior |
| --- | --- |
| `GET /catalog` | `lab.catalog` shows the full catalog. `lab.order` sees active tests. |
| `POST /catalog`, `PATCH /catalog/{id}` | `lab.catalog` creates a test definition or sets its active status. New versions of a definition use a new code. |
| `GET /encounters`, `POST /orders` | `lab.order` lists the doctor's assigned visits and requests catalog tests for those visits. Creation requires a stable `requestKey` for retries. |
| `GET /technicians` | `lab.coordinate` lists active, explicitly granted technicians in the current hospital. |
| `GET /orders` | `lab.coordinate`, `lab.technician`, `lab.verify`, `lab.doctor`, or `lab.patient`. Supports `after`, `stage`, and `patientId`. The requested filter further restricts the authoritatively scoped directory. |
| `POST /orders/{id}/collect`, `POST /orders/{id}/assign` | `lab.coordinate`. Requires the current `version` and a hospital-unique specimen `accession` or eligible technician `membershipId`, respectively. |
| `POST /orders/{id}/result` | `lab.technician` with the assignment, current `version`, and `result`. Edits are allowed until verification. |
| `POST /orders/{id}/verify`, `POST /orders/{id}/finalize` | `lab.verify`, current `version`, and an account different from the result author. Verification locks the result. Finalization releases the report. |
| `GET /orders/{id}/report.pdf` | `lab.doctor`, `lab.patient`, or `lab.verify`. Requires access to the finalized report. Returns a private PDF attachment with no caching. |

Catalog, technicians and encounter lists accept an `after` cursor. The workflow advances from requested to collected, in testing, result entered, verified and finalized. The application records the reported value, units and reference range and performs no diagnostic interpretation.

## Pharmacy and inventory endpoints

The base path is `/tenant/pharmacy`. Requests require the verified membership assertion header. Mutations also require origin and CSRF checks.

| Endpoint | Permission and behavior |
| --- | --- |
| `GET /medicines` | `inventory.view`. Lists medicines, stock units, sale pricing, availability status, and low-stock thresholds. |
| `GET /prescribing-catalog` | Accepts `X-MedAxis-Prescribing-Action` set to `medical_records.create` or `medical_records.amend`. Returns active product identifiers, codes, and labels to authorized prescribers. |
| `POST /medicines`, `PATCH /medicines/{id}` | `inventory.manage`. Creates a product or changes its sale price, low-stock threshold, and active status. Product identity and prescription classification stay fixed. |
| `GET /suppliers`, `POST /suppliers`, `PATCH /suppliers/{id}` | `inventory.manage`. Manages the hospital's supplier directory. |
| `GET /batches` | `inventory.view`. Lists batch balances, expiry and quarantine. Supports the `medicineId` and `expired=true` filters. |
| `GET /alerts/low-stock` | `inventory.view`. Lists active medicines at or below their threshold using unexpired, unquarantined stock. |
| `GET /movements` | `inventory.view`. Lists the append-only ledger, optionally filtered by `kind` or `batchId`. |
| `POST /purchases` | `inventory.manage`. Posts supplier, batch, expiry, quantity, unit cost and purchase reference. |
| `POST /sales` | `pharmacy.sell`. Posts an eligible batch and quantity at the hospital's catalog price. |
| `GET /prescriptions/{id}`, `POST /dispenses` | `pharmacy.dispense`. Reviews the effective signed prescription and posts the selected matching batch and authorized quantity. |
| `POST /returns` | `pharmacy.return`. Posts a reasoned return against a prior sale or dispense. Returned units enter quarantine. |
| `POST /adjustments` | `inventory.adjust`. Posts a reasoned increase or decrease of available stock or disposal from quarantine. |

Directory endpoints accept an `after` cursor. Ledger mutations require a client-generated 24-hex-character `key`. Reusing it for the same payload returns the original movement, and reuse with a different payload returns 409. Prices and costs are stored as integer currency minor units. The batch remains eligible through its expiry date in the hospital's configured time zone. Stock, movement, and audit writes commit together.

## Billing endpoints

The base path is `/tenant/billing`. Every route verifies hospital membership with `X-MedAxis-Membership`. Mutation routes also require the existing origin and CSRF checks.

| Endpoint | Permission and behavior |
| --- | --- |
| `GET /patient`, `GET /patients/{id}/sources` | `billing.manage`. Finds a patient by exact `number` and lists their unbilled completed consultations, finalized lab orders or dispensed medicine by `kind`. |
| `GET /invoices`, `GET /invoices/{id}` | `billing.view`. Lists invoices and details, including independently paginated payments and refunds. |
| `POST /invoices` | `billing.manage`. Issues an invoice against verified patient sources with a fixed discount. Medicine charges use the recorded dispensing unit price and quantity. |
| `POST /invoices/{id}/payments` | `billing.manage`. Records an external payment, payment method and optional reference. Caps the amount at the outstanding balance. |
| `POST /invoices/{id}/refunds` | `billing.refund`. Records an external refund against a payment on the same invoice. Requires a reason, limits cumulative refunds to the original amount and reopens the corresponding balance. |
| `GET /invoices/{id}/payments/{paymentId}/receipt` | `billing.view`. Returns the receipt data for rendering and printing. |
| `GET /revenue` | `billing.view`. Reports receipts, refunds and net revenue by currency for a hospital business `date`, defaulting to today. |

All persisted amounts are integer currency minor units. Write requests include a stable 24-hex-character `key`. A retry with the same key and validated payload returns the existing record. The source, invoice balance, settlement record and audit writes are guarded by transactions and unique indexes. Printed receipts display the original payment and currently recorded refunds.

## Signed-in hospital settings

`GET /tenant/settings` and `PUT /tenant/settings` require `settings.manage` and the active `X-MedAxis-Membership` assertion. The read returns the configured time zone, locale, and currency, with the same defaults as platform settings for older hospitals. The write updates the existing tenant-owned `HospitalSettings` record and records a hospital audit event in the same transaction. The workforce endpoints verify a membership assertion when supplied, preserving existing authenticated clients. The signed-in browser always sends it.

## Workspace overview and care endpoints

| Endpoint | Permission and scope |
| --- | --- |
| `GET /platform/overview` | `platform.reports.view`. Returns platform-wide hospital and subscription counts. |
| `GET /tenant/overview` | `workspace.view`. Returns hospital counts only for modules the active membership can access. |
| `GET /tenant/care/queue` | `vitals.view`. Lists active assignments for the selected nurse in the active hospital. |
| `GET /tenant/care/visits/{id}/vitals` | `vitals.view`. Reads observations for an actively assigned visit. |
| `POST /tenant/care/visits/{id}/vitals` | `vitals.create`. Records measurements on an actively assigned visit. A 24-hex-character request key makes submission retries safe. |
| `GET /tenant/care/doctor/visits/{id}/vitals` | `medical_records.view`. The doctor must be assigned to the visit. |
| `GET /tenant/care/doctor/visits/{id}/nurses`, `GET /tenant/care/doctor/visits/{id}/assignments` | `medical_records.create`. The assigned doctor sees eligible or currently assigned nurses from the same hospital. |
| `PUT /tenant/care/doctor/visits/{id}/assignments` | `medical_records.create`. The assigned doctor sets `membershipId` and `active`. |

Tenant requests require the current `X-MedAxis-Membership`; writes also require the existing CSRF and origin checks. Care lists accept an `after` cursor. Vital observations are append-only and use server timestamps. The server validates numeric field types and units and records observations without diagnostic interpretation. Audits store actor, event and record identifiers.

## Reporting and notification endpoints

| Endpoint | Permission and behavior |
| --- | --- |
| `GET /tenant/reports/{kind}` | `reports.view`. Kinds are `registrations`, `appointments`, `revenue`, `laboratory`, `stock`, and `performance`. Accepts paired inclusive `from` and `to` business dates for a maximum 31 days. Stock is a current snapshot. |
| `GET /tenant/reports/{kind}/export.csv` | Requires both `reports.view` and `reports.export`. Recomputes the scoped report and audits the download. String cells are quoted and spreadsheet formula prefixes are neutralized. |
| `GET /platform/reports` | `platform.reports.view`. Returns fleet aggregates without hospital patient data. |
| `GET /tenant/notifications`, `PATCH /tenant/notifications/{id}/read` | Requires an active selected membership and the alert's current permission. Returns only that recipient's inbox entries or marks one owned entry read. |
| `GET /platform/notifications`, `PATCH /platform/notifications/{id}/read` | `platform.reports.view`. Uses the platform recipient's own inbox. |

Tenant routes verify the `X-MedAxis-Membership` assertion. Notification read-state changes also check origin and CSRF. Inboxes support the `after` cursor. Exported data and inbox responses use no-store HTTP caching.

## Privileged authentication and attachment key rotation

`POST /auth/passkey/begin` starts registration or verification on an authenticated, CSRF-protected session. `POST /auth/passkey/finish` consumes its bound challenge and rotates the session after successful user-verifying WebAuthn authentication. Production requires verified passkeys for privileged API access. Sensitive mutations and CSV exports require recent verification. Workforce mutations require the active `X-MedAxis-Membership` header. Older attachment records use the configured legacy key, while new production uploads require an active key ID.
