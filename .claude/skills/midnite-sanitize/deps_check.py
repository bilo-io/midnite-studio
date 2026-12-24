#!/usr/bin/env python3
"""midnite-sanitize dependency integrity check for Python requirements files.

Reads `requirements*.txt` / `constraints*.txt`, any .txt/.in/.lock file that holds pip-style lines (`name==1.0`,
`-r file`, `--hash`, `name @ url`) and every file a Dockerfile, Makefile, shell script or CI yml passes to
`pip install -r`, under a directory
as DATA (never imports or runs anything from it), parses them the way pip does, and asks PyPI about
each exact pin:

* "verified" = the version exists on PyPI and EVERY locked sha256 is one PyPI publishes for it;
* a locked hash PyPI does not publish is a HIGH mismatch; a missing version is HIGH;
* an exact pin without hashes is counted separately ("exists, unhashed"): the install is not hash-checked;
* yanked versions and PyPI's listed vulnerabilities (one row per vulnerability) are reported.

Everything it did not or could not check is listed, never called clean: ranges, direct URLs and VCS
installs, lines it did not understand, includes it did not follow, files it skipped, manifests and
lockfiles it does not read (pyproject, Pipfile, npm/yarn/pnpm, Cargo...). If any file configures an
index other than PyPI, nothing is sent and every pin is "not checked".

Network: only package names and versions of exact pins are sent, to <index>/<name>/<version>/json
(default https://pypi.org/pypi). These may be PRIVATE names in a private repo: ask the owner first.
Requests are concurrent (--workers), each has a timeout, and --budget is a hard limit on the fetch phase.

Run as `python3 -I deps_check.py <dir>` so nothing in the target can shadow a module.
Exit codes: 0 every file found was checked (the report lists them) and no HIGH finding; 1 at least one HIGH finding;
3 no HIGH finding but something was NOT checked, or there was nothing to check (not a clean result);
2 usage error or internal error.
"""
import argparse
import codecs
import json
import os
import re
import shlex
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

PRUNE_DIRS = {".git", "node_modules", ".venv", "venv", "__pycache__", "site-packages", ".tox", ".build"}
LIST_DIRS = {"build", "dist", "target"}  # not searched as sources, but any requirements file in them is listed
PIP_LINE = re.compile(rb"^[ \t]*(?:[A-Za-z0-9][A-Za-z0-9._-]*(?:\[[^\]\n]*\])?[ \t]*(?:==|===)[ \t]*[A-Za-z0-9][\w.!+*-]*[ \t]*(?:;[^\n]*|\\[ \t]*)?$"
                      rb"|(?:-r|--requirement|-c|--constraint)[ \t=]+[^\s=]\S*[ \t]*$|[^\n]*[ \t]--hash[=:][^\n]*|[A-Za-z0-9][\w.-]*[ \t]+@[ \t]+(?:https?|git\+\w*|file|ssh)://\S+[ \t]*$)",
                      re.M)
SCRIPT_NAME = re.compile(r"(^(Makefile|makefile|GNUmakefile|Dockerfile[\w.-]*)$|\.(sh|bash|zsh|yml|yaml|mk|dockerfile)$)")
PIP_R = re.compile(r"(?:^|[\s\"'`(])(?:-r|--requirement)(?:[ \t=]+)([\"']?)([^\s\"';&|\\)]+)\1")
REQ_NAME = re.compile(r"^(requirements|constraints)[\w.-]*\.(txt|in)$|^[\w.-]*-(requirements|constraints)\.(txt|in)$")
NAME_OK = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
VERSION_OK = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._+!-]*$")
MAX_FILE = 8_000_000
PYPI_HOSTS = {"pypi.org", "files.pythonhosted.org"}
UNREAD = {"pyproject.toml", "Pipfile", "Pipfile.lock", "setup.py", "setup.cfg", "environment.yml", "environment.yaml",
          "poetry.lock", "uv.lock", "pdm.lock", "package.json", "package-lock.json", "npm-shrinkwrap.json", "yarn.lock",
          "pnpm-lock.yaml", "Cargo.toml", "Cargo.lock", "go.mod", "go.sum", "Gemfile", "Gemfile.lock", "composer.json",
          "composer.lock", "bun.lock", "bun.lockb", "Package.swift", "Package.resolved", "Podfile", "Podfile.lock"}
CTRL = re.compile("[\\x00-\\x1f\\x7f-\\x9f\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069]")
COMMENT_RE = re.compile(r"(^|\s)#.*$")  # one space, not \s+: the caller strips, and \s+ is quadratic on a long run
OPT_ARG = {"-r", "--requirement", "-c", "--constraint", "-e", "--editable", "-i", "--index-url", "--extra-index-url", "-f",
           "--find-links", "--trusted-host", "--hash", "--global-option", "--install-option", "--config-settings", "-C",
           "--no-binary", "--only-binary", "--use-feature", "--platform", "--python-version", "--implementation", "--abi",
           "--progress-bar", "--root-user-action", "--upgrade-strategy", "--target", "--prefix", "--src", "--cache-dir"}
OPT_FLAG = {"--no-index", "--pre", "--prefer-binary", "--require-hashes", "--no-deps", "--no-build-isolation", "--use-pep517",
            "--no-use-pep517", "--no-cache-dir", "-U", "--upgrade", "--user", "--only-binary=:all:", "--no-compile",
            "--break-system-packages", "--force-reinstall", "--ignore-installed", "-I", "--no-warn-script-location", "--no-clean"}
VERSPEC = re.compile(r"^\(?\s*((===|==|~=|!=|<=|>=|<|>)\s*[A-Za-z0-9.*+!_-]+\s*(,\s*)?)+\)?$")


def clean(value):
    return CTRL.sub(lambda m: "\\x%02x" % ord(m.group()) if ord(m.group()) < 256 else "\\u%04x" % ord(m.group()), str(value))


def canon(name):
    return re.sub(r"[-_.]+", "-", name).lower()


def host_of(url):
    m = re.match(r"^([A-Za-z][A-Za-z0-9+.-]*)://([^/?#]*)", url.strip())
    if not m:
        return None, None
    auth = m.group(2)
    return m.group(1).lower(), ("" if "@" in auth else auth.split(":")[0].lower()) or None


def decode_req(data):
    """Decode like pip: BOMs first, then a coding comment on line 1-2, then UTF-8. -> text or None."""
    for bom, enc in ((codecs.BOM_UTF8, "utf-8-sig"), (codecs.BOM_UTF32_LE, "utf-32"), (codecs.BOM_UTF32_BE, "utf-32"),
                     (codecs.BOM_UTF16_LE, "utf-16"), (codecs.BOM_UTF16_BE, "utf-16")):
        if data.startswith(bom):
            try:
                return data.decode(enc)
            except UnicodeDecodeError:
                return None
    for line in data.split(b"\n")[:2]:
        m = re.match(rb"^[ \t\f]*#.*?coding[:=][ \t]*([-\w.]+)", line)
        if m:
            try:
                return data.decode(m.group(1).decode("ascii"))
            except (LookupError, UnicodeDecodeError):
                return None
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return None


def join_lines(text):
    """pip's join_lines: a trailing backslash joins the next line, except on a comment-only line."""
    new, primary = [], None
    for n, line in enumerate(text.splitlines(), 1):
        if not line.endswith("\\") or re.match(r"^\s*#", line):
            if re.match(r"^\s*#", line):
                line = " " + line
            if new:
                new.append(line)
                yield primary, "".join(new)
                new = []
            else:
                yield n, line
        else:
            if not new:
                primary = n
            new.append(line.strip("\\"))
    if new:
        yield primary, "".join(new)


LOCAL_REQ = re.compile(r"^(\.{1,2}[/\\]|/|~|[A-Za-z]:[/\\]|file:)|\.(whl|zip|tar\.gz|tgz|tar|egg)$|[/\\]", re.I)
DIRECT_REQ = re.compile(r"(^|\s)((git|hg|svn|bzr)\+|https?://|ftp://|file:)|^[A-Za-z0-9][\w.-]*\s*(\[[^\]]*\])?\s*@", re.I)


def parse_requirements(text):
    """-> (entries, options). entry: name, version|None, hashes[], kind (pinned|range|direct|unknown), line, spec.
    option: (flag, value, line) for -r/-c/-i/--extra-index-url/-f/--trusted-host/--no-index."""
    entries, options = [], []
    for n, line in join_lines(text):
        line = COMMENT_RE.sub("", line).strip()
        if not line:
            continue

        def unknown(why):
            entries.append({"name": line[:60], "version": None, "hashes": [], "kind": "unknown", "line": n, "spec": line[:120], "why": why})

        if re.search(r"\$\{[A-Za-z0-9_]+\}", line):
            unknown("contains ${VAR}: pip expands it from the environment, so what it installs is unknown")
            continue
        try:
            toks = shlex.split(line)
        except ValueError:
            unknown("quoting not understood")
            continue
        req, rest, i = [], [], 0
        while i < len(toks) and not toks[i].startswith("-"):
            req.append(toks[i])
            i += 1
        rest = toks[i:]
        hashes, editable, ok = [], None, True
        j = 0
        while j < len(rest):
            t = rest[j]
            flag, val = t, None
            if t.startswith("--") and "=" in t:
                flag, val = t.split("=", 1)
            elif not t.startswith("--") and len(t) > 2 and t[:2] in ("-r", "-c", "-e", "-i", "-f", "-C"):
                flag, val = t[:2], t[2:]
            if flag in OPT_FLAG or t in OPT_FLAG:
                j += 1
                if flag == "--no-index" or t == "--no-index":
                    options.append(("no-index", "", n))
                continue
            if flag in OPT_ARG:
                if val is None:
                    if j + 1 >= len(rest):
                        ok = False
                        break
                    val = rest[j + 1]
                    j += 1
                j += 1
                if flag == "--hash":
                    m = re.match(r"^([A-Za-z0-9_]+):([0-9A-Fa-f]+)$", val.strip())
                    if not m:
                        ok = False
                        break
                    hashes.append((m.group(1), m.group(2)))
                elif flag in ("-r", "--requirement"):
                    options.append(("requirement", val, n))
                elif flag in ("-c", "--constraint"):
                    options.append(("constraint", val, n))
                elif flag in ("-e", "--editable"):
                    editable = val
                elif flag in ("-i", "--index-url"):
                    options.append(("index-url", val, n))
                elif flag == "--extra-index-url":
                    options.append(("extra-index-url", val, n))
                elif flag in ("-f", "--find-links"):
                    options.append(("find-links", val, n))
                elif flag == "--trusted-host":
                    options.append(("trusted-host", val, n))
                continue
            ok = False
            break
        if not ok:
            unknown("option or hash not understood")
            continue
        body = " ".join(req)
        if editable is not None:
            entries.append({"name": ("-e " + editable)[:60], "version": None, "hashes": hashes, "kind": "direct", "line": n,
                            "spec": ("--editable " + editable)[:120]})
            continue
        if not body:
            if not options or options[-1][2] != n:
                if hashes:
                    unknown("hashes with no requirement")
            continue
        if DIRECT_REQ.search(body) or LOCAL_REQ.search(body.split(";")[0].strip()) and "==" not in body.split(";")[0]:
            entries.append({"name": body[:60], "version": None, "hashes": hashes, "kind": "direct", "line": n, "spec": body[:120]})
            continue
        main = body.split(";")[0].strip()
        m = re.match(r"^([A-Za-z0-9][A-Za-z0-9._-]*)\s*(\[[^\]]*\])?\s*(.*)$", main)
        if not m:
            unknown("not a requirement pip syntax recognised here")
            continue
        name, spec = m.group(1), m.group(3).strip()
        if spec and not VERSPEC.match(spec):
            unknown("version specifier not understood")
            continue
        pin = re.match(r"^\(?\s*===?\s*([A-Za-z0-9][A-Za-z0-9._+!-]*)\s*\)?$", spec)
        if pin and "*" not in spec:
            entries.append({"name": name, "version": pin.group(1), "hashes": hashes, "kind": "pinned", "line": n, "spec": main[:120]})
        else:
            entries.append({"name": name, "version": None, "hashes": hashes, "kind": "range", "line": n, "spec": main[:120]})
    return entries, options


def pip_install_refs(text):
    """Files passed to `pip install -r <file>` on lines of a Dockerfile, Makefile, shell script or CI yml."""
    refs = []
    for line in text.split("\n"):
        if "pip" in line and "install" in line:
            refs += [m.group(2) for m in PIP_R.finditer(line)]
    return refs


def find_files(root):
    """-> (candidates, unread manifests, notes, pruned folders). Nothing is skipped without being listed."""
    reqs, unread, notes, pruned, refs = [], [], [], [], []
    def unreadable(e):
        notes.append("%s: folder unreadable (%s), not searched" % (os.path.relpath(e.filename or root, root), e.__class__.__name__))

    for dirpath, dirnames, filenames in os.walk(root, followlinks=False, onerror=unreadable):
        reldir = os.path.relpath(dirpath, root)
        in_list = any(p in LIST_DIRS for p in reldir.split(os.sep))
        keep = []
        for d in sorted(dirnames):
            full = os.path.join(dirpath, d)
            if os.path.islink(full):
                notes.append("%s: symlinked folder, not followed" % os.path.relpath(full, root))
            elif d in PRUNE_DIRS:
                pruned.append(os.path.relpath(full, root) + "/")
            else:
                keep.append(d)
        dirnames[:] = keep
        for name in sorted(filenames):
            full = os.path.join(dirpath, name)
            rel = os.path.relpath(full, root)
            candidate = bool(REQ_NAME.match(name)) or (name.endswith((".txt", ".in")) and os.path.basename(dirpath) in ("requirements", "constraints"))
            data = None
            sniff = (name.endswith((".txt", ".in", ".lock")) and name not in UNREAD) or bool(SCRIPT_NAME.search(name))
            if sniff and not os.path.islink(full) and os.path.isfile(full):
                try:
                    if os.path.getsize(full) <= MAX_FILE:
                        with open(full, "rb") as fh:
                            data = fh.read()
                        if data[:2] in (codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE):
                            data = (decode_req(data) or "").encode("utf-8")
                    elif not candidate:
                        notes.append("%s: over %d MB, not searched for requirements" % (rel, MAX_FILE // 1_000_000))
                except OSError as e:
                    if not candidate:
                        notes.append("%s: unreadable (%s)" % (rel, e.__class__.__name__))
            if not candidate and data is not None and name.endswith((".txt", ".in", ".lock")):
                candidate = PIP_LINE.search(data) is not None
            if data is not None and SCRIPT_NAME.search(name) and not in_list:
                for ref in pip_install_refs(data.decode("utf-8", "replace")):
                    refs.append((dirpath, rel, ref))
            if candidate:
                if os.path.islink(full):
                    notes.append("%s: symlink, not followed" % rel)
                elif not os.path.isfile(full):  # opening a FIFO would block forever
                    notes.append("%s: not a regular file, not read" % rel)
                elif in_list:
                    notes.append("%s: in a build/dist/target folder, not read" % rel)
                else:
                    reqs.append(full)
            elif name in UNREAD and not in_list:
                unread.append(rel)
    known = {os.path.realpath(p) for p in reqs}
    root_real = os.path.realpath(root)
    for dirpath, rel, ref in refs:
        if "$" in ref or "{{" in ref or "`" in ref:
            notes.append("%s: passes `-r %s` to pip through a variable: that file was not resolved or read" % (rel, clean(ref)[:100]))
            continue
        found = [c for c in (os.path.join(dirpath, ref), os.path.join(root, ref)) if os.path.isfile(c) and not os.path.islink(c)]
        if not found:
            notes.append("%s: passes `-r %s` to pip but no such file is in the target: not read" % (rel, clean(ref)[:100]))
        elif os.path.commonpath([os.path.realpath(found[0]), root_real]) != root_real:
            notes.append("%s: `-r %s` is outside the target: not read" % (rel, clean(ref)[:100]))
        elif os.path.realpath(found[0]) not in known:
            known.add(os.path.realpath(found[0]))
            reqs.append(found[0])
    return reqs, unread, notes, pruned


def fetch(index, name, version, timeout, deadline):
    """-> ('ok', data) | ('missing', None) | ('error', reason). Never raises; honours a hard deadline."""
    try:
        url = "%s/%s/%s/json" % (index.rstrip("/"), urllib.parse.quote(name, safe=""), urllib.parse.quote(version, safe=""))
        req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "midnite-sanitize-deps-check"})
        with urllib.request.urlopen(req, timeout=max(0.5, min(timeout, deadline - time.monotonic()))) as resp:
            chunks, total = [], 0
            read = getattr(resp, "read1", resp.read)
            while True:
                if time.monotonic() > deadline:
                    return "error", "time budget exhausted"
                b = read(65536)
                if not b:
                    break
                total += len(b)
                if total > 20_000_000:
                    return "error", "response over 20 MB"
                chunks.append(b)
        data = json.loads(b"".join(chunks).decode("utf-8"))
        return ("ok", data) if shape_ok(data) else ("error", "unexpected response shape")
    except urllib.error.HTTPError as e:
        return ("missing", None) if e.code == 404 else ("error", "HTTP %d" % e.code)
    except urllib.error.URLError as e:
        return "error", clean(getattr(e, "reason", None) or e.__class__.__name__)
    except Exception as e:  # http.client.HTTPException, ValueError, ssl errors, anything: never raise
        return "error", e.__class__.__name__


def shape_ok(d):
    if not isinstance(d, dict) or not isinstance(d.get("urls"), list) or not isinstance(d.get("info"), dict) \
            or not isinstance(d.get("vulnerabilities"), list):
        return False
    for u in d["urls"]:
        if not isinstance(u, dict) or not isinstance(u.get("digests", {}), dict):
            return False
    return all(isinstance(v, dict) for v in d["vulnerabilities"])


def merge_vulns(vulns):
    """One row per vulnerability: entries that share any id or alias are the same vulnerability."""
    groups = []
    for v in vulns:
        ids = [str(v.get("id", "?"))] + [str(a) for a in (v.get("aliases") or []) if isinstance(a, str)]
        for g in groups:
            if set(ids) & set(g["ids"]):
                g["ids"] += [i for i in ids if i not in g["ids"]]
                g["fixed"] += [f for f in (v.get("fixed_in") or []) if f not in g["fixed"]]
                break
        else:
            groups.append({"ids": ids, "summary": (v.get("summary") or v.get("details") or ""), "fixed": list(v.get("fixed_in") or [])})
    return groups


def judge(entry, status, data):
    """-> (findings, state). state: verified | mismatch | unhashed | missing | not-checked."""
    f = []
    label = "%s==%s" % (entry["name"], entry["version"])
    if status == "error":
        return [("MED", "not-checked", "%s: not checked (%s)" % (label, data))], "not-checked"
    if status == "missing":
        return [("HIGH", "nonexistent", "%s: PyPI has no such version" % label)], "missing"
    files = [u for u in data["urls"]]
    published = {str((u.get("digests") or {}).get("sha256", "")).lower() for u in files} - {""}
    state = "unhashed"
    if entry["hashes"]:
        sha = [h.lower() for alg, h in entry["hashes"] if alg.lower() == "sha256"]
        other = sorted({alg for alg, _ in entry["hashes"] if alg.lower() != "sha256"})
        if not sha:
            f.append(("MED", "not-checked", "%s: only %s hashes locked; not compared" % (label, "/".join(other))))
            state = "not-checked"
        elif not published:
            f.append(("MED", "not-checked", "%s: PyPI lists no files, hashes not compared" % label))
            state = "not-checked"
        else:
            bad = [h for h in sha if h not in published]
            for h in bad:
                f.append(("HIGH", "hash-mismatch", "%s: locked sha256 %s... is not published by PyPI for this version" % (label, h[:16])))
            if bad:
                state = "mismatch"
            elif other:
                f.append(("MED", "not-checked", "%s: %s hashes also locked; only sha256 compared" % (label, "/".join(other))))
                state = "verified"
            else:
                state = "verified"
    else:
        f.append(("LOW", "no-hashes", "%s: exists on PyPI but is pinned without hashes, so the install itself is not hash-checked" % label))
    info = data["info"]
    yanked = bool(info.get("yanked")) or (bool(files) and all(u.get("yanked") for u in files))
    if yanked:
        f.append(("MED", "yanked", "%s: yanked on PyPI (%s)" % (label, str(info.get("yanked_reason") or "no reason given")[:100])))
    for g in merge_vulns(data["vulnerabilities"]):
        f.append(("MED", "vulnerability", "%s: %s - %s (fixed in: %s)" % (
            label, ", ".join(g["ids"][:4]), str(g["summary"])[:100].replace("\n", " "), ", ".join(map(str, g["fixed"])) or "unknown")))
    return f, state


def run(root, index, workers=8, timeout=10.0, budget=50.0):
    start = time.monotonic()
    files, unread, notes, pruned = find_files(root)
    skipped = list(notes)
    entries, options_by_file = [], {}  # entries: (rel, entry)
    queue, visited = list(files), set()
    includes_checked = 0
    checked_files = []
    while queue:
        path = queue.pop(0)
        real = os.path.realpath(path)
        if real in visited:
            continue
        visited.add(real)
        rel = os.path.relpath(path, root)
        try:
            if os.path.getsize(path) > MAX_FILE:
                skipped.append("%s: over %d MB, not read" % (rel, MAX_FILE // 1_000_000))
                continue
            with open(path, "rb") as fh:
                data = fh.read()
        except OSError as e:
            skipped.append("%s: unreadable (%s)" % (rel, e.__class__.__name__))
            continue
        text = decode_req(data)
        if text is None:
            skipped.append("%s: could not be decoded (BOM/coding comment/UTF-8), not read" % rel)
            continue
        checked_files.append(rel)
        ents, opts = parse_requirements(text)
        options_by_file[rel] = opts
        for e in ents:
            entries.append((rel, e))
        for kind, val, ln in opts:
            if kind not in ("requirement", "constraint"):
                continue
            if re.match(r"^[A-Za-z][A-Za-z0-9+.-]*://", val):
                skipped.append("%s:%d: -%s %s is a URL, not followed" % (rel, ln, "r" if kind == "requirement" else "c", clean(val)[:100]))
                continue
            target = os.path.normpath(os.path.join(os.path.dirname(path), val))
            inside = os.path.commonpath([os.path.realpath(target), os.path.realpath(root)]) == os.path.realpath(root) if os.path.exists(target) else False
            if not os.path.exists(target):
                skipped.append("%s:%d: included file %s does not exist" % (rel, ln, clean(val)[:100]))
            elif os.path.islink(target) or not os.path.isfile(target):
                skipped.append("%s:%d: included %s is a symlink or not a file, not followed" % (rel, ln, clean(val)[:100]))
            elif not inside:
                skipped.append("%s:%d: included %s is outside the target, not followed" % (rel, ln, clean(val)[:100]))
            else:
                includes_checked += 1
                queue.append(target)

    foreign = []
    for rel, opts in options_by_file.items():
        for kind, val, ln in opts:
            if kind in ("index-url", "extra-index-url"):
                scheme, host = host_of(val)
                if not (scheme == "https" and host in PYPI_HOSTS):
                    foreign.append("%s:%d: %s %s" % (rel, ln, kind, clean(val)[:100]))
            elif kind == "find-links":
                foreign.append("%s:%d: find-links %s" % (rel, ln, clean(val)[:100]))
            elif kind == "no-index":
                foreign.append("%s:%d: --no-index" % (rel, ln))
            elif kind == "trusted-host" and val.lower() not in PYPI_HOSTS:
                foreign.append("%s:%d: trusted-host %s" % (rel, ln, clean(val)[:100]))

    queries = {}
    if not foreign:
        for _, e in entries:
            if e["kind"] == "pinned" and NAME_OK.match(e["name"]) and VERSION_OK.match(e["version"]):
                queries[(canon(e["name"]), e["version"])] = None
    results = {}
    deadline = start + budget
    if queries:
        todo, lock = list(queries), threading.Lock()

        def worker():
            while time.monotonic() < deadline:
                with lock:
                    if not todo:
                        return
                    key = todo.pop()
                res = fetch(index, key[0], key[1], timeout, deadline)
                with lock:
                    results[key] = res
        threads = [threading.Thread(target=worker, daemon=True) for _ in range(max(1, min(workers, len(queries))))]
        for t in threads:
            t.start()
        for t in threads:
            t.join(max(0.0, deadline - time.monotonic()))
        with lock:
            for key in queries:
                results.setdefault(key, ("error", "time budget of %gs exhausted" % budget))

    stats = {"files": len(visited), "requirements": len(entries), "pinned": 0, "hash_locked": 0, "queried": len(queries),
             "verified": 0, "mismatched": 0, "nonexistent": 0, "exists_unhashed": 0, "not_checked": 0, "unpinned": 0,
             "direct": 0, "not_understood": 0, "includes_followed": includes_checked}
    findings, seen = [], set()

    def add(sev, kind, rel, line, detail):
        key = (rel, line, kind, detail)
        if key not in seen:
            seen.add(key)
            findings.append({"severity": sev, "kind": kind, "file": clean(rel), "line": line, "detail": clean(detail)})

    for rel, e in entries:
        k = e["kind"]
        if k == "unknown":
            stats["not_understood"] += 1
            add("MED", "not-checked", rel, e["line"], "%s: not understood (%s): NOT checked" % (e["spec"], e.get("why", "")))
        elif k == "direct":
            stats["direct"] += 1
            add("MED", "direct-url", rel, e["line"], "%s: installed from a URL, path or VCS, no registry or hash check" % e["spec"])
        elif k == "range":
            stats["unpinned"] += 1
            add("LOW", "unpinned", rel, e["line"], "%s: not an exact pin, version and hashes not checked" % e["spec"])
        else:
            stats["pinned"] += 1
            stats["hash_locked"] += 1 if e["hashes"] else 0
            if foreign:
                stats["not_checked"] += 1
                add("MED", "not-checked", rel, e["line"], "%s==%s: not checked, a non-PyPI index is configured (%s); nothing was sent" % (e["name"], e["version"], foreign[0]))
                continue
            if not (NAME_OK.match(e["name"]) and VERSION_OK.match(e["version"])):
                stats["not_checked"] += 1
                add("MED", "not-checked", rel, e["line"], "%s: odd name or version, not sent to PyPI, not checked" % e["spec"])
                continue
            fs, state = judge(e, *results[(canon(e["name"]), e["version"])])
            stats[{"verified": "verified", "mismatch": "mismatched", "unhashed": "exists_unhashed", "missing": "nonexistent",
                   "not-checked": "not_checked"}[state]] += 1
            for sev, kind, detail in fs:
                add(sev, kind, rel, e["line"], detail)
    order = {"HIGH": 0, "MED": 1, "LOW": 2, "INFO": 3}
    findings.sort(key=lambda x: (order[x["severity"]], x["kind"], x["file"], x["line"]))
    high = any(f["severity"] == "HIGH" for f in findings)
    unchecked = (stats["not_checked"] + stats["unpinned"] + stats["direct"] + stats["not_understood"]
                 + len(skipped) + len(unread) + len(foreign)
                 + sum(1 for p in pruned if os.path.basename(p.rstrip("/")) not in (".git", "__pycache__")))
    nothing = stats["requirements"] == 0
    exit_code = 1 if high else (3 if (nothing or unchecked) else 0)
    return {"root": clean(os.path.abspath(root)), "index": index, "seconds": round(time.monotonic() - start, 1), "stats": stats,
            "skipped": [clean(s) for s in skipped], "not_read": [clean(u) for u in unread], "foreign_index": foreign,
            "folders_not_searched": [clean(p) for p in pruned], "nothing_to_check": nothing, "files_checked": [clean(f) for f in checked_files], "exit": exit_code, "findings": findings}


def render(rep):
    s = rep["stats"]
    out = ["## midnite-sanitize deps_check: `%s`" % rep["root"], ""]
    high = sum(1 for f in rep["findings"] if f["severity"] == "HIGH")
    if rep["exit"] == 1:
        out.append("**Result: %d HIGH finding(s).**" % high)
    elif rep["nothing_to_check"]:
        out.append("**Result: nothing to check: this is not a clean result.** No Python requirements were found; the manifests and lockfiles below were not read.")
    elif rep["exit"] == 3:
        out.append("**Result: no HIGH finding, but part of the dependency surface was NOT checked (listed below). This is not a clean result.**")
    else:
        out.append("**Result: every file found was checked (listed below) and nothing is HIGH.**")
    out += ["",
            ("Network: only package names and versions of exact pins were sent, to `%s` (private names in a private repo would be sent too)." % clean(rep["index"])
             if s["queried"] else "Network: nothing was sent."),
            "Checked files (%d): %s" % (len(rep["files_checked"]), ", ".join("`%s`" % f for f in rep["files_checked"][:40]) or "none"),
            "Requirement files read %d (includes followed %d) · entries %d · exact pins %d (hash-locked %d)" % (
                s["files"], s["includes_followed"], s["requirements"], s["pinned"], s["hash_locked"]),
            "Pins: **verified (all locked hashes matched PyPI) %d** · hash MISMATCH %d · version missing %d · exists, unhashed %d · NOT CHECKED %d  (asked PyPI about %d pairs in %ss)" % (
                s["verified"], s["mismatched"], s["nonexistent"], s["exists_unhashed"], s["not_checked"], s["queried"], rep["seconds"]),
            "Not checked as well: ranges %d · direct URL/path/VCS %d · lines not understood %d" % (s["unpinned"], s["direct"], s["not_understood"]), ""]
    if rep["findings"]:
        out += ["| Sev | Kind | Where | Detail |", "|---|---|---|---|"]
        for f in rep["findings"]:
            out.append("| %s | %s | `%s:%d` | %s |" % (f["severity"], f["kind"], f["file"], f["line"], f["detail"].replace("|", "\\|")))
        out.append("")
    for line in rep["foreign_index"]:
        out.append("- non-PyPI index configured, nothing sent: %s" % line)
    for line in rep["skipped"]:
        out.append("- not checked: %s" % line)
    if rep["folders_not_searched"]:
        out.append("- folders not searched (VCS, caches, virtualenvs, node_modules): %s" % ", ".join("`%s`" % p for p in rep["folders_not_searched"][:20]))
    if rep["not_read"]:
        out.append("- manifests and lockfiles NOT read by deps_check (%d): %s%s" % (
            len(rep["not_read"]), ", ".join("`%s`" % p for p in rep["not_read"][:40]), " ..." if len(rep["not_read"]) > 40 else ""))
    if s["not_checked"]:
        out.append("- %d pins could not be asked about; they are NOT clean, rerun when the network is back." % s["not_checked"])
    return "\n".join(out)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0], formatter_class=argparse.RawDescriptionHelpFormatter,
                                 epilog="Exit codes: 0 every file found was checked and no HIGH; 1 at least one HIGH finding; "
                                        "3 no HIGH but something NOT checked or nothing to check (not a clean result); "
                                        "2 usage or internal error.")
    ap.add_argument("target", help="directory containing requirements files")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--index-url", default="https://pypi.org/pypi", help="PyPI JSON API base (https, or http on loopback for tests)")
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--timeout", type=float, default=10.0, help="per-request timeout in seconds")
    ap.add_argument("--budget", type=float, default=50.0, help="HARD limit in seconds for the whole fetch phase; pins not asked by then are not checked")
    a = ap.parse_args(argv)
    if not os.path.isdir(a.target):
        print("not a directory: %s" % clean(a.target), file=sys.stderr)
        return 2
    u = urllib.parse.urlparse(a.index_url)
    if not (u.scheme == "https" or (u.scheme == "http" and u.hostname in ("127.0.0.1", "localhost", "::1"))):
        print("--index-url must be https (or http on loopback)", file=sys.stderr)
        return 2
    try:
        sys.stdout.reconfigure(errors="backslashreplace")  # a file name that is not UTF-8 must not crash the report
        rep = run(a.target, a.index_url, a.workers, a.timeout, a.budget)
        print(json.dumps(rep, indent=2) if a.json else render(rep))
        sys.stdout.flush()
    except Exception as e:
        print("deps_check failed: %s: %s" % (e.__class__.__name__, clean(e)), file=sys.stderr)
        return 2
    return rep["exit"]


if __name__ == "__main__":
    code = main()
    sys.stdout.flush()
    os._exit(code) if threading.active_count() > 1 else sys.exit(code)
