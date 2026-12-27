import appJson from '../../app.json';
import eas from '../../eas.json';

// The installable APK depends on these settings; Expo Go hides their absence.
const app = appJson.expo;
const fromApp = (file: string) => `../../${file.replace(/^\.\//, '')}`;

type PluginEntry = string | [string, Record<string, unknown>];
const plugin = (name: string) =>
  (app.plugins as PluginEntry[]).find((p) => (Array.isArray(p) ? p[0] : p) === name);

describe('APK configuration', () => {
  it('allows http:// so the app can reach a server on the local network', () => {
    const entry = plugin('expo-build-properties');
    expect(Array.isArray(entry) && entry[1]).toMatchObject({
      android: { usesCleartextTraffic: true },
    });
  });

  it('builds an installable APK (not a Play Store bundle) with the "apk" profile', () => {
    expect(eas.build.apk.android.buildType).toBe('apk');
    expect(eas.build.apk.distribution).toBe('internal');
  });

  it('points at icon and splash images that exist', () => {
    const splash = plugin('expo-splash-screen');
    const images = [
      app.icon,
      app.android.adaptiveIcon.foregroundImage,
      app.android.adaptiveIcon.monochromeImage,
      Array.isArray(splash) ? splash[1].image : undefined,
    ];
    for (const image of images) {
      expect(typeof image).toBe('string');
      // Jest's require fails when the file is missing.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      expect(() => require(fromApp(image as string))).not.toThrow();
    }
  });

  it('keeps the package name and link scheme that GitHub sign-in returns to', () => {
    expect(app.android.package).toBe('com.dwisha.codebaseonboarder');
    expect(app.scheme).toBe('onboarder');
  });
});
