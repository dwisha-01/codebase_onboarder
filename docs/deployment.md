# Deploying Codebase Onboarder

Four ways to run it for other devices, from simplest to most complete:

1. [On your Wi-Fi](#1-on-your-wi-fi): phones and laptops on the same network.
2. [With Docker](#2-docker-on-any-machine): both services in containers on one machine.
3. [A free public demo on Vercel + Render](#3-a-free-public-demo-vercel--render): a public
   `https://` link for a resume or portfolio. No server to manage and no card needed, with free-plan
   limits.
4. [On a free Oracle Cloud server](#4-a-free-always-on-server-oracle-cloud): the full app, Ask
   included, always on (Oracle asks for a card to verify you).

Whichever you pick, the analyzed code is never executed: repositories are shallow-cloned and read
as text.

## How the pieces talk

```
browser / phone ──► Caddy (HTTPS, public server only)
                      ──► web: nginx serving the built React app
                            │  /api/* and /healthz go to the API (same origin, so no CORS needed)
                            ▼
                          API (Express, port 3001) ──► SQLite, retained files and models in /data
```

- The web app calls the API on its own address (`VITE_API_BASE_URL` is empty by default). Nothing
  hardcodes `localhost`.
- The Android app calls whatever server address you enter in its Settings, with a sign-in token.
- Accounts keep each person's analyses private. Leave `API_KEY` empty for normal use: the web app
  has no field for a shared key (only a build-time `VITE_API_KEY`), so setting one locks the
  browser out unless you rebuild with it.

## 1. On your Wi-Fi

```powershell
pnpm dev:lan
```

Vite prints a `Network:` address such as `http://192.168.1.20:5173`. Open it on the phone, or enter
it in the Android app's Settings. On Windows, allow Node.js through the firewall for private
networks when asked. It works only while your computer is on and the command is running.

## 2. Docker on any machine

```
docker compose up -d --build
```

- Web on http://localhost:8080 (change with `WEB_PORT`). The API is reachable only through the web
  container (port 3001 is not published).
- Data, models and retained files live in the `onboarder-data` volume (`/data` in the container).
- `DEMO_MODE=true` by default: the bundled demo analysis is ready within seconds, without internet
  or models.
- Models are not part of the image. Download them once into the volume (about 300 MB for the
  embedding model and 500 MB for the small answer model), then restart the API:

  ```
  docker compose run --rm api node --import tsx scripts/download-models.ts
  docker compose restart api
  ```

  Ask indexes of earlier analyses are built automatically when the API restarts with the models.

- Settings come from an `.env` file next to `docker-compose.yml` (compose reads it automatically).
  `docker-compose.yml` lists every setting it passes to the API; see `.env.example` for what each
  one does.
- Health: `docker compose ps` shows both services' health checks; `web` waits for a healthy `api`.
- Retention: analyses older than `RETENTION_DAYS` (default 14) are deleted daily with their files.
  Preview with `docker compose exec api node --import tsx scripts/retention.ts --dry-run`.

The images build on x86-64 and on Arm64 (such as Oracle Cloud's Ampere servers).

## 3. A free public demo (Vercel + Render)

The web app runs on **Vercel** and the API on **Render**, both on free plans. Vercel serves the pages
and forwards `/api/*` to Render (`apps/web/vercel.json`), so the browser sees a single site and the
login cookie works as usual. Render builds the API from `docker/api.Dockerfile` (`render.yaml`).

What visitors get: the demo analysis, analyzing public repositories, and every tab except Ask.
Limits of the free plans:

- **No Ask.** Render's free plan has 512 MB of memory; the API uses about 250 MB (peaking near
  320 MB while analyzing), but Ask's models need about 1 GB more.
- **Data resets** when Render restarts or redeploys the service, because the free plan has no disk:
  accounts, analyses and GitHub connections are lost, and the demo analysis comes back on its own.
  Fine for a demo; don't rely on it for anything you want to keep.
- **Sleeping.** Render stops free services after 15 minutes without visitors, and waking up takes
  about a minute. The `Keep the demo awake` workflow (3.4) pings it every 10 minutes to prevent this.
- Render sometimes asks for a card to verify new accounts. If it does and you don't have one, this
  option is blocked.

### 3.1 Deploy the API on Render

1. Sign up at **render.com** with your GitHub account.
2. **New → Blueprint**, then pick the `codebase_onboarder` repository. Render reads `render.yaml`
   and shows one service, **codebase-onboarder-api** (free plan).
3. It asks for `PUBLIC_WEB_URL`, `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. Leave all three
   empty for now (you'll set `PUBLIC_WEB_URL` in 3.3), then click **Apply**.
4. The first build takes about 5–10 minutes. When the service shows **Live**, copy its address at
   the top. Render adds a short suffix to the name, for example
   `https://codebase-onboarder-api-464g.onrender.com`. Opening `<that address>/healthz` should show
   `{"status":"ok",...}`.
5. Put that exact address in `apps/web/vercel.json` (two places), then commit and push.

Use the address Render shows you, never the bare `codebase-onboarder-api.onrender.com`: that name
can belong to someone else's service, and Vercel would then send your visitors' passwords there. A
test checks that the address in `vercel.json` is this service's name plus Render's suffix.

### 3.2 Deploy the web app on Vercel

1. Sign up at **vercel.com** with your GitHub account (the free Hobby plan).
2. **Add New → Project**, then import `codebase_onboarder`.
3. Set **Root Directory** to `apps/web`. Vercel then reads `apps/web/vercel.json`: Vite, the
   install and build commands, and the `/api` forwarding. Leave the other settings as they are.
4. Under **Environment Variables**, add `ENABLE_EXPERIMENTAL_COREPACK` = `1`, so Vercel uses the
   pnpm version in `package.json`.
5. Click **Deploy**. After a minute or two you get an address like
   `https://codebase-onboarder.vercel.app`. That's your live demo link.

### 3.3 Connect the two

In Render, open the service → **Environment**, and set `PUBLIC_WEB_URL` to your Vercel address
(for example `https://codebase-onboarder.vercel.app`, no slash at the end). Save; Render redeploys.

Now open the Vercel address, create an account and open the demo. The first request after Render
has been asleep can take about a minute.

### 3.4 Keep it awake (optional, recommended)

On GitHub, open your repository → **Settings → Secrets and variables → Actions → Variables** →
**New repository variable**:

- Name: `DEMO_HEALTH_URL`
- Value: your Vercel address with `/healthz`, e.g. `https://codebase-onboarder.vercel.app/healthz`

The `Keep the demo awake` workflow (`.github/workflows/keep-awake.yml`) then pings it every
10 minutes. It's free for public repositories, and Render's 750 free hours a month cover one
service running all month. GitHub pauses scheduled workflows in repositories with no activity for
60 days; pushing a commit or re-enabling the workflow in the **Actions** tab restarts it.

### 3.5 Optional: GitHub sign-in

1. Create a separate OAuth app at https://github.com/settings/developers, with **Homepage URL**
   = your Vercel address and **Authorization callback URL** =
   `<your Vercel address>/api/auth/github/callback`.
2. Paste its client ID and a new client secret into the service's **Environment** in Render
   (`GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`).

Enter the secret only there; never in a chat or a commit. Remember that connections reset along with
everything else when the service restarts.

### 3.6 Updating

Push to `main`: Vercel and Render both redeploy automatically. Each Render deploy resets the data.

## 4. A free always-on server (Oracle Cloud)

Oracle Cloud's Always Free tier includes an Arm server with enough memory for the whole app,
including Ask's local models. You end up with:

- the web app at `https://<your-name>.duckdns.org`, the address for your resume or portfolio;
- the Android app working anywhere, after entering that address in its Settings;
- your own computer free to be switched off.

Two caveats to know first. Oracle asks for a card to verify you when you sign up; Always Free
resources aren't charged. And free Arm servers are sometimes "out of capacity" in a region: if
creating one fails, try another availability domain or try again later. Free tiers change, so check
Oracle's current Always Free page.

### 4.1 Create the server

1. Sign up at **cloud.oracle.com**. Pick your **home region** carefully; it can't be changed later.
   In India, Mumbai or Hyderabad.
2. Go to **Compute → Instances → Create instance**. Give it a name, then:
   - **Image:** Canonical Ubuntu 24.04.
   - **Shape:** Change shape → **Ampere** → **VM.Standard.A1.Flex**, with **2 OCPUs and 12 GB of
     memory**. It should be marked "Always Free-eligible".
   - **Networking:** create a new virtual cloud network with a **public subnet**, and keep
     **Assign a public IPv4 address** on.
   - **SSH keys:** **Generate a key pair for me**, then **Save private key**. This file is your
     login to the server: keep it safe and never share it or commit it.
3. Click **Create**. When it shows **Running**, copy its **Public IP address**.

### 4.2 Open ports 80 and 443

Caddy needs them to get the HTTPS certificate and serve the site.

1. On the instance's page, click its **subnet**, then its **Security List** (usually "Default
   Security List…").
2. **Add Ingress Rules**: source CIDR `0.0.0.0/0`, IP protocol **TCP**, destination port range
   `80,443`. Save.

You'll also open them in the server's own firewall in step 4.4.

### 4.3 Get a free address (DuckDNS)

1. Sign in at **duckdns.org** (with GitHub or Google).
2. Add a subdomain, for example `dwisha-onboarder`, and set **current ip** to the server's public
   IP. Click **update ip**.
3. Your address is `https://dwisha-onboarder.duckdns.org`. The DuckDNS token on that page is a
   password: don't share it.

### 4.4 Connect and install Docker

From PowerShell on your computer (Windows 10 and 11 include `ssh`). First, make the key file
readable only by you, which ssh requires:

```powershell
$key = "$HOME\Downloads\ssh-key-2026-12-28.key"   # the file you saved in 4.1
icacls $key /inheritance:r
icacls $key /grant:r "$($env:USERNAME):(R)"
ssh -i $key ubuntu@<public IP>
```

Answer `yes` the first time. You're now on the server. Run:

```bash
# Open ports 80 and 443 in Ubuntu's firewall (Oracle's images block them by default).
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save

# Install Docker (official script), and let the ubuntu user run it.
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu
exit
```

Connect again with the same `ssh` command so the Docker permission applies.

### 4.5 Configure and start the app

```bash
git clone https://github.com/dwisha-01/codebase_onboarder.git
cd codebase_onboarder
cp .env.example .env
nano .env
```

Add these lines at the end of `.env`, with your own address (Ctrl+O, Enter to save, Ctrl+X to
exit):

```
COMPOSE_PROFILES=https
DOMAIN=dwisha-onboarder.duckdns.org
PUBLIC_WEB_URL=https://dwisha-onboarder.duckdns.org
WEB_PORT=127.0.0.1:8080
DEMO_MODE=true
```

- `COMPOSE_PROFILES=https` starts Caddy, which gets the certificate for `DOMAIN` automatically.
- `WEB_PORT=127.0.0.1:8080` keeps the plain-HTTP web container off the internet, so everything
  goes through HTTPS.

Give the server its own key for encrypting stored GitHub tokens. This writes it straight into
`.env`, so it never appears on screen or in a chat:

```bash
echo "TOKEN_ENCRYPTION_KEY=$(openssl rand -base64 32)" >> .env
```

Build and start everything. The first build takes about 10–15 minutes on the free server:

```bash
docker compose up -d --build
docker compose ps          # api, web and caddy should be "running" / "healthy"
```

Download the models for Ask, then restart the API:

```bash
docker compose run --rm api node --import tsx scripts/download-models.ts
docker compose restart api
```

Open `https://dwisha-onboarder.duckdns.org`. The first visit may take a minute while Caddy gets the
certificate. If it doesn't load, check `docker compose logs caddy`: the usual causes are the
DuckDNS IP not matching the server, or ports 80/443 not open (4.2 and 4.4).

### 4.6 Optional: GitHub sign-in and email

**GitHub sign-in.** Create a second OAuth app for the public site, so your local one keeps working:

1. Open https://github.com/settings/developers → **New OAuth App**.
2. Set **Homepage URL** to `https://dwisha-onboarder.duckdns.org` and **Authorization callback URL**
   to `https://dwisha-onboarder.duckdns.org/api/auth/github/callback`.
3. On the server, add the client ID and a new client secret to `.env` with `nano .env`:

   ```
   GITHUB_CLIENT_ID=...
   GITHUB_CLIENT_SECRET=...
   ```

4. Run `docker compose up -d` to apply them.

Type the secret only into `.env` on the server; never paste it into a chat or commit it.

**Password-reset email.** Set `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM` the same way
(see `.env.example`). Without them, reset links appear in `docker compose logs api`.

### 4.7 Use it from the Android app

In the app's **Settings**, enter `https://dwisha-onboarder.duckdns.org`, tap **Test connection**,
then **Save**. It now works on any network, mobile data included.

### 4.8 Updating and looking after it

```bash
cd ~/codebase_onboarder
git pull
docker compose up -d --build                  # rebuilds only what changed; data is kept
docker compose logs -f api                    # live logs (Ctrl+C to stop watching)
docker image prune -f                         # remove old image layers to free disk space
```

- Data lives in the `onboarder-data` volume and survives rebuilds and restarts. Never run
  `docker compose down -v` on the server: `-v` deletes the volumes, including accounts and
  analyses.
- Everything restarts on its own after a reboot (`restart: unless-stopped`).
- Oracle may reclaim Always Free servers that stay almost completely idle for a week. Visits to the
  app and analyses count as activity.

## Proxies, tunnels and client IPs

If you put the app behind something other than the bundled Caddy and nginx, such as a tunnel
(`cloudflared tunnel --url http://localhost:8080`) or a hosting platform's load balancer:

- Point it at the web container (port 8080), not the API.
- Disable response buffering for `/api/` (`proxy_buffering off;` in nginx, `flush_interval -1` in
  Caddy) and allow responses of at least 5 minutes, so Ask's answers stream. The API also sends
  `X-Accel-Buffering: no`, a `: stream open` comment right away and a keep-alive every 15 seconds.
- Forward `X-Forwarded-Proto`. The session cookie is marked `Secure` only when the API sees HTTPS.
- Set `TRUST_PROXY` so rate limits see the real client IP:

| Setup                                       | `TRUST_PROXY`                               |
| ------------------------------------------- | ------------------------------------------- |
| Direct (no proxy)                           | `false`                                     |
| nginx or a tunnel agent on the same machine | `loopback` (default)                        |
| Docker compose (nginx and Caddy containers) | `uniquelocal` (set in `docker-compose.yml`) |
| Vercel in front of Render (section 3)       | `2` (set in `render.yaml`)                  |
| A hosting platform with N proxy hops        | the number of hops, e.g. `1`                |

## Limits

Clones are limited in time (`CLONE_TIMEOUT_MS`) and size (`MAX_CLONE_BYTES`). Concurrent analyses
are capped (`MAX_CONCURRENT_JOBS`), and analyses and Ask are rate-limited per client IP. Private
repositories need the person's own GitHub connection (see the README).
