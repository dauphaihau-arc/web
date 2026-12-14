# Arc Web Agent Instructions

This directory contains the Nuxt web monorepo.

## Before Editing

1. Determine whether the work belongs to seller, admin, storefront, or a shared workspace package.
2. Read `agent-skills/README.md`, then load only the focused guidance needed for the change.
3. For UI work, inspect the nearest existing page, component, and app pattern before adding new structure.
4. For cross-app behavior, check the shared packages before duplicating logic between seller and storefront.

## Guidance Router

The canonical web guidance index is `agent-skills/README.md`.

Load only the files relevant to the task:

- File placement or app/domain/shared ownership: `agent-skills/src-structure.md`
- Cross-domain and shared package boundaries: `agent-skills/domain-boundaries.md`
- UI conventions: `agent-skills/ui-conventions.md`
- Behavior changes and bug fixes: `agent-skills/testing.md`

## App Ownership

- Seller app: `apps/seller/`
- Admin app: `apps/admin/`
- Storefront app: `apps/storefront/`
- Shared workspace packages: `packages/`

Prefer shared packages for stable cross-app contracts and primitives. Keep
app-specific workflows in the owning app.

## API Types

API request and response types come from the generated module under
`packages/schemas/src/api/generated/`. Never edit generated files.

```bash
pnpm generate:api-types
pnpm generate:api-types -- --check
```

- Regenerate after `@dauphaihau-arc/api-spec` changes; do not hand-fix types.
  Installing the package needs `NODE_AUTH_TOKEN` with `read:packages` for the
  `dauphaihau-arc` scope (see `.npmrc`).
- `.github/workflows/contract-update.yml` proposes contract upgrades. It runs
  daily with the repository `GITHUB_TOKEN`, and is also dispatched after stable
  API-spec publishes. It resolves the newest stable published version, pins it
  exactly, regenerates the types, and opens a PR titled
  `chore(deps): adopt contract <version>`. The API dispatch uses a
  `WEB_CONTRACT_DISPATCH_TOKEN` secret there; the daily schedule remains the
  fallback. The pull request itself is opened with a fine-grained PAT
  (`CONTRACT_PR_TOKEN`, `Pull requests: write` + `Contents: read`) because the
  organization blocks `GITHUB_TOKEN` from creating pull requests.
  The `contract` CI job
  re-runs `pnpm generate:api-types -- --check` and the app jobs typecheck, lint
  and test. Prereleases are skipped; major bumps change generated types and
  need a review before merging. The workflow never merges or publishes.
- `@arc/enums` is hand-written and checked for conformance against the spec,
  not generated.
- From the repository root, `./scripts/verify api-types` runs the check.

## Verification

For all web checks:

```bash
pnpm check
```

For focused checks:

```bash
pnpm check:seller
pnpm check:admin
pnpm check:storefront
```

From the repository root:

```bash
./scripts/verify web
./scripts/verify seller
./scripts/verify admin
./scripts/verify storefront
```
