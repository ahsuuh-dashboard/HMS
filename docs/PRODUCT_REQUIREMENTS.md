# Product requirements

MedAxis is the working name for a commercial hospital management SaaS. The platform owner operates a separate workspace for onboarding, subscriptions and aggregate platform operations. Hospital staff work in an authorized hospital context. A hospital is the initial tenant boundary. Branch-level operations and a patient portal require later approval.

The module table identifies operators, workflows, pages and release evidence. Read it with the [models](DATABASE_SCHEMA.md), [API contracts](API_SPECIFICATION.md), [permission matrix](RBAC_MATRIX.md) and [phase dependencies](DEVELOPMENT_ROADMAP.md).

| Module | Operators and workflow | Pages | Acceptance evidence |
| --- | --- | --- | --- |
| Identity | All workforce users sign in, reset credentials, select an active membership and sign out | Sign in, reset, hospital picker | Expired and revoked sessions fail. Suspended accounts and memberships lose access. |
| Platform | Super Admin onboards hospitals and manages subscriptions, platform users, settings and audit | Overview, directory, create/detail, plans, users, audit, settings | Suspension blocks tenant operations. Onboarding is retry-safe. Platform metrics contain aggregates. |
| Workforce | Hospital Admin invites staff and manages departments, roles and hospital settings | Hospital dashboard, staff, departments, roles, settings | Invitations expire. Staff cannot grant permissions beyond their delegated authority. |
| Patients | Reception and care teams register, search and maintain patient profiles within their duties | Directory, registration, profile, edit, history | Patient numbers are hospital-unique. Directory responses use a minimal projection. |
| Scheduling | Reception manages appointments. Doctors and nurses view their authorized schedules and help process arrivals | Doctor directory, availability, appointment calendar, booking, queue | Simultaneous bookings leave only one reservation for a conflicting time slot. |
| Clinical | Doctors document visits, sign prescriptions and amend finalized notes. Nurses record vitals as assigned | Patient chart, visit editor, prescription print, attachments | Finalized entries remain intact with authorship and timestamped amendments. |
| Laboratory | Doctors request tests. Lab staff collect samples and record results. Authorized verifiers release reports | Catalog, work queue, result entry, verification, report history | Units and reference ranges are stored with the results. Final report access is scoped. |
| Pharmacy and inventory | Pharmacy and inventory personnel receive, transfer, adjust and dispense stock | Catalog, batches, suppliers, purchases, movement history, dispensing, alerts | Concurrent dispensing cannot oversell. Every stock change has a traceable movement. |
| Billing | Finance issues invoices, records partial payments, approves refunds and prints receipts | Invoices, payments, refunds, revenue, receipt | Retried payments produce one financial record. Balances reconcile. |
| Reports and notifications | Authorized staff review operational reports and receive configured alerts | Reports, export history, notification inbox, preferences | Report totals match source records. Jobs verify tenant context and delivery authorization. |

Every operational module needs authenticated, authorized workflows and tested tenant boundaries before live use. Demo records are synthetic and visibly labeled. Live patient data, jurisdiction-specific compliance sign-off, and operating targets require the decisions listed in the roadmap.
