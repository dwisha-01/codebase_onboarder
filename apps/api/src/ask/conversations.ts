import { randomUUID } from 'node:crypto';
import { AskResponseSchema, type AskResponse } from '@onboarder/shared';
import type { Db } from '../db/database.js';

export interface Conversation {
  id: string;
  analysisId: string;
  expiresAt: string;
  turns: AskResponse[];
}

/**
 * Conversation memory in SQLite, so follow-up questions keep working across API restarts.
 * Each conversation expires `ttlHours` after its last turn; expired ones are deleted lazily.
 */
export class ConversationStore {
  constructor(
    private readonly db: Db,
    private readonly ttlHours: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private expiry(): string {
    return new Date(this.now().getTime() + this.ttlHours * 3_600_000).toISOString();
  }

  /** Deletes expired conversations; returns how many were removed. */
  purgeExpired(): number {
    return this.db
      .prepare('DELETE FROM conversations WHERE expires_at <= ?')
      .run(this.now().toISOString()).changes;
  }

  /**
   * A live conversation of this analysis, or null if unknown, expired, from another analysis, or
   * (when a user is given) owned by someone else.
   */
  get(analysisId: string, id: string, userId?: string): Conversation | null {
    const row = this.db
      .prepare('SELECT id, analysis_id, expires_at, user_id FROM conversations WHERE id = ?')
      .get(id) as
      { id: string; analysis_id: string; expires_at: string; user_id: string | null } | undefined;
    if (!row || row.analysis_id !== analysisId || row.expires_at <= this.now().toISOString()) {
      return null;
    }
    if (userId !== undefined && row.user_id !== userId) return null;
    const turns = (
      this.db
        .prepare(
          'SELECT response_json FROM conversation_turns WHERE conversation_id = ? ORDER BY seq',
        )
        .all(id) as { response_json: string }[]
    ).map((r) => AskResponseSchema.parse(JSON.parse(r.response_json)));
    return { id: row.id, analysisId: row.analysis_id, expiresAt: row.expires_at, turns };
  }

  create(analysisId: string, userId?: string): string {
    const id = randomUUID();
    const ts = this.now().toISOString();
    this.db
      .prepare(
        'INSERT INTO conversations (id, analysis_id, created_at, updated_at, expires_at, user_id) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(id, analysisId, ts, ts, this.expiry(), userId ?? null);
    return id;
  }

  addTurn(id: string, response: AskResponse): void {
    const ts = this.now().toISOString();
    this.db.transaction(() => {
      const next = (
        this.db
          .prepare(
            'SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM conversation_turns WHERE conversation_id = ?',
          )
          .get(id) as { seq: number }
      ).seq;
      this.db
        .prepare(
          'INSERT INTO conversation_turns (conversation_id, seq, question, response_json, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(id, next, response.question, JSON.stringify(response), ts);
      this.db
        .prepare('UPDATE conversations SET updated_at = ?, expires_at = ? WHERE id = ?')
        .run(ts, this.expiry(), id);
    })();
  }
}
