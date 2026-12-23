import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyText, notify } from '@/lib/notify';
import { Toaster } from './toaster';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Toaster', () => {
  it('shows messages sent before it started listening', () => {
    notify('Sent before mount');
    render(<Toaster />);
    expect(screen.getByRole('status', { name: 'Notifications' })).toHaveTextContent(
      'Sent before mount',
    );
  });

  it('announces notifications in a live region and hides them after a while', () => {
    vi.useFakeTimers();
    render(<Toaster duration={1000} />);
    const region = screen.getByRole('status', { name: 'Notifications' });
    expect(region).toHaveAttribute('aria-live', 'polite');
    act(() => notify('Downloaded graph.svg'));
    expect(region).toHaveTextContent('Downloaded graph.svg');
    act(() => vi.advanceTimersByTime(1100));
    expect(region).not.toHaveTextContent('Downloaded graph.svg');
  });

  it('can be dismissed and keeps at most three', () => {
    render(<Toaster />);
    act(() => ['a', 'b', 'c', 'd'].forEach((m) => notify(m)));
    expect(screen.getAllByRole('button', { name: 'Dismiss notification' })).toHaveLength(3);
    act(() => screen.getAllByRole('button', { name: 'Dismiss notification' })[0]!.click());
    expect(screen.getAllByRole('button', { name: 'Dismiss notification' })).toHaveLength(2);
  });

  it('confirms copies, and reports a clipboard that is unavailable', async () => {
    render(<Toaster />);
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    await act(async () => expect(await copyText('npm i', 'Command')).toBe(true));
    expect(writeText).toHaveBeenCalledWith('npm i');
    expect(screen.getByText('Command copied')).toBeInTheDocument();

    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    await act(async () => expect(await copyText('x')).toBe(false));
    expect(screen.getByText(/Could not copy/)).toBeInTheDocument();
  });
});
