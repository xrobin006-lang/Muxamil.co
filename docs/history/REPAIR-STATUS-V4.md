# Muxamil.co Repair Candidate v4 — change log and verification notes

## What was updated

### React / source fixes
- Moved the `Field` helper in `src/components/work-guideline/admin/gmail-task.tsx` to module scope so it is not recreated during each `AdminGmailTask` render.
- Changed the `dirtyRef` synchronization to an effect, avoiding ref mutation during render while preserving the `beforeunload` unsaved-changes guard.
- Updated both Embla carousel wrappers to defer their initial capability-state synchronization to the next animation frame. Both `select` and `reInit` subscriptions are now removed during cleanup.

### Dependency security policy
The root `package.json` now pins the following transitive packages through npm `overrides` and Bun `resolutions`:
- `cross-spawn` `^7.1.2`
- `deepmerge-ts` `^8.0.0`
- `effect` `^3.22.1`
- `ws` `^8.23.2`
- `engine.io-client` `^6.6.9`
- `socket.io-adapter` `^2.5.9`
- Existing `engine.io` `^6.6.13` pin retained.

The realtime service package manifest also pins Engine.IO, Engine.IO client, Socket.IO adapter and ws in both npm/Bun override fields.

`minimatch` was not globally overridden because the dry-run showed the compatible `typescript-eslint` update chain resolving it to `11.0.13`; a global minimatch override could affect older consumers that intentionally use the 3.x API.

## Important limitations

- This environment could not reach `registry.npmjs.org` (`EAI_AGAIN`), so package downloads, npm lockfile regeneration, Bun lockfile regeneration and full runtime tests could not be performed here.
- `package-lock.json`, root `bun.lock` and `mini-services/realtime-service/bun.lock` are preserved from the uploaded V3 snapshot. They are intentionally not hand-edited because lockfile integrity hashes must come from the package registry.
- Run `npm install` in the project root and `bun install` inside `mini-services/realtime-service` to regenerate local lockfiles from the updated manifests. Do not use `npm ci` until the root package-lock has been regenerated.
- The `deepmerge-ts` override crosses a major version boundary because Prisma 6.19.3's `@prisma/config` pins 7.1.5 exactly. Treat this as a compatibility-sensitive override: verify both Prisma generators and builds before deployment.
- No claim is made that `npm audit` is now zero or that lint/build pass. Those results require local dependency installation and execution.

## Local verification sequence (PowerShell)

From the project root:

```powershell
npm install
npm ls prisma @prisma/client @prisma/config deepmerge-ts effect --all
npm ls cross-spawn minimatch ws engine.io-client socket.io-adapter --all
npm audit
npm audit --omit=dev
npx prisma validate --schema=prisma/schema.prisma
npx prisma generate --schema=prisma/schema.prisma
npx prisma validate --schema=prisma/work-guideline.prisma
npx prisma generate --schema=prisma/work-guideline.prisma
npm run lint
npm run build
```

Then, inside `mini-services\realtime-service`:

```powershell
bun install
bun pm ls
```

Keep `.env.local` and all real secrets out of the ZIP. Do not run `npm audit fix --force`, `prisma db push`, or `prisma db reset` as part of this verification.
