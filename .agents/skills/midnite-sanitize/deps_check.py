#!/usr/bin/env python3
"""midnite-sanitize dependency integrity check for Python requirements files.

Reads `requirements*.txt` / `constraints*.txt` under a directory as DATA (never imports or runs
anything from it) and asks PyPI about each exact pin:

* hash-locked pins: every locked sha256 must be one PyPI publishes for that exact version;
* every exact pin: the version must exist, must not be yanked, and PyPI's listed vulnerabilities
  are reported. A pin without hashes is flagged: the install itself is then not hash-checked.

Network: only public package names and versions are sent, to <index>/<name>/<version>/json
(default https://pypi.org/pypi). Nothing else leaves the machine. Requests are concurrent
(--workers, default 8), each has a timeout, and the whole run has a time budget (--budget). Anything
that could not be asked is reported as "not checked", never as clean.

Run as `python3 -I deps_check.py <dir>` so nothing in the target can shadow a module.
Exit codes: 0 no HIGH findings, 1 at least one HIGH finding, 2 bad input.
"""
import argparse
import concurrent.futures
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

SKIP_DIRS = {".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build", "target", ".tox", "site-packages"}
REQ_NAME = re.compile(r"^(requirements|constraints)[\w.-]*\.txt$|^[\w.-]*-(requirements|constraints)\.txt$")
NAME_OK = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
VERSION_OK = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._+!-]*$")
MAX_FILE = 8_000_000
UNPARSED_LOCKS = {"poetry.lock", "uv.lock", "Pipfile.lock", "pdm.lock"}


def canon(name):
    return re.sub(r"[-_.]+", "-", name).lower()


def looks_hash_locked(path):
    try:
        if os.path.getsize(path) > MAX_FILE:
            return False
        with open(path, "rb") as fh:
            return b"--hash=" in fh.read()
    except OSError:
        return False


def find_files(root):
    reqs, other = [], []
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
        for name in sorted(filenames):
            full = os.path.join(dirpath, name)
            if os.path.islink(full):
                continue
            if REQ_NAME.match(name) or (name.endswith(".txt") and os.path.basename(dirpath) in ("requirements", "constraints")):
                reqs.append(full)
            elif name in UNPARSED_LOCKS:
                other.append(full)
            elif name.endswith(".txt") and looks_hash_locked(full):
                reqs.append(full)  # e.g. brain-lock.txt: any .txt that carries --hash=sha256 pins
    return reqs, other


def logical_lines(text):
    """Join backslash continuations; yield (first line number, text with comments stripped)."""
    buf, start = "", 0
    for n, raw in enumerate(text.splitlines(), 1):
        line = raw.rstrip()
        if not buf:
            start = n
        if line.endswith("\\"):
            buf += line[:-1] + " "
            continue
        buf += line
        buf = re.sub(r"(^|\s)#.*$", "", buf).strip()
        if buf:
            yield start, buf
        buf = ""
    if buf.strip():
        yield start, re.sub(r"(^|\s)#.*$", "", buf).strip()


def parse_requirements(text):
    """-> list of dicts: name, version|None, hashes[], kind (pinned|range|direct), line, spec."""
    out = []
    for n, line in logical_lines(text):
        hashes = re.findall(r"--hash[= ]\s*([A-Za-z0-9_]+):([0-9A-Fa-f]+)", line)
        body = re.sub(r"\s--hash[= ]\s*\S+", "", " " + line).strip()
        if body.startswith("-") and not body.startswith("-e"):
            continue  # -r / -c / --index-url ... are options, not requirements (scan.py flags the risky ones)
        if body.startswith("-e") or re.search(r"(^|\s)(git\+|https?://|file:)|\s@\s", body):
            out.append({"name": body[:60], "version": None, "hashes": [], "kind": "direct", "line": n, "spec": body[:120]})
            continue
        body = body.split(";")[0].strip()
        m = re.match(r"^([A-Za-z0-9][A-Za-z0-9._-]*)\s*(\[[^\]]*\])?\s*(.*)$", body)
        if not m:
            continue
        name, spec = m.group(1), m.group(3).strip()
        pin = re.match(r"^===?\s*([A-Za-z0-9][A-Za-z0-9._+!-]*)$", spec)
        if pin and "*" not in spec:
            out.append({"name": name, "version": pin.group(1), "hashes": hashes, "kind": "pinned", "line": n, "spec": body[:120]})
        else:
            out.append({"name": name, "version": None, "hashes": hashes, "kind": "range", "line": n, "spec": body[:120]})
    return out


def fetch(index, name, version, timeout):
    """-> ('ok', data) | ('missing', None) | ('error', reason). Never raises."""
    url = "%s/%s/%s/json" % (index.rstrip("/"), urllib.parse.quote(name, safe=""), urllib.parse.quote(version, safe=""))
    req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "midnite-sanitize-deps-check"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return "ok", json.loads(resp.read(20_000_000).decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return "missing", None
        return "error", "HTTP %d" % e.code
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        return "error", "%s" % (getattr(e, "reason", None) or e.__class__.__name__)
    except ValueError:
        return "error", "unparseable response"


def judge(entry, status, data):
    """Findings for one (name, version) lookup against one requirement entry."""
    f = []
    label = "%s==%s" % (entry["name"], entry["version"])
    if status == "error":
        f.append(("MED", "not-checked", "%s: not checked (%s)" % (label, data)))
        return f
    if status == "missing":
        f.append(("HIGH", "nonexistent", "%s: PyPI has no such version" % label))
        return f
    files = data.get("urls") or []
    published = {(x.get("digests") or {}).get("sha256", "").lower() for x in files} - {""}
    if entry["hashes"]:
        sha = [h.lower() for alg, h in entry["hashes"] if alg.lower() == "sha256"]
        other = [alg for alg, _ in entry["hashes"] if alg.lower() != "sha256"]
        bad = [h for h in sha if h not in published]
        for h in bad:
            f.append(("HIGH", "hash-mismatch", "%s: locked sha256 %s... is not published by PyPI for this version" % (label, h[:16])))
        if other and not sha:
            f.append(("MED", "not-checked", "%s: only %s hashes locked; not compared" % (label, "/".join(sorted(set(other))))))
        if not published:
            f.append(("MED", "not-checked", "%s: PyPI lists no files, hashes not compared" % label))
    else:
        f.append(("LOW", "no-hashes", "%s: exact pin without hashes, so the install itself is not hash-checked" % label))
    info = data.get("info") or {}
    yanked = bool(info.get("yanked")) or (bool(files) and all(x.get("yanked") for x in files))
    if yanked:
        f.append(("MED", "yanked", "%s: yanked on PyPI (%s)" % (label, (info.get("yanked_reason") or "no reason given")[:100])))
    for v in data.get("vulnerabilities") or []:
        ids = ", ".join([v.get("id", "?")] + list(v.get("aliases") or [])[:2])
        f.append(("MED", "vulnerability", "%s: %s - %s (fixed in: %s)" % (label, ids, (v.get("summary") or v.get("details") or "")[:100].replace("\n", " "), ", ".join(v.get("fixed_in") or []) or "unknown")))
    return f


def run(root, index, workers=8, timeout=10.0, budget=50.0):
    start = time.monotonic()
    files, unparsed = find_files(root)
    entries = []  # (file, entry)
    findings, skipped = [], []
    for path in files:
        rel = os.path.relpath(path, root)
        try:
            if os.path.getsize(path) > MAX_FILE:
                skipped.append("%s: over %d MB, not read" % (rel, MAX_FILE // 1_000_000))
                continue
            with open(path, "rb") as fh:
                text = fh.read().decode("utf-8", errors="replace")
        except OSError as e:
            skipped.append("%s: unreadable (%s)" % (rel, e.__class__.__name__))
            continue
        for e in parse_requirements(text):
            entries.append((rel, e))
    for path in unparsed:
        skipped.append("%s: lockfile format not parsed by deps_check (not checked)" % os.path.relpath(path, root))

    queries = {}
    for _, e in entries:
        if e["kind"] == "pinned" and NAME_OK.match(e["name"]) and VERSION_OK.match(e["version"]):
            queries[(canon(e["name"]), e["version"])] = None
    results = {}
    deadline = start + budget
    if queries:
        pool = concurrent.futures.ThreadPoolExecutor(max_workers=max(1, workers))
        futs = {}
        for key in queries:
            futs[pool.submit(lambda k=key: fetch(index, k[0], k[1], max(1.0, min(timeout, deadline - time.monotonic()))))] = key
        try:
            for fut in concurrent.futures.as_completed(futs, timeout=max(1.0, deadline - time.monotonic())):
                results[futs[fut]] = fut.result()
        except concurrent.futures.TimeoutError:
            pass
        pool.shutdown(wait=False, cancel_futures=True)
        for key in queries:
            results.setdefault(key, ("error", "time budget of %ds exhausted" % budget))

    stats = {"files": len(files), "requirements": len(entries), "pinned": 0, "hash_locked": 0, "queried": len(queries),
             "verified": 0, "not_checked": 0, "unpinned": 0, "direct": 0}
    seen = set()
    for rel, e in entries:
        if e["kind"] == "direct":
            stats["direct"] += 1
            findings.append({"severity": "MED", "kind": "direct-url", "file": rel, "line": e["line"],
                             "detail": "%s: installed from a URL/VCS, no registry or hash check" % e["spec"]})
            continue
        if e["kind"] == "range":
            stats["unpinned"] += 1
            findings.append({"severity": "LOW", "kind": "unpinned", "file": rel, "line": e["line"],
                             "detail": "%s: not an exact pin, version and hashes not checked" % e["spec"]})
            continue
        stats["pinned"] += 1
        stats["hash_locked"] += 1 if e["hashes"] else 0
        if not (NAME_OK.match(e["name"]) and VERSION_OK.match(e["version"])):
            stats["not_checked"] += 1
            findings.append({"severity": "MED", "kind": "not-checked", "file": rel, "line": e["line"],
                             "detail": "%s: odd name or version, not sent to PyPI, not checked" % e["spec"]})
            continue
        status, data = results[(canon(e["name"]), e["version"])]
        fs = judge(e, status, data)
        if any(k == "not-checked" for _, k, _ in fs):
            stats["not_checked"] += 1
        elif status == "ok":
            stats["verified"] += 1
        for sev, kind, detail in fs:
            key = (rel, e["line"], kind, detail)
            if key not in seen:
                seen.add(key)
                findings.append({"severity": sev, "kind": kind, "file": rel, "line": e["line"], "detail": detail})
    order = {"HIGH": 0, "MED": 1, "LOW": 2, "INFO": 3}
    findings.sort(key=lambda x: (order[x["severity"]], x["kind"], x["file"], x["line"]))
    return {"root": os.path.abspath(root), "index": index, "seconds": round(time.monotonic() - start, 1),
            "stats": stats, "skipped": skipped, "findings": findings}


def render(rep):
    s = rep["stats"]
    out = ["## midnite-sanitize deps_check: `%s`" % rep["root"], "",
           "Network: only package names and versions were sent, to `%s`. Nothing else left this machine." % rep["index"],
           "Requirements files %d · requirements %d · exact pins %d (hash-locked %d) · unpinned %d · direct URLs %d" % (
               s["files"], s["requirements"], s["pinned"], s["hash_locked"], s["unpinned"], s["direct"]),
           "Asked PyPI about %d name+version pairs in %ss · verified %d · NOT CHECKED %d" % (
               s["queried"], rep["seconds"], s["verified"], s["not_checked"]), ""]
    if rep["findings"]:
        out += ["| Sev | Kind | Where | Detail |", "|---|---|---|---|"]
        for f in rep["findings"]:
            out.append("| %s | %s | `%s:%d` | %s |" % (f["severity"], f["kind"], f["file"], f["line"], f["detail"].replace("|", "\\|")))
        out.append("")
    else:
        out += ["No findings.", ""]
    for line in rep["skipped"]:
        out.append("- not checked: %s" % line)
    if s["not_checked"]:
        out.append("- %d pins could not be asked about; they are NOT clean, rerun when the network is back." % s["not_checked"])
    return "\n".join(out)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("target", help="directory containing requirements files")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--index-url", default="https://pypi.org/pypi", help="PyPI JSON API base (https, or http on loopback for tests)")
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--timeout", type=float, default=10.0, help="per-request timeout in seconds")
    ap.add_argument("--budget", type=float, default=50.0, help="total seconds before remaining pins are reported as not checked")
    a = ap.parse_args(argv)
    if not os.path.isdir(a.target):
        print("not a directory: %s" % a.target, file=sys.stderr)
        return 2
    u = urllib.parse.urlparse(a.index_url)
    if not (u.scheme == "https" or (u.scheme == "http" and u.hostname in ("127.0.0.1", "localhost", "::1"))):
        print("--index-url must be https (or http on loopback)", file=sys.stderr)
        return 2
    rep = run(a.target, a.index_url, a.workers, a.timeout, a.budget)
    print(json.dumps(rep, indent=2) if a.json else render(rep))
    return 1 if any(f["severity"] == "HIGH" for f in rep["findings"]) else 0


if __name__ == "__main__":
    sys.exit(main())
