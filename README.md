# Codebase Onboarder

Paste a public GitHub URL; the server shallow-clones it into a temp folder, **statically** analyzes it,
saves the results, deletes the clone, and shows an interactive dashboard plus an evidence-grounded Q&A
that runs on local models. The analyzed repository's code is **never executed**. Graph and impact results
are _detected static relationships_, not proven runtime behavior.

> **Status:** Phase 4 of 9 (graph and storage). Analyses are cloned, scanned, analyzed and graphed into SQLite and
> served by read APIs; the dashboard and Ask arrive in later phases.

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

| Command                                                     | What it does                                                         |
| ----------------------------------------------------------- | -------------------------------------------------------------------- |
| `pnpm dev`                                                  | API (tsx watch) and web (Vite) together                              |
| `pnpm typecheck`                                            | `tsc --noEmit` in every package                                      |
| `pnpm lint`                                                 | ESLint, zero warnings allowed                                        |
| `pnpm test`                                                 | Vitest in every package (fake model providers, no downloads)         |
| `pnpm check`                                                | typecheck + lint + format check + tests                              |
| `pnpm spike:embeddings`                                     | Downloads the embedding model and checks it loads and gives 768 dims |
| `pnpm verify:analysis <github-url> [--ref <branch-or-tag>]` | Runs the real pipeline on one repository and prints what was stored  |

## API (so far)

| Method | Path                                                    | Purpose                                                                                                                                |
| ------ | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/healthz`                                              | Storage, git and model status                                                                                                          |
| POST   | `/api/repositories/analyze`                             | Body `{ "url": "https://github.com/owner/name", "ref"?: "v1" }` -> `202 { analysisId }`                                                |
| GET    | `/api/repositories/:id/status`                          | `{ stage, progress, error, attempts, canRetry, updatedAt }`                                                                            |
| POST   | `/api/repositories/:id/retry`                           | Re-runs a failed analysis -> `202`                                                                                                     |
| GET    | `/api/repositories?limit=20`                            | Recent analyses                                                                                                                        |
| GET    | `/api/repositories/:id/overview`                        | Counts, languages, technologies, entry points, run signals, summary                                                                    |
| GET    | `/api/repositories/:id/files`                           | File list with parse status, plus omitted files and reasons                                                                            |
| GET    | `/api/repositories/:id/files/content?path=src/a.ts`     | File text, capped at `FILE_VIEW_MAX_BYTES`, traversal-safe                                                                             |
| GET    | `/api/repositories/:id/dependencies`                    | Declared packages, external imports by package, unknown imports                                                                        |
| GET    | `/api/repositories/:id/graph`                           | File dependency graph; filters `directory`, `language`, `minFanIn`, `focus`+`depth`; caps `maxNodes`/`maxEdges` with `truncated: true` |
| GET    | `/api/repositories/:id/impact?path=src/a.ts&maxDepth=3` | Files that import it, with distance and import chain (depth 1-10)                                                                      |
| GET    | `/api/repositories/:id/architecture`                    | Layers, directory groups, technologies with evidence, entry points                                                                     |
| GET    | `/api/repositories/:id/endpoints`                       | Detected HTTP endpoints                                                                                                                |
| GET    | `/api/repositories/:id/search?q=...&mode=all`           | Path search plus FTS5 content search with line numbers (`mode`: all, path, content)                                                    |

Stages: `queued -> cloning -> scanning -> analyzing -> graphing -> ready | failed` today; `chunking` and
`embedding` are added in a later phase. Read endpoints return `409 analysis_not_ready` until the job is `ready`, and
every response about relationships includes `"note": "Detected static relationships, not runtime behavior."`
The `graphing` stage stores the file graph (fan-in, fan-out, cycles, entry points), architecture signals and the
FTS5 search index, so read APIs never recompute them. Type-only imports (TS `import type`, Python
`if TYPE_CHECKING:`) stay in the graph but are not counted as cycles. Each job shallow-clones into `DATA_DIR/tmp` (deleted when the job ends,
whatever the outcome), scans with the limits from `.env`, keeps full text of source/doc/config files under
`DATA_DIR/repos/<analysisId>/files`, and records why every other file was omitted.

## Static code analysis

The `analyzing` stage reads the retained source text (the clone is already deleted) and never executes it.

| Language                                                            | Parser                                                | Symbols, imports, endpoints | Identifier references |
| ------------------------------------------------------------------- | ----------------------------------------------------- | --------------------------- | --------------------- |
| TypeScript / JavaScript / Vue / Svelte `<script>`                   | TypeScript compiler API                               | yes (ESM and CommonJS)      | yes (scope-aware)     |
| Python, Java, Go                                                    | Tree-sitter (web-tree-sitter 0.27.3, pinned grammars) | yes                         | yes                   |
| C, C++, C#, Rust, Kotlin, Scala, Swift, PHP, Ruby, Dart, Lua, Shell | lexical fallback                                      | symbols + imports only      | no                    |

Stored per analysis: `symbols`, `imports` (classified `internal` / `third_party` / `standard_library` / `unknown`,
with the resolved file), `import_bindings`, `identifier_references`, `symbol_references` (import uses linked to the
declaring file and symbol, following aliases and re-exports), `endpoints` (Express-style routers, Fastify, Flask,
FastAPI, Spring, net/http, Gin, chi, Echo) and `run_signals` (scripts, Docker/compose commands, env-example keys,
README shell commands, runtime versions, ports). Endpoint detection is strict: only route calls on `app`, `router`,
`server`, `fastify` (or `*Router`) objects, or framework decorators, with a literal path starting with `/`.

## Layout

```
apps/api         Express 5 API: config, SQLite, health, model providers
apps/web         React + Vite + Tailwind + shadcn/ui dashboard
packages/shared  zod schemas, the endpoint contract, and the typed client derived from it
```

The API contract lives in `packages/shared/src/contract.ts`. The server registers routes from it and
validates responses against it; the web client's methods are derived from it. There is no generated code.
