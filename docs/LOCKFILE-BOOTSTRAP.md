# Dependency lockfile bootstrap

The prior V5 archive carried lockfiles that did not match the package manifests and security overrides. They are kept only as historical evidence in `docs/lockfile-snapshots/`; none of those snapshots is an active package-manager lockfile.

## Windows / npm

From the project root, run:

```powershell
npm install
npm ci
```

The first command resolves the manifest and creates a fresh `package-lock.json`. The second command proves that a clean install can be reproduced from that lockfile. Commit the generated `package-lock.json` after the verification gates pass. Do not run `npm ci` before the first `npm install` because the ZIP intentionally does not ship a stale lockfile.

## Bun

From the project root, run `bun install` to generate a fresh root `bun.lock`. The realtime sidecar has its own `package.json`; run `bun install` again from `mini-services/realtime-service` to generate its lockfile. Keep the generated lockfiles with the deployment source after they pass the security audit.

Do not copy a stale snapshot back to the active project root. The old snapshots include package versions that were superseded by the security overrides in `package.json`.
