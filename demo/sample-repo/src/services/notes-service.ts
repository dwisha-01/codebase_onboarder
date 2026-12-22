import { randomUUID } from 'node:crypto';
import type { MemoryStore } from '../db/memory-store.js';
import type { Note, NoteInputType } from '../models/note.js';
import { logger } from '../utils/logger.js';

/** Business rules for notes: ids, timestamps and ordering live here, not in the routes. */
export class NotesService {
  constructor(private readonly store: MemoryStore) {}

  list(): Note[] {
    return this.store.all().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  create(input: NoteInputType): Note {
    const note: Note = { id: randomUUID(), ...input, createdAt: new Date().toISOString() };
    this.store.put(note);
    logger.info(`note created: ${note.id}`);
    return note;
  }

  remove(id: string): boolean {
    return this.store.delete(id);
  }
}
