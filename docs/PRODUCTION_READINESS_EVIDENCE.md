# Production readiness evidence

**15 December 2026, Asia/Karachi.**

**Release decision pending.** Local verification passed. Staging verification is blocked because the workspace has no approved staging endpoint, hosted service configuration, or access instructions. Work used synthetic data and loopback-only services.

| Control | Evidence collected locally | Evidence still required in staging |
| --- | --- | --- |
| HTTPS and ingress | The reference Nginx configuration was reviewed. An isolated Express instance with one trusted proxy hop returned HSTS on a forwarded HTTPS health request and returned the expected CSP, framing, MIME, referrer, and cache headers. A direct HTTP request omitted HSTS. | Approved hostname and ingress access, deployed TLS and redirect behavior, proxy trust boundary, web and download headers, and production secure-cookie behavior. |
| Atlas and tenant isolation | All 24 API tests passed against an isolated MongoDB replica set. The API returned 503 when its test readiness check indicated the database was unavailable. | Approved Atlas project and staging cluster, connection encryption and certificate verification, and synthetic tenant tests through the deployed API. |
| Encrypted recovery | The local suite confirmed legacy and historical attachment reads across active-key changes and a controlled failure when a historical key was unavailable. It also exercised billing reconciliation, clinical history, and audit persistence. | Approved synthetic backup, isolated restore target, authorized key access, reconciliation after restore, and observed recovery point and elapsed time. |
| SMTP | A temporary loopback relay refused STARTTLS. The application rejected the operation before submitting a message. | Approved staging relay and designated synthetic recipient, with evidence of successful authenticated delivery and relay failure handling. |
| Malware scanning | A loopback stand-in verified the application's scanner framing, clean and detection responses, and rejection of an unexpected response. | The deployed ClamAV service, approved synthetic scan fixtures and evidence for clean, rejected, and unavailable outcomes. |
| Audit and monitoring | The API suite verified audit persistence, worker retry state, and duplicate prevention. A retry produced a sanitized local diagnostic. | Restricted collector access, audit retention and delivery evidence, and an approved synthetic monitoring event with observed alert routing. |
| Dependencies | The standalone production `npm audit --omit=dev --json` completed and reported zero advisories for the current lockfile. | Release-image security scan and the dependency evidence for the actual staging build. |

To resume, provide the approved staging URL and the existing access instructions or secret-manager references for its services. A synthetic backup restore needs an explicitly identified isolated target. Record timestamps, scope, and observable outcomes. Keep credentials and key material out of the evidence record.

[MedAxis verification runbook](SECURITY_VERIFICATION.md) · [NGINX proxy configuration reference](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) · [Atlas backup and restore guidance](https://www.mongodb.com/docs/atlas/backup-restore-cluster/)
