# Compatibility patches

`patches/` is the source of truth for dependency declaration compatibility
fixes distributed with `@sunpcm/niu-auth`.

`compatibility.json` lists the exact `name@version` selector and review reason
for each patch. The Auth package build runs `scripts/compatibility-bundle.mjs`, which
derives the patch targets and normalized-LF SHA256 values and emits:

```text
packages/auth/dist/compatibility/manifest.json
packages/auth/dist/compatibility/patches/*.patch
```

The generated bundle is included in the `@sunpcm/niu-auth` tarball. It does not
record that tarball's own integrity, because that would create a circular
digest. The external release manifest binds the tarball SHA256/SRI.

Consumers verify the tarball against the external release manifest, extract the
bundle, then copy only the selectors needed by their own graph into the
consumer's `patches/` directory and `pnpm.patchedDependencies`. The
`seedConsumerLock` helper checks the selected entries against the reviewed
compatibility bundle and computes the hash of the patch bytes before writing
`patch_hash` lock metadata. That hash binds content; it does not establish
semantic compatibility and does not automatically accept or validate an
unknown consumer-supplied patch. The consumer still needs a real pnpm
install/frozen check and the applicable runtime and strict-type verification.

These patches are valid only for the exact `name@version` selectors recorded in
`compatibility.json` and the generated manifest. When an upstream dependency is
upgraded, its JavaScript, declaration layout and patch context must be reviewed
again. Regenerate the standard patch, rebuild the Auth bundle, bind the new
tarball through the external release manifest, and test a fresh consumer. Do
not carry a patch forward by changing only its selector or hash.
