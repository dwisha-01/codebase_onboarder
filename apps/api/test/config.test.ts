import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.js';
import { isFullyQualified } from '../src/lib/paths.js';

const posixRoot = '/srv/onboarder';
const winRoot = 'C:\\Users\\Dev User\\Desktop\\codebase_onboarder';

describe('loadConfig', () => {
  it('parses TRUST_PROXY into what Express accepts', () => {
    const trust = (TRUST_PROXY?: string) =>
      loadConfig(TRUST_PROXY === undefined ? {} : { TRUST_PROXY }, {
        platform: 'posix',
        repoRoot: posixRoot,
      }).server.trustProxy;
    expect(trust()).toBe('loopback');
    expect(trust('false')).toBe(false);
    expect(trust('true')).toBe(true);
    expect(trust('2')).toBe(2);
    expect(trust('uniquelocal')).toBe('uniquelocal');
  });

  it('applies defaults with an absolute DATA_DIR under the repo root (POSIX)', () => {
    const config = loadConfig({}, { platform: 'posix', repoRoot: posixRoot });
    expect(config.paths.dataDir).toBe('/srv/onboarder/data');
    expect(config.paths.databaseFile).toBe('/srv/onboarder/data/onboarder.sqlite');
    expect(config.paths.modelCacheDir).toBe('/srv/onboarder/data/models');
    expect(config.server.port).toBe(3001);
    expect(config.models.embedding).toEqual({
      provider: 'transformers',
      modelId: 'jinaai/jina-embeddings-v2-base-code',
      dtype: 'q8',
      dimensions: 768,
    });
    expect(config.models.generation.modelId).toBe('onnx-community/Qwen2.5-Coder-0.5B-Instruct');
    expect(config.limits.maxFiles).toBe(20_000);
  });

  it('builds Windows paths with backslashes when the repo lives on a Windows drive', () => {
    const config = loadConfig({}, { platform: 'win32', repoRoot: winRoot });
    expect(config.paths.dataDir).toBe(`${winRoot}\\data`);
    expect(config.paths.databaseFile).toBe(`${winRoot}\\data\\onboarder.sqlite`);
    expect(config.paths.modelCacheDir).toBe(`${winRoot}\\data\\models`);
    expect(config.paths.tempDir).toBe(`${winRoot}\\data\\tmp`);
    expect(config.paths.reposDir).toBe(`${winRoot}\\data\\repos`);
  });

  it('accepts and normalizes Windows drive and UNC paths', () => {
    const drive = loadConfig(
      { DATA_DIR: 'D:/onboarder//data' },
      { platform: 'win32', repoRoot: winRoot },
    );
    expect(drive.paths.dataDir).toBe('D:\\onboarder\\data');

    const unc = loadConfig(
      { DATA_DIR: '\\\\server\\share\\onboarder' },
      { platform: 'win32', repoRoot: winRoot },
    );
    expect(unc.paths.dataDir).toBe('\\\\server\\share\\onboarder');
  });

  it.each([
    ['posix', './data'],
    ['posix', 'data'],
    ['posix', 'C:\\data'],
    ['win32', 'data'],
    ['win32', '.\\data'],
    ['win32', '\\data'],
    ['win32', 'C:data'],
  ] as const)('rejects a non-absolute DATA_DIR on %s: %s', (platform, dataDir) => {
    expect(() =>
      loadConfig(
        { DATA_DIR: dataDir },
        { platform, repoRoot: platform === 'win32' ? winRoot : posixRoot },
      ),
    ).toThrow(/DATA_DIR: must be an absolute path/);
  });

  it('reports a relative DATA_DIR once, without a derived MODEL_CACHE_DIR error', () => {
    try {
      loadConfig({ DATA_DIR: './data' }, { platform: 'posix', repoRoot: posixRoot });
      expect.unreachable();
    } catch (error) {
      expect((error as ConfigError).issues).toHaveLength(1);
    }
  });

  it('rejects a relative MODEL_CACHE_DIR', () => {
    expect(() =>
      loadConfig({ MODEL_CACHE_DIR: 'models' }, { platform: 'posix', repoRoot: posixRoot }),
    ).toThrow(/MODEL_CACHE_DIR/);
  });

  it('reports every invalid variable at once', () => {
    try {
      loadConfig(
        { PORT: 'abc', EMBEDDING_PROVIDER: 'nope', DEMO_MODE: 'maybe' },
        { platform: 'posix', repoRoot: posixRoot },
      );
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const issues = (error as ConfigError).issues.join('\n');
      expect(issues).toMatch(/PORT/);
      expect(issues).toMatch(/EMBEDDING_PROVIDER/);
      expect(issues).toMatch(/DEMO_MODE/);
    }
  });

  it('treats blank values as unset and parses booleans and numbers', () => {
    const config = loadConfig(
      {
        PORT: ' ',
        DEMO_MODE: 'true',
        MAX_FILES: '500',
        CORS_ORIGINS: 'http://a.test, http://b.test',
      },
      { platform: 'posix', repoRoot: posixRoot },
    );
    expect(config.server.port).toBe(3001);
    expect(config.demoMode).toBe(true);
    expect(config.limits.maxFiles).toBe(500);
    expect(config.server.corsOrigins).toEqual(['http://a.test', 'http://b.test']);
  });

  it('keeps the embedding model id and dimensions configurable', () => {
    const config = loadConfig(
      {
        EMBEDDING_MODEL_ID: 'org/other-model',
        EMBEDDING_DIMENSIONS: '384',
        EMBEDDING_PROVIDER: 'fake',
      },
      { platform: 'posix', repoRoot: posixRoot },
    );
    expect(config.models.embedding).toMatchObject({
      provider: 'fake',
      modelId: 'org/other-model',
      dimensions: 384,
    });
  });
});

describe('isFullyQualified', () => {
  it.each([
    ['C:\\data', 'win32', true],
    ['c:/data', 'win32', true],
    ['\\\\host\\share', 'win32', true],
    ['\\data', 'win32', false],
    ['/data', 'win32', false],
    ['C:', 'win32', false],
    ['/data', 'posix', true],
    ['~/data', 'posix', false],
  ] as const)('%s on %s -> %s', (p, platform, expected) => {
    expect(isFullyQualified(p, platform)).toBe(expected);
  });
});

describe('ASK_MODEL', () => {
  it('defaults to the small answer model with a 60 s limit', () => {
    const config = loadConfig({});
    expect(config.models.generation.modelId).toBe('onnx-community/Qwen2.5-Coder-0.5B-Instruct');
    expect(config.limits.generationTimeoutMs).toBe(60_000);
  });
  it('switches to the 1.5B model with more time, and an explicit model id still wins', () => {
    const large = loadConfig({ ASK_MODEL: 'large' });
    expect(large.models.generation.modelId).toBe('onnx-community/Qwen2.5-Coder-1.5B-Instruct');
    expect(large.limits.generationTimeoutMs).toBe(150_000);
    const custom = loadConfig({
      ASK_MODEL: 'large',
      GENERATION_MODEL_ID: 'me/model',
      GENERATION_TIMEOUT_MS: '9000',
    });
    expect(custom.models.generation.modelId).toBe('me/model');
    expect(custom.limits.generationTimeoutMs).toBe(9000);
    expect(() => loadConfig({ ASK_MODEL: 'huge' })).toThrow();
  });
});
