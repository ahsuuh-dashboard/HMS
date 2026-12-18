# Local MedAxis role testing

[Sign in](http://127.0.0.1:5180/auth/sign-in). Every account below uses the local-only synthetic password `synthetic-admin-password`. Select **Synthetic Alpha** after signing in as a hospital user. The hospital administrator can also select **Synthetic Beta** to check isolation. This fixture uses a separate temporary MongoDB replica set. Sign out before switching roles, or use separate browser profiles.

| Role | Email | What to try |
| --- | --- | --- |
| Super Admin | `platform@admin-smoke.example` | Platform overview, hospital directory, onboarding, status, subscriptions |
| Hospital Admin | `staff@admin-smoke.example` | Overview, departments, role permissions, staff and hospital settings, Alpha/Beta isolation |
| Receptionist | `reception@medaxis.test` | Register a patient, book an appointment, check in a patient |
| Doctor | `doctor@medaxis.test` | Open a visit, write and sign a note or prescription, assign nursing care, request lab tests |
| Nurse | `nurse@medaxis.test` | Open the assigned visit and record observations |
| Pharmacist | `pharmacist@medaxis.test` | Look up the signed prescription, dispense stock, record a return |
| Inventory manager | `inventory@medaxis.test` | Manage catalog and supplier records, receive a purchase and inspect the ledger |
| Stock adjuster | `stock-adjuster@medaxis.test` | Record a reasoned stock adjustment or dispose of quarantined stock |
| Lab catalog manager | `lab-catalog@medaxis.test` | Add or retire a catalog test |
| Lab coordinator | `lab-coordinator@medaxis.test` | Record specimen collection and assign a technician |
| Lab technician | `lab-tech@medaxis.test` | Enter a result for a preassigned test |
| Lab verifier | `lab-verifier@medaxis.test` | Verify and finalize the result as an independent account |
| Patient | `patient@medaxis.test` | Use the account page's laboratory link to open a finalized report |
| Accountant / cashier | `cashier@medaxis.test` | Find a patient, invoice completed services, record a partial payment and print a receipt |
| Refund approver | `refund@medaxis.test` | Find the paid invoice and record a refund against the original payment |
| Reporting analyst | `reporter@medaxis.test` | Filter reports and download a CSV |

## Suggested walkthrough

The role preview enables public booking at [MedAxis services](http://127.0.0.1:5180/). This workspace also has a separate [public booking preview](http://127.0.0.1:5181/). Submit a request with synthetic contact details, then sign in as the receptionist on the same preview and open **Booking requests** under Synthetic Alpha. Use the displayed reference to find the request and close it after follow-up.

1. Use patient number **DEMO-1001**. The doctor starts with a completed visit and a signed prescription. The nurse starts with an active assignment to that visit.
2. Start in the lab technician queue to enter a result. Switch to the verifier to verify and finalize it, then switch to the patient to download the finalized report.
3. In Pharmacy, use prescription ID `000000000000000000001001`. The seeded product has an unexpired batch with 50 units and the prescription authorizes 3 units.
4. As cashier, look up `DEMO-1001` and create an invoice using the completed consultation, finalized lab test, or a posted dispense. Record a payment, then switch to the refund approver.
5. Check **Synthetic Beta** as hospital administrator. Alpha’s seeded patient and workflows should stay in Alpha.

Use only synthetic records. The preview stubs hospital invitation delivery. Staff invitation mail, password reset delivery, live malware scanning, production passkey enforcement, and scheduled notification processing require additional configured services or test fixtures. The original localhost preview remains separate.
