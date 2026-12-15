# Hospital Management SaaS

## Product and architecture

- Build a commercial multi-tenant Hospital Management System. The platform owner operates a separate Super Admin workspace. Each hospital manages its own users, patients, and operational and clinical workflows.
- Use React, strict TypeScript, Vite, Tailwind CSS, and shadcn/ui for the web application. Use Node.js, Express, strict TypeScript, Mongoose, and MongoDB Atlas for the API and database.
- Keep the web application, API, shared types, and shared validation in separate packages. Keep business logic in services and out of React presentation components. Avoid `any` and reuse existing components and services.
- Use Zod for API input validation and centralized API error handling. Keep credentials and secrets out of source code, commits, and logs.

## Authentication, authorization, and tenancy

- Implement secure authentication with Argon2id password hashing, secure HTTP-only cookies, session expiry and rotation, revocation, CSRF protection, login rate limiting, and expiring password reset tokens.
- Enforce permissions on the server with centralized authorization. Model platform administrators independently from hospital roles. Use explicit hospital memberships for users who can access multiple hospitals and validate account, membership, and hospital status before granting access.
- Include `hospitalId` on every tenant-owned record. Derive the active tenant from a verified membership. Treat tenant identifiers supplied by clients as untrusted input.
- Require tenant context for tenant operations and include it in database filters for reads, writes, updates, and deletes. Apply the same scope to searches, exports, reports, file access, and background jobs.
- Apply least privilege. Assign clinical access according to clinical responsibilities and treat hospital administration as a separate permission set.
- Audit sensitive administrative actions and access to sensitive records. Exclude passwords, tokens, and unnecessary medical data from audit logs.
- Use private storage and access checks for medical documents. Document backup, restore, retention, and recovery requirements.
- Use synthetic data for development and tests and label demo data. Production workflows require real persistence and must reflect confirmed outcomes.

## Design

- Use a light enterprise healthcare interface with navy, teal, white, and neutral gray. Use Inter or Geist and Lucide React icons.
- Share design tokens and components for spacing, borders, modest corner radii, tables, and forms. Use restrained shadows and transitions. Reserve charts for operational questions.
- Support desktop, tablet, and mobile layouts. Provide keyboard access, visible focus, accessible contrast, and clear loading, empty, error, validation, and success states.
- Avoid decorative gradients, glass effects, oversized cards, and emoji icons.

## Strict human approval gate

- The project owner must explicitly approve each phase by scope before implementation starts. A general project goal or planning request does not authorize implementation. Approval applies to the named phase only.
- Inspect existing files and read the relevant architecture documents before coding. For substantial changes, explain the implementation plan, dependencies, and relevant security risks. Explain structural changes before making them.
- Work within the approved scope and preserve existing functionality. Ask before expanding scope, making destructive changes, overwriting existing work, running migrations that affect data, deploying, publishing, pushing to Git, or using paid services.
- When implementation is complete, run the applicable tests, type checks, lint, and builds. Add coverage for authentication, RBAC, and tenant isolation when those features are introduced. Review the change set and substantiate completion claims with verification results.
- Update `PROJECT_STATUS.md` and relevant documentation. Report actual changes, files affected, database and API changes where applicable, commands and results, and unresolved issues.
- Propose exactly one next phase with its scope and ask “Do you approve proceeding with [phase name]?” Stop and await approval before starting it. Reporting, answering questions, and fixing defects within the approved scope may continue.
