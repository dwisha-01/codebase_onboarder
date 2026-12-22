import { pathToFileURL } from 'node:url';

/**
 * `--import` arguments that load tsx in a worker thread, so a worker can run a .ts file.
 * Node needs a URL here: on Windows a plain `C:\...` path is read as a URL with scheme "c:" and the
 * worker fails to start, so a resolved path is always turned into a file:// URL.
 */
export function tsxImportArgv(resolved: string = import.meta.resolve('tsx')): string[] {
  const isWindowsPath = /^[a-zA-Z]:[\\/]/.test(resolved);
  const isUrl = !isWindowsPath && /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(resolved);
  return ['--import', isUrl ? resolved : pathToFileURL(resolved, { windows: isWindowsPath }).href];
}
