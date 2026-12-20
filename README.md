# Codebase Onboarder

Paste a public GitHub URL; the server shallow-clones it into a temp folder, **statically** analyzes it,
saves the results, deletes the clone, and shows an interactive dashboard plus an evidence-grounded Q&A
that runs on local models. The analyzed repository's code is **never executed**. Graph and impact results
are _detected static relationships_, not proven runtime behavior.

> **Status:** Phase 2 of 9 (ingestion). Repositories can be submitted, cloned, scanned and stored; code analysis,
> the dashboard and Ask arrive in later phases.

## Requirements

- Node.js **22.12+** (Node 20 is end-of-life and current native dependencies require 22)
- pnpm via Corepack (the exact version is pinned in `package.json`)
- Git on `PATH`

## Quick start (Windows, PowerShell)

```powershell
corepack enable
pnpm install
pnpm dev
```

Open http://localhost:5173. The API listens on http://127.0.0.1:3001 and Vite proxies `/api` and `/healthz` to it.
macOS and Linux use the same commands.

**Model download behind HTTPS inspection.** If downloading models fails with
`SELF_SIGNED_CERT_IN_CHAIN` (antivirus web protection or a school/office proxy re-signs HTTPS),
let Node trust the Windows certificate store for that terminal session:

```powershell
$env:NODE_OPTIONS="--use-system-ca"
pnpm spike:embeddings
```

Do not set `NODE_TLS_REJECT_UNAUTHORIZED=0`; it disables certificate checks entirely.

Configuration is optional: copy `.env.example` to `.env`. `DATA_DIR` must be an absolute path
(default: `<repo>/data`).

## Scripts

| Command                 | What it does                                                         |
| ----------------------- | -------------------------------------------------------------------- |
| `pnpm dev`              | API (tsx watch) and web (Vite) together                              |
| `pnpm typecheck`        | `tsc --noEmit` in every package                                      |
| `pnpm lint`             | ESLint, zero warnings allowed                                        |
| `pnpm test`             | Vitest in every package (fake model providers, no downloads)         |
| `pnpm check`            | typecheck + lint + format check + tests                              |
| `pnpm spike:embeddings` | Downloads the embedding model and checks it loads and gives 768 dims |

## API (so far)

| Method | Path                           | Purpose                                                                                 |
| ------ | ------------------------------ | --------------------------------------------------------------------------------------- |
| GET    | `/healthz`                     | Storage, git and model status                                                           |
| POST   | `/api/repositories/analyze`    | Body `{ "url": "https://github.com/owner/name", "ref"?: "v1" }` -> `202 { analysisId }` |
| GET    | `/api/repositories/:id/status` | `{ stage, progress, error, attempts, canRetry, updatedAt }`                             |
| POST   | `/api/repositories/:id/retry`  | Re-runs a failed analysis -> `202`                                                      |

Stages: `queued -> cloning -> scanning -> ready | failed` today; `analyzing`, `graphing`, `chunking` and
`embedding` are added in later phases. Each job shallow-clones into `DATA_DIR/tmp` (deleted when the job ends,
whatever the outcome), scans with the limits from `.env`, keeps full text of source/doc/config files under
`DATA_DIR/repos/<analysisId>/files`, and records why every other file was omitted.

## Layout

```
apps/api         Express 5 API: config, SQLite, health, model providers
apps/web         React + Vite + Tailwind + shadcn/ui dashboard
packages/shared  zod schemas, the endpoint contract, and the typed client derived from it
```

The API contract lives in `packages/shared/src/contract.ts`. The server registers routes from it and
validates responses against it; the web client's methods are derived from it. There is no generated code.
