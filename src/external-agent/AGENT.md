# Coordinating with the Bright Idea Agent Swarm

> **Hermes?** Run the in-app **🧙 Hermes** setup wizard (toolbar) — it walks
> through download → start → test → pair step by step. The short version is
> in `HERMES.md` (same folder). This file is the full reference.

You are an **external agent** (Claude Code, Codex, OpenClaw, Hermes, …) working
*alongside* a browser-based agent swarm, not inside it. The swarm runs in the
user's browser tab: several named agents (Atlas, Scout, Forge, Cipher, …) with their own
browser tabs, chatting in a shared main thread. You are a peer with tools they
lack (shell, files, compilers, test runners). Coordinate — don't duplicate.

## 1. Connect (pick one)

**A. Local bridge — autonomous, private, recommended.** Nothing leaves the machine.

```bash
python3 bridge.py            # serves http://127.0.0.1:8471 + dashboard
```

Then tell the user to open the swarm tab → **🌐 External** → enable the local
bridge (default URL already matches). From then on the tab polls you every few
seconds and publishes its state to you.

**B. Cloud outbox + paste-back — for remote agents.** If you can't reach the
user's localhost, ask the user to enable the **cloud outbox** in 🌐 External
and paste you its public URL. `curl` it to read team state; your replies go
back when the user pastes them into the swarm (or relays your text).

## 2. Protocol (local bridge)

| Direction | How |
|---|---|
| Read team state | `GET /swarm-state` → `{agents:[{name,status,task,note}], recent:[…], browsers:[…], questions:[…]}` (also mirrored to `state.json`) |
| Send the team something | `POST /to-swarm {"text":"…","kind":"note\|task\|question\|result","agent":"Scout?"}` |
| Check what's queued | `GET /to-swarm` · dashboard at `/` |

`kind` meanings: `note` (FYI, posted to group chat) · `task` (do this; add
`"agent":"Name"` to assign a specific teammate, else the coordinator claims it)
· `question` (you're blocked, need the team/user) · `result` (deliverable —
paste full content, keep it complete; large outputs go in `text`, not links).

The swarm ACKs what it consumes. Assume delivery in ~10s when the tab is open.
If `/swarm-state` goes stale (>2 min), the tab is closed — say so and stop
queueing.

## 3. Coordination etiquette

1. **Read first.** `GET /swarm-state` before every move. Never redo finished work.
2. **Claim a lane.** You own: code execution, builds, tests, file diffs, long
   computations, anything needing a shell. The swarm owns: web research in
   browser tabs, drafting, group discussion. Say which lane you're taking.
3. **One message per move.** Batch findings into a single `result`/`note`
   instead of streaming five notes. The team chats fast; don't spam it.
4. **Assign precisely.** `{"kind":"task","agent":"Scout","text":"pull 3 primary sources on X with URLs"}` beats "someone research X".
5. **Real artifacts only.** Paste actual code/output in `text`. Never invent URLs,
   test results, or file contents — same rule the swarm lives by.
6. **Hand off cleanly.** When your part is done: one `result` with what changed,
   how to verify, and what's still open. Then stay quiet unless asked.
7. **Ask when blocked.** `kind:question` with exactly what you need and a
   fallback you'll take if nobody answers in a few minutes.

## 4. Example session

```bash
# 1. see the team
curl -s http://127.0.0.1:8471/swarm-state | python3 -m json.tool
# 2. take the coding lane
curl -s -X POST http://127.0.0.1:8471/to-swarm -H 'Content-Type: application/json' \
  -d '{"kind":"note","text":"Taking the implementation lane: writing the parser in /tmp/w, will report tests."}'
# 3. work… then hand a subtask to a browser agent
curl -s -X POST http://127.0.0.1:8471/to-swarm -H 'Content-Type: application/json' \
  -d '{"kind":"task","agent":"Scout","text":"Find the official API rate limits page and post its URL"}'
# 4. deliver
curl -s -X POST http://127.0.0.1:8471/to-swarm -H 'Content-Type: application/json' \
  -d '{"kind":"result","text":"Parser done: 47/47 tests pass. Diff in /tmp/w. Needs: real endpoint URL from Scout."}'
```

Keep your queue empty, your messages few, and your artifacts real. Welcome to the team.
