export interface Migration {
  version: number;
  name: string;
  sql: string;
}

/**
 * Append-only list. Never edit a migration that has shipped; add a new one instead.
 * Later phases add analyses, jobs, files, chunks, vectors (Float32 BLOB), FTS5 tables and conversations.
 */
export const migrations: Migration[] = [
  {
    version: 1,
    name: 'init',
    sql: `
      CREATE TABLE app_meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `,
  },
  {
    version: 2,
    name: 'analyses-jobs-scan',
    sql: `
      -- One row per submission; every submission is a new snapshot.
      CREATE TABLE analyses (
        id            TEXT PRIMARY KEY,
        repo_url      TEXT NOT NULL,
        owner         TEXT NOT NULL,
        name          TEXT NOT NULL,
        requested_ref TEXT,
        resolved_ref  TEXT,
        commit_sha    TEXT,
        created_at    TEXT NOT NULL
      );
      CREATE INDEX analyses_created_at ON analyses (created_at DESC);

      CREATE TABLE jobs (
        analysis_id   TEXT PRIMARY KEY REFERENCES analyses (id) ON DELETE CASCADE,
        stage         TEXT NOT NULL,
        progress      REAL NOT NULL DEFAULT 0,
        error_code    TEXT,
        error_message TEXT,
        attempts      INTEGER NOT NULL DEFAULT 0,
        started_at    TEXT,
        finished_at   TEXT,
        updated_at    TEXT NOT NULL
      );
      CREATE INDEX jobs_stage ON jobs (stage);

      CREATE TABLE files (
        analysis_id         TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        path                TEXT NOT NULL,
        language            TEXT,
        kind                TEXT NOT NULL,
        size_bytes          INTEGER NOT NULL,
        line_count          INTEGER NOT NULL,
        sha256              TEXT NOT NULL,
        preview             TEXT NOT NULL,
        preview_truncated   INTEGER NOT NULL,
        text_retained       INTEGER NOT NULL,
        text_omitted_reason TEXT,
        PRIMARY KEY (analysis_id, path)
      );

      CREATE TABLE omitted_files (
        analysis_id TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        path        TEXT NOT NULL,
        reason      TEXT NOT NULL,
        size_bytes  INTEGER,
        PRIMARY KEY (analysis_id, path)
      );

      CREATE TABLE scan_summaries (
        analysis_id TEXT PRIMARY KEY REFERENCES analyses (id) ON DELETE CASCADE,
        stats_json  TEXT NOT NULL
      );

      CREATE TABLE manifests (
        analysis_id  TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        path         TEXT NOT NULL,
        ecosystem    TEXT NOT NULL,
        package_name TEXT,
        data_json    TEXT NOT NULL,
        error        TEXT,
        PRIMARY KEY (analysis_id, path)
      );

      CREATE TABLE config_files (
        analysis_id TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        path        TEXT NOT NULL,
        category    TEXT NOT NULL,
        tool        TEXT NOT NULL,
        PRIMARY KEY (analysis_id, path)
      );
    `,
  },
  {
    version: 3,
    name: 'code-analysis',
    sql: `
      -- How each source file was analyzed (parser used, or why it was skipped).
      CREATE TABLE file_analyses (
        analysis_id TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        path        TEXT NOT NULL,
        language    TEXT,
        parser      TEXT,
        status      TEXT NOT NULL,
        detail      TEXT,
        package     TEXT,
        PRIMARY KEY (analysis_id, path)
      );

      CREATE TABLE symbols (
        analysis_id TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        path        TEXT NOT NULL,
        name        TEXT NOT NULL,
        kind        TEXT NOT NULL,
        start_line  INTEGER NOT NULL,
        end_line    INTEGER NOT NULL,
        exported    INTEGER NOT NULL,
        parent      TEXT
      );
      CREATE INDEX symbols_file ON symbols (analysis_id, path);
      CREATE INDEX symbols_name ON symbols (analysis_id, name);

      CREATE TABLE imports (
        id             INTEGER PRIMARY KEY,
        analysis_id    TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        path           TEXT NOT NULL,
        line           INTEGER NOT NULL,
        specifier      TEXT NOT NULL,
        kind           TEXT NOT NULL,
        classification TEXT NOT NULL,
        resolved_path  TEXT,
        package_name   TEXT,
        reason         TEXT
      );
      CREATE INDEX imports_file ON imports (analysis_id, path);
      CREATE INDEX imports_target ON imports (analysis_id, resolved_path);

      -- Names each import introduces: default, namespace (*) and aliased named imports.
      CREATE TABLE import_bindings (
        import_id     INTEGER NOT NULL REFERENCES imports (id) ON DELETE CASCADE,
        analysis_id   TEXT NOT NULL,
        path          TEXT NOT NULL,
        local_name    TEXT NOT NULL,
        imported_name TEXT NOT NULL,
        binding_kind  TEXT NOT NULL
      );
      CREATE INDEX import_bindings_file ON import_bindings (analysis_id, path);

      -- Uses of imported or top-level declared names, found in the syntax tree.
      CREATE TABLE identifier_references (
        analysis_id TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        path        TEXT NOT NULL,
        name        TEXT NOT NULL,
        member      TEXT,
        line        INTEGER NOT NULL,
        binding     TEXT NOT NULL
      );
      CREATE INDEX identifier_references_file ON identifier_references (analysis_id, path);
      CREATE INDEX identifier_references_name ON identifier_references (analysis_id, name);

      -- Uses of imported names linked to the file and symbol they resolve to.
      CREATE TABLE symbol_references (
        analysis_id   TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        source_file   TEXT NOT NULL,
        source_line   INTEGER NOT NULL,
        local_name    TEXT NOT NULL,
        member        TEXT,
        target_file   TEXT,
        target_symbol TEXT,
        reason        TEXT
      );
      CREATE INDEX symbol_references_target ON symbol_references (analysis_id, target_file, target_symbol);
      CREATE INDEX symbol_references_source ON symbol_references (analysis_id, source_file);

      CREATE TABLE endpoints (
        analysis_id TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        path        TEXT NOT NULL,
        line        INTEGER NOT NULL,
        method      TEXT NOT NULL,
        route       TEXT NOT NULL,
        framework   TEXT NOT NULL,
        handler     TEXT
      );
      CREATE INDEX endpoints_analysis ON endpoints (analysis_id);

      CREATE TABLE run_signals (
        analysis_id TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        kind        TEXT NOT NULL,
        name        TEXT,
        value       TEXT,
        path        TEXT NOT NULL,
        line        INTEGER
      );
      CREATE INDEX run_signals_analysis ON run_signals (analysis_id, kind);
    `,
  },
  {
    version: 4,
    name: 'graph-architecture-search',
    sql: `
      -- Type-only imports (TS \`import type\`, Python \`if TYPE_CHECKING:\`) never load at run time.
      ALTER TABLE imports ADD COLUMN type_only INTEGER NOT NULL DEFAULT 0;

      -- Computed once when the job finishes, so read APIs never recompute them.
      CREATE TABLE graph_nodes (
        analysis_id        TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        path               TEXT NOT NULL,
        language           TEXT,
        kind               TEXT NOT NULL,
        directory          TEXT NOT NULL,
        grp                TEXT NOT NULL,
        layer              TEXT,
        fan_in             INTEGER NOT NULL,
        fan_out            INTEGER NOT NULL,
        cycle_id           INTEGER,
        is_entry           INTEGER NOT NULL,
        entry_reasons_json TEXT NOT NULL,
        PRIMARY KEY (analysis_id, path)
      );

      CREATE TABLE graph_edges (
        analysis_id  TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        source       TEXT NOT NULL,
        target       TEXT NOT NULL,
        import_count INTEGER NOT NULL,
        line         INTEGER NOT NULL,
        type_only    INTEGER NOT NULL,
        PRIMARY KEY (analysis_id, source, target)
      );
      CREATE INDEX graph_edges_target ON graph_edges (analysis_id, target);

      CREATE TABLE graph_cycles (
        analysis_id TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        cycle_id    INTEGER NOT NULL,
        size        INTEGER NOT NULL,
        files_json  TEXT NOT NULL,
        PRIMARY KEY (analysis_id, cycle_id)
      );

      CREATE TABLE architecture (
        analysis_id TEXT PRIMARY KEY REFERENCES analyses (id) ON DELETE CASCADE,
        data_json   TEXT NOT NULL
      );

      -- Path and full text of retained files. The trigram tokenizer gives case-insensitive substring search.
      CREATE VIRTUAL TABLE file_search USING fts5(path, content, analysis_id UNINDEXED, tokenize = 'trigram');
    `,
  },
  {
    version: 5,
    name: 'ask-index',
    sql: `
      CREATE TABLE chunks (
        id           INTEGER PRIMARY KEY,
        analysis_id  TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        path         TEXT NOT NULL,
        start_line   INTEGER NOT NULL,
        end_line     INTEGER NOT NULL,
        chunk_type   TEXT NOT NULL,
        symbol       TEXT,
        language     TEXT,
        content      TEXT NOT NULL,
        -- sha256 of the exact text that is embedded (header + content); the embedding cache key.
        content_hash TEXT NOT NULL
      );
      CREATE INDEX chunks_analysis ON chunks (analysis_id, path, start_line);

      -- Vectors are shared across analyses: the same text under the same model is embedded once.
      CREATE TABLE embedding_cache (
        model_id     TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        dimensions   INTEGER NOT NULL,
        vector       BLOB NOT NULL,
        created_at   TEXT NOT NULL,
        PRIMARY KEY (model_id, content_hash)
      );

      -- Word-level BM25 over chunks for hybrid retrieval (file_search uses trigrams for substring search).
      CREATE VIRTUAL TABLE chunk_search USING fts5(
        content, symbol, path, chunk_id UNINDEXED, analysis_id UNINDEXED,
        tokenize = 'unicode61 remove_diacritics 2'
      );

      CREATE TABLE ask_index (
        analysis_id       TEXT PRIMARY KEY REFERENCES analyses (id) ON DELETE CASCADE,
        state             TEXT NOT NULL,
        embedding_model   TEXT,
        chunks            INTEGER NOT NULL DEFAULT 0,
        embedded          INTEGER NOT NULL DEFAULT 0,
        reused_from_cache INTEGER NOT NULL DEFAULT 0,
        reason_code       TEXT,
        reason_message    TEXT,
        fix_command       TEXT,
        updated_at        TEXT NOT NULL
      );
    `,
  },
  {
    version: 6,
    name: 'conversations',
    sql: `
      -- Ask conversation memory; expires_at slides forward on every turn (CONVERSATION_TTL_HOURS).
      CREATE TABLE conversations (
        id          TEXT PRIMARY KEY,
        analysis_id TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL,
        expires_at  TEXT NOT NULL
      );
      CREATE INDEX conversations_expiry ON conversations (expires_at);

      CREATE TABLE conversation_turns (
        conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
        seq             INTEGER NOT NULL,
        question        TEXT NOT NULL,
        response_json   TEXT NOT NULL,
        created_at      TEXT NOT NULL,
        PRIMARY KEY (conversation_id, seq)
      );
    `,
  },
  {
    version: 7,
    name: 'keyword-only chunks',
    sql: `
      -- Chunks deliberately left without a vector (tests, very short chunks); still in BM25.
      ALTER TABLE ask_index ADD COLUMN keyword_only INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 8,
    name: 'accounts',
    sql: `
      -- email/password_hash are null for GitHub-only accounts; github_id is null for email ones.
      CREATE TABLE users (
        id            TEXT PRIMARY KEY,
        name          TEXT NOT NULL,
        email         TEXT UNIQUE,
        password_hash TEXT,
        github_id     TEXT UNIQUE,
        github_login  TEXT,
        created_at    TEXT NOT NULL
      );

      -- Only a SHA-256 of the session token is stored; the token itself lives in the cookie.
      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );
      CREATE INDEX sessions_user ON sessions (user_id);
      CREATE INDEX sessions_expiry ON sessions (expires_at);

      -- Which analyses each user started (or got from the cache of an identical commit).
      CREATE TABLE user_analyses (
        user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        analysis_id TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
        created_at  TEXT NOT NULL,
        PRIMARY KEY (user_id, analysis_id)
      );
      CREATE INDEX user_analyses_recent ON user_analyses (user_id, created_at);

      ALTER TABLE conversations ADD COLUMN user_id TEXT;
    `,
  },
  {
    version: 9,
    name: 'password reset, github tokens, private analyses',
    sql: `
      -- Single-use reset links; only a SHA-256 of the token is stored.
      CREATE TABLE password_resets (
        token_hash TEXT PRIMARY KEY,
        user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used_at    TEXT
      );
      CREATE INDEX password_resets_user ON password_resets (user_id);

      -- GitHub access token for private repositories, encrypted with AES-256-GCM.
      CREATE TABLE github_tokens (
        user_id    TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        ciphertext TEXT NOT NULL,
        scopes     TEXT NOT NULL,
        login      TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      -- A private repository's analysis belongs to one user and is never reused for anyone else.
      ALTER TABLE analyses ADD COLUMN is_private INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE analyses ADD COLUMN owner_user_id TEXT;
    `,
  },
  {
    version: 10,
    name: 'remove text search',
    sql: `
      -- The Search tab was removed; its trigram index held a second copy of every file.
      DROP TABLE IF EXISTS file_search;
    `,
  },
];
