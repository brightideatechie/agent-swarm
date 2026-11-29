# Agent Swarm — BITS

`src/agent-swarm.js` is the whole app: a multi-agent browser swarm.

- Main thread = group chat with ALL agents + you. Click any agent name to open its breakout.
- Each agent has a breakout (private 1:1) + its own browser tab (assistant-controlled, user can drive too).
- Browsing uses `root.superFetch` + a live iframe + a scraped reader view with clickable links.
- Agents run an autonomous ReAct loop (JSON plan) until their multi-step task is `done`. Start/pause per agent or globally.
- HAIC 👑: designate one agent as Head Agent in Charge; with 🌙 Away on, it coordinates while you're gone.
- Starter team: Atlas (coordinates), Scout (researches), Forge (builds), Cipher 💻 (codes — new default). Spawn more with ＋ (14-template library).
- ＋ Spawn = searchable template library (coordinator, researcher, builder, coder, reviewer, debugger, analyst, writer, fact-checker, docs, tester, designer, translator, mentor) with Use (instant) or Customize (prefill), plus blank custom agents with skill ids.
- 🧰 Toolbox (toolbar): built-in executable tools — browser_search/navigate/click, fetch_text, calc, gen_image, group/assign/memory — with usage strings. Agents call them via `browser_action`; `runCalc` + `genImageForAgent` run inside steps. MCP servers extend this.
- 📚 Skills: 22 presets, enable/disable, ✎ edit inline, 📦 one-click packs (Coding/Research/Ship-it/Data), 📋 fill-from-template, ✨ AI-draft from one line. Equip per agent from 👤 Profile.
## Universal GitHub bridge (report via issues, deliver code via PRs)

The 🐙 **GitHub** menu item (🧰 Tools menu) connects the swarm to **any repo
you choose** — nothing is hard-coded. Settings are empty by default, so a
random visitor sees `○ Not configured` and nothing leaves their browser.

- **Connect (once):** create a fine-grained PAT scoped to one repo
  (Contents RW, Issues RW, Pull requests RW), paste token + owner + repo,
  keep base branch `main`, keep prefix `swarm/` (or change it), save, test.
  The token lives only in your browser's localStorage and is sent only to
  api.github.com.
- **Report mode** opens one issue titled `[swarm] <short description>` with
  the Task / Result / Files / Next action / metadata template, labeled
  `swarm` + one of research | code | schema | prompt | status.
- **Code mode** commits the produced files to a dedicated branch
  `{prefix}{task}` (e.g. `swarm/engines-schema`) and opens a PR into your
  base branch with the same body template — swarm code never lands on human,
  Codex, or Bolt branches, and its origin is unambiguous.
- Agents call it autonomously via the `github` browser_action
  (mode auto-picks: files → code, else report); you can post manually from
  the modal with your own mode picker. Every success shows the Issue/PR URL
  in the chat and lands in the modal's recent-posts log (last 20) + History.
- Errors are explicit: missing settings, invalid token (401), no access
  (404), permission/rate problems (403), validation (422, e.g. branch
  exists → the run reuses/updates it and links the already-open PR).

## External-agent harness (delegate to Claude Code, Codex, OpenClaw, Hermes…)

The 🧙 **Hermes** toolbar button opens a step-by-step setup wizard: name the
agent → pick a path (local bridge / cloud outbox / paste-only) → connect
(download bridge.py + AGENT.md + HERMES.md, copy the start command and a
tailored Hermes prompt, test the connection, enable the bridge) → verify with
a pairing code Hermes posts through the bridge (proves both directions) →
done. Pairing announces 🔌 Hermes in the main thread and marks the toolbar.
`src/external-agent/HERMES.md` is the short Hermes handout; AGENT.md is the
full protocol reference.

The 🌐 **External** toolbar button opens the full harness directly (same three
paths, manual mode):

1. **Local bridge (autonomous, private).** External agent runs
   `python3 src/external-agent/bridge.py` (stdlib only, binds 127.0.0.1:8471).
   The swarm polls `GET /to-swarm`, publishes to `POST /swarm-state`,
   ACKs consumed messages. Nothing leaves the machine. Test button + live
   status included; dashboard at `http://127.0.0.1:8471/`.
2. **Cloud outbox (remote agents).** Publishes `bridgeSnapshot()` to a public-
   by-URL editable file the agent `curl`s (30s refresh, writes coalesced to
   respect the 1-write/10s limit). Replies return via paste-back. No secrets
   in the outbox — anyone with the URL can read it.
3. **Brief + paste-back (works with everything).** Copy a markdown brief,
   paste any agent's reply back in as note / team task / question /
   deliverable, optionally assigned to a named agent (lands in their subtasks).

Message kinds: `note` 💬 · `task` 📌 (with `agent` → subtask) ·
`question` ❓ · `result` 📦. Protocol + etiquette for outside agents:
`src/external-agent/AGENT.md`. Swarm-side helpers are on `window.__swarm`.

- State: `localStorage["agent-swarm-v1"]` (bridge keys included — whoever holds
  the cloud `editKey` can overwrite the outbox, so keep it private).
  Reset by clearing that key. Debug: `window.__swarm`.

## Workspace modes (presets with dedicated quick rows)

🛠️ **Modes** toolbar button (or the mode pill in the topbar):

- **4 presets**: 🎛 Command Deck (balanced), 🔍 Research Desk (reader-first tabs, sources in chat), 🛠️ Build Shop (turn research into deliverables), 📡 Field Ops (coordinate with outside agents). Each preset sets panel widths, its own quick toolbar row, visible modules, quick-prompt bar under the feed, and a starter team.
- **Switching never destroys your team** — it applies layout/toolbar/modules/prompts only. Use “＋ load starter team” on a mode card to bring in its agents.
- **Save current as new mode**: tweak anything (drag dividers, 🔧 Toolbar reorder, 🧩 Modules, quick prompts come along), name it, and it appears as a custom mode card (editable/deletable; presets can't be deleted).

## Agent profiles (viewable/editable by you + HAIC, self-learned by agents)

- 👤 **Profile** tab (inspector) or roster → 👤: display name, emoji, bio/characteristics, personality, capabilities, connections, integrations, equipped skills.
- **Agents self-learn (limited, additive only)**: when an agent's step returns `learned_skill`, the skill is added to its profile (new custom skills enter the library as 🌱 entries) and logged. Agents can't edit anything else about themselves — removals/edits are for you or the 👑 HAIC (via the same UI). All of it lands in History.

## Memory: short-term, long-term, collective (HAIC-curated)

- **Per agent** (🧠 Memory tab): short-term working notes (auto, last 24) + long-term durable learnings (agent self-adds via `memory_add`, you/HAIC add by hand, deletable).
- **Swarm collective** (🧠 Memory modal → 🌐 sections): shared facts + lessons/rules. HAIC writes directly; other agents' proposals sit in **⏳ Pending HAIC review** until approved.
- Agent prompts now include profile + skills + short/long memory + collective facts/lessons + what we know about you.

## Skills library + built-in MCP service (📚 Skills)

- Enable/disable skills (injected into agent prompts), add your own (manual, 📋 template, ✨ AI-draft), ✎ edit inline, equip sets per agent (📚 equip skills… from a profile).
- 📦 One-click packs: Coding / Research / Ship-it / Data (adds missing + enables bundle).
- **MCP catalog (12 free servers, one-click Connect)**: Fetch, Memory graph, Sequential thinking, Filesystem, Git, SQLite, Time, Puppeteer, Brave Search, GitHub, Google Maps, Slack. Connect imports ready-made skills + records the source (offline-capable); each card shows its `npx/uvx` config for running the real server via the 🌐 External bridge. Custom URL/raw-JSON import still supported. Sources tracked as connected MCP servers. Agents can also grow the library themselves by learning on the job.

## Saved swarms + comprehensive history

- 💾 **Swarms**: snapshot everything (agents + profiles + memories + collective memory + history + skills + modes) under a name; reload later and the team resumes with its experience; export JSON; delete.
- 📜 **History**: three levels — 🌐 swarm (team events, mode changes, saves, MCP imports, approvals), 🙋 user (messages, preferences like “I prefer…”, saves), per-agent (steps, skills learned, memories, profile edits). Export JSON per view; agents/summaries feed on it via memory.
- What we know about you accumulates from chat (“my name is…”, “I prefer…”) into user history, which agents see in their prompts.

## Workspace customization (resizable, modular, drag & drop)

- **Brand** (🎨 toolbar): company name, tagline, logo (URL or upload — stored locally),
  6 theme colors, font stack, corner roundness. Defaults are the real BITS
  brand (gold `#FEC705` + navy `#00274E` + bulb mascot). The topbar title is
  always “Agent Swarm” with a BITS badge; the company shows in the footer
  copyright (`© BITS — Agent Swarm`).
  Everything is CSS variables (`--bits-*`) on `#swarmRoot`.
- **Resizable areas**: drag the ⋮ dividers between roster / chat / inspector.
  Widths persist in `state.layout`. Hidden on narrow screens (stacked layout).
- **Two-line header**: line 1 holds the brand, mode badge, HAIC badge, and
  four application menus (🤖 Swarm, ＋ Agents, 🧰 Tools, 🛠️ Workspace) —
  every tool lives in a menu. Line 2 is the quick toolbar row: a small
  customizable subset for one-click access.
- **Customizable quick row** (🛠️ Workspace → 🔧 Toolbar): tick tools to
  pin/unpin them, reorder via drag & drop or ↑ ↓, ↺ reset to defaults.
  Add tools in code: push `{id, label, title, onClick, menu}` to `TOOLBAR_TOOLS`
  (menu = which of the four menus it appears in).
- **Modular components** (🧩 toolbar): toggle the agent roster and the 📡 activity
  strip (live log of what every agent is doing, above the message box).
- **Drag & drop**: agent cards reorder with the ⠿ handle (drop onto another card);
  drop a card onto the right inspector to open that agent's breakout.
- **Real assets**: shipped under `src/brand/` — `bits-mascot.gif` (transparent
  mascot, used in the topbar), `bits-logotype.gif` (horizontal lockup), and
  `favicon-bulb-512.png` (transparent bulb favicon, also the `$meta.icon` upload).
  Same for fonts: extend the font dropdown in `showBrandModal`.

## Agent avatars (bulb variants per role)

- Each template role has a bulb-character portrait under `src/brand/agents/`
  (`coordinator.png`, `researcher.png`, … `mentor.png`), cropped from your BITS
  mascot sheets (group lineup, Luma asset sheet, website feature cards) onto a
  BITS-navy square. Shown in the roster, breakout header, group messages,
  profile (large preview) and spawn library. The emoji stays underneath as
  instant fallback if an image is missing.
- New agents inherit their template's portrait; custom agents get the
  generic mascot (`bits-mascot.gif`). Existing saves are backfilled by name →
  emoji → generic.

## Install as an app + background running (📲 App)

- `$meta.shortTitle = Agent Swarm` + `$meta.icon` (installed-app icon) are set,
  so the generator is installable: Chrome desktop (address-bar icon / ⋮ →
  “Install…”), Android Chrome (⋮ → “Add to Home screen”), iPhone Safari
  (Share → “Add to Home Screen”). Opens at `perchance.org/<name>/` in its own
  window. The 📲 App button uses `beforeinstallprompt` / `navigator.install`
  when the browser offers it, with manual steps otherwise.
- **Background**: browsers cannot run code with every window closed — the App
  modal's checklist is honest about that. Keep-alive toolkit: ☀️ Wake Lock
  toggle (auto re-acquires on visible, pref in localStorage), bridge heartbeat
  status, auto re-poll on tab-visible, OS-specific notes (plugged in, Android
  battery Unrestricted, iPhone foreground).

## Supabase backend (shared project, account required)

The app runs local-only (localStorage) until the backend is configured, then
sign-in is REQUIRED (a gate blocks the app until auth).

Setup (do once):

1. Create a project at https://supabase.com
2. Authentication → Sign In / Up → enable the **Email** provider.
   Leave "Confirm email" ON for production; turn it OFF for frictionless
   testing (the gate handles both cases).
3. SQL Editor → paste + run `src/supabase-schema.sql`
   (creates `profiles` + `swarms` tables with row-level security:
   users only touch their own rows).
4. Project Settings → API → copy the Project URL + **anon public key**
   into `src/supabase-config.js`. NEVER use the `service_role` key.

What you get:

- 👤 Account (🛠️ Workspace menu): sign up / sign in / display name / sign out.
- 💾 Swarms modal → ☁️ Cloud section: save whole-swarm snapshots
  (agents + memories + history + skills + modes + Hermes pairing) to your
  account, load them on any signed-in device, delete them.
- Cloud saves travel with Hermes pairing (`bridge.hermesPaired` + name),
  so a phone/laptop picks up the link state — the live bridge connection
  itself still needs bridge.py running + one open swarm tab polling it.

Files:

- `src/supabase-config.js` — Project URL + anon key (placeholders = offline).
- `src/supabase.js` — lazy client (CDN), auth + profiles + swarms API.
- `src/supabase-schema.sql` — tables + RLS, run once in SQL Editor.

## Premium services (Tavily + Firecrawl + Gemini)

Optional free-tier backends, keys kept in browser localStorage only:

- 🔎 **Tavily** (1000 req/mo, no card) → cited answers in Scout search.
- 📥 **Firecrawl** (1000 credits/mo, no card) → clean page markdown.
- ✨ **Gemini** (Google AI Studio free tier) → `gemini_ask` second-opinion tool.

Setup: 🧰 Tools → 🔌 Services — each tab is a 4-step wizard
(account → key → paste → live test) plus a ✅ Checklist tab tracking this
file (`src/SETUP_CHECKLIST.md`). Agents prefer these automatically and fall
back to built-ins when unconfigured.
