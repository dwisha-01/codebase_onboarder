import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { AuthUser } from '@onboarder/shared';

interface UserRow {
  id: string;
  name: string;
  email: string | null;
  password_hash: string | null;
  github_id: string | null;
  github_login: string | null;
}

export interface StoredUser extends AuthUser {
  passwordHash: string | null;
}

const toUser = (row: UserRow): StoredUser => ({
  id: row.id,
  name: row.name,
  email: row.email,
  githubLogin: row.github_login,
  passwordHash: row.password_hash,
});

export const publicUser = ({ id, name, email, githubLogin }: StoredUser): AuthUser => ({
  id,
  name,
  email,
  githubLogin,
});

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Accounts, sessions and which analyses belong to whom. */
export class AuthStore {
  constructor(
    private readonly db: Database.Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  findByEmail(email: string): StoredUser | null {
    const row = this.db.prepare('SELECT * FROM users WHERE email = ?').get(email) as
      UserRow | undefined;
    return row ? toUser(row) : null;
  }

  findById(id: string): StoredUser | null {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
    return row ? toUser(row) : null;
  }

  /** Returns null when the email is taken. */
  createPasswordUser(name: string, email: string, passwordHash: string): StoredUser | null {
    const id = randomUUID();
    const result = this.db
      .prepare(
        'INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING',
      )
      .run(id, name, email, passwordHash, this.now().toISOString());
    return result.changes === 1 ? this.findById(id) : null;
  }

  /**
   * Finds or creates the account for a GitHub user, by GitHub's numeric id (never by email, so a
   * GitHub account can't take over an email account that merely shares the address).
   */
  upsertGithubUser(githubId: string, login: string, name: string): StoredUser {
    const existing = this.db.prepare('SELECT * FROM users WHERE github_id = ?').get(githubId) as
      UserRow | undefined;
    if (existing) {
      this.db.prepare('UPDATE users SET github_login = ? WHERE id = ?').run(login, existing.id);
      return toUser({ ...existing, github_login: login });
    }
    const id = randomUUID();
    this.db
      .prepare(
        'INSERT INTO users (id, name, github_id, github_login, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(id, name, githubId, login, this.now().toISOString());
    return this.findById(id)!;
  }

  /** A new random session token (only its hash is stored). */
  createSession(userId: string, ttlDays: number): { token: string; maxAgeSeconds: number } {
    const token = randomBytes(32).toString('base64url');
    const now = this.now();
    const maxAgeSeconds = ttlDays * 86_400;
    this.db
      .prepare(
        'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
      )
      .run(
        hashToken(token),
        userId,
        now.toISOString(),
        new Date(now.getTime() + maxAgeSeconds * 1000).toISOString(),
      );
    return { token, maxAgeSeconds };
  }

  userForSession(token: string): StoredUser | null {
    const row = this.db
      .prepare(
        'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?',
      )
      .get(hashToken(token), this.now().toISOString()) as UserRow | undefined;
    return row ? toUser(row) : null;
  }

  deleteSession(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }

  deleteExpiredSessions(): number {
    return this.db
      .prepare('DELETE FROM sessions WHERE expires_at <= ?')
      .run(this.now().toISOString()).changes;
  }

  linkAnalysis(userId: string, analysisId: string): void {
    this.db
      .prepare(
        `INSERT INTO user_analyses (user_id, analysis_id, created_at) VALUES (?, ?, ?)
         ON CONFLICT (user_id, analysis_id) DO UPDATE SET created_at = excluded.created_at`,
      )
      .run(userId, analysisId, this.now().toISOString());
  }

  canAccess(userId: string, analysisId: string): boolean {
    return !!this.db
      .prepare('SELECT 1 FROM user_analyses WHERE user_id = ? AND analysis_id = ?')
      .get(userId, analysisId);
  }
}
