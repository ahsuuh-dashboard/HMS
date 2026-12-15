# Security requirements

## Identity and authority

Use Argon2id with deployment-tested parameters. Store opaque, hashed session credentials server-side. Use secure HTTP-only cookies with a deliberate SameSite policy, session expiry and rotation, and revocation on logout or credential reset. Use CSRF tokens and origin checks for unsafe cookie-authenticated requests. Rate-limit authentication and redemption paths. Give reset and invitation responses consistent public wording and store only token digests with expiring, atomic single-use redemption.

Derive the tenant from verified membership. Enforce permission and resource scope at the API and database. Block suspended users, memberships and hospitals. Revalidate privileged jobs and downloads at processing or delivery time. Protect platform routes and validate grant changes against delegation rules.

## Data and operations

Use HTTPS, managed encryption at rest and restricted service credentials. Validate attachment size, type and content. Keep uploads private and quarantined until cleared. Authorize access against application metadata. Use short expiry for private links and audit sensitive reads and exports. Avoid logging request bodies, credentials, reset URLs and patient details.

Keep tenant services, cache entries, reports, storage, jobs and audit views scoped. Prevent injection with allowlisted fields and server-built filters. Render user content as text by default and apply browser security headers. Restrict production logs and backup access. Monitor authentication failures, unexpected administrative changes, worker errors and backup health.

Define retention by record class, jurisdiction and contract before production. Establish encrypted backups, recovery targets and a restore drill with validated tenant data and reconciled audit records. Document on-call ownership, incident response, staff deactivation and periodic access reviews. Use synthetic data for development and verification.

## Release checks

Automate tests for session expiry and revocation, suspended accounts and tenants, tenant scoping, platform/tenant boundaries, permission changes, nested resource ownership and scoped files, reports and jobs. Verify booking concurrency, signed record immutability, laboratory transitions, stock invariants and financial idempotency. Review dependency health and deployment configuration before staging and record remediation with owners and verification.

## Account service implementation

Production cookies use the `__Host-` prefix, Secure, HttpOnly, Path=/ and SameSite=Lax. Development HTTP uses a distinct cookie name. Server sessions store a token digest, original expiry, account credential version, and optional membership. Rotation uses a compare-and-update against the previous token digest. Reset redemption updates the password and credential version atomically so previously issued sessions become invalid.

Verify proxy topology before enabling forwarded IP trust. The MongoDB rate-limit store uses atomically incremented fixed-window counters with expiration indexes. Application logic enforces session and reset expiry at request time. Authentication, platform, and hospital audit events use separate collections. The phase introduced audit infrastructure for later staff, permission, and hospital lifecycle mutations.
