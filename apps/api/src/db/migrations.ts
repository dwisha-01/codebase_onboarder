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
];
