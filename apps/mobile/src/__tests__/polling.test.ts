import { ApiError, type AnalysisStatus } from '@onboarder/shared';
import { PollTracker } from '@/lib/polling';

const status = (stage: AnalysisStatus['stage'], progress = 0.1): AnalysisStatus => ({
  analysisId: 'a',
  stage,
  progress,
  error: null,
  attempts: 1,
  canRetry: false,
  updatedAt: new Date().toISOString(),
});

describe('progress polling (shared rules)', () => {
  it('polls every 2 s while running and stops on ready or failed', () => {
    const tracker = new PollTracker();
    expect(tracker.delay()).toBe(2000);
    tracker.success(status('cloning'));
    expect(tracker.delay()).toBe(2000);
    tracker.success(status('ready', 1));
    expect(tracker.delay()).toBe(false);
    const failed = new PollTracker();
    failed.success(status('failed'));
    expect(failed.delay()).toBe(false);
  });

  it('backs off on errors, resets after a success, and stops when the analysis is gone', () => {
    const tracker = new PollTracker();
    tracker.failure(new ApiError(0, 'network_error', 'offline'));
    expect(tracker.delay()).toBe(4000);
    tracker.failure(new ApiError(0, 'network_error', 'offline'));
    expect(tracker.delay()).toBe(8000);
    for (let i = 0; i < 10; i++) tracker.failure(new ApiError(503, 'x', 'down'));
    expect(tracker.delay()).toBe(30_000);
    tracker.success(status('scanning'));
    expect(tracker.delay()).toBe(2000);
    tracker.failure(new ApiError(404, 'analysis_not_found', 'gone'));
    expect(tracker.delay()).toBe(false);
  });

  it('slows down gently while nothing changes', () => {
    const tracker = new PollTracker();
    for (let i = 0; i < 11; i++) tracker.success(status('embedding', 0.8));
    expect(tracker.delay()).toBe(3000);
    tracker.success(status('embedding', 0.9));
    expect(tracker.delay()).toBe(2000);
  });
});
