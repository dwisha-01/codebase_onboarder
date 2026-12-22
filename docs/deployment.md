# Exposing and deploying Codebase Onboarder

The API is designed to run on your own machine. Everything below keeps the same rules: no private
repositories, no accounts, and the analyzed code is never executed. When the API is reachable from
other devices, set `API_KEY` so it is not open to everyone who can reach it.

## How the pieces talk

```
browser ──► web (Vite dev server, vite preview, or nginx in Docker)
                 │  /api/* and /healthz are proxied (same origin, so no CORS needed)
                 ▼
               API (Express, port 3001) ──► SQLite + retained files + models in DATA_DIR
```

- Every client reads the API address from config: the web app uses `VITE_API_BASE_URL` (empty
  by default, which means "same origin, through the proxy"). Nothing in the code hardcodes
  `localhost`.
- If you serve the web app from a different origin than the API, set `VITE_API_BASE_URL` at build
  time **and** add the web origin to the API's `CORS_ORIGINS`.
- `API_KEY` (16+ characters) makes every `/api` request require the `x-api-key` header.
  `/healthz` stays open for health checks. In the web app, enter the key on the **System** page; it
  is kept in that browser's local storage. You can also bake it in with `VITE_API_KEY` at build
  time, but then anyone who can load the page has it, so only do that on a private network.
- Generate a key: `node -e "console.log(require('node:crypto').randomBytes(24).toString('base64url'))"`

## 1. On your local network (phone or another laptop)

Keep the API on `127.0.0.1` and expose only the web dev server, which proxies to it:

```
pnpm dev:lan
```

Vite prints a `Network:` address such as `http://192.168.1.20:5173`. Open it on the phone (same
Wi-Fi). On Windows, allow Node.js through the firewall for private networks when asked.

Recommended `.env` for this:

```
API_KEY=<long random value>
```

If you instead want other devices to call the API directly (another client, not the web app), set
`HOST=0.0.0.0`, `API_KEY=...`, and `CORS_ORIGINS=` the browser origins that should be allowed.

## 2. Through a tunnel (Cloudflare Tunnel, ngrok, Tailscale Funnel)

Tunnels give you an HTTPS URL that reaches a port on your machine. Point the tunnel at the
**production web server**, not the Vite dev server (Vite rejects unknown host names by default):

```
docker compose up -d                       # web on http://localhost:8080 (see section 3)
cloudflared tunnel --url http://localhost:8080
# or: ngrok http 8080
```

Set `API_KEY` first: a tunnel URL is public. The web container's nginx already handles streaming:
`/api/` is proxied with `proxy_buffering off`, and the API sends `X-Accel-Buffering: no`,
`Cache-Control: no-cache, no-transform`, a `: stream open` comment right away and a keep-alive
comment every 15 seconds. That keeps Ask answers streaming through proxies that would otherwise
buffer or time out. Ask streams are never compressed; other JSON responses are gzipped.

Set `TRUST_PROXY` so rate limits see the real client IP instead of the proxy:

| Setup                                       | `TRUST_PROXY`                               |
| ------------------------------------------- | ------------------------------------------- |
| Direct (no proxy)                           | `false`                                     |
| nginx or a tunnel agent on the same machine | `loopback` (default)                        |
| Docker compose (nginx container in front)   | `uniquelocal` (set in `docker-compose.yml`) |
| A hosting platform with N proxy hops        | the number of hops, e.g. `1`                |

## 3. Docker (one command, both services)

```
docker compose up -d --build
```

- Web: http://localhost:8080 (change with `WEB_PORT`). API: only reachable through the web
  container (port 3001 is not published).
- Data, models and retained files live in the `onboarder-data` volume (`/data` in the container).
- `DEMO_MODE=true` by default: the bundled demo analysis is ready within seconds, without internet
  or models.
- Models are not baked into the image. Download them once into the volume (about 300 MB for the
  embedding model and 500 MB for the generation model):

  ```
  docker compose run --rm api node --import tsx scripts/download-models.ts
  docker compose restart api
  ```

  The API's "model missing" messages show this exact command (`MODELS_DOWNLOAD_COMMAND`). Ask
  indexes of earlier analyses are built automatically when the API restarts with the models.

- Health: both services have healthchecks; `docker compose ps` shows them, and `web` waits for
  `api` to be healthy.
- Configure with environment variables (or an `.env` file next to `docker-compose.yml`):
  `API_KEY`, `CORS_ORIGINS`, `RETENTION_DAYS`, `LOG_LEVEL`, `DEMO_MODE`, `WEB_PORT`.
- Retention: analyses older than `RETENTION_DAYS` (default 14) are deleted daily, together with
  their chunks, cached vectors no other analysis uses, and retained files. Run it by hand with
  `docker compose exec api node --import tsx scripts/retention.ts --dry-run`.

## 4. Deploying to a server

Any host that runs Docker works the same way as section 3. Put it behind HTTPS (the host's load
balancer, Caddy, or a tunnel) and:

1. Set `API_KEY`.
2. Leave `CORS_ORIGINS` at the web origin only (the default compose setup needs no CORS at all).
3. Set `TRUST_PROXY` for your proxy chain (table above).
4. If your proxy is not the bundled nginx, disable response buffering for `/api/` (for example
   `proxy_buffering off;` in nginx, or `flush_interval -1` in Caddy) and allow responses of at
   least 5 minutes.
5. Give the machine at least 2 GB of RAM if you use the local models (the 0.5B generation model
   and the embedding model run on the CPU).

What it is not: a multi-user service. There are no accounts, a single shared key, per-IP rate
limits and a cap on concurrent analyses (`MAX_CONCURRENT_JOBS`). Clones are limited in time
(`CLONE_TIMEOUT_MS`) and size (`MAX_CLONE_BYTES`), and only public GitHub URLs are accepted.
