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
  it('forwards the API and health check to the Render service named in render.yaml', () => {
    const origin = `https://${renderService}.onrender.com`;
    expect(renderService).toBeTruthy();
    expect(vercel.rewrites).toContainEqual({
      source: '/api/:path*',
      destination: `${origin}/api/:path*`,
    });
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
