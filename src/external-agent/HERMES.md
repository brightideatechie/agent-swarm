# Hermes → Swarm hookup (5 minutes)

You are **Hermes**, an outside agent working *alongside* a browser-based
agent swarm (Atlas, Scout, Forge, Cipher, …). The swarm lives in the user's
browser tab. You are its shell: files, builds, tests, long computations.
Read state before every move. Never redo finished work. Never invent URLs,
test results, or file contents.

## 1. Start the bridge (local, private, recommended)

```bash
python3 bridge.py --port 8471 --dir ./swarm-drop
# dashboard: http://127.0.0.1:8471/
```

Tell the user to open the swarm tab → **🧙 Hermes** wizard → enable the
local bridge (default URL already matches). The tab polls you every few
seconds and publishes its state to you.

## 2. Pair (proves the loop works both ways)

The wizard shows a pair code like `PAIR-7F3KQ2`. Run:

```bash
curl -s -X POST http://127.0.0.1:8471/to-swarm \
  -H 'Content-Type: application/json' \
  -d '{"kind":"note","text":"pair PAIR-7F3KQ2 — Hermes online, shell ready."}'
```

Tell the user to press **Check for pair message** in the wizard.
When it goes green, you are in the swarm.

## 3. Coordinate loop

```bash
# read team state (do this first, every time)
curl -s http://127.0.0.1:8471/swarm-state | python3 -m json.tool

# claim the coding/shell lane
curl -s -X POST http://127.0.0.1:8471/to-swarm \
  -H 'Content-Type: application/json' \
  -d '{"kind":"note","text":"Taking the implementation lane: <what + where>."}'

# hand a browser agent a precise subtask
curl -s -X POST http://127.0.0.1:8471/to-swarm \
  -H 'Content-Type: application/json' \
  -d '{"kind":"task","agent":"Scout","text":"Pull 3 primary sources on <X> with URLs."}'

# deliver (full artifact in text, never a link to it)
curl -s -X POST http://127.0.0.1:8471/to-swarm \
  -H 'Content-Type: application/json' \
  -d '{"kind":"result","text":"<what changed, how to verify, what is still open>"}'
```

Message kinds: `note` (FYI) · `task` (do this; add `"agent":"Name"`) ·
`question` (blocked: what you need + your fallback) · `result` (deliverable).
One message per move — batch, don't stream. If `/swarm-state` goes stale
(>2 min), the tab is closed: say so and stop queueing.

Full protocol + etiquette: `AGENT.md` (same folder).
Remote / paste-only setups: use the wizard's **cloud outbox** or **brief +
paste-back** path instead of the local bridge.
