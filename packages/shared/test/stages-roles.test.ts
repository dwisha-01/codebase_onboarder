import { describe, expect, it } from 'vitest';
import {
  graphDataAvailable,
  isTerminalStage,
  roleOf,
  stageAtLeast,
  type AnalysisStage,
} from '../src/index.js';

describe('stage rules', () => {
  it('orders stages and treats failed as having reached nothing', () => {
    expect(stageAtLeast('graphing', 'analyzing')).toBe(true);
    expect(stageAtLeast('scanning', 'graphing')).toBe(false);
    expect(stageAtLeast('ready', 'ready')).toBe(true);
    expect(stageAtLeast('failed', 'queued')).toBe(false);
  });

  it.each([
    ['queued', false],
    ['graphing', false],
    ['chunking', true],
    ['embedding', true],
    ['ready', true],
    ['failed', false],
  ] as [AnalysisStage, boolean][])('graph data available at %s: %s', (stage, expected) => {
    expect(graphDataAvailable(stage)).toBe(expected);
  });

  it('knows terminal stages', () => {
    expect(isTerminalStage('ready')).toBe(true);
    expect(isTerminalStage('failed')).toBe(true);
    expect(isTerminalStage('embedding')).toBe(false);
  });
});

describe('roleOf', () => {
  it.each([
    ['src/app.ts', 'source', 'app'],
    ['tests/test_app.py', 'source', 'test'],
    ['src/math.test.ts', 'source', 'test'],
    ['pkg/store_test.go', 'source', 'test'],
    ['conftest.py', 'source', 'test'],
    ['src/__fixtures__/data.ts', 'source', 'test'],
    ['examples/hello/index.js', 'source', 'example'],
    ['benchmarks/run.py', 'source', 'example'],
    ['docs/conf.py', 'source', 'docs'],
    ['README.md', 'documentation', 'docs'],
    ['package.json', 'manifest', 'config'],
    ['tsconfig.json', 'configuration', 'config'],
    ['assets/data.xyz', 'other', 'other'],
  ])('%s (%s) -> %s', (path, kind, role) => {
    expect(roleOf(path, kind)).toBe(role);
  });
});
