# @sunpcm/niu-auth

本页只维护接口/使用说明；功能定义、架构与进度分别见 [README 统一导航](../../README.md)，不在这里维护验收结论。

Better Auth configuration factory and auth domain rules extracted from the
Nexty reference application. The root entry is plain Node ESM: no Next.js,
React, Drizzle, or PostgreSQL import. Better Auth's database adapter and all
environment/site/provider/mail/reward/Redis/clock/request-signal concerns are
injected by the composition layer.

## Install

```bash
pnpm add @sunpcm/niu-auth better-auth
```

`better-auth` is a required peer dependency. `react` is an optional peer
dependency needed only by the `/client` subpath; a plain Node server consumer
does not install React. The package does not bundle Next.js, Drizzle,
PostgreSQL, provider SDKs, or a database client.

## Imports

```ts
import { createAuth, createServerGuards, isBanActive } from "@sunpcm/niu-auth";
import { createAuthClientInstance } from "@sunpcm/niu-auth/client";
```

The `/client` subpath is the only entry that imports React.

## Distribution compatibility bundle

The published tarball also contains:

```text
dist/compatibility/manifest.json
dist/compatibility/patches/*.patch
```

The manifest is available as
`@sunpcm/niu-auth/compatibility/manifest.json`, whose package export resolves to
`dist/compatibility/manifest.json`. A normal package build materializes the
bundle after TypeScript emits `dist`; `prepack` reuses that build, so the
published tarball contains the same public artifact. The manifest records exact
dependency selectors, declaration-only target files and normalized LF SHA256
values. It does not record the producer tarball's own integrity; the external
release manifest binds that tarball SHA256/SRI.

A consumer that consumes release tarballs directly can verify and extract a
selected subset with the repository helper:

```bash
node scripts/compatibility-bundle.mjs extract \
  --tarball /path/to/sunpcm-niu-auth-<version>.tgz \
  --release-manifest /path/to/release-manifest.json \
  --out /path/to/consumer/compatibility
```

The command refuses a non-empty output directory unless it carries the helper's
ownership marker. It never deletes unrelated consumer files. Copy the extracted
patch files into the consumer's `patches/` directory, add their exact
`pnpm.patchedDependencies` selectors, and regenerate the consumer lock so the
real `patch_hash` is recorded.

The bundle is an exact-version compatibility layer for declarations, not a
general semver widening. The authoritative selectors and targets are the
package's public compatibility manifest and the external release manifest.
When a patched dependency is upgraded, re-check its runtime source and `.d.ts`,
regenerate the standard patch, rebuild the producer tarball, and rerun a fresh
strict consumer. A helper can compute a selected patch's content hash, but that
hash does not establish semantic compatibility and cannot authorize an unknown
consumer patch automatically.

## Composition

`createAuth` takes every environment/site/provider/mail/reward/Redis/clock/
request-signal concern as an explicit dependency and never reads `process.env`.
The following are enforced at assembly:

- `secret` must be a non-empty string.
- `baseURL` defaults to `site.url` when omitted.
- `billing` is required and must be `null` when billing is disabled. The
  `organization` and `billing` capabilities reject a missing billing port; the
  `organization` plugin additionally requires `mail.sendOrganizationInvitation`.
- `magicLink` / `emailOTP` require `mail.sendMagicLink` /
  `mail.sendVerificationOtp` respectively.
- `site` and `capabilities` are snapshotted per instance.

The `AuthPolicyStore` only covers identity/member/invitation reads. Billing
queries (`AuthBillingPort`) are injected separately and never imported from the
Commerce implementation.
