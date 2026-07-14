# ZoOps — Agent Guide

ZoOps is a Zo-native management plane for a Zo Computer workspace.
It runs as a Zo Site at port **50165** (dev) / **56874** (prod).

## Purpose
Monitor and manage your Zo workspace — services, automations, discovered items,
and system health — without requiring AI to be running.

## Architecture

```
server.ts          Hono API server (port 50165 dev / prod from zosite.json)
  └── /api/*       All backend routes (SQLite via better-sqlite3)
  └── *            Proxy to Vite dev server (port 50166) in dev mode
                   Serve dist/ (static) in production mode

backend-lib/
  db.ts            SQLite init, schema, generateId(), now()
  automations.ts   Snapshot reconciliation, provenance, schedule classification
  dashboard.ts     Exception-first summary and inventory derivation
  discovery.ts     Workspace scanner — finds zo-sites, services, DBs, skills
  health.ts        Composite host/service/application health and check history
  validation.ts    Mutation payload validation and input bounds
  seed.ts          Seeds demo data if DB is empty

src/
  main.tsx         React entry point
  App.tsx          BrowserRouter + sidebar shell + nav groups
  styles.css       Tailwind v4 + ZoOps dark theme CSS variables
  lib/utils.ts     cn(), fmtRelative(), STATUS_COLORS, statusLabel()
  pages/           13 route components (11 top-level screens + detail views)
  components/ui/   shadcn/ui components

data/
  zoops.db         SQLite database (runtime, gitignored)
```

## Dev Server Startup

**Important:** The dev script must NOT use `bun --hot` — it conflicts with Vite's own server.

```bash
cd /home/workspace/zoops
bun run dev        # starts Hono on :50165, Vite on :50166 (proxied)
bun run prod       # builds then starts production server on :50165
```

The Zo Site runner manages the development process. Do not kill arbitrary port owners or implement process-control actions inside ZoOps.

## Vite Dev Proxy Architecture

In development, `server.ts` does **not** use `vite.middlewares` (connect-style).
Instead it:
1. Starts a full Vite server on `local_port + 1` (50166)
2. Proxies all non-`/api/` traffic from Hono (50165) → Vite (50166) via `fetch()`

This correctly serves Vite's pre-bundled deps, CSS, and HMR assets which
`vite.transformRequest()` alone cannot handle.

## Install Procedure (for Zo AI)

When a user asks you to install ZoOps, follow these exact steps:

1. `git clone https://github.com/sthoms12/zoops /home/workspace/zoops` (or `git -C /home/workspace/zoops pull` if it already exists)
2. `cd /home/workspace/zoops && bun install`
3. Call `register_user_service` with:
   - name: `ZoOps`
   - entrypoint: `bash -c "cd /home/workspace/zoops && NODE_ENV=production bun run server.ts"`
   - local_port: `50165`
   - mode: `http`
   - public: `false`
4. Return the private service URL to the user.

---

## Key Decisions

- **SQLite**: all state is persisted in `data/zoops.db`
- **Local-first**: normal operation makes no Zo API calls; optional automation sync requires the AI setting plus explicit per-run confirmation
- **Discovery**: scans `/dev/shm/*.log`, `zosite.json` files, `Skills/`, and `.sqlite` files; Space inventory is synchronized separately from Zo's route API
- **Space discovery**: fetches `https://api.zo.computer/space/routes` with the runtime identity token, caches metadata only in ignored `data/space-routes-snapshot.json`, includes page routes and non-`/api` HTML surfaces, and never anonymously health-checks private routes
- **Background refresh**: discovery inventory, eligible public HTTP health checks, and composite health snapshots refresh every 5 minutes automatically; private/non-HTTP inventory is excluded from unchecked counts; AI sync never runs in the background
- **Automation freshness**: stale cached `next_run` values are informational and collapse into one source-freshness warning; do not present them as multiple confirmed failures
- **Health**: current status is derived from host, service, automation freshness, discovery freshness, and application errors; service checks retain latency and failure history
- **Service control**: monitoring is read-only; restart/process-kill behavior is intentionally unavailable because managed hosting owns process lifecycle
- **Secrets**: stored external reporting tokens are write-only through the settings API and are never returned to the browser
- **Release checks**: run `bun run check`, then `bun run smoke` against a running production instance; also verify SQLite integrity and `setup.sh` syntax
- **Discovery regression checks**: unit tests must cover live payload normalization and route classification; smoke tests must reject relative Space endpoints. A status-only API smoke test is insufficient because stale inventories can still return HTTP 200.
