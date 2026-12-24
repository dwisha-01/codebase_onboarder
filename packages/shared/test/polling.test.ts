import { describe, expect, it } from 'vitest';
import {
  BASE_POLL_MS,
  MAX_ERROR_BACKOFF_MS,
  MAX_IDLE_BACKOFF_MS,
  nextPollDelay,
} from '../src/client-rules.js';

const base = { stage: 'cloning' as const, consecutiveErrors: 0, unchangedPolls: 0 };

describe('nextPollDelay', () => {
  it('polls every 2 seconds while the analysis is running', () => {
    expect(BASE_POLL_MS).toBe(2000);
    expect(nextPollDelay(base)).toBe(2000);
    expect(nextPollDelay({ ...base, stage: null })).toBe(2000);
    for (const stage of [
      'queued',
      'scanning',
      'analyzing',
      'graphing',
      'chunking',
      'embedding',
    ] as const) {
      expect(nextPollDelay({ ...base, stage })).toBe(2000);
    }
  });

  it('stops when ready, failed or not found', () => {
    expect(nextPollDelay({ ...base, stage: 'ready' })).toBe(false);
    expect(nextPollDelay({ ...base, stage: 'failed' })).toBe(false);
    expect(nextPollDelay({ ...base, notFound: true })).toBe(false);
    expect(nextPollDelay({ ...base, stage: 'failed', consecutiveErrors: 3 })).toBe(false);
  });

  it('backs off exponentially on errors, capped at 30 s', () => {
    expect(nextPollDelay({ ...base, consecutiveErrors: 1 })).toBe(4000);
    expect(nextPollDelay({ ...base, consecutiveErrors: 2 })).toBe(8000);
    expect(nextPollDelay({ ...base, consecutiveErrors: 3 })).toBe(16000);
    expect(nextPollDelay({ ...base, consecutiveErrors: 10 })).toBe(MAX_ERROR_BACKOFF_MS);
  });

  it('slows gently while nothing changes, capped at 10 s', () => {
    expect(nextPollDelay({ ...base, unchangedPolls: 9 })).toBe(2000);
    expect(nextPollDelay({ ...base, unchangedPolls: 10 })).toBe(3000);
    expect(nextPollDelay({ ...base, unchangedPolls: 20 })).toBe(4500);
    expect(nextPollDelay({ ...base, unchangedPolls: 500 })).toBe(MAX_IDLE_BACKOFF_MS);
  });
});
