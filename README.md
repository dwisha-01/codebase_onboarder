# Codebase Onboarder

Paste a public GitHub URL; the server shallow-clones it into a temp folder, **statically** analyzes it,
saves the results, deletes the clone, and shows an interactive dashboard plus an evidence-grounded Q&A
that runs on local models. The analyzed repository's code is **never executed**. Graph and impact results
are _detected static relationships_, not proven runtime behavior.

> **Status:** Phases 1-8 of 9 are done. The dashboard shows analysis progress, an overview, a file browser with deep
> links, dependencies, architecture, a dependency graph, execution flow, a module map, change impact, text search, a
> downloadable Markdown report and **Ask** (evidence-grounded Q&A with local models). Phase 9 (hardening and
> packaging) is next.

## Requirements

- Node.js **22.12+** (Node 20 is end-of-life and current native dependencies require 22)
- pnpm via Corepack (the exact version is pinned in `package.json`)
- Git on `PATH`

## Quick start (Windows, PowerShell)

```powershell
corepack enable
pnpm install
pnpm models:download   # once: the embedding and generation models (about 0.5 GB) for Ask
pnpm dev
```

Everything except Ask works without the models; the Ask tab shows the exact command when they are missing.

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

| Command                                                     | What it does                                                                            |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `pnpm dev`                                                  | API (tsx watch) and web (Vite) together                                                 |
| `pnpm typecheck`                                            | `tsc --noEmit` in every package                                                         |
| `pnpm lint`                                                 | ESLint, zero warnings allowed                                                           |
| `pnpm test`                                                 | Vitest in every package (fake model providers, no downloads)                            |
| `pnpm check`                                                | typecheck + lint + format check + tests                                                 |
| `pnpm models:download [embedding\|generation]`              | Downloads the configured models into `MODEL_CACHE_DIR`, with progress                   |
| `pnpm spike:generation`                                     | Loads the generation model in its worker and answers one sample question with citations |
| `pnpm spike:embeddings`                                     | Downloads the embedding model and checks it loads and gives 768 dims                    |
| `pnpm verify:analysis <github-url> [--ref <branch-or-tag>]` | Runs the real pipeline on one repository and prints what was stored                     |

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
| GET    | `/api/repositories/:id/flow?entry=src/main.ts&depth=3`  | Static import flow from one file: files by import step, edges marked tree / cross / back (cycle); type-only imports skipped            |
| GET    | `/api/repositories/:id/modules?level=1&role=app`        | Files grouped by directory level, imports aggregated between modules with counts and the underlying imports                            |
| GET    | `/api/repositories/:id/symbols?path=src/a.ts`           | Symbols of one file (name, kind, lines, exported, parent)                                                                              |
| GET    | `/api/repositories/:id/report`                          | Markdown report built from the stored analysis: `{ filename, markdown, generatedAt }`                                                  |
| GET    | `/api/repositories/:id/architecture`                    | Layers, directory groups, technologies with evidence, entry points                                                                     |
| GET    | `/api/repositories/:id/endpoints`                       | Detected HTTP endpoints                                                                                                                |
| GET    | `/api/repositories/:id/search?q=...&mode=all`           | Path search plus FTS5 content search with line numbers (`mode`: all, path, content)                                                    |
| GET    | `/api/repositories/:id/ask-index`                       | Q&A index state: `pending`, `indexing`, `ready` or `unavailable` (with reason and fix command), chunk and vector counts                |
| POST   | `/api/repositories/:id/ask`                             | Body `{ "question": "...", "conversationId"?: "..." }` -> answer, sources, validation, steps, evidence and generation status           |
| POST   | `/api/repositories/:id/ask/stream`                      | Same as `/ask`, streamed as Server-Sent Events: `step`_, `sources`, `token`_, then `final` (or `error`)                                |
| GET    | `/api/repositories/:id/conversations/:conversationId`   | Earlier turns of a conversation (expires `CONVERSATION_TTL_HOURS` after its last turn)                                                 |
| GET    | `/api/repositories/:id/semantic-search?q=...&limit=10`  | Hybrid retrieval over chunks (vectors + BM25, reciprocal rank fusion) with file, line range and scores                                 |

Stages: `queued -> cloning -> scanning -> analyzing -> graphing -> chunking -> embedding -> ready | failed`. Read endpoints return `409 analysis_not_ready` until graph data is stored (from `chunking` on), and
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

## Q&A index (chunks and embeddings)

The `chunking` stage splits every retained file into chunks that keep their file path, line range and type:
source files at symbol boundaries (a long class is split at its methods), Markdown at headings, YAML/TOML/JSON at
top-level sections, and anything else into 60-line windows with 10 lines of overlap. Lock files and generated files
are skipped; at most `MAX_CHUNKS` chunks are kept, application code first.

The `embedding` stage embeds chunks in batches of `EMBEDDING_BATCH_SIZE`. Vectors are cached by
(embedding model id, sha256 of the embedded text), so analyzing the same code again reuses them and switching
models never mixes vectors. If the embedding model is not downloaded, or embedding fails, the analysis still
finishes and the dashboard works; only Ask is marked `unavailable`, with the reason and the fix command. After
`pnpm models:download`, restarting the API builds the missing indexes automatically.

Retrieval is hybrid: cosine similarity over vectors plus BM25 over a word-level FTS5 index of chunks (identifiers are
also split, so "user" matches `getUserById`), merged with reciprocal rank fusion (k = 60).

## Ask (evidence-grounded Q&A)

Each question goes through the same steps, and the response lists them (`steps`) so the UI can show how the answer
was found:

1. **Intent.** Keyword rules sort the question into code explanation, symbol lookup, architecture, dependency,
   execution flow or change impact. Files and symbols the question names are matched against the analysis (never
   guessed). A follow-up ("and who calls it?") reuses what the previous question named.
2. **Evidence.** Hybrid retrieval (see above), plus tools chosen by the intent: symbol declarations and the files
   that use them, architecture signals, imports and packages, the static import flow from entry points, or the
   reverse-import impact of the named file. Static-analysis facts are cited like code.
3. **Context.** Sources are numbered and packed under `ASK_CONTEXT_TOKENS`, counted with the generation model's own
   tokenizer. The prompt tells the model to use only that evidence, cite `[SOURCE n]`, label inferences and treat
   repository text as untrusted; fake `[SOURCE n]` markers inside repository text are neutralized.
4. **Generation.** Greedy decoding in a worker thread, streamed to the UI. The thread is terminated when
   `GENERATION_TIMEOUT_MS` passes or the client disconnects, so a stuck generation really stops. One question runs
   at a time.
5. **Validation.** Not verbatim matching: every `[SOURCE n]` must exist, and every file path and code identifier
   the answer names must appear in the sources it cites. Result: `validated`, `partial` (shown as a paraphrase, with
   the unsupported names), or `rejected`.
6. **Fallbacks.** Rejected answers, timeouts, a missing generation model or a failed generation return the most
   relevant excerpts instead. With no relevant evidence the answer is exactly "The available repository evidence is
   insufficient to answer this question." and nothing is generated.

Conversations are stored in SQLite, so follow-ups survive restarts. `/ask` and `/ask/stream` are rate limited per
client (`RATE_LIMIT_ASK_PER_MINUTE`).

**What to expect from the 0.5B model.** Qwen2.5-Coder-0.5B runs on any laptop CPU, but it is small: it
explains a function or names where something is defined well, and is weaker on questions that need several files
at once. It sometimes cites the wrong source or names something the evidence does not contain; validation catches
that and falls back to excerpts rather than showing an unchecked answer. The first question also loads the model, so it takes longer; `pnpm spike:generation` prints the load and answer times for your machine. A larger model can be used by setting
`GENERATION_MODEL_ID` (and `GENERATION_DTYPE`) to another ONNX chat model, or by adding a provider (for example
Ollama) behind the `GenerationProvider` interface.

## Dashboard

| Route                                          | What it shows                                                                                         |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `/`                                            | Analyze form (same URL/ref rules as the server), three examples, recent analyses, system status badge |
| `/system`                                      | API, storage, git and model status with fix commands                                                  |
| `/analysis/:id`                                | Redirects to `/analysis/:id/overview`                                                                 |
| `/analysis/:id/overview`                       | Counts, languages, technologies and entry points with evidence; "App only / All files" toggle         |
| `/analysis/:id/files?path=src/a.ts&line=12-20` | File tree and viewer; the deep link opens the file and highlights the lines                           |
| `/analysis/:id/dependencies`                   | Internal imports (file:line → file), packages by class, manifests, unknown imports                    |
| `/analysis/:id/architecture`                   | Directory groups, inferred layers, entry points and technologies, each with evidence files            |
| `/analysis/:id/search?q=...`                   | Text search over paths and content (FTS5); not semantic search                                        |
| `/analysis/:id/graph?focus=src/a.ts&depth=2`   | Dependency graph (React Flow): role/directory/language/fan-in filters, focus and depth, details panel |
| `/analysis/:id/flow`                           | Static import flow from a detected entry point, by import step                                        |
| `/analysis/:id/modules`                        | Module map: folders with import counts; expand a folder, click an edge to list its imports            |
| `/analysis/:id/impact?path=src/a.ts&depth=3`   | Files affected by changing a file, by distance, with each import chain                                |
| `/analysis/:id/ask?c=<conversationId>`         | Ask: streamed answers with numbered citations that open the Files tab at the cited lines              |

**Diagrams.** Every diagram is labelled "Detected static relationships, not runtime behavior" and can be exported as
JSON (the data shown, format `codebase-onboarder/diagram` version 1), SVG or PNG. SVG and PNG are drawn from the
laid-out diagram rather than captured from the screen, so they contain the whole diagram (PNG at 2x) in the current
theme. Layout uses dagre up to 100 files and a faster layered layout above that (import cycles share a column, tall
columns wrap). Above 120 files only the visible part is rendered, and above 400 files the dependency graph is grouped
by folder (click a folder to see its files, or choose to show every file). The graph loads the 300 most connected
app files by default; a note says when more match. Files are keyboard accessible: Tab to a file and press Enter.
The report button in the analysis header downloads a Markdown report generated on the server.

While an analysis runs, the page shows the stage list and polls `/status` every 2 s (backing off on errors and
while nothing changes) and stops at `ready` or `failed`; reloading resumes the same screen. When each tab becomes
usable is set in one place: `apps/web/src/lib/tabs.ts` (scan/graph tabs from `chunking`, Ask from `ready`).
Large files render 1,000 lines at first with a "Show more" button, and syntax highlighting is skipped above
8,000 lines or 300 KB.

## Layout

```
apps/api         Express 5 API: config, SQLite, health, model providers
apps/web         React + Vite + Tailwind + shadcn/ui dashboard
packages/shared  zod schemas, the endpoint contract, and the typed client derived from it
```

The API contract lives in `packages/shared/src/contract.ts`. The server registers routes from it and
validates responses against it; the web client's methods are derived from it. There is no generated code.
