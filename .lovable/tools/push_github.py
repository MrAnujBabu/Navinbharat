#!/usr/bin/env python3
"""Mirror the committed project (git HEAD) to a branch of the user's GitHub repo
through the GitHub API connector gateway. Usage: push_github.py [branch] [message]"""
import base64, json, os, subprocess, sys, time, urllib.request, urllib.error

REPO = "MrAnujBabu/Navinbharat"
BRANCH = sys.argv[1] if len(sys.argv) > 1 else "lovable"
MESSAGE = sys.argv[2] if len(sys.argv) > 2 else subprocess.check_output(
    ["git", "log", "-1", "--format=%s"], text=True).strip()
BASE = f"https://connector-gateway.lovable.dev/github/repos/{REPO}"
HEAD = {"Accept": "application/vnd.github+json", "Content-Type": "application/json",
        "Authorization": f"Bearer {os.environ['LOVABLE_API_KEY']}",
        "X-Connection-Api-Key": os.environ["GITHUB_API_KEY"]}

def api(method, path, body=None, ok404=False):
    for attempt in range(6):
        req = urllib.request.Request(BASE + path, method=method, headers=HEAD,
                                     data=json.dumps(body).encode() if body is not None else None)
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.loads(r.read() or b"null")
        except urllib.error.HTTPError as e:
            text = e.read().decode(errors="replace")
            if e.code == 404 and ok404:
                return None
            if e.code in (403, 429, 500, 502, 503) and attempt < 5 and ("rate limit" in text.lower() or e.code != 403):
                time.sleep(int(e.headers.get("Retry-After") or 5 * (attempt + 1)))
                continue
            sys.exit(f"GitHub request failed [{e.code}] {method} {path}: {text[:800]}")
    sys.exit("gave up")

entries = []
for line in subprocess.check_output(["git", "ls-tree", "-r", "-z", "HEAD"]).split(b"\0"):
    if not line:
        continue
    meta, path = line.split(b"\t", 1)
    mode, typ, sha = meta.decode().split()
    if typ != "blob":
        continue
    data = subprocess.check_output(["git", "cat-file", "blob", sha])
    entries.append((path.decode(), mode, data))

ref = api("GET", f"/git/ref/heads/{BRANCH}", ok404=True)
if ref:
    parent = ref["object"]["sha"]
else:
    default = api("GET", "")["default_branch"]
    parent = api("GET", f"/git/ref/heads/{default}")["object"]["sha"]

tree, chunk, size, n = None, [], 0, 0
def flush():
    global tree, chunk, size
    if not chunk:
        return
    body = {"tree": chunk}
    if tree:
        body["base_tree"] = tree
    tree = api("POST", "/git/trees", body)["sha"]
    chunk, size = [], 0
    print(f"  {n}/{len(entries)} files", flush=True)

for path, mode, data in entries:
    item = {"path": path, "mode": mode, "type": "blob"}
    try:
        text = data.decode("utf-8")
        if "\0" in text or len(data) > 400_000:
            raise UnicodeDecodeError("x", b"", 0, 1, "binary")
        item["content"] = text
        size += len(data)
    except UnicodeDecodeError:
        item["sha"] = api("POST", "/git/blobs", {"content": base64.b64encode(data).decode(),
                                                 "encoding": "base64"})["sha"]
    chunk.append(item); n += 1
    if size > 1_500_000 or len(chunk) >= 150:
        flush()
flush()

if api("GET", f"/git/commits/{parent}")["tree"]["sha"] == tree:
    print("GitHub already up to date"); sys.exit(0)
commit = api("POST", "/git/commits", {"message": MESSAGE, "tree": tree, "parents": [parent]})["sha"]
if ref:
    api("PATCH", f"/git/refs/heads/{BRANCH}", {"sha": commit})
else:
    api("POST", "/git/refs", {"ref": f"refs/heads/{BRANCH}", "sha": commit})
print(f"pushed {commit} to {BRANCH}")
