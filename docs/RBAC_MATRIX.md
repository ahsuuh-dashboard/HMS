# RBAC matrix

Authorization requires an active identity, matching account type, authorized context, a named permission and any applicable record-level policy. All permissions below are proposed grants. Individual grants are explicit. The grouped entries summarize related permissions and confer no wildcard privileges.

| Module | Permission groups and baseline roles | Conditions |
| --- | --- | --- |
| Identity | Authenticated users manage their own sessions. Hospital users select their own memberships. | Check status on each request and revalidate on selection. |
| Platform | Super Admin holds `platform.hospitals.view`, `platform.hospitals.manage`, `platform.subscriptions.manage`, `platform.users.manage`, `platform.audit.view`, `platform.settings.manage` and `platform.reports.view`. | Platform accounts access platform records and approved aggregates. |
| Workforce | Hospital Admin holds `staff.manage`, `departments.manage`, `roles.manage`, `settings.manage` and `audit.view`. | Only delegate explicitly grantable tenant permissions the actor holds. Protect the final active administrator. |
| Patients | Reception holds `patients.view`, `patients.create` and `patients.update`. Doctors and Nurses hold `patients.view` for assigned care. | Separate directory and clinical fields. Scope administrative history by responsibility. |
| Scheduling | Reception holds `appointments.view`, `appointments.create` and `appointments.manage`. Doctors and Nurses hold `appointments.view` and role-specific transition permissions. Hospital Admin holds `doctors.manage`. | Apply assignment and transition rules. Booking may use a restricted doctor directory projection. |
| Clinical | Doctors hold `medical_records.view`, `medical_records.create`, `medical_records.sign` and `medical_records.amend`. Nurses hold `medical_records.view` and `vitals.create`. | Verify care relationship, assignment, authorship and signing policy. Inherit attachment and print access from the linked record. |
| Laboratory | Doctors hold `lab.orders.create` and `lab.reports.view`. Lab Technicians hold `lab.samples.manage` and `lab.results.create`. Designated laboratory staff hold `lab.catalog.manage`, `lab.results.verify` and `lab.reports.finalize` where assigned. | Limit access by workflow assignment. Decide verifier independence before implementation. |
| Pharmacy and inventory | Pharmacists hold `pharmacy.dispense` and `inventory.view`. Designated stock staff hold `inventory.manage`. | Expose prescription details needed for dispensing. Require adjustment authority and a reason. |
| Billing | Accountants hold `billing.view` and `billing.manage`. Designated finance approvers hold `billing.refund`. | Enforce the same currency and record access on receipts and refunds. |
| Reports and notifications | Hospital Admin has access to approved operational aggregates. Accountants may view finance reports. Other roles may view explicitly assigned reports. Users manage their own notification preferences. | Require `reports.view` plus the report policy. Exports additionally require `reports.export`. |

Use centralized action checks and service-level resource policies. Hospital Admin has no automatic clinical grant. Permission changes take effect on subsequent requests. Route and navigation visibility follows server-provided capabilities for the active context. Audit grant changes and test forbidden operations for every protected endpoint.

Phase 4 uses `workspace.view`, `workspace.preferences.view` and `workspace.preferences.manage` in the verified hospital context, and `platform.reports.view` for the platform context route. A hospital role grant must match both the active hospital and the global hospital permission catalogue. Platform checks use a separate grant collection and only accept platform permission keys. The web workspace demos remain independent from these live grants until API integration.

Phase 6 permits delegation of workspace access, membership preferences, staff management, department management and hospital settings when the actor holds each grant. The initial administrator role and `roles.manage` are reserved. Assigning a role through an invitation or staff update requires both `staff.manage` and `roles.manage`.

Patient directory, profile, history, creation, edits and status changes use distinct permissions. The protected role for newly onboarded hospital administrators receives these administrative permissions. A legacy hospital can enable the same grants through the operator command. Clinical privileges require their own policy and grants.

Scheduling uses separate doctor view and management permissions and appointment view, creation and management permissions. The initial hospital administrator role receives the operational scheduling grants. Delegation follows the existing hold-and-allowlist rule. These grants cover scheduling and confer no clinical record permissions.

Phase 9 clinical grants require an explicit dedicated doctor role and an active doctor membership. The affected visit must be assigned to that doctor. Signing and amendment also require authorship. Clinical grants stay outside workforce delegation. The operator command can revoke them from the dedicated role.

Phase 10 laboratory grants bind directly to a verified hospital membership and account. Workforce role delegation cannot grant laboratory access. A database operator selects one profile per membership.

| Profile | Laboratory scope |
| --- | --- |
| Catalog | Define and retire or reactivate catalog tests for the hospital |
| Doctor | Request tests from assigned encounters and view those orders and finalized reports |
| Coordinator | Track specimens and assign same-hospital technicians. Result values are withheld. |
| Technician | View assigned tests and enter or revise results before verification |
| Verifier | Verify and finalize results for the hospital. The result author cannot verify or finalize their own work. |
| Patient | View only finalized reports for the explicitly linked same-hospital patient record |

Phase 11 grants pharmacy access to an active staff membership through the operator command. Workforce role delegation cannot grant pharmacy or inventory permissions. The inventory profile manages products, suppliers and receipts. The adjustment profile can post stock corrections and quarantine disposal with a reason. The pharmacist profile can review the dispensing details of effective signed prescriptions and record sales, fills and returns. Each profile has inventory read access. Prescribers use their existing clinical grants to select catalog products and sign authorized quantities.

Phase 12 grants billing permissions to designated non-administrator staff roles. The operator selects a dedicated role used by one hospital membership. The cashier profile grants `billing.view` and `billing.manage`, the refund profile grants `billing.view` and `billing.refund`, and the viewer profile grants `billing.view`. Workforce delegation excludes these permissions. Billing exposes the patient identity and service information needed to issue and reconcile charges. Clinical notes, prescriptions, and lab results are outside the billing projection.

Phase 14 exposes permission-derived landing pages in one application. The labels help navigate to available workflows. API privileges continue to come from server-verified grants and resource checks. Nursing uses separate `vitals.view` and `vitals.create` permissions on a designated staff role, plus an explicit active encounter assignment by its doctor. Nursing grants do not confer access to notes, prescriptions or attachments. The assigned doctor can review recorded observations in the clinical visit.

Phase 15 grants hospital aggregate report access through `reports.view` and requires `reports.export` for CSV downloads. These grants are managed by the operator and excluded from workforce delegation. Platform aggregate access uses `platform.reports.view`. Inbox access requires the addressed account, active hospital membership for tenant alerts, and the alert's required permission at read time. Workers also revalidate these grants before publishing notifications.
