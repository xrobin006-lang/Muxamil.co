# Deployment Guide — Muxamil.co (CommHub)

Two supported paths: **self-hosted** (any Linux box / VM / container — full guide
below) and **Vercel** (see README §9). The realtime sidecar is a separate Bun
process in both cases.

---

## 1. What runs where

| Process | Port | Purpose |
|---|---|---|
| Next.js (standalone) | 3000 | The whole app (SPA + ~110 API routes) |
| realtime sidecar (Bun) | 3003 | socket.io server (clients connect with the session cookie) |
| realtime sidecar | 3004 | internal control API (`POST /broadcast`, `X-Internal-Key` guarded) |

Without the sidecar the app still works — it degrades to polling
(notifications/messages refresh on an interval).

## 2. Self-hosted deployment (step by step)

```bash
# on the server (Ubuntu/Debian example)
curl -fsSL https://bun.sh/install | bash      # Bun 1.1+
sudo apt install -y zip unzip

# 1. upload + unpack
unzip my-website-v1.0.0-*.zip -d /opt/muxamil
cd /opt/muxamil

# 2. setup (creates .env with generated secrets + installs deps)
bash scripts/setup.sh
nano .env                    # ← fill REAL Supabase keys + SITE_URL + admin bridge

# 3. build (NEXT_PUBLIC_* are inlined at build time — .env must be final!)
bash scripts/build.sh

# 4. start
bash scripts/deploy.sh start            # sidecar + app on :3000
bash scripts/deploy.sh start 8080       # …or a custom port
bash scripts/healthcheck.sh             # expect: RESULT: HEALTHY
```

`deploy.sh` writes PID files to `.run/` and logs to `server.log` +
`mini-services/realtime-service/sidecar-prod.log`.

### systemd (auto-start on boot, auto-restart on crash)

`/etc/systemd/system/muxamil.service`:

```ini
[Unit]
Description=Muxamil.co (CommHub) — Next.js standalone
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/opt/muxamil
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=HOSTNAME=0.0.0.0
ExecStart=/usr/local/bin/bun /opt/muxamil/.next/standalone/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/muxamil-realtime.service`:

```ini
[Unit]
Description=Muxamil.co — realtime sidecar (socket.io :3003 / control :3004)
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/opt/muxamil/mini-services/realtime-service
ExecStart=/usr/local/bin/bun index.ts
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now muxamil muxamil-realtime
```

> If you use systemd, stop the `deploy.sh`-managed instances first
> (`bash scripts/deploy.sh stop`) so PID files don't fight systemd.

## 3. Reverse proxy (TLS termination + WebSocket)

The app must be served over **HTTPS** in production (secure cookies + HSTS are
built in). Any proxy works; the essentials:

- terminate TLS, forward to `127.0.0.1:3000`
- **WebSocket upgrade** must be forwarded to the sidecar `:3003` (or run the
  sidecar on the same origin behind a path/header rule)
- preserve `X-Forwarded-For` (rate limiting keys off it)

A working reference is the bundled **`Caddyfile`** (used by the staging sandbox):

```caddy
:81 {
    @transform_port_query query XTransformPort=*
    handle @transform_port_query {
        reverse_proxy localhost:{query.XTransformPort}   # sidecar via ?XTransformPort=3003
    }
    handle {
        reverse_proxy localhost:3000                     # the Next.js app
    }
}
```

Publicly you would typically mount the socket.io server at the same domain,
e.g. with Caddy:

```caddy
muxamil.co {
    reverse_proxy localhost:3000
}

rt.muxamil.co {
    reverse_proxy localhost:3003
}
```

…then point the client at it (`src/hooks/use-realtime.ts` connects to the
same origin by default — adjust there if you split domains).

## 4. Vercel (alternative)

See README §9. Summary: import repo, set every env var from
[ENVIRONMENT.md](ENVIRONMENT.md), add the cron for scheduled publishing
(without the sidecar), deploy. The sidecar must then run elsewhere
(Railway/Render/Fly). Set both `REALTIME_SERVICE_URL` and
`NEXT_PUBLIC_REALTIME_URL` to the same public HTTPS service origin. The
browser connects to `/socket.io`; Vercel server functions send
`POST /broadcast` to that same host with the server-only `INTERNAL_API_KEY`.
The sidecar's `/broadcast` endpoint is protected by a timing-safe key
comparison and failed-key throttling. Its port `:3004` remains loopback-only
for self-hosted services on the same machine; Vercel must not target it. Set
`REALTIME_ALLOWED_ORIGINS` on the sidecar to the exact app origins, including
any preview URL used for testing. Never use `*` or a wildcard
`*.vercel.app` origin.

### Railway sidecar setup (monorepo service)

The sidecar is prepared as a standalone Bun container at
`mini-services/realtime-service/Dockerfile`.

1. In the existing Railway project, create or select the realtime service linked
   to this repository and set its **Root Directory** to
   `/mini-services/realtime-service`. Railway then detects the Dockerfile in
   that directory. Do not deploy the whole repository as the sidecar.
2. Enable the service's public domain/networking. Set its health-check path to
   `/health`. The container listens on Railway's injected `PORT` and binds
   `0.0.0.0`; for self-hosted installs the default remains `:3003`.
3. Add these service variables in Railway's secure Variables panel:
   `SESSION_SECRET`, `INTERNAL_API_KEY`, `SUPABASE_URL`,
   `SUPABASE_SECRET_KEY`, and `REALTIME_ALLOWED_ORIGINS`. The first two
   must match the corresponding server-only Vercel values exactly; the
   Supabase values must refer to the active Muxamil project. Never paste
   secrets into chat, Git, build args, or client-side variables.
4. Set `REALTIME_ALLOWED_ORIGINS` to the exact production origins
   (`https://muxamil.co,https://www.muxamil.co,https://muxamil-co.vercel.app`)
   and append only the exact Preview alias used for a test. No wildcard
   `*.vercel.app`.
5. Copy the generated public HTTPS domain from Railway. In Vercel, set both
   `NEXT_PUBLIC_REALTIME_URL` and server-only `REALTIME_SERVICE_URL` to that
   same origin, then create a new Preview deployment. Do not expose
   `INTERNAL_API_KEY` or `SESSION_SECRET` as public variables.
6. Verify `GET /health`, Socket.IO `/socket.io` polling handshake, and
   authenticated `POST /broadcast` before enabling the service for Production.
   Port `:3004` is intentionally private loopback only and must not be exposed.

This repository change prepares the container and port handling, but does not
create or modify a Railway service, generate secrets, or claim that a live
Railway deployment already exists.

The Socket.IO client and sidecar both use `/socket.io`. The browser first
requests `/api/realtime/token` from the app; that endpoint exchanges the
existing httpOnly app session for a 60-second ticket restricted to issuer
`muxamil-web`, audience `muxamil-realtime`, and scope `socket:connect`.
The ticket is signed with a domain-separated key derived from the shared
server-only `SESSION_SECRET`. Keep the same `SESSION_SECRET` on web + sidecar;
do not expose it as a public variable or send the long-lived app cookie to the
sidecar. Sidecar room membership still comes only from a Supabase profile
lookup and active sockets are revalidated periodically.

## 5. Zero-downtime redeploys

```bash
bash scripts/build.sh          # builds into .next/standalone (running server unaffected)
bash scripts/deploy.sh restart # seconds of downtime; swap when traffic allows
```

## 6. Backups

```bash
bash scripts/backup.sh                 # source code + configs → backups/*.tar.gz
```

The **database, auth users and storage live in Supabase** and must be dumped
there (the source archive does NOT contain them):

```bash
# Postgres schema + data
supabase db dump --db-url "postgresql://postgres:<pw>@db.<ref>.supabase.co:5432/postgres" \
  -f backups/db-$(date +%F).sql

# Storage objects: dashboard → Storage → (bucket) → download, or
supabase storage ls  # with the CLI linked to the project
```

Test restores quarterly (restore into a scratch Supabase project and run the
health check against it).

## 7. Post-deploy checklist

- [ ] `bash scripts/healthcheck.sh` → HEALTHY
- [ ] HTTPS cert active, `https://<origin>/api/health` → `{"ok":true}`
- [ ] Register a test member → lands in the app, footer “Realtime connected”
- [ ] Admin login → dashboard KPIs
- [ ] `bash scripts/security-audit.sh` → PASS
- [ ] Store → product page → terms checkbox → download links revealed
- [ ] Dark mode toggle + mobile width (390px) — no horizontal overflow
