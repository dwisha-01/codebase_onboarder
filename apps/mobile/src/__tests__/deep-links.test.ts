import { fileHref, lineRange, parseFileLink } from '@/lib/deep-links';

const ID = '0de30000-0000-4000-8000-000000000000';

describe('file deep links', () => {
  it('builds an in-app route with the path and line range', () => {
    expect(fileHref({ analysisId: ID, path: 'src/a b.ts', start: 10, end: 20 })).toBe(
      `/analysis/${ID}/file?path=src%2Fa+b.ts&start=10&end=20`,
    );
    expect(fileHref({ analysisId: ID, path: 'x.ts', start: 5, end: 5 })).toBe(
      `/analysis/${ID}/file?path=x.ts&start=5`,
    );
  });

  it('parses onboarder:// and https links to a file and line range', () => {
    expect(
      parseFileLink(`onboarder://analysis/${ID}/file?path=src%2Fmain.ts&start=3&end=9`),
    ).toEqual({
      analysisId: ID,
      path: 'src/main.ts',
      start: 3,
      end: 9,
    });
    expect(
      parseFileLink(`https://onboarder.example.com/analysis/${ID}/file?path=README.md`),
    ).toEqual({
      analysisId: ID,
      path: 'README.md',
    });
  });

  it('round-trips through fileHref', () => {
    const target = { analysisId: ID, path: 'apps/web/src/App.tsx', start: 12, end: 30 };
    expect(parseFileLink(`onboarder:/${fileHref(target)}`)).toEqual(target);
  });

  it('rejects other links, bad ids and unsafe paths', () => {
    expect(parseFileLink('not a url')).toBeNull();
    expect(parseFileLink(`onboarder://analysis/${ID}/overview`)).toBeNull();
    expect(parseFileLink('onboarder://analysis/123/file?path=a.ts')).toBeNull();
    expect(parseFileLink(`onboarder://analysis/${ID}/file?path=../etc/passwd`)).toBeNull();
    expect(parseFileLink(`onboarder://analysis/${ID}/file?path=%2Fetc%2Fpasswd`)).toBeNull();
    expect(parseFileLink(`onboarder://analysis/${ID}/file`)).toBeNull();
  });

  it('turns line numbers into a valid range', () => {
    expect(lineRange('7', undefined)).toEqual({ start: 7, end: 7 });
    expect(lineRange('7', '3')).toEqual({ start: 7, end: 7 });
    expect(lineRange('0', '3')).toEqual({});
    expect(lineRange('abc', '3')).toEqual({});
    expect(lineRange('2.5', '3')).toEqual({});
  });
});
