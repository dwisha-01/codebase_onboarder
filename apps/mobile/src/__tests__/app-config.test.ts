import appJson from '../../app.json';
import eas from '../../eas.json';
import pkg from '../../package.json';
import bundled from 'expo/bundledNativeModules.json';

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

  // Native code is compiled into the APK, so these must be the versions this Expo SDK was built
  // against. Expo Go ships its own copies, which is why a mismatch only shows up in the APK build.
  it('uses the native module versions this Expo SDK expects', () => {
    const expected = bundled as Record<string, string>;
    const deps = pkg.dependencies as Record<string, string>;
    const mismatched = Object.entries(deps)
      .filter(([name]) => name in expected)
      .filter(([name, version]) => !satisfiesExpo(version, expected[name]!))
      .map(([name, version]) => `${name} ${version} (Expo expects ${expected[name]})`);
    expect(mismatched).toEqual([]);
  });

  // expo-router uses these optionally; unlisted, pnpm installs their newest versions instead.
  it("lists expo-router's native companions so pnpm cannot pick newer ones", () => {
    for (const name of [
      'react-native-reanimated',
      'react-native-worklets',
      'react-native-gesture-handler',
    ]) {
      expect(pkg.dependencies).toHaveProperty(name);
    }
  });

  it('builds with a Node version Expo supports (22.13 or newer)', () => {
    const [major, minor] = eas.build.apk.node.split('.').map(Number);
    expect(major! > 22 || (major === 22 && minor! >= 13)).toBe(true);
  });
});

/** Exact pins in package.json must fall within Expo's version (exact, ~patch or ^minor range). */
function satisfiesExpo(version: string, range: string): boolean {
  const parts = (v: string) => v.replace(/^[~^]/, '').split('.').map(Number);
  const [major, minor, patch] = parts(version);
  const [rMajor, rMinor, rPatch] = parts(range);
  if (range.startsWith('~')) return major === rMajor && minor === rMinor && patch! >= rPatch!;
  if (range.startsWith('^'))
    return major === rMajor && (minor! > rMinor! || (minor === rMinor && patch! >= rPatch!));
  return version.replace(/^[~^]/, '') === range;
}
