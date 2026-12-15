# Production-equivalent security verification

This runbook describes evidence to collect in an approved staging environment with synthetic records. The repository includes a reference Nginx configuration under `ops/nginx-medaxis.conf.example`. Review it against the approved topology before use. For the single loopback proxy in the example, use an HTTPS `PUBLIC_ORIGIN`, bind Express to loopback, and set `TRUST_PROXY_HOPS=1`. Use a different setting only after documenting and testing the actual proxy boundary. Keep the application port private. Verify that each trusted proxy replaces incoming forwarding headers and that the public hostname is fixed.

## Authentication and attachment key checks

Enroll at least two approved user-verifying authenticators for privileged accounts where the operating policy permits. Generate a 32-byte random base64url enrollment code outside the shell history and supply it to the operator process through `MEDAXIS_PASSKEY_VOUCHER`. After verifying the account owner, run `npm run passkey:access -w @medaxis/api -- enroll <user-id>` against the approved environment and convey the code over a verified independent channel. Enrollment codes expire after 15 minutes and are consumed once. The command revokes existing sessions. For a lost authenticator, use `recover` instead of `enroll` only after the required identity verification and approval. Recovery removes registered passkeys and revokes sessions.

Keep attachment encryption keys in approved secret storage. `CLINICAL_ATTACHMENT_KEYS` maps stable key IDs to base64-encoded 32-byte keys. `CLINICAL_ATTACHMENT_ACTIVE_KEY` selects the key for new writes. Preserve `CLINICAL_ATTACHMENT_KEY` for records stored before key IDs. Keep historical keys available for retained records and backups. Add the new key before changing the active ID, verify old and new file reads, and record the approved activation. Retirement of a historical key requires a separate retention review and restore verification. Verify the real scanner and queue limits with synthetic fixtures using the approved staging service.

## Ingress and recovery evidence

- Capture an approved ingress configuration and response headers for the sign-in page, API and downloads over HTTPS. Verify redirect policy, trusted proxy behavior, secure cookies, CSP, framing restrictions and MIME handling with ordinary staging requests.
- Record Atlas connection encryption, separate backup and restore roles, retention, key escrow, and the approved recovery point and time objectives using provider configuration evidence.
- Restore an encrypted backup into a dedicated, network-isolated synthetic environment. Disable production-facing delivery and jobs. Verify independent tenant reads, matching attachment hashes for legacy and current keys, signed chart history, invoice/payment/refund reconciliation, and continuity of audit records. Record the observed recovery duration and restore point.
- Configure a restricted, append-oriented collector for audit and operational events. Monitor job retry counts, request errors and scanner unavailability using sanitized identifiers. Verify retention and alert routing with an approved synthetic event.
- Verify credential history checks and release dependency results on the deployment repository and built image before approval. Reviewed source and local tests do not establish the deployment controls above.

## Request and revocation behavior

Shared tenant mutations acquire database write fences on the hospital, account and current session before resolving authorization. A conflicting suspension, credential reset, session rotation or workforce grant mutation is ordered by those writes. The in-progress request may complete if it wins that order. Subsequent requests revalidate current access. Existing specialized workflows retain their own authorization policies and write guards. Workforce mutations require the browser's selected-membership assertion.

Tenant reports use a five-second execution budget per aggregation, a 5,000-row limit and one active request per hospital per API process, with at most four active tenant report requests per process. Over-budget reports return an explicit error. Deployment-wide request budgets and monitoring require ingress verification.
