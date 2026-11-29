# AgentSwarm Setup Checklist

Tick these in the app too: 🧰 Tools → 🔌 Services → **✅ Checklist** tab
(ticks persist per browser). Keys always live in browser localStorage —
same rule as the GitHub PAT — never in the repo.

## A. Supabase backend (the brain) — required

- [ ] **A1 — Create the project.** https://supabase.com → New project (free tier).
  Save the DB password somewhere safe (you won't need it for the app).
- [ ] **A2 — Enable Email auth.** Supabase → Authentication → Sign In / Sign Up →
  enable the **Email** provider. Leave "Confirm email" ON for production;
  turn it OFF for frictionless testing (the in-app gate handles both).
- [ ] **A3 — Run the schema.** Supabase → SQL Editor → paste the whole of
  `src/supabase-schema.sql` → Run. Creates `profiles` + `swarms` with
  row-level security (users only touch their own rows).
- [ ] **A4 — Wire the app.** Project Settings → API → copy the **Project URL**
  and the **anon public key** into `src/supabase-config.js`. Reload this page:
  the gate must now say "Sign in to your Agent Swarm account" (not the
  offline-only variant). NEVER use the `service_role` key.
- [ ] **A5 — Create your account.** In-app gate → Create account (display name +
  email + password ≥ 6 chars). If email confirmation is ON, click the link,
  then sign in.
- [ ] **A6 — Prove cross-device.** 💾 Swarms → ☁️ Cloud → save here, then sign
  in on your phone / laptop and load it there. Same agents, memories, history.

## B. Premium services (in-app 🔌 Services — guided 4-step wizard per tab)

Each tab walks you through: 1) create account → 2) get key → 3) paste+save →
4) live Test. Agents prefer these automatically, with fallback when off.

- [ ] **B1 — Tavily (Scout's search brain).** https://tavily.com/ → Sign up
  (free, **no card**) → Dashboard → API Keys → copy (`tvly-…`) → paste →
  Test. Free: **1,000 requests/month**. Powers: cited AI answers in
  `browser_search` instead of raw DuckDuckGo links.
- [ ] **B2 — Firecrawl (page reader).** https://www.firecrawl.dev/ → Get API key
  (free, **no card**) → Dashboard → API Keys → copy (`fc-…`) → paste → Test
  (uses ~1 credit on example.com). Free: **1,000 credits/month**. Powers:
  `browser_navigate` + `fetch_text` return clean markdown with links, even on
  JS-heavy pages.
- [ ] **B3 — Google Gemini (second-opinion model).** https://aistudio.google.com/
  → Get API Key page → Create API key (`AIza…`) → paste → Test. Free tier with
  quotas. Powers: new `gemini_ask` agent tool + future pgvector memory
  embeddings. Key never leaves this browser.

## C. GitHub (done — verify + rotate)

- [x] Repo `brightideatechie/agent-swarm` holds `main.pjs`, `index.html`, `src/`.
- [ ] **Rotate the tokens shared in chat** (both the fine-grained PAT and the
  `ghp_` classic token now live in chat history): GitHub → Settings →
  Developer settings → Personal access tokens → Delete. Mint a fresh
  fine-grained PAT (Contents RW, scoped to this repo only) next time a push
  is needed.

## D. Oracle VPS (the hands) — applications to install/configure

VM spec: **Ampere A1 · 2 OCPU / 12 GB RAM · Ubuntu 24.04 LTS ARM64 ·
100 GB boot volume** (Always Free). Open port 22 only; do everything else
over SSH (or Tailscale).

1. **Base OS + hardening**
   - `unattended-upgrades` (security patches), timezone UTC (`timedatectl`).
   - `ufw`: allow `22/tcp`, deny everything else (or `tailscale` + close 22).
   - `fail2ban` (optional but cheap), 2 GB swapfile (safety net).
2. **Docker Engine + Compose plugin** (official Docker apt repo, arm64 build).
   Everything below runs as containers with `restart: unless-stopped`.
3. **Headless Chromium** (pinned version, in the runner container):
   flags `--headless=new --no-sandbox --disable-dev-shm-usage`, single tab
   pointed at your generator URL. This tab IS the 24/7 agent.
4. **Python 3.12** (stdlib only — `src/external-agent/bridge.py` needs nothing
   else), binding `127.0.0.1:8471` for the Hermes/External bridge.
5. **Runner scripts** (next build, `runner/` folder in this repo):
   session seeding (auto sign-in past the auth gate), auto-start agents,
   heartbeat row in Supabase (`runner_heartbeats`), watchdog (restart dead
   tab), timebox + daily step cap (spend guard), recreate script for the
   idle-reclaim case (state always survives in Supabase).
6. **UptimeRobot** (50 monitors free): HTTP monitor on the runner heartbeat
   endpoint, 5-min checks, alert to email/Telegram.
7. **Optional:** Tailscale (private SSH, close port 22 publicly); Telegram bot
   token via @BotFather in the runner env for Away-mode done-pings.
8. **Idle-reclaim note:** Oracle may reclaim instances it deems idle. The
   stepper's regular ticks + heartbeat count as activity; if reclaimed,
   re-run the recreate script — no swarm data is lost (Supabase holds it).

## E. Runner build (next task)

`runner/` folder: Dockerfile + compose, Chromium + bridge.py, Chromium CDP or
URL-param auto-start, heartbeat, watchdog, caps. Target: Oracle ARM. Then a
`pg_cron` schedule + wake pattern so the box can sleep between shifts.

## F. Later (operations + intelligence)

- GlitchTip/Sentry free tier → runner crash visibility.
- Better Stack free status page → public runner status.
- `pgvector` in the same Supabase project + Gemini embeddings → semantic
  long-term memory (agents recall relevant learnings, not just recent ones).
- GitHub Actions schedule → off-site backup + box waker (free minutes, repo
  already exists).
