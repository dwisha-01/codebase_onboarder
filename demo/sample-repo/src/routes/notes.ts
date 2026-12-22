import { Router } from 'express';
import { NoteInput } from '../models/note.js';
import type { NotesService } from '../services/notes-service.js';

export function notesRouter(notes: NotesService) {
  const router = Router();

  router.get('/notes', (_req, res) => {
    res.json(notes.list());
  });

  router.post('/notes', (req, res) => {
    const parsed = NoteInput.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    res.status(201).json(notes.create(parsed.data));
  });

  router.delete('/notes/:id', (req, res) => {
    const removed = notes.remove(req.params.id);
    res.status(removed ? 204 : 404).end();
  });

  return router;
}
