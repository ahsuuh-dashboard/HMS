# System architecture

## Application boundaries

- `apps/web` hosts React, strict TypeScript, Vite, Tailwind CSS, shadcn/ui, React Router, TanStack Query, TanStack Table and React Hook Form. Routes compose features and shared components. Services own transport calls.
- `apps/api` hosts Node.js, Express, strict TypeScript and Mongoose. A module owns its routes, schemas, policies, services and repositories. Services coordinate transactions and repositories enforce scope. Central middleware handles request IDs, validation responses and errors.
- `packages/shared-types` and `packages/shared-validation` expose transport contracts and Zod schemas. Database models and authorization policy remain server-side. Use npm workspaces as the initial monorepo setup.
- Workers consume durable job records. Object storage holds private documents. Integrate delivery providers through server-side adapters. Use an outbox for side effects initiated by a committed transaction. Handlers deduplicate using stable event IDs and reread current tenant state.

## Request flow

1. Express loads the server-side session and verifies account status and CSRF for unsafe cookie-authenticated operations.
2. Platform routes require a platform account and a platform permission. Tenant routes require a hospital account, an active membership and an active hospital. The session holds the selected membership. The membership selector is a candidate identifier whose ownership is checked before activation.
3. The route validates input and checks action permission. The service applies record-level rules. The repository takes required server-derived context and includes its `hospitalId` on query filters, writes, joins, upserts and aggregates.
4. Responses return explicit projections. Audit events use the same verified context. Cache keys, file metadata and jobs carry the trusted tenant scope. Membership changes clear prior tenant queries and cancel in-flight requests.

## Tenancy storage

| Approach | Benefits | Costs and controls |
| --- | --- | --- |
| Shared database and collections | One schema and index rollout, simpler fleet management and efficient aggregate reporting | Application query mistakes have a broad blast radius. Every tenant query needs a mandatory scope, compound indexes and boundary tests. Tenant-specific restore requires selective recovery and reconciliation. |
| Database per hospital | Smaller database-level blast radius with dedicated credentials. Supports dedicated restore or residency arrangements. | More connections, index and migration rollouts, routing complexity, monitoring overhead and fleet-wide reporting work. |

Start with shared collections. Centralize repository scope and tenant jobs, require same-tenant references, and use only explicitly approved aggregate projections in platform services. Consider dedicated databases when residency, recovery, contract or measured resource contention requires them. Document hospital settings as typed, versioned tenant data. Keep secrets in managed configuration and use explicit locale, time zone and currency settings for workflows that depend on them.

Prefer a browser-facing same-origin API proxy in production to simplify cookie and CSRF handling. Validate hosting topology, vendor capabilities and recovery design before staging.

## Signed-in administration

The platform and tenant administration routes load the server session and use feature service modules with validated responses. Tenant query keys include the account, verified hospital and membership. The live browser sends the selected-membership assertion on workforce and settings calls, and account selection clears prior query state. The original synthetic platform, hospital and design previews are development-only. Module routes for patients, scheduling, clinical records, laboratory, pharmacy and billing continue to use their own authorized APIs.

## Public services and booking requests

The public site lives at `/`. Set `PUBLIC_BOOKING_HOSPITAL_CODE` to one active hospital code and `PUBLIC_BOOKING_SERVICES` to its comma-separated service keys from `.env.example`. Until these are configured and the hospital is active, the site displays example services with the request form disabled. Use the same public origin for the site and API proxy. The server resolves the configured hospital itself and validates its status and available services. The browser supplies a retry key, while MongoDB enforces uniqueness per hospital. Public reads and submissions use separate persistent IP rate limits.

The scheduling queue at `/scheduling/requests` requires the existing `appointments.create` grant and an active membership. Staff contact patients from the queue, arrange a date and time using the existing appointments workflow, and close the request. Closing a request records completion of follow-up. The receipt confirms the request was stored. Staff confirm scheduled appointments directly.

The booking request collection stores patient name, email, phone, service and timestamps in the hospital's private MongoDB records. Audit events record staff queue reads and closures without including contact details. Include the collection in hospital backup and restore processes, and apply the hospital's retention policy to open and closed requests. Illustrative photography remains local to the web application. Review service availability and approved patient-facing copy before enabling the form for a hospital.
