import type { Note } from '../models/note.js';

/** In-memory storage. Swap for a database-backed store with the same methods. */
export class MemoryStore {
  private readonly notes = new Map<string, Note>();

  all(): Note[] {
    return [...this.notes.values()];
  }

  put(note: Note): void {
    this.notes.set(note.id, note);
  }

  delete(id: string): boolean {
    return this.notes.delete(id);
  }
}
