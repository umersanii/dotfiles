#!/usr/bin/env python3
"""Fetch Antigravity (Gemini) quota and cache it to ~/.cache/gemini-usage.json.

Reads agy's OAuth credentials from the Secret Service keyring
(service=gemini, username=antigravity), mints a short-lived access token from
the refresh token (never written to disk), then calls the same internal
cloudcode-pa endpoints Antigravity uses for its quota panel.
Undocumented API: may break when Google changes it.
"""
import json, os, re, subprocess, sys, time, urllib.error, urllib.parse, urllib.request

CACHE = os.path.expanduser("~/.cache/gemini-usage.json")
CLIENT_CACHE = os.path.expanduser("~/.cache/gemini-usage-client.json")
AGY = os.path.expanduser("~/.local/bin/agy")
API = "https://cloudcode-pa.googleapis.com/v1internal:"


def fail(msg):
    out = {"error": msg, "fetched_at": int(time.time())}
    # Keep the last good data around so the bar doesn't blank on a hiccup
    try:
        old = json.load(open(CACHE))
        old.update(out)
        out = old
    except Exception:
        pass
    write(out)
    sys.exit(1)


def write(obj):
    tmp = CACHE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(obj, f)
    os.replace(tmp, CACHE)


def oauth_clients():
    """agy's public OAuth client id/secret pairs, cached after the first scan."""
    try:
        c = json.load(open(CLIENT_CACHE))
        if c.get("mtime") == os.path.getmtime(AGY):
            return [tuple(c["pair"])]
    except Exception:
        pass
    blob = open(AGY, "rb").read()
    ids = sorted(set(re.findall(rb"[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com", blob)))
    secrets = sorted(set(re.findall(rb"GOCSPX-[A-Za-z0-9_-]{28}", blob)))
    return [(i.decode(), s.decode()) for i in ids for s in secrets]


def access_token(refresh):
    for cid, secret in oauth_clients():
        data = urllib.parse.urlencode({
            "client_id": cid, "client_secret": secret,
            "refresh_token": refresh, "grant_type": "refresh_token",
        }).encode()
        try:
            r = json.load(urllib.request.urlopen("https://oauth2.googleapis.com/token", data, timeout=15))
        except urllib.error.HTTPError:
            continue
        with open(CLIENT_CACHE, "w") as f:
            json.dump({"mtime": os.path.getmtime(AGY), "pair": [cid, secret]}, f)
        return r["access_token"]
    return None


def call(token, method, body):
    req = urllib.request.Request(API + method, json.dumps(body).encode(), {
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json",
        "User-Agent": "antigravity",
    })
    return json.load(urllib.request.urlopen(req, timeout=20))


def main():
    raw = subprocess.run(["secret-tool", "lookup", "service", "gemini", "username", "antigravity"],
                         capture_output=True, text=True).stdout.strip()
    if not raw:
        fail("not logged in (run agy)")
    creds = json.loads(raw)
    token = access_token(creds["token"]["refresh_token"])
    if not token:
        fail("token refresh failed (re-login with agy)")

    try:
        lca = call(token, "loadCodeAssist", {"metadata": {"ideType": "ANTIGRAVITY"}})
        body = {"project": lca["cloudaicompanionProject"]} if lca.get("cloudaicompanionProject") else {}
        summary = call(token, "retrieveUserQuotaSummary", body)
    except Exception as e:
        fail(f"api error: {e}")

    groups = []
    for g in summary.get("groups", []):
        groups.append({
            "name": g.get("displayName", ""),
            "buckets": [{
                "window": b.get("window", ""),
                "remaining": b.get("remainingFraction", 1),
                "resets_at": b.get("resetTime", ""),
            } for b in g.get("buckets", [])],
        })

    write({
        "email": creds.get("id_token_email", ""),
        "tier": (lca.get("paidTier") or lca.get("currentTier") or {}).get("name", ""),
        "groups": groups,
        "fetched_at": int(time.time()),
    })


if __name__ == "__main__":
    main()
