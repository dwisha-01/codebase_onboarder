import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Router } from 'wouter';
import { memoryLocation } from 'wouter/memory-location';
import { analysisIdFromPath, isTypingTarget } from '@/lib/shortcuts';
import { KeyboardShortcuts } from './keyboard-shortcuts';

function setup(path = '/analysis/abc/overview', extra?: React.ReactNode) {
  const location = memoryLocation({ path, record: true });
  render(
    <Router hook={location.hook}>
      {extra}
      <KeyboardShortcuts />
    </Router>,
  );
  return location;
}

describe('keyboard shortcuts', () => {
  it('g then a letter switches tabs inside an analysis', () => {
    const location = setup();
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'f' });
    expect(location.history.at(-1)).toBe('/analysis/abc/files');
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 's' });
    expect(location.history.at(-1)).toBe('/analysis/abc/search');
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'o' });
    expect(location.history.at(-1)).toBe('/analysis/abc/overview');
  });

  it('ignores keys typed into fields and keys with modifiers', () => {
    const location = setup('/analysis/abc/overview', <input aria-label="field" />);
    const field = screen.getByLabelText('field');
    fireEvent.keyDown(field, { key: 'g' });
    fireEvent.keyDown(field, { key: 'f' });
    fireEvent.keyDown(window, { key: 'g', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'f' });
    expect(location.history).toEqual(['/analysis/abc/overview']);
  });

  it('/ focuses the page search box, or opens Search when there is none', () => {
    const location = setup('/analysis/abc/overview');
    fireEvent.keyDown(window, { key: '/' });
    expect(location.history.at(-1)).toBe('/analysis/abc/search');
  });

  it('/ focuses a field marked as the page search', () => {
    setup('/', <input aria-label="url" data-shortcut="search" />);
    fireEvent.keyDown(window, { key: '/' });
    expect(screen.getByLabelText('url')).toHaveFocus();
  });

  it('? opens a help dialog that lists the shortcuts', () => {
    setup();
    fireEvent.keyDown(window, { key: '?' });
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts', hidden: true });
    expect(dialog).toHaveAttribute('open');
    expect(dialog).toHaveTextContent('Focus the search or filter box');
    expect(dialog).toHaveTextContent('Overview');
    fireEvent.click(screen.getByRole('button', { name: 'Close', hidden: true }));
    expect(dialog).not.toHaveAttribute('open');
  });
});

describe('shortcut helpers', () => {
  it('treats text fields as typing targets but not checkboxes or buttons', () => {
    const text = document.createElement('input');
    const box = document.createElement('input');
    box.type = 'checkbox';
    expect(isTypingTarget(text)).toBe(true);
    expect(isTypingTarget(box)).toBe(false);
    expect(isTypingTarget(document.createElement('textarea'))).toBe(true);
    expect(isTypingTarget(document.createElement('button'))).toBe(false);
  });

  it('reads the analysis id from a path', () => {
    expect(analysisIdFromPath('/analysis/abc/files')).toBe('abc');
    expect(analysisIdFromPath('/')).toBeNull();
  });
});
