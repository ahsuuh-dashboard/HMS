# Vercel staging

Use two Vercel projects connected to the same MedAxis repository and branch. Use an isolated Atlas database with synthetic records. Choose stable HTTPS frontend and backend domains before setting the environment variables. Branch-specific deployment URLs change, and the API matches write origins exactly.

| Project | Root directory | Framework | Environment |
| --- | --- | --- | --- |
| API | `apps/api` | Express on Node.js | `MONGODB_URI`, `PUBLIC_ORIGIN`, optional booking and SMTP settings |
| Frontend | `apps/web` | Vite | The API origin is set in `apps/web/vercel.json`. |

## Configure and deploy

1. Make the staging branch available to Vercel. Include source files outside the root directory in both projects' build settings so npm can use the repository lockfile and shared workspaces. Choose Node.js 24 or 26. The checked-in settings build the shared packages before the application.
2. In Atlas, provision an isolated staging database and a scoped database user. Configure connectivity from the intended Vercel project through approved network access. Use the staging URI as a sensitive API environment variable.
3. Set `PUBLIC_ORIGIN` in the API project to the exact frontend origin, for example `https://hms-staging.example.com`. Use the frontend address in the browser during testing. The application enforces HTTPS configuration and secure cookies on the Vercel API.
4. Deploy the API. Open its `/api/v1/health` and `/api/v1/ready` endpoints. A ready response confirms MongoDB initialization and a successful ping.
5. Deploy the frontend. Its checked-in rewrite forwards `/api/*` to `https://hospitalmanagementsystem-rouge.vercel.app`. Update the destination in `apps/web/vercel.json` if deploying with a different API project. Verify that any Vercel deployment protection lets the configured frontend proxy reach its API destination. Store provider secrets in the dashboard environment settings and keep them out of URLs and client builds.
6. Provision the first administrator with the existing `npm run bootstrap:platform -w @medaxis/api` command from a trusted operator machine after building the API. Supply the staging URI and a unique staging password via private environment variables. Use the existing passkey enrollment and onboarding flow to create a synthetic hospital and receptionist account. The email invitation flow needs `SMTP_URL` and `SMTP_FROM` configured for an authorized test relay. Give the receptionist scheduling access through the hospital's role settings.
7. Set `PUBLIC_BOOKING_HOSPITAL_CODE` and `PUBLIC_BOOKING_SERVICES` in the API environment and redeploy that project. Use the synthetic hospital code and a comma-separated subset of the service keys in `.env.example`.

## Acceptance checks

- Open `/api/v1/health` and `/api/v1/ready` through the frontend origin. Confirm JSON responses and verify the frontend pages load at `/` and `/auth/sign-in` when opened directly.
- Submit a synthetic public booking and keep the reference. Verify the browser receives a receipt and the API returns the same reference when the same request is retried.
- Sign in at the frontend origin, select the test hospital, verify that its queue contains the request, and close it. Verify isolation with a second hospital or use a role without scheduling access to check access denial.
- Verify cookie forwarding, CSRF origin handling, and client IP rate limiting through the live rewrite before opening access to testers.

The Vercel entry point initializes MongoDB once per warm function instance. The continuous notifications worker still runs in the standalone API only. Hosted reminders need a separate scheduled worker. Clinical uploads still depend on an authorized scanning service and managed encryption keys. The staging checks above use only synthetic data.
