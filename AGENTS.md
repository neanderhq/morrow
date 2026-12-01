# Project setup

Read `README.md` for runtime versions and existing development/check/build commands.

## Development setup

This app targets Neander. Use the supported managed Neon, Firebase Auth and SES
services from `.neander/compose.yaml`. Morrow owns staff roles, app sessions and
recruiting data. Firebase owns passwords. The normal preview supplies the
database, auth and email bindings. See [development](docs/development.md) for
local test fixtures, and [limitations](docs/limitations.md) before broadening
product scope. Keep local test credentials outside Git.

Use the pinned Node and pnpm, `pnpm install --frozen-lockfile`, `pnpm verify`
and the built-image `pnpm test:production` suite with its disposable database,
Auth emulator and SES fixture. Preserve the database-free `/api/health`, the
Compose v2 requirements and the existing Drizzle migration history. Report local
fixture checks independently of managed preview and published acceptance.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
