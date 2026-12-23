import type Database from 'better-sqlite3';
import { decrypt, encrypt } from './secret-key.js';

export interface GithubConnection {
  login: string;
  scopes: string[];
  connectedAt: string;
}

/** GitHub access tokens for private repositories, encrypted at rest; never sent to the browser. */
export class GithubTokenStore {
  constructor(
    private readonly db: Database.Database,
    private readonly key: Buffer,
    private readonly now: () => Date = () => new Date(),
  ) {}

  save(userId: string, token: string, scopes: string[], login: string): void {
    this.db
      .prepare(
        `INSERT INTO github_tokens (user_id, ciphertext, scopes, login, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET ciphertext = excluded.ciphertext, scopes = excluded.scopes,
           login = excluded.login, created_at = excluded.created_at`,
      )
      .run(userId, encrypt(this.key, token), scopes.join(','), login, this.now().toISOString());
  }

  token(userId: string): string | null {
    const row = this.db
      .prepare('SELECT ciphertext FROM github_tokens WHERE user_id = ?')
      .get(userId) as { ciphertext: string } | undefined;
    return row ? decrypt(this.key, row.ciphertext) : null;
  }

  connection(userId: string): GithubConnection | null {
    const row = this.db
      .prepare('SELECT scopes, login, created_at FROM github_tokens WHERE user_id = ?')
      .get(userId) as { scopes: string; login: string; created_at: string } | undefined;
    return row
      ? {
          login: row.login,
          scopes: row.scopes.split(',').filter(Boolean),
          connectedAt: row.created_at,
        }
      : null;
  }

  remove(userId: string): boolean {
    return this.db.prepare('DELETE FROM github_tokens WHERE user_id = ?').run(userId).changes > 0;
  }

  /** The owner's token for a private analysis (used when cloning it, including after a restart). */
  tokenForAnalysis(analysisId: string): string | null {
    const row = this.db
      .prepare('SELECT owner_user_id FROM analyses WHERE id = ? AND is_private = 1')
      .get(analysisId) as { owner_user_id: string | null } | undefined;
    return row?.owner_user_id ? this.token(row.owner_user_id) : null;
  }
}
