import express from 'express';
import { requireToken } from './middleware/auth.js';
import { healthRouter } from './routes/health.js';
import { notesRouter } from './routes/notes.js';
import { MemoryStore } from './db/memory-store.js';
import { NotesService } from './services/notes-service.js';

/** Builds the Express app; the store is injectable so tests can use a fresh one. */
export function createApp(store = new MemoryStore()) {
  const app = express();
  app.use(express.json({ limit: '32kb' }));
  app.use(healthRouter());
  app.use(requireToken(process.env.API_TOKEN ?? ''));
  app.use(notesRouter(new NotesService(store)));
  return app;
}
