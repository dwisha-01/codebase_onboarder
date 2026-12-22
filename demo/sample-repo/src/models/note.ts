import { z } from 'zod';

export const NoteInput = z.object({
  title: z.string().min(1).max(120),
  body: z.string().max(10_000).default(''),
  tags: z.array(z.string().max(30)).max(10).default([]),
});

export type NoteInputType = z.infer<typeof NoteInput>;

export interface Note extends NoteInputType {
  id: string;
  createdAt: string;
}
