# Performance

Measured with `pnpm bench <github-url> ...`, which runs the real pipeline on a fresh temporary
`DATA_DIR` (your normal database is not touched), one repository per child process so peak memory
is per repository, then asks one question and submits the same URL a second time. It prints time
and peak resident memory (RSS, sampled every 20 ms) per stage.

```
pnpm bench https://github.com/expressjs/express https://github.com/pallets/flask https://github.com/nestjs/nest --out docs/bench/mine.md
```

**Read these numbers with care.** They were measured in a 2-vCPU Linux container where Hugging
Face is not reachable, so both model providers were the built-in fakes (`EMBEDDING_PROVIDER=fake`,
`GENERATION_PROVIDER=fake`). Every stage except _embed_ and _first Ask answer_ is real work. With
the fakes, _embed_ measures our own overhead plus a cheap hashing stand-in; with the real
jina-embeddings model the stage is much slower, and its time grows with the number of vectors
computed. So the "vectors computed" column is the number to compare for real-model cost. Run the
command above on your own machine with the models downloaded to get real embed and Ask numbers.

Raw output: [before](bench/before.md), [after](bench/after.md).

## Before and after

| Repository                | Files | Chunks |   Vectors computed |             Embed | Total (clone → first answer) |     Peak RSS |          Same commit again |
| ------------------------- | ----: | -----: | -----------------: | ----------------: | ---------------------------: | -----------: | -------------------------: |
| expressjs/express (small) |   216 |    911 |      911 → **490** | 1.97 → **0.62 s** |            4.70 → **3.37 s** | 309 → 303 MB | full pipeline → **0.36 s** |
| pallets/flask (medium)    |   229 |  1,372 |    1,372 → **860** | 2.30 → **1.90 s** |            3.99 → **3.79 s** | 287 → 288 MB | full pipeline → **0.36 s** |
| nestjs/nest (large)       | 2,837 | 13,558 | 13,508 → **8,358** |  25.2 → **9.5 s** |            45.9 → **29.1 s** | 713 → 670 MB | full pipeline → **0.47 s** |

Per-stage baseline for the large repository (before): clone 1.3 s, scan 1.8 s, analyze 13.5 s,
graph 1.9 s, chunk 1.5 s, embed 25.2 s, first answer 0.7 s. Embed and analyze were the only stages
worth working on; clone, scan, graph and chunk are each under 2 seconds.

Web app: main JavaScript bundle **1,025.7 KB → 568.0 KB** (gzip 323 KB → 178 KB). The graph,
diagram and file viewer code now loads when those tabs are opened.

## What changed, and why

Each change was chosen from the numbers above. None of them weakens validation or changes what the
analysis finds.

1. **Keyword-only chunks for test code and tiny files.** In the large repository, test files were
   37% of all chunks, and the CPU profile showed embedding as the biggest stage. Chunks from test
   files and from tiny files (one chunk under 80 non-whitespace characters, such as a barrel
   `index.ts`) are still stored and indexed for BM25, so search and the keyword side of Ask still
   find them. They just get no vector, which saves 37–46% of embedding work. Short functions
   inside real files are still embedded. (An earlier version also skipped short chunks anywhere,
   but that dropped real functions like `saveUserToDatabase` from vector search, so it was narrowed
   to whole tiny files.) The Ask index screen says how many chunks are keyword-only.
2. **Cache by repository and commit.** Analyses are deterministic per commit, so submitting a
   repository whose current commit already has a ready analysis now returns that analysis
   (`reused: true` in the response) after one `git ls-remote` (same protocol and credential
   restrictions as the clone, URL after `--`). If the lookup fails, it simply analyzes. A new
   commit always gets a new analysis. Embedding vectors were already cached by content hash.
3. **Lazy-loaded tabs.** The first page load no longer downloads React Flow, the diagram exporters
   and the file viewer.
4. **gzip on non-stream responses.** JSON responses (report, graph, file lists) are compressed;
   `/ask/stream` is never compressed or buffered, so answers still stream.

Measured and **not** changed:

- **Parallel parsing.** A bounded worker-thread pool for TypeScript/JavaScript parsing is
  implemented (`ANALYZE_WORKERS`), and a test proves it gives identical results. On this 2-core
  machine, two workers made the large repository's analyze stage slower (13.9 s → 15.3 s) and
  raised peak memory by about 230 MB, because each worker has to start and load the TypeScript
  compiler (about 1.2 s). So it is off by default (`ANALYZE_WORKERS=1`). On a machine with 6+ cores,
  try `ANALYZE_WORKERS=4 pnpm bench <url>` and keep it only if analyze gets faster.
- **Transactions and prepared statements for bulk inserts.** Already in place: every bulk write
  (files, symbols, graph, chunks, vectors) is one transaction with statements prepared once. The
  store was about 4% of CPU time in the profile.
