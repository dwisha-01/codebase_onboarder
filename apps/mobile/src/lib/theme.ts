import { useColorScheme } from 'react-native';

/** The web app's warm orange palette (apps/web/src/design/tokens.ts), light and dark. */
const light = {
  background: '#ffffff',
  foreground: '#1f1a17',
  card: '#ffffff',
  primary: '#c2410c',
  primaryForeground: '#ffffff',
  muted: '#faf7f4',
  mutedForeground: '#655c56',
  accent: '#fff1e6',
  accentForeground: '#9a3412',
  border: '#ece6e0',
  input: '#968a82',
  ring: '#2a5f9e',
  link: '#b93d0b',
  codeBg: '#faf7f4',
  highlight: '#fff0bf',
  danger: '#b42318',
  dangerSoft: '#fde6e3',
  success: '#2b7448',
  successSoft: '#e6f4ec',
  warning: '#9a5a06',
  warningSoft: '#fdf0d6',
  info: '#2a5f9e',
  infoSoft: '#e6eff9',
  note: '#fff6dc',
  noteBorder: '#d9a425',
  noteForeground: '#5e4306',
};

export type Colors = typeof light;

const dark: Colors = {
  background: '#1c1714',
  foreground: '#f3eae4',
  card: '#241e1a',
  primary: '#fb923c',
  primaryForeground: '#2a1205',
  muted: '#2e2622',
  mutedForeground: '#bba99f',
  accent: '#3d2614',
  accentForeground: '#ffd8b8',
  border: '#3a302b',
  input: '#806e63',
  ring: '#8ab8f0',
  link: '#fdab6a',
  codeBg: '#201a17',
  highlight: '#4a3a10',
  danger: '#ff8a80',
  dangerSoft: '#3d1714',
  success: '#72cf98',
  successSoft: '#16301f',
  warning: '#f2b84b',
  warningSoft: '#36280b',
  info: '#8ab8f0',
  infoSoft: '#16263b',
  note: '#2e2410',
  noteBorder: '#a07a1e',
  noteForeground: '#f5dfa6',
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 6, md: 10, lg: 14, full: 999 } as const;
/** Font sizes; Text scales them with the system font size setting. */
export const type = { xs: 12, sm: 14, md: 16, lg: 18, xl: 22, xxl: 28 } as const;
/** Smallest comfortable touch target (Android and iOS guidance). */
export const TOUCH = 48;
/** IBM Plex, as on the web app (bundled with the app; loaded in the root layout). */
export const FONTS = {
  regular: 'IBMPlexSans_400Regular',
  medium: 'IBMPlexSans_500Medium',
  semibold: 'IBMPlexSans_600SemiBold',
  bold: 'IBMPlexSans_700Bold',
  mono: 'IBMPlexMono_400Regular',
} as const;
export const MONO = FONTS.mono;

/** Android ignores fontWeight with custom fonts, so each weight is its own font file. */
export function fontFor(weight: '400' | '500' | '600' | '700' | undefined): string {
  return weight === '700'
    ? FONTS.bold
    : weight === '600'
      ? FONTS.semibold
      : weight === '500'
        ? FONTS.medium
        : FONTS.regular;
}

export interface Theme {
  dark: boolean;
  colors: Colors;
}

export function themeFor(scheme: 'light' | 'dark' | null | undefined): Theme {
  return scheme === 'dark' ? { dark: true, colors: dark } : { dark: false, colors: light };
}

/** Follows the phone's light/dark setting. */
export function useTheme(): Theme {
  return themeFor(useColorScheme());
}
