import { normalizeServerUrl } from '@/lib/server-url';

describe('normalizeServerUrl', () => {
  it('adds http:// to LAN addresses and drops trailing slashes', () => {
    expect(normalizeServerUrl(' 192.168.1.20:5173/ ')).toEqual({
      ok: true,
      url: 'http://192.168.1.20:5173',
    });
    expect(normalizeServerUrl('https://onboarder.example.com')).toEqual({
      ok: true,
      url: 'https://onboarder.example.com',
    });
  });

  it('keeps a path prefix (reverse proxy) but drops the query and fragment', () => {
    expect(normalizeServerUrl('https://example.com/onboarder//?x=1#top')).toEqual({
      ok: true,
      url: 'https://example.com/onboarder',
    });
  });

  it('refuses empty input, other schemes and credentials', () => {
    expect(normalizeServerUrl('   ')).toMatchObject({ ok: false });
    expect(normalizeServerUrl('ftp://example.com')).toMatchObject({
      ok: false,
      error: 'Use an http:// or https:// address.',
    });
    expect(normalizeServerUrl('http://user:pw@example.com')).toMatchObject({ ok: false });
    expect(normalizeServerUrl('http://')).toMatchObject({ ok: false });
  });
});
