# Contributing to ZoOps

ZoOps is a private, local-first operations dashboard for Zo Computer. Contributions should preserve private-service gating, read-only monitoring, and safe workspace path handling.

## Development

Requirements:

- A Zo Computer workspace
- Bun

Install dependencies and start the development server:

```bash
bun install --frozen-lockfile
bun run dev
```

ZoOps runs on port 50165 and proxies Vite development assets from port 50166.

## Verification

Before opening a pull request, run:

```bash
bun run check
```

For the read-only smoke suite, start a production instance and then run:

```bash
ZOOPS_BASE_URL=http://127.0.0.1:50165 bun run smoke
```

Changes that touch discovery, health, request parsing, database access, or monitoring should include regression tests.

## Pull requests

- Keep changes focused and explain user-visible behavior.
- Do not commit `data/`, databases, logs, snapshots, environment files, tokens, or workspace-specific exports.
- Do not add process restart or kill controls; Zo's managed hosting owns service lifecycle.
- Do not make AI calls automatic. Automation synchronization must remain optional and explicitly confirmed per run.
- Never weaken the requirement that ZoOps be installed as a private service.
