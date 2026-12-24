/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** API origin when the web app is not served next to it, e.g. https://api.example.com. */
  readonly VITE_API_BASE_URL?: string;
  /** API key baked into a private build for a server started with API_KEY. */
  readonly VITE_API_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
