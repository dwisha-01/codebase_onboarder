import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanupFixtures, makeTempDir } from './helpers/fixture-repo.js';

const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
const setPlatform = (value: string) => Object.defineProperty(process, 'platform', { value });
const fail = (code: string) => () => {
  throw Object.assign(new Error(code), { code });
};

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(process, 'platform', platform);
  cleanupFixtures();
});

describe('cleanupFixtures', () => {
  it('on Windows, keeps a folder another process still has open and deletes it next time', () => {
    setPlatform('win32');
    const dir = makeTempDir();
    const rm = vi.spyOn(fs, 'rmSync').mockImplementationOnce(fail('EBUSY'));
    expect(() => cleanupFixtures()).not.toThrow();
    expect(fs.existsSync(dir)).toBe(true);

    rm.mockRestore();
    cleanupFixtures();
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('still reports any other error, and a lock on other systems', () => {
    makeTempDir();
    vi.spyOn(fs, 'rmSync').mockImplementationOnce(fail('EACCES'));
    setPlatform('win32');
    expect(() => cleanupFixtures()).toThrow('EACCES');

    makeTempDir();
    vi.spyOn(fs, 'rmSync').mockImplementationOnce(fail('EBUSY'));
    setPlatform('linux');
    expect(() => cleanupFixtures()).toThrow('EBUSY');
  });
});
