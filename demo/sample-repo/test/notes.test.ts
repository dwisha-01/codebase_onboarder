import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../src/db/memory-store.js';
import { NotesService } from '../src/services/notes-service.js';

describe('NotesService', () => {
  it('lists the newest note first', () => {
    const notes = new NotesService(new MemoryStore());
    const first = notes.create({ title: 'first', body: '', tags: [] });
    const second = notes.create({ title: 'second', body: '', tags: [] });
    expect(notes.list().map((n) => n.id)).toEqual([second.id, first.id]);
  });
});
