import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  GENERATED_SUGGESTION_LABEL,
  SETUP_GUIDE_NOTE,
  type SetupGuideResponse,
} from '@onboarder/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Router } from 'wouter';
import { memoryLocation } from 'wouter/memory-location';
import { ANALYSIS_ID, apiFetch } from '@/test/fixtures';
import { SetupTab } from './setup';

const GUIDE: SetupGuideResponse = {
  note: SETUP_GUIDE_NOTE,
  repository: { owner: 'acme', name: 'shop', url: 'https://github.com/acme/shop' },
  stacks: [
    {
      id: 'node',
      name: 'Node.js',
      tool: 'pnpm',
      root: '',
      basis: 'evidence',
      evidence: [{ path: 'package.json', line: 3, label: 'packageManager "pnpm@9.1.0"' }],
    },
  ],
  runtimes: [
    {
      runtime: 'Node.js',
      version: '>=20',
      basis: 'evidence',
      evidence: [{ path: 'package.json', line: 4, label: 'engines.node' }],
    },
  ],
  steps: [
    {
      id: '.:prerequisites:corepack',
      section: 'prerequisites',
      title: 'Enable pnpm with Corepack',
      detail: null,
      cwd: '',
      commands: [{ text: 'corepack enable', os: ['windows', 'macos', 'linux'] }],
      basis: 'inferred',
      inferredReason: 'The repository uses pnpm; Corepack is the usual way to install it.',
      evidence: [],
    },
    {
      id: '.:configure:env',
      section: 'configure',
      title: 'Create your .env file',
      detail: 'Then fill in: DATABASE_URL.',
      cwd: '',
      commands: [
        { text: 'cp .env.example .env', os: ['macos', 'linux'] },
        { text: 'Copy-Item .env.example .env', os: ['windows'] },
      ],
      basis: 'evidence',
      inferredReason: null,
      evidence: [{ path: '.env.example', line: null, label: 'example env file' }],
    },
    {
      id: '.:run:run',
      section: 'run',
      title: 'Start the app (dev)',
      detail: 'Runs: tsx watch src/server.ts',
      cwd: '',
      commands: [{ text: 'pnpm dev', os: ['windows', 'macos', 'linux'] }],
      basis: 'evidence',
      inferredReason: null,
      evidence: [{ path: 'package.json', line: 7, label: '"dev" script' }],
    },
  ],
  envVars: [
    {
      name: 'SECRET_KEY',
      documented: false,
      documentedIn: [],
      usedIn: [{ path: 'src/server.ts', line: 4, label: 'used in code' }],
      platform: false,
      hasDefaultInCode: false,
    },
  ],
  ports: [
    {
      port: 3000,
      label: 'port in code',
      evidence: [{ path: 'src/server.ts', line: 6, label: 'port in code' }],
    },
  ],
  services: [],
  likelyToBreak: [
    {
      id: 'windows_incompatible:package.json:clean',
      kind: 'windows_incompatible',
      severity: 'warning',
      title: '"clean" script may not work on Windows',
      detail: '`rm` does not exist in cmd.exe.',
      suggestion: 'Use rimraf.',
      evidence: [{ path: 'package.json', line: 9, label: '"clean" script' }],
    },
  ],
  generated: {
    label: GENERATED_SUGGESTION_LABEL,
    files: [{ filename: 'Dockerfile', content: '# Generated suggestion\nFROM node:20-slim\n' }],
  },
  envScanTruncated: false,
};

function renderTab(
  path = `/analysis/${ANALYSIS_ID}/setup?os=linux`,
  routes: Record<string, unknown> = { '/setup': GUIDE },
) {
  vi.stubGlobal('fetch', vi.fn(apiFetch(routes)));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const location = memoryLocation({ path, record: true });
  render(
    <QueryClientProvider client={client}>
      <Router hook={location.hook}>
        <SetupTab id={ANALYSIS_ID} />
      </Router>
    </QueryClientProvider>,
  );
  return location;
}
afterEach(() => vi.unstubAllGlobals());

describe('SetupTab', () => {
  it('shows steps by section with evidence or inferred labels, never "verified"', async () => {
    renderTab();
    expect(await screen.findByText(SETUP_GUIDE_NOTE)).toBeInTheDocument();
    const run = screen.getByRole('region', { name: 'Run' });
    expect(within(run).getByText('pnpm dev')).toBeInTheDocument();
    expect(within(run).getByText('Backed by evidence')).toBeInTheDocument();
    expect(within(run).getByRole('link', { name: /package\.json:7/ })).toBeInTheDocument();
    const prereq = screen.getByRole('region', { name: 'Prerequisites' });
    expect(within(prereq).getByText('Inferred')).toBeInTheDocument();
    expect(within(prereq).getByText(/Corepack is the usual way/)).toBeInTheDocument();
    expect(document.body.textContent?.toLowerCase()).not.toContain('verified');
  });

  it('switches commands by operating system through the URL', async () => {
    const location = renderTab();
    expect(await screen.findByText('cp .env.example .env')).toBeInTheDocument();
    expect(screen.queryByText('Copy-Item .env.example .env')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Windows' }));
    await waitFor(() => expect(location.history.at(-1)).toContain('os=windows'));
    expect(await screen.findByText('Copy-Item .env.example .env')).toBeInTheDocument();
    expect(screen.queryByText('cp .env.example .env')).toBeNull();
    expect(screen.getByRole('button', { name: 'Windows' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('copies a command and downloads the guide as Markdown for the chosen OS', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:x');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Copy command: pnpm dev' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('pnpm dev'));
    fireEvent.click(screen.getByRole('button', { name: /Download as Markdown/ }));
    const blob = createObjectURL.mock.calls[0]![0];
    const text = await blob.text();
    expect(text).toContain('# Setup guide: acme/shop');
    expect(text).toContain('cp .env.example .env');
    expect(text).not.toContain('Copy-Item');
  });

  it('lists env vars, likely-to-break items and the labeled generated Dockerfile', async () => {
    renderTab();
    expect(await screen.findByText('SECRET_KEY')).toBeInTheDocument();
    expect(screen.getByText('Not documented')).toBeInTheDocument();
    const risks = screen.getByRole('region', { name: 'Likely to break' });
    expect(within(risks).getByText('"clean" script may not work on Windows')).toBeInTheDocument();
    expect(within(risks).getByText('Suggestion: Use rimraf.')).toBeInTheDocument();
    const generated = screen.getByRole('region', { name: 'Suggested Docker files' });
    expect(
      within(generated).getByText(new RegExp(GENERATED_SUGGESTION_LABEL.slice(0, 30))),
    ).toBeInTheDocument();
    expect(within(generated).getByText(/\(generated suggestion\)/)).toBeInTheDocument();
  });

  it('shows an empty state when no stack was found, and an error state with retry', async () => {
    renderTab(undefined, {
      '/setup': { ...GUIDE, stacks: [], steps: [], runtimes: [], generated: null },
    });
    expect(await screen.findByText('No setup steps could be derived')).toBeInTheDocument();
  });

  it('shows an error state with retry', async () => {
    renderTab(undefined, {});
    expect(await screen.findByRole('button', { name: /try again/i })).toBeInTheDocument();
  });
});

describe('SetupTab: inferred stack', () => {
  it('labels a guessed package manager as inferred', async () => {
    renderTab(undefined, {
      '/setup': {
        ...GUIDE,
        stacks: [{ ...GUIDE.stacks[0]!, tool: 'npm', basis: 'inferred', evidence: [] }],
      },
    });
    const stack = (await screen.findByText('Stack')).closest('[data-slot="card"]') as HTMLElement;
    expect(within(stack).getByText('npm')).toBeInTheDocument();
    expect(within(stack).getByText('Inferred')).toBeInTheDocument();
  });
});
