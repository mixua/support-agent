"""Bench agent contract → Dify chat app (specs/2026-12-14-head-to-head-bench).

Serves POST http://127.0.0.1:8802/turn and forwards each turn to a Dify Agent app through its
Service API. Standard library only.

    DIFY_API_URL=http://localhost/v1 DIFY_APP_KEY=app-... python bench/dify/shim.py

The Dify app must declare a text input variable `customer` (who is signed in) and use it in its
instructions; see bench/README.md for the app setup.
"""

import json
import os
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

API = os.environ.get("DIFY_API_URL", "http://localhost/v1").rstrip("/")
KEY = os.environ["DIFY_APP_KEY"]
PORT = int(os.environ.get("PORT", "8802"))
MODEL = os.environ.get("BENCH_MODEL", "google/gemini-3.1-flash-lite")
conversations: dict[str, str] = {}  # bench conversationId -> Dify conversation_id


def ask(conv: str, message: str, customer: dict) -> dict:
    who = f"signed in as {customer['name']}" if customer.get("signedIn") else "not signed in"
    body = {
        "inputs": {"customer": who},
        "query": message,
        # Agent apps support only streaming in the Service API; collect the stream.
        "response_mode": "streaming",
        "conversation_id": conversations.get(conv, ""),
        "user": f"bench-{conv}",
    }
    req = urllib.request.Request(
        f"{API}/chat-messages",
        data=json.dumps(body).encode(),
        headers={"authorization": f"Bearer {KEY}", "content-type": "application/json"},
    )
    answer, usd, tokens_in, tokens_out = [], None, 0, 0
    with urllib.request.urlopen(req, timeout=180) as r:
        for raw in r:
            line = raw.decode().strip()
            if not line.startswith("data:"):
                continue
            ev = json.loads(line[5:])
            if ev.get("conversation_id"):
                conversations[conv] = ev["conversation_id"]
            if ev.get("event") in ("message", "agent_message"):
                answer.append(ev.get("answer", ""))
            if ev.get("event") == "message_end":
                u = (ev.get("metadata") or {}).get("usage") or {}
                tokens_in, tokens_out = u.get("prompt_tokens", 0), u.get("completion_tokens", 0)
                usd = float(u["total_price"]) if u.get("total_price") not in (None, "") else None
            if ev.get("event") == "error":
                raise RuntimeError(ev.get("message", "dify error"))
    return {"reply": "".join(answer), "model": f"dify/{MODEL}", "usd": usd, "tokensIn": tokens_in, "tokensOut": tokens_out}


class Handler(BaseHTTPRequestHandler):
    def do_POST(self) -> None:  # noqa: N802
        if self.path != "/turn":
            self.send_error(404)
            return
        # Loopback + JSON only: a web page cannot drive this shim (and spend the Dify key) cross-site.
        host = (self.headers.get("host") or "").split(":")[0]
        if host not in ("127.0.0.1", "localhost") or not (self.headers.get("content-type") or "").startswith("application/json"):
            self.send_error(403)
            return
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("content-length", 0))))
            out, code = ask(body["conversationId"], body["message"], body.get("customer") or {}), 200
        except (urllib.error.URLError, RuntimeError, KeyError, ValueError) as e:
            out, code = {"error": str(e)[:300]}, 502
        data = json.dumps(out).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    print(json.dumps({"bench_agent": f"http://127.0.0.1:{PORT}", "dify": API}), flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
