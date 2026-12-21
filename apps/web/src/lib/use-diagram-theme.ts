import { useContext } from 'react';
import { ThemeContext, type Theme } from '@/components/theme-context';

/** Theme without requiring the provider (component tests render diagrams on their own). */
export function useDiagramTheme(): Theme {
  const context = useContext(ThemeContext);
  if (context) return context.theme;
  return typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
    ? 'dark'
    : 'light';
}
