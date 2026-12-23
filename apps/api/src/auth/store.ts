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

  // --- Password reset --------------------------------------------------------------------------

  /** A new single-use reset token (replaces earlier unused ones for this user). */
  createPasswordReset(userId: string, ttlMinutes: number): string {
    const token = randomBytes(32).toString('base64url');
    const now = this.now();
    this.db.transaction(() => {
      this.db
        .prepare('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL')
        .run(userId);
      this.db
        .prepare(
          'INSERT INTO password_resets (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
        )
        .run(
          hashToken(token),
          userId,
          now.toISOString(),
          new Date(now.getTime() + ttlMinutes * 60_000).toISOString(),
        );
    })();
    return token;
  }

  /**
   * Uses a reset token: sets the new password, marks the token used and ends every session of the
   * user. Returns the user, or null if the token is unknown, used or expired.
   */
  consumePasswordReset(token: string, passwordHash: string): StoredUser | null {
    const nowIso = this.now().toISOString();
    return this.db.transaction(() => {
      const row = this.db
        .prepare(
          'SELECT user_id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?',
        )
        .get(hashToken(token), nowIso) as { user_id: string } | undefined;
      if (!row) return null;
      this.db
        .prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ?')
        .run(nowIso, hashToken(token));
      this.db
        .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
        .run(passwordHash, row.user_id);
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.user_id);
      return this.findById(row.user_id);
    })();
  }

  // --- Account settings ------------------------------------------------------------------------

  rename(userId: string, name: string): StoredUser | null {
    this.db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, userId);
    return this.findById(userId);
  }

  setPassword(userId: string, passwordHash: string): void {
    this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, userId);
  }

  /** Ends every session of the user except the given one; returns how many ended. */
  endOtherSessions(userId: string, keepToken: string | null): number {
    return this.db
      .prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?')
      .run(userId, keepToken ? hashToken(keepToken) : '').changes;
  }

  sessionCount(userId: string): number {
    return (
      this.db
        .prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND expires_at > ?')
        .get(userId, this.now().toISOString()) as { n: number }
    ).n;
  }

  /**
   * Links a GitHub account to an existing user. Returns false when that GitHub account already
   * belongs to a different user.
   */
  linkGithub(userId: string, githubId: string, login: string): boolean {
    const owner = this.db.prepare('SELECT id FROM users WHERE github_id = ?').get(githubId) as
      { id: string } | undefined;
    if (owner && owner.id !== userId) return false;
    this.db
      .prepare('UPDATE users SET github_id = ?, github_login = ? WHERE id = ?')
      .run(githubId, login, userId);
    return true;
  }

  /**
   * Deletes the account: sessions, reset links, GitHub token and analysis links go with it (foreign
   * keys), as do its private analyses' links; its Ask conversations are removed too.
   */
  deleteUser(userId: string): void {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM conversations WHERE user_id = ?').run(userId);
      this.db
        .prepare('UPDATE analyses SET owner_user_id = NULL WHERE owner_user_id = ?')
        .run(userId);
      this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    })();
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
