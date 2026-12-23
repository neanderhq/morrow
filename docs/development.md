# Development

Morrow uses Next.js App Router, React, Shadcn 1.0.0, Drizzle, PostgreSQL, tenant-scoped
Firebase Auth and SES. The supported target is Neander.

Use Node and pnpm as pinned in `mise.toml` and `package.json`.
`pnpm install --frozen-lockfile` installs project and verification dependencies.
`pnpm verify` checks the source and builds the production entry point. Neander
Preview prepares the services and applies committed migrations. Run the existing
production suite with an explicitly isolated test database and the configured
built image. It allocates an official Firebase Auth emulator and a local SES
receiver. See [testing](testing.md) for the fixture commands.

`.neander/compose.yaml` is the runtime contract. The existing
`BETTER_AUTH_URL` and `BETTER_AUTH_SECRET` binding names retain the public origin
and invitation-key continuity of existing installations. The runtime uses
Firebase for authentication. Existing credential hashes are recognized once to
enroll the same staff ID into the provisioned tenant. The app then clears the
old hash. Previously issued password reset links retain their expiry and can
set the new password once through Firebase. The optional
`TRUSTED_CLIENT_IP_HEADER` binding names the header Neander's load balancer sets
to the connecting address. Application limits read no other address header, and
staff sign-in prefers it; see [limitations](limitations.md). Use separately scoped
preview, published and verification services.

The template's minimum Neander release is 2026.12.1797524831. Releases before
2026.12.1797358504 reject the `NEANDER_AUTH_CREDENTIAL_MODE` binding, so neither
Preview nor Publish starts. Releases before 2026.12.1797524831 accept the recipe,
but their Preview cannot confirm the project owner for first setup.
`scripts/test_deployment_contract.py` checks the minimum against each binding.

Never point a local test at a deployed app's database or native auth tenant.

Run the tracked migration recipe on any fixture database before starting the
app. Omit the fictional seed to evaluate real first use from the root. Apply
schema changes through Drizzle with tracked migrations. The existing auth table
DDL is retained so memberships, invitations and audit records keep their IDs.

The supplied local PostgreSQL Compose file is a development fixture. If you use
it, choose an unused loopback port and a unique Compose project name. Use the
explicit file and remove only resources from your own disposable run.
