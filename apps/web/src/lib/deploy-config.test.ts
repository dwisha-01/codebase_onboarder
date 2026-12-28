import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The live demo: the web app on Vercel forwards /api to the API on Render (docs/deployment.md).
const repoRoot = path.resolve(__dirname, '../../../..');
const vercel = JSON.parse(readFileSync(path.join(repoRoot, 'apps/web/vercel.json'), 'utf8')) as {
  rewrites: { source: string; destination: string }[];
  outputDirectory: string;
};
const renderYaml = readFileSync(path.join(repoRoot, 'render.yaml'), 'utf8');
const renderService = /^\s+name:\s*(\S+)\s*$/m.exec(renderYaml)?.[1];

describe('Vercel + Render deployment config', () => {
  // Render adds a suffix when a service name is taken (codebase-onboarder-api-464g). The address
  // must still be this service's, never the bare name, which can belong to someone else.
  it('forwards the API and health check to the Render service named in render.yaml', () => {
    const api = vercel.rewrites.find((rule) => rule.source === '/api/:path*');
    const origin = api?.destination.replace(/\/api\/:path\*$/, '');
    expect(renderService).toBeTruthy();
    expect(origin).toMatch(new RegExp(`^https://${renderService}-[a-z0-9]{4}\\.onrender\\.com$`));
    expect(api?.destination).toBe(`${origin}/api/:path*`);
    expect(vercel.rewrites).toContainEqual({
      source: '/healthz',
      destination: `${origin}/healthz`,
    });
  });

  it('serves the app for every other path (deep links), as the last rule', () => {
    expect(vercel.rewrites.at(-1)).toEqual({ source: '/(.*)', destination: '/index.html' });
    expect(vercel.outputDirectory).toBe('dist');
  });

  it('runs the API on the free plan without its own disk or models', () => {
    expect(renderYaml).toMatch(/plan: free/);
    expect(renderYaml).toMatch(/dockerfilePath: \.\/docker\/api\.Dockerfile/);
    expect(renderYaml).toMatch(/healthCheckPath: \/healthz/);
    expect(renderYaml).not.toMatch(/disk:/);
  });
});
