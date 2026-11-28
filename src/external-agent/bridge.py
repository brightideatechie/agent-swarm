#!/usr/bin/env python3
"""Swarm rendezvous bridge — lets a terminal agent (Claude Code, Codex, OpenClaw,
Hermes, …) coordinate with the Bright Idea browser-agent swarm in real time.

One command, stdlib only, nothing leaves your machine (binds 127.0.0.1):

    python3 bridge.py            # serves http://127.0.0.1:8471 + dashboard
    python3 bridge.py --port 8471 --dir ./swarm-drop

HOW IT WORKS
  * The swarm (browser tab) polls GET  /to-swarm   every few seconds.
  * Your agent reads       GET  /swarm-state       (latest team snapshot).
  * Your agent writes       POST /to-swarm  {"text": "...", "kind": "note|task|question|result", "agent": "Scout?"}
  * The swarm ACKs consumed messages automatically (POST /ack).
  * Everything is mirrored to disk (state.json, log.jsonl) for file-oriented agents.

QUICK CURL LOOP
  curl -s http://127.0.0.1:8471/swarm-state | python3 -m json.tool
  curl -s -X POST http://127.0.0.1:8471/to-swarm \\
       -H 'Content-Type: application/json' \\
       -d '{"text":"Scout: pull 3 sources on X","kind":"task","agent":"Scout"}'

Open http://127.0.0.1:8471/ in a browser for a live dashboard.
"""
import argparse, json, threading, time, os, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

lock = threading.Lock()
state_snapshot = {"v": 1, "note": "swarm has not published yet — open the swarm tab and enable the local bridge"}
queue = []          # [{id, ts, text, kind, agent}]
next_id = [1]
DROP = {"dir": "."}


def save_mirrors():
    d = DROP["dir"]
    try:
        with open(os.path.join(d, "state.json"), "w") as f:
            json.dump(state_snapshot, f, indent=1)
        with open(os.path.join(d, "queue.json"), "w") as f:
            json.dump(queue, f, indent=1)
    except OSError as e:
        print("mirror write failed:", e, file=sys.stderr)


def log_line(entry):
    d = DROP["dir"]
    try:
        with open(os.path.join(d, "log.jsonl"), "a") as f:
            f.write(json.dumps(entry) + "\n")
    except OSError:
        pass


DASH = """<!doctype html><meta charset=utf-8><title>Swarm bridge</title>
<style>body{font-family:system-ui;max-width:760px;margin:2rem auto;padding:0 1rem}
pre{background:#111;color:#cfc;padding:.7rem;border-radius:8px;overflow:auto;max-height:300px}</style>
<h1>🔌 Swarm bridge <small style=opacity:.6>local only</small></h1>
<h2>Latest swarm state</h2><pre id=s>…</pre>
<h2>Queued for swarm</h2><pre id=q>…</pre>
<h2>Send a test message to the swarm</h2>
<input id=t style="width:70%" placeholder="Scout: research …">
<select id=k><option>note</option><option>task</option><option>question</option><option>result</option></select>
<button onclick="send()">send</button>
<script>
async function r(){s.textContent=JSON.stringify(await(await fetch('/swarm-state')).json(),null,1).slice(0,4000);
q.textContent=JSON.stringify(await(await fetch('/to-swarm')).json(),null,1).slice(0,2000)}
async function send(){await fetch('/to-swarm',{method:'POST',headers:{'Content-Type':'application/json'},
body:JSON.stringify({text:t.value,kind:k.value})});t.value='';r()}r();setInterval(r,5000)</script>"""


class H(BaseHTTPRequestHandler):
    server_version = "SwarmBridge/1"

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _json(self, obj, code=200):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204); self._cors(); self.end_headers()

    def do_GET(self):
        p = urlparse(self.path).path
        if p == "/":
            body = DASH.encode()
            self.send_response(200); self._cors()
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers(); self.wfile.write(body)
        elif p in ("/swarm-state", "/swarm-state.json"):
            with lock:
                self._json(state_snapshot)
        elif p in ("/to-swarm", "/queue"):
            with lock:
                self._json({"messages": list(queue)})
        elif p == "/status":
            with lock:
                self._json({"ok": True, "queued": len(queue),
                              "state_age_s": round(time.time() - state_snapshot.get("_ts", time.time()), 1)})
        else:
            self._json({"error": "unknown endpoint. try /, /swarm-state, /to-swarm"}, 404)

    def do_POST(self):
        p = urlparse(self.path).path
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            n = 0
        try:
            data = json.loads(self.rfile.read(n).decode() or "{}") if n else {}
        except (json.JSONDecodeError, UnicodeDecodeError):
            return self._json({"error": "body must be JSON"}, 400)
        if p == "/to-swarm":
            text = str(data.get("text") or "").strip()
            if not text:
                return self._json({"error": "missing 'text'"}, 400)
            kind = str(data.get("kind") or "note")
            if kind not in ("note", "task", "question", "result"):
                kind = "note"
            with lock:
                m = {"id": next_id[0], "ts": time.time(), "text": text[:4000],
                     "kind": kind, "agent": str(data.get("agent") or "")[:40]}
                next_id[0] += 1
                queue.append(m)
                save_mirrors(); log_line({"dir": "to-swarm", **m})
            self._json({"ok": True, "id": m["id"]})
        elif p == "/ack":
            ids = set(data.get("ids") or [])
            with lock:
                queue[:] = [m for m in queue if m["id"] not in ids]
                save_mirrors()
            self._json({"ok": True, "remaining": len(queue)})
        elif p == "/swarm-state":
            with lock:
                state_snapshot.clear()
                state_snapshot.update(data if isinstance(data, dict) else {})
                state_snapshot["_ts"] = time.time()
                save_mirrors(); log_line({"dir": "published", "ts": state_snapshot["_ts"]})
            self._json({"ok": True})
        else:
            self._json({"error": "unknown endpoint"}, 404)

    def log_message(self, *a):
        pass


def main():
    ap = argparse.ArgumentParser(description="Swarm rendezvous bridge (127.0.0.1 only)")
    ap.add_argument("--port", type=int, default=8471)
    ap.add_argument("--dir", default=".", help="mirror directory for state.json/queue.json/log.jsonl")
    args = ap.parse_args()
    os.makedirs(args.dir, exist_ok=True)
    DROP["dir"] = args.dir
    save_mirrors()
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), H)
    print(f"🔌 swarm bridge on http://127.0.0.1:{args.port}/  (Ctrl-C to stop)")
    print("dashboard / queue / state endpoints ready; swarm tab: 🌐 External → enable local bridge")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nstopped.")


if __name__ == "__main__":
    main()
