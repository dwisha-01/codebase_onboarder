# Codebase Onboarder

Paste a public GitHub URL. The server shallow-clones it into a temporary folder, analyzes it **statically**, saves
the results, deletes the clone and shows a dashboard plus an evidence-grounded Q&A that runs on local models. The
analyzed repository's code is **never executed**. Graphs, flows and impact are _detected static relationships_, not
proven runtime behavior.

![Home page: paste a GitHub link to analyze it](docs/screenshot.png)

## Features

- **Overview**: languages, technologies with the files that show them, likely entry points with reasons, run
  signals (scripts, Dockerfile commands, env keys), an "app only / all files" view.
- **Files** with deep links (`?path=src/app.ts&line=12-20`), parse status, and the reason every omitted file was
  left out.
- **Dependencies graph**: which part of the code imports which package (third-party, built-in, unknown), with each
  package's declared version and users; the full tables stay one click away.
- **Architecture graph**: layers (routes → services → models...) with the imports between them, or the folder map;
  plus entry points and technologies with evidence.
- **Diagrams**: dependency graph, execution flow from an entry point, layers, folders, packages, change impact; export as JSON,
  SVG or PNG; a downloadable Markdown report.
- **Setup guide**: "get it running" steps built from the repository files without running anything: stack and
  package manager, runtime versions, install/run/build/test commands, env variables (from .env examples and from
  the code), ports and required services, each step marked "backed by evidence" (file and line) or "inferred".
  Windows/macOS/Linux commands, copy buttons, Markdown download, a "likely to break" list, and a labeled
  Dockerfile/compose suggestion when the repository has none.
- **Interview review**: questions an interviewer could ask about the project, in six groups (architecture, design
  decisions, scaling and reliability, testing, security, explain this file), each with why it is asked, an answer
  outline and file/line evidence, plus one-page talking points (what it does, stack, three strengths and three
  weaknesses with evidence). Built from static evidence without a model; the local model can optionally polish the
  wording, and any wording that fails the evidence check falls back to the template.
- **Symbol-level change impact**: select an exported symbol in the Files viewer to see every line that references
  it, direct and transitive dependents (depth 1-10), a safety hint (dependents, tests, entry point, HTTP endpoints)
  and an impact graph you can export. Follows renamed imports, default exports and re-export chains.
- **Ask**: questions answered from repository evidence with numbered citations that open the cited lines, streamed,
  validated against the sources, with a fallback to plain excerpts when the model's answer cannot be checked.
- **Runs anywhere**: Windows, macOS and Linux; local CPU models; Docker compose; a demo mode that works offline.
- **Hardened**: rate limits, body size limit, clone time and size limits, path-traversal-safe file reads, optional
  API key, CORS from config, secrets redacted from logs, automatic retention cleanup.

## Quick start

Requirements: Node.js **22.12+**, Git on `PATH`. pnpm comes from Corepack.

Windows (PowerShell) and Linux/macOS use the same five lines:

```
git clone https://github.com/dwisha-01/codebase_onboarder
cd codebase_onboarder
corepack enable
pnpm install
pnpm dev
```

Open http://localhost:5173 and create an account (email and password; each account sees only its own analyses).
Everything except Ask works right away. For Ask, download the models once (about
0.8 GB): `pnpm models:download`. To see a finished analysis without internet or models, start with
`DEMO_MODE=true` in `.env` and click **Open the demo** on the home page.

With Docker instead: `docker compose up -d --build`, then open http://localhost:8080 (demo mode is on by default).
Your Wi-Fi, Docker, a free public demo (Vercel + Render), and a free always-on HTTPS server (Oracle
Cloud + DuckDNS + Caddy): [docs/deployment.md](docs/deployment.md).

**Model download behind HTTPS inspection.** If `pnpm models:download` fails with `SELF_SIGNED_CERT_IN_CHAIN`
(antivirus web protection or a school/office proxy re-signs HTTPS), let Node trust the system certificate store
for that terminal session: `$env:NODE_OPTIONS="--use-system-ca"` (PowerShell) or
`export NODE_OPTIONS=--use-system-ca`. Do not set `NODE_TLS_REJECT_UNAUTHORIZED=0`; it disables certificate checks.

Configuration is optional: copy `.env.example` to `.env`. `DATA_DIR` must be an absolute path (default:
`<repo>/data`).

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["React dashboard<br/>(Vite, TanStack Query, React Flow)"]
  end
  subgraph API["API (Node, Express 5)"]
    Routes["Routes validated by<br/>the shared zod contract"]
    Queue["Job queue<br/>(MAX_CONCURRENT_JOBS)"]
    subgraph Pipeline
      direction TB
      Clone["clone<br/>(shallow, https only,<br/>time and size limits)"] --> Scan["scan<br/>(limits, omit reasons)"]
      Scan --> Analyze["analyze<br/>(TS compiler API,<br/>Tree-sitter, lexical)"]
      Analyze --> Graph["graph<br/>(fan-in/out, cycles,<br/>entry points)"]
      Graph --> Chunk["chunk + BM25"]
      Chunk --> Embed["embed<br/>(jina-embeddings q8)"]
    end
    Ask["Ask: intent, hybrid retrieval,<br/>context, Qwen2.5-Coder 0.5B<br/>in a worker, validation"]
  end
  DB[("SQLite + FTS5<br/>retained text, vectors")]
  GH[(GitHub)]
  UI -- "JSON (gzip) and SSE" --> Routes
  Routes --> Queue --> Clone
  GH -. "git clone / ls-remote" .-> Clone
  Pipeline --> DB
  Routes --> Ask --> DB
  Routes --> DB
```

`packages/shared` holds the zod schemas and the endpoint contract; the server validates requests and responses
against it, and the web client is derived from it. The temporary clone is deleted as soon as scanning ends, and
later stages work from retained text.

## How Ask works

1. **Intent.** Rules classify the question (code explanation, symbol lookup, architecture, dependency, execution
   flow, change impact) and match the files and symbols it names against the analysis.
2. **Evidence.** Hybrid retrieval (vector similarity + BM25, merged with reciprocal rank fusion), plus static
   analysis facts chosen by intent: declarations and their users, imports, entry-point flow, reverse-import impact.
3. **Context.** Numbered sources are packed under a token budget measured with the model's own tokenizer.
   Repository text is treated as untrusted.
4. **Generation.** Qwen2.5-Coder-0.5B-Instruct (q4, ONNX on the CPU) in a worker thread, streamed over SSE and
   stopped on timeout or disconnect.
5. **Validation.** Every `[SOURCE n]` must exist, and every file path and identifier the answer names must appear in
   the sources it cites. Answers are marked validated, partial or rejected.
6. **Fallback.** Rejected answers, timeouts or a missing model return the most relevant excerpts instead. Without
   relevant evidence, the answer says the evidence is insufficient and nothing is generated.

More detail: [Ask in detail](#ask-in-detail).

## Performance

From `pnpm bench` on a 2-vCPU Linux container with the **fake** model providers (Hugging Face was not reachable
there), so embed and Ask times are lower bounds; the vector counts show the real-model saving. Full numbers,
method and what was not changed: [docs/performance.md](docs/performance.md).

| Repository        | Files | Vectors computed | Total (clone → first answer) | Peak RSS | Same commit again |
| ----------------- | ----: | ---------------: | ---------------------------: | -------: | ----------------: |
| expressjs/express |   216 |        911 → 490 |              4.70 s → 3.37 s |   303 MB |            0.36 s |
| pallets/flask     |   229 |      1,372 → 860 |              3.99 s → 3.79 s |   288 MB |            0.36 s |
| nestjs/nest       | 2,837 |   13,508 → 8,358 |              45.9 s → 29.1 s |   670 MB |            0.47 s |

Web: main bundle 1,026 KB → 568 KB (tabs load on demand). Run `pnpm bench <github-url>` on your machine for real
model numbers.

## Known limitations

- **Small model.** Ask uses a 0.5B-parameter model so it runs on any laptop CPU. It explains one function or finds
  where something is defined well, and is weaker on questions that need several files. When it cites the wrong
  source, validation falls back to excerpts rather than showing an unchecked answer. The first question also loads
  the model and is slower.
- **Lexical-only languages.** C, C++, C#, Rust, Kotlin, Scala, Swift, PHP, Ruby, Dart, Lua and shell get symbols and
  imports from a lexical scanner only: no identifier references, so their graphs and impact are less complete.
- **Static analysis only.** Dynamic imports with computed paths, dependency injection containers, reflection,
  framework magic and code generated at build time are not seen. Endpoint detection only recognizes common
  frameworks with literal paths.
- **Symbol impact sees static references only.** It follows imports, aliases, default exports and re-export
  chains, and uses inside the same file. It does not see dynamic imports, reflection, string-based calls, values
  passed around after import, or code outside the analysis. A use at the top level of a file is shown, but that
  file's own dependents are not followed (use file-level impact for that). Lexical-only languages get file-level
  impact only. Each view lists these blind spots.
- **Setup guide is read from files, never tried.** Commands come from manifests, scripts, Dockerfiles, compose files
  and .env examples, or are marked "inferred". Supported stacks: Node (npm, pnpm, yarn, bun), Python (pip, Poetry,
  Pipenv, uv), Java (Maven, Gradle), Go and Docker. Version checks understand common range syntax only; anything
  else is left unchecked rather than guessed.
- **Interview questions come from evidence, not intent.** They describe what the files show (structure, imports,
  tests, security-related names), not why the author made each choice. Security questions are based on keyword
  matches, so they can point at harmless code; a literal value assigned to a secret-like name is reported by line
  without repeating the value.
- **No runtime proof.** Nothing is executed, so graphs, flows and impact show detected static relationships, not
  what happens at runtime. Tests are listed, not run.
- **Keyword-only test code.** Test files are not embedded, so Ask finds them through keyword matches only.
- **Scope.** Public repositories, and private ones once a user connects GitHub. There is no email verification
  at sign-up.
  Large repositories are capped (`MAX_FILES`, `MAX_TOTAL_SCAN_BYTES`, `MAX_CHUNKS`); the UI says when results are
  truncated.

## Accounts

Login is required by default (`AUTH_REQUIRED=true`). People sign up with a name, email and password, or with
**Continue with GitHub** when `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are set (create an OAuth app at
github.com/settings/developers with the callback URL `<PUBLIC_WEB_URL>/api/auth/github/callback`; the default
`PUBLIC_WEB_URL` is `http://localhost:5173`). Each user sees only the analyses they started; an analysis of the
same commit is reused across users but linked to each one, and other users' analysis ids return 404. Set
`AUTH_REQUIRED=false` for a personal setup without accounts.

- Passwords are hashed with scrypt (N=2^15, r=8, p=1, random salt; Node's built-in crypto). Logins are rate
  limited per client, and an unknown email takes as long to reject as a wrong password.
- Sessions are random 256-bit tokens in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` over HTTPS); only their
  SHA-256 is stored, and logging out deletes the session on the server.
- The mobile app can't rely on cookies, so it signs in with `POST /api/auth/token/login` (or `/token/signup`):
  same check and rate limit, but the token comes back in the body and is sent as `Authorization: Bearer <token>`.
  It is the same kind of session (hash stored, logout deletes it); the server accepts the cookie or the header.
- GitHub sign-in uses a one-time `state` cookie, asks only for `read:user`, matches accounts by GitHub's numeric id
  (never by email), and does not keep the GitHub token.

**Forgot password.** The login page links to a reset form. A single-use link (valid for an hour, only its hash
stored) is emailed through SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`; Gmail works with
an app password). Without SMTP the link is printed in the server terminal. Using it signs out every other session.

**Account settings** (`/settings`, from the account menu): change your name and password, sign out other devices,
connect or disconnect GitHub, and delete the account (with your password and typing DELETE). Deleting also removes
the analyses of your private repositories.

**Private repositories.** In settings, **Connect GitHub** asks GitHub for `repo` access (GitHub has no read-only
scope for this; the app only reads). The token is encrypted with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`, or a key
generated into `DATA_DIR/secret.key`) and passed to git as a `github.com`-only header through `GIT_CONFIG_*`
environment variables, never on the command line. A private repository's analysis belongs to its owner only and is
never reused for anyone else. Disconnecting revokes the grant at GitHub.

## Pull requests

The **Pull request** tab takes a link like `https://github.com/owner/repo/pull/123` of the analyzed repository and
lists, from the analysis: each changed file with what imports it and how far changes reach (three import steps),
endpoints and entry points involved, tests worth running (tests that import the changed files or are named after
them), changes without tests, and files that still import something the PR deletes or renames. It calls only
api.github.com (with your token when GitHub is connected; otherwise GitHub allows 60 requests an hour per server)
and warns when the analysis isn't of the PR's base commit.

## Ask models

`ASK_MODEL=small` (default) uses Qwen2.5-Coder 0.5B; `ASK_MODEL=large` uses the 1.5B model (one 1.9 GB file; three times the parameters,
so answers take noticeably longer on a laptop CPU; it gets a 150 s limit instead of 60 s). After switching, run `pnpm models:download`
and restart; `GET /healthz` reports which model is loaded.
Retrieval also indexes test files by meaning and adds files connected by imports to the best matches, so
cross-file questions get both sides of a call.

## Security

- Repository code is only read. Git runs without a shell (`execFile`/`spawn` with argument arrays), with the URL
  after `--`, https only, no credential helpers, no submodules, symlinks checked out as plain files, a clone timeout
  and a size limit.
- URLs and refs are validated by the same rules in the browser and the server; file endpoints reject traversal
  (`..`, absolute paths, encoded separators) and only read retained files.
- Malicious content is handled: huge, minified and binary files are omitted with a reason, deep trees and odd file
  names are scanned safely, and repository text is treated as untrusted in Ask prompts.
- Optional `API_KEY`, CORS origins from config, per-client rate limits on analyze and Ask, a request body limit,
  and `authorization`, `cookie` and `x-api-key` headers redacted from logs.
- Retention: analyses older than `RETENTION_DAYS` (default 14) are deleted daily with their chunks, unshared
  vectors and retained files (`pnpm retention [--days N] [--dry-run]`).

Each of these has a test (`apps/api/test/hardening.test.ts`, `analysis-cache.test.ts` and others).

## Scripts

| Command                                                     | What it does                                                                                |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `pnpm dev`                                                  | API (tsx watch) and web (Vite) together                                                     |
| `pnpm dev:lan`                                              | Same, with the web dev server reachable from your local network                             |
| `pnpm check`                                                | typecheck + lint + format check + tests (what CI runs)                                      |
| `pnpm lockfile:check`                                       | Fails when `pnpm-lock.yaml` doesn't match the package.json files (part of `pnpm check`)     |
| `pnpm typecheck` / `pnpm lint` / `pnpm test`                | The parts of `check` on their own                                                           |
| `pnpm test:e2e`                                             | Builds the web app, runs the Playwright smoke and axe accessibility tests against demo mode |
| `pnpm models:download [embedding\|generation]`              | Downloads the configured models into `MODEL_CACHE_DIR`                                      |
| `pnpm bench <github-url> [...] [--out file.md]`             | Time and peak memory per pipeline stage                                                     |
| `pnpm retention [--days N] [--dry-run]`                     | Deletes old analyses now (also runs daily inside the API)                                   |
| `pnpm verify:analysis <github-url> [--ref <branch-or-tag>]` | Runs the real pipeline on one repository and prints what was stored                         |
| `pnpm spike:generation` / `pnpm spike:embeddings`           | Checks that each model loads and answers on your machine                                    |

CI (GitHub Actions) runs install, typecheck, lint, format check and tests on Ubuntu and Windows, the Playwright
smoke test on Ubuntu, and builds and starts the Docker images.

## API reference

| Method | Path                                                                      | Purpose                                                                                                                                                                                          |
| ------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/healthz`                                                                | Storage, git and model status                                                                                                                                                                    |
| POST   | `/api/auth/token/login`                                                   | Mobile sign-in: `{ user, token, expiresAt }` in the body, no cookie                                                                                                                              |
| POST   | `/api/auth/token/signup`                                                  | Mobile sign-up, same answer                                                                                                                                                                      |
| POST   | `/api/auth/token/github`                                                  | Mobile GitHub sign-in: one-time code + PKCE verifier -> `{ user, token, expiresAt }`                                                                                                             |
| POST   | `/api/repositories/analyze`                                               | Body `{ "url": "https://github.com/owner/name", "ref"?: "v1" }` -> `202 { analysisId, reused }` (`reused`: same commit already analyzed)                                                         |
| GET    | `/api/repositories/:id/status`                                            | `{ stage, progress, error, attempts, canRetry, updatedAt }`                                                                                                                                      |
| POST   | `/api/repositories/:id/retry`                                             | Re-runs a failed analysis -> `202`                                                                                                                                                               |
| GET    | `/api/repositories?limit=20`                                              | Recent analyses                                                                                                                                                                                  |
| GET    | `/api/repositories/:id/overview`                                          | Counts, languages, technologies, entry points, run signals, summary                                                                                                                              |
| GET    | `/api/repositories/:id/files`                                             | File list with parse status, plus omitted files and reasons                                                                                                                                      |
| GET    | `/api/repositories/:id/files/content?path=src/a.ts`                       | File text, capped at `FILE_VIEW_MAX_BYTES`, traversal-safe                                                                                                                                       |
| GET    | `/api/repositories/:id/dependencies`                                      | Declared packages, imports by package and by code group, unknown imports                                                                                                                         |
| GET    | `/api/repositories/:id/graph`                                             | File dependency graph; filters `directory`, `language`, `minFanIn`, `focus`+`depth`; caps `maxNodes`/`maxEdges` with `truncated: true`                                                           |
| GET    | `/api/repositories/:id/impact?path=src/a.ts&maxDepth=3`                   | Files that import it, with distance and import chain (depth 1-10)                                                                                                                                |
| GET    | `/api/repositories/:id/flow?entry=src/main.ts&depth=3`                    | Static import flow from one file: files by import step, edges marked tree / cross / back (cycle); type-only imports skipped                                                                      |
| GET    | `/api/repositories/:id/modules?level=1&role=app`                          | Files grouped by directory level, imports aggregated between modules with counts and the underlying imports                                                                                      |
| GET    | `/api/repositories/:id/setup`                                             | Setup guide: stacks, runtimes, steps (each with evidence or "inferred"), env vars, ports, services, likely-to-break list, generated Docker suggestion; also a section of the Markdown report     |
| GET    | `/api/repositories/:id/symbol-impact?path=src/a.ts&symbol=foo&maxDepth=3` | Symbol-level impact: references with lines, direct and transitive dependents (cycle-safe), re-exporting files, safety hint, known blind spots; `support: "file_only"` for lexical-only languages |
| GET    | `/api/repositories/:id/symbols?path=src/a.ts`                             | Symbols of one file (name, kind, lines, exported, parent)                                                                                                                                        |
| GET    | `/api/repositories/:id/report`                                            | Markdown report built from the stored analysis: `{ filename, markdown, generatedAt }`                                                                                                            |
| GET    | `/api/repositories/:id/architecture`                                      | Layers and imports between them, folders, technologies, entry points                                                                                                                             |
| GET    | `/api/repositories/:id/endpoints`                                         | Detected HTTP endpoints                                                                                                                                                                          |
| GET    | `/api/repositories/:id/ask-index`                                         | Q&A index state: `pending`, `indexing`, `ready` or `unavailable` (with reason and fix command), chunk and vector counts                                                                          |
| POST   | `/api/repositories/:id/ask`                                               | Body `{ "question": "...", "conversationId"?: "..." }` -> answer, sources, validation, steps, evidence and generation status                                                                     |
| POST   | `/api/repositories/:id/ask/stream`                                        | Same as `/ask`, streamed as Server-Sent Events: `step`_, `sources`, `token`_, then `final` (or `error`)                                                                                          |
| GET    | `/api/repositories/:id/conversations/:conversationId`                     | Earlier turns of a conversation (expires `CONVERSATION_TTL_HOURS` after its last turn)                                                                                                           |
| GET    | `/api/repositories/:id/semantic-search?q=...&limit=10`                    | Hybrid retrieval over chunks (vectors + BM25, reciprocal rank fusion) with file, line range and scores                                                                                           |

Stages: `queued -> cloning -> scanning -> analyzing -> graphing -> chunking -> embedding -> ready | failed`. Read endpoints return `409 analysis_not_ready` until graph data is stored (from `chunking` on), and
every response about relationships includes `"note": "Detected static relationships, not runtime behavior."`
The `graphing` stage stores the file graph (fan-in, fan-out, cycles, entry points) and architecture signals, so
read APIs never recompute them. Type-only imports (TS `import type`, Python
`if TYPE_CHECKING:`) stay in the graph but are not counted as cycles. Each job shallow-clones into `DATA_DIR/tmp` (deleted when the job ends,
whatever the outcome), scans with the limits from `.env`, keeps full text of source/doc/config files under
`DATA_DIR/repos/<analysisId>/files`, and records why every other file was omitted.

## Mobile app

`apps/mobile` is an Expo (React Native) app for the same server, with the same features as the web app:
sign-up, log in (email or GitHub), forgot password and account settings (name, password, other devices, GitHub for
private repositories, deleting the account); analyzing a repository with live progress; and every analysis
section: Overview (with a shareable report), Files (code viewer with line links; tap a function to see where it is
used), Dependencies, Architecture, Graph and Flow (drawn diagrams you can scroll, zoom and tap), Impact (a file or
a function), Pull request, Ask (streamed answers with validation badges and citations that open the file;
conversations survive a restart), Setup and Interview (both shareable). It reuses `packages/shared` (schemas,
typed client, form, polling and answer rules) and `packages/diagrams` (the diagram model and layout the web app
draws), so both apps show the same data the same way.

Known limitations on the phone: diagrams zoom with buttons (no pinch) and can't be exported as images; the
password reset link from the email opens the web app; the Interview and Setup downloads are shared as text.

To try it with Expo Go (install it from the Play Store or App Store; it must support Expo SDK 58):

```powershell
# Terminal 1, at the repo root: the web app and API, reachable from your phone on the same Wi-Fi
pnpm dev:lan
# Terminal 2
cd apps/mobile
pnpm start
```

Scan the QR code with Expo Go (Android) or the Camera app (iPhone). In the app's Settings enter
`http://<your computer's IP>:5173` (find the IP with `ipconfig`, "IPv4 Address"), tap **Test connection**, then
**Save**. If Windows asks whether Node.js may use the network, allow it for private networks.

**Sign in with GitHub on the phone.** GitHub sends people back to `PUBLIC_WEB_URL`, and on a phone
`localhost` is the phone itself. For testing on Wi-Fi, set `PUBLIC_WEB_URL=http://<your computer's IP>:5173` in
`.env`, set your GitHub OAuth app's callback URL to `http://<your computer's IP>:5173/api/auth/github/callback`,
and open the web app at that address too. The app opens GitHub in an in-app browser; the server sends it back
with a one-time code (never a session), which only the app that started the sign-in can trade for a session,
because it also has to send a secret it kept (PKCE). Connecting GitHub for private repositories works the same
way, with a short-lived one-time link code (`POST /api/auth/github/mobile-link`).

**Build an installable APK.** Expo's build service (EAS) builds the APK in the cloud, so you don't need Android
Studio. Create a free account at expo.dev, then:

```powershell
cd apps/mobile
npx --yes eas-cli@latest login      # type your Expo password in this terminal, never in a chat or file
pnpm apk                            # the first run asks to create the project; answer yes
```

The build takes about 10–20 minutes. When it finishes, the terminal prints a link and a QR code: open it on
the phone, download the `.apk` and install it (Android asks you to allow installs from your browser once). The
first run adds `extra.eas.projectId` to `app.json`; commit that change. The `apk` profile in `eas.json` makes a
plain APK for sharing directly (GitHub Releases, a link on your resume), not a Play Store bundle. Native packages are pinned to the versions Expo 58 was built against
(`expo/bundledNativeModules.json`); a test fails if they drift, because Expo Go hides a mismatch that
breaks the APK build.

The installed app works like Expo Go: enter your server address in Settings. Android normally blocks plain
`http://` addresses in installed apps (Expo Go allows them), so the app turns that block off
(`usesCleartextTraffic`, via `expo-build-properties`) to let it reach `http://<your computer's IP>:5173` on
your Wi-Fi. Use an `https://` address whenever the server is on the internet. Passwords and tokens are still
sent only to the server you entered, and the session stays in the phone's secure storage.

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

The `embedding` stage embeds chunks in batches of `EMBEDDING_BATCH_SIZE`. Chunks from test files and tiny files
(a single chunk under 80 non-whitespace characters) are indexed by keyword only: they stay in BM25 search and can
still be Ask evidence, but get no vector (see [docs/performance.md](docs/performance.md)). Vectors are cached by
(embedding model id, sha256 of the embedded text), so analyzing the same code again reuses them and switching
models never mixes vectors. If the embedding model is not downloaded, or embedding fails, the analysis still
finishes and the dashboard works; only Ask is marked `unavailable`, with the reason and the fix command. After
`pnpm models:download`, restarting the API builds the missing indexes automatically.

Retrieval is hybrid: cosine similarity over vectors plus BM25 over a word-level FTS5 index of chunks (identifiers are
also split, so "user" matches `getUserById`), merged with reciprocal rank fusion (k = 60).

## Ask in detail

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

| Route                                           | What it shows                                                                                         |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `/`                                             | Analyze form (same URL/ref rules as the server), three examples, recent analyses, system status badge |
| `/analysis/:id`                                 | Redirects to `/analysis/:id/overview`                                                                 |
| `/analysis/:id/overview`                        | Dashboard: stat cards, language bar, technologies, and "Start here" (entry points, hubs, endpoints)   |
| `/analysis/:id/files?path=src/a.ts&line=12-20`  | File tree and viewer; the deep link opens the file and highlights the lines                           |
| `/analysis/:id/dependencies`                    | Graph of code groups → packages; package details; tables of packages, manifests and imports below     |
| `/analysis/:id/architecture?view=layers`        | Layer graph (or `view=folders`: the folder map), entry points and technologies, with evidence files   |
| `/analysis/:id/graph?focus=src/a.ts&depth=2`    | Dependency graph (React Flow): role/directory/language/fan-in filters, focus and depth, details panel |
| `/analysis/:id/flow`                            | Static import flow from a detected entry point, by import step                                        |
| `/analysis/:id/files?path=src/a.ts&symbol=foo`  | Files viewer with the symbol selected: its lines highlighted and its impact panel open                |
| `/analysis/:id/impact?path=src/a.ts&symbol=foo` | Symbol impact graph: dependents in columns by distance, re-exporting files, JSON/SVG/PNG export       |
| `/analysis/:id/impact?path=src/a.ts&depth=3`    | Files affected by changing a file, by distance, with each import chain                                |
| `/analysis/:id/ask?c=<conversationId>`          | Ask: streamed answers with numbered citations that open the Files tab at the cited lines              |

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

**Design and keyboard.** Colors (light and dark), type, spacing, radius, shadows and motion are tokens in
`apps/web/src/design/tokens.ts`; a test checks their contrast in both themes, and `e2e/a11y.spec.ts` runs axe on
every screen. Tabs are grouped into Explore, Understand and Learn. Shortcuts: `/` focuses the page's filter box,
`g` then a letter switches tabs (`o` Overview, `f` Files, `d` Dependencies, `a` Ask...). Before/after screenshots
at desktop, tablet and 375px: [docs/ui-polish.md](docs/ui-polish.md).

## Layout

```
apps/api         Express 5 API: config, SQLite, health, model providers
apps/web         React + Vite + Tailwind + shadcn/ui dashboard
packages/shared  zod schemas, the endpoint contract, and the typed client derived from it
```

```
demo/sample-repo  The bundled demo repository (analyzed locally in DEMO_MODE, never executed)
docker/           Dockerfiles, the nginx config for the web container, the Caddyfile for HTTPS
docs/             Deployment guide, performance numbers, benchmark output
```

The API contract lives in `packages/shared/src/contract.ts`. The server registers routes from it and
validates responses against it; the web client's methods are derived from it. There is no generated code.
