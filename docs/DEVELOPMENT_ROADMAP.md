# Development roadmap

Each phase requires owner approval and ends with verification, a status update and one proposed next phase. Architecture planning precedes project initialization.

| Phase | Deliverable and dependency | Exit evidence |
| --- | --- | --- |
| 0 | Monorepo, API/web scaffolds, shared contracts, tooling, MongoDB connection and health routes | Install, start both apps, verify health and database configuration, run tests, type checks, lint and builds |
| 1 | Design system using Phase 0 web shell | Component preview, responsive visual review and keyboard checks |
| 2 | Super Admin frontend using shared components | Clearly marked demo workflows and state checks |
| 3 | Hospital Admin frontend using shared components | Tenant navigation and permission-oriented UI states |
| 4 | Authentication, membership, tenant enforcement, RBAC and audit foundations | Session lifecycle, role and isolation checks pass before clinical work |
| 5 | Hospital onboarding, suspension, subscription and settings on Phase 4 | Verified platform-only access, retry-safe initial admin provisioning and audit |
| 6 | Staff, roles and departments on hospital and identity foundations | Invitation lifecycle and delegated permission tests |
| 7 | Patient management on scoped repositories and workforce permissions | Directory projection, history, pagination and access checks |
| 8 | Doctors and appointments using staff and patient records | Availability, transitions and simultaneous booking checks |
| 9 | Clinical records and prescriptions using patient and visit context | Signed versions, amendments, attachment and clinical access checks |
| 10 | Laboratory using orders, patients and clinical context | Verification, report access and workflow checks |
| 11 | Pharmacy and inventory using prescriptions and scoped stock | Movement reconciliation, concurrent dispensing and expiry checks |
| 12 | Billing using consultation, laboratory and medicine charges | Payment/refund transactions, retry safety and reconciliation |
| 13 | Frontend/API integration using shipped module contracts | Persistent end-to-end workflows and confirmed UI states |
| 14 | Role workspaces using live authorization and module data | Role-specific navigation and API enforcement |
| 15 | Reports and notifications using scoped jobs and delivery adapters | Source reconciliation, tenant isolation and delivery retries |
| Release preparation | Security review, approved remediation, staging and pilot | Review closure, restore drill, operational acceptance and separate deployment approval |

## Decisions to confirm

| Decision | Working assumption | Resolve by |
| --- | --- | --- |
| Brand | MedAxis is a placeholder | Design approval |
| Identity | One account type per identity. Staff can hold several hospital memberships and select one at a time. | Phase 4 |
| Geography and configuration | One initial operating jurisdiction, currency and time zone configurable per hospital. | Before collecting patient data or finalizing billing and scheduling rules |
| Clinical access | Care relationship is required. Define who assigns access, signs records, verifies lab results and handles exceptional access. | Before Phase 9 and Phase 10 workflows |
| Providers and hosting | Prefer a same-origin browser/API topology, private object storage and pluggable delivery providers. | Before provider integration or staging commitments |
| Recovery and governance | Define retention schedules, residency, recovery point and recovery time targets, and approval ownership. | Before staging with sensitive data or production |
| Pilot scope | Start with one hospital using synthetic records. Define pilot acceptance and real-data rollout with the owner. | Before deployment |
