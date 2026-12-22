// Worker entry when the API runs from TypeScript sources. It loads script-worker.ts through tsx
// itself instead of relying on `--import tsx` in the worker's execArgv: on Windows that flag was
// not applied, so Node's built-in type stripping loaded the file and could not resolve its
// `./index.js` imports (which tsx maps to .ts files).
import { tsImport } from 'tsx/esm/api';

await tsImport('./script-worker.ts', import.meta.url);
