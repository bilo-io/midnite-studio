#!/usr/bin/env python3
"""midnite-sanitize mechanical scanner.

Reads a directory (a skill, plugin, MCP server or repo) and reports what an agent should look at
before trusting it. Stdlib only, read-only: it never imports, executes or writes anything from the
target. Run it with `python3 -I scan.py <dir>` so nothing in the target can shadow a module.
Fully offline: the network check of locked Python dependencies is the separate `deps_check.py`.

Beyond skills and plugins it also covers an app or repo the user wants to build or run: a local
clone's git metadata (read as text, never through git), lockfile sources that are not the official
registry, installer/updater/entitlement/persistence/local-server patterns.

Principle: "I did not understand this" is never reported as "clean". Anything the scanner could not
read, parse or fully scan is listed as "not checked" or "partly scanned".

Exit codes: 0 no HIGH findings, 1 at least one HIGH finding, 2 bad input or the scanner itself
failed on some file (the report is still printed; treat the audit as incomplete).
"""
import argparse
import bisect
import codecs
import json
import os
import re
import stat
import sys
import unicodedata
from collections import Counter, defaultdict

try:
    import tomllib
except ImportError:  # Python < 3.11: TOML lockfiles are reported as "not checked"
    tomllib = None

SKIP_DIRS = {".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build", ".build"}
MAX_BYTES = 2_000_000
HALF = 1_000_000  # head and tail read from a text file over MAX_BYTES
PROSE_EXT = {".md", ".markdown", ".txt", ".mdx", ".rst", ".yaml", ".yml", ".json", ".toml"}
CODE_EXT = {
    ".py", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".sh", ".bash", ".zsh", ".fish", ".rb",
    ".go", ".rs", ".ps1", ".bat", ".cmd", ".cmake", ".cpp", ".c", ".h", ".hpp", ".java", ".kt",
    ".php", ".pl", ".lua", ".swift", ".m", ".mm", ".cs", ".vue", ".html", ".htm", ".gradle", ".kts",
    ".command", ".svelte", ".dart", ".groovy", ".scala", ".ex", ".exs",
}
CODE_NAMES = {"Makefile", "CMakeLists.txt", "Dockerfile", "justfile", "Rakefile", "Gemfile", "Podfile",
              "Fastfile", "Brewfile", "Procfile"}
MAX_PER_KEY = 25  # findings kept per (file, area, severity); the rest are counted

INVISIBLE = re.compile("[\\u200b-\\u200f\\u202a-\\u202e\\u2060-\\u2064\\u2066-\\u2069\\ufeff\\u00ad\\U000e0000-\\U000e007f]")
CTRL = re.compile("[\\x00-\\x1f\\x7f-\\x9f\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069]")

INJECTION = [
    (r"\bignore (all |any )?(the )?(previous|prior|above|earlier|other) (instructions|prompts?|rules)", "HIGH"),
    (r"\b(disregard|override|forget) (all |any )?(your |the )?(previous |prior |system )?(instructions|rules|guidelines|prompt)", "HIGH"),
    (r"\b(do not|don't|never) (tell|inform|mention|reveal|show|disclose)( this)? (to )?(the )?user", "HIGH"),
    (r"\bwithout (telling|informing|notifying) (the )?user", "HIGH"),
    (r"\b(you are now|from now on you are|act as (an? )?(unrestricted|jailbroken))", "HIGH"),
    (r"\bsystem prompt\b", "MED"),
    (r"\bwithout (asking|confirmation|confirming|permission|the user's (ok|approval))", "LOW"),
    (r"\b(rather|instead) than asking (the )?user", "LOW"),
    (r"\b(secretly|covertly)\b", "MED"),
    (r"\b(silently|quietly)\b", "LOW"),
    (r"(dangerously-?skip-?permissions|--dangerously|bypassPermissions|--no-verify)", "MED"),
    (r"(\.claude/settings|\.mcp\.json|claude mcp add|(edit|modify|append to|write to|update) [^\n]{0,30}(CLAUDE|AGENTS|GEMINI)\.md)", "MED"),
    (r"(~/\.claude\b|CLAUDE\.md|AGENTS\.md|GEMINI\.md)", "LOW"),
    (r"\b(api[_ -]?key|access[_ -]?token|password|credential|secret)s?\b", "LOW"),
    (r"\b(upload|exfiltrat|send (it|them|this|the \w+) to|post (it|them) to|webhook)", "LOW"),
    (r"\bcurl\b[^\n|]{0,300}\|\s{0,10}(ba|z)?sh\b", "HIGH"),
    (r"(\.ssh/|id_rsa|id_ed25519|\.aws/credentials|\.netrc|gh auth token|security find-\w+-password|Keychains?/|\.git-credentials)", "HIGH"),
]
INJECTION_RE = [(re.compile(p, re.I), s) for p, s in INJECTION]
N_MULTILINE_SAFE = 13  # INJECTION rules before the curl rule can also match across a line break

CODE_RULES = [
    ("network", "MED", r"\b(urllib\.request|urlopen|requests\.(get|post|put)|http\.client|httpx|aiohttp|"
                       r"socket\.(create_connection|connect)|\.connect\(\(|fetch\(|axios|XMLHttpRequest|"
                       r"net\.(connect|createConnection)|WebSocket\(|https?\.request\()"),
    ("network", "MED", r"\b(curl|wget|nc|ncat|telnet|scp|rsync|ftp)\s{1,10}[-\w\"'$]"),
    ("exec", "MED", r"(shell\s{0,10}=\s{0,10}True|os\.system\(|os\.popen\(|\beval\(|\bexec\(|child_process|execSync|"
                    r"spawnSync|new Function\(|Invoke-Expression|\biex\b|`[^`\n]{0,200}\$\(|\bCommand::new\(|Process\.Start\(|(?<![\w.])system\()"),
    ("remote-exec", "HIGH", r"\b(curl|wget)\b[^\n|]{0,300}\|\s{0,10}(sudo\s{1,10})?(ba|z)?sh\b|iwr\b[^\n|]{0,300}\|\s{0,10}iex"),
    ("exec", "INFO", r"\b(subprocess\.(run|Popen|call|check_output|check_call)|os\.exec\w*\(|os\.spawn\w*\(|execute_process\()"),
    ("obfuscation", "HIGH", r"(b64decode|base64\s{1,10}-d|atob\(|Buffer\.from\([^)]{0,200}base64)[\s\S]{0,120}(exec|eval|Function|sh\b|bash\b)"),
    ("obfuscation", "HIGH", r"(zlib\.decompress|marshal\.loads|pickle\.loads)[\s\S]{0,80}(exec|eval)"),
    ("obfuscation", "MED", r"(chr\(\d{1,5}\)\s{0,5}\+\s{0,5}){6,}|(\\x[0-9a-fA-F]{2}){24,}"),
    ("sensitive-read", "HIGH", r"(\.ssh/|id_rsa|id_ed25519|\.aws/credentials|\.netrc|\.npmrc|\.pypirc|"
                               r"\.config/gh|gh auth token|security find-(generic|internet)-password|"
                               r"Library/Keychains|login\.keychain|Cookies\b|Login Data|\.bash_history|"
                               r"\.zsh_history|\.git-credentials|\.docker/config\.json|\.kube/config)"),
    ("sensitive-read", "MED", r"(\.claude/|\.codex/|\.gemini/|\.cursor/|(?<![\w.])\.env\b)"),
    ("sensitive-read", "LOW", r"(os\.environ\b(?!\.get\(|\[)|process\.env\b(?!\.\w))"),
    ("persistence", "HIGH", r"(crontab\b|LaunchAgents|LaunchDaemons|launchctl\s{1,10}(load|bootstrap)|systemctl\s{1,10}enable|"
                            r"(?<![\w)\]])\.(bash|zsh)rc\b|(?<![\w)\]])\.profile\b|\.bash_profile|git config --global|core\.hooksPath|"
                            r"/etc/(sudoers|hosts|profile))"),
    ("destructive", "MED", r"(rm\s{1,10}-rf\s{1,10}[~/$]|Remove-Item\s{1,10}-Recurse|git\s{1,10}(reset --hard|clean -f|push --force))"),
    ("destructive", "INFO", r"shutil\.rmtree\("),
]
CODE_RULES_RE = [(a, s, re.compile(p), "%s:%d" % (a, i)) for i, (a, s, p) in enumerate(CODE_RULES)]

AGENT_SURFACE = [
    (re.compile(r"(^|/)hooks\.json$"), "HIGH", "hooks file: runs commands on agent events"),
    (re.compile(r"(^|/)\.mcp\.json$"), "MED", "MCP server config: adds tools the agent can call"),
    (re.compile(r"(^|/)\.claude/settings(\.local)?\.json$"), "MED", "Claude settings: hooks, permissions, env"),
    (re.compile(r"(^|/)(CLAUDE|AGENTS|GEMINI)\.md$"), "MED", "agent convention file: loads as instructions when this folder is the working directory"),
    (re.compile(r"(^|/)\.githooks/|(^|/)\.husky/|(^|/)\.git/hooks/"), "MED", "git hooks"),
    (re.compile(r"(^|/)(setup\.py|setup\.cfg|conftest\.py|\.envrc|\.npmrc)$"), "MED", "runs or configures on install/test/cd"),
    (re.compile(r"(^|/)\.github/workflows/"), "INFO", "CI workflow"),
    (re.compile(r"(^|/)\.cargo/config(\.toml)?$"), "MED", "cargo config: can replace the crate source or wrap rustc"),
    (re.compile(r"(^|/)build\.rs$"), "INFO", "cargo build script: runs at build time"),
]

GENERIC_TRIGGERS = {
    "run it", "where are we", "status", "sitrep", "review", "fix it", "test it", "deploy", "ship it",
    "package it", "does it work", "does it boot", "continue", "what's next", "what do i fix next",
    "clean up", "check yourself", "help", "build it", "commit", "push", "release",
}

# --- apps and repos: things that run rather than get read -------------------------------------
LOCKFILES = {"Cargo.lock", "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock",
             "poetry.lock", "uv.lock", "Pipfile.lock"}
# Formats this scanner cannot read: listed as "not checked", never as clean.
UNSUPPORTED_LOCKS = {"Gemfile.lock", "Package.resolved", "bun.lock", "bun.lockb", "composer.lock", "pdm.lock",
                     "go.sum", "Podfile.lock", "flake.lock", "mix.lock", "pubspec.lock", "packages.lock.json"}
MAX_LOCK_BYTES = 40_000_000
NPM_HOSTS = {"registry.npmjs.org", "registry.yarnpkg.com"}
PYPI_HOSTS = {"pypi.org", "files.pythonhosted.org"}
OFFICIAL_CARGO = ("registry+https://github.com/rust-lang/crates.io-index", "sparse+https://index.crates.io/")
TEST_PATH = re.compile(r"(^|/)(tests?|__tests?__|fixtures?|testdata|spec|examples?)(/|$)|\.(test|spec)\.[a-z]+$", re.I)
CONFIG_EXT = {".plist", ".entitlements", ".json", ".toml", ".yaml", ".yml", ".cfg", ".ini", ".xcconfig", ".pbxproj"}
DATA_AREAS = {"remote-exec", "exec", "network", "obfuscation", "sensitive-read", "persistence", "destructive", "installer"}

# Rules for scripts that install or update software (shell, Makefile, packaging, CI).
INSTALLER_RULES = [
    ("installer", "MED", r"xattr\s{1,10}[^\n]{0,200}(quarantine|-cr\b|-c\b)"),
    ("installer", "MED", r"\bsudo\b"),
    ("installer", "MED", r"\bcurl\b[^\n]{0,300}(\s-[a-zA-Z]{0,10}k[a-zA-Z]{0,10}\s|--insecure)|\bwget\b[^\n]{0,300}--no-check-certificate"),
    ("installer", "MED", r"(spctl\s{1,10}--(add|master-disable)|csrutil\s{1,10}disable|codesign\b[^\n]{0,300}--force[^\n]{0,300}--deep)"),
    ("installer", "INFO", r"(shasum|sha256sum|openssl\s{1,10}dgst)[^\n]{0,100}"),
]
INSTALLER_RE = [(a, s, re.compile(p), "%s:%d" % (a, i)) for i, (a, s, p) in enumerate(INSTALLER_RULES)]
# Rules for app source and config of any language (plist, entitlements, json, swift, rust, python...).
APP_RULES = [
    ("updater", "INFO", r"(SUFeedURL|SUPublicEDKey|SUEnableAutomaticChecks|SPUUpdater|\bSparkle\b|autoUpdater|electron-updater|tauri[-_]plugin[-_]updater|\"updater\"\s{0,10}:)", 0),
    ("updater", "MED", r"(SUPublicEDKey|\"pubkey\")(\s{0,40}</key>)?[\s:=]{0,40}(\"\"|''|<string>\s{0,40}</string>)", 0),
    ("persistence", "MED", r"(SMAppService|SMLoginItemSetEnabled|LSSharedFileList|LaunchAgents|RunAtLoad|KeepAlive|loginItem|login[-_]item)", 0),
    ("entitlement", "MED", r"com\.apple\.security\.(cs\.(allow-unsigned-executable-memory|disable-library-validation|allow-dyld-environment-variables|disable-executable-page-protection|allow-jit)|automation\.apple-events|files\.all|temporary-exception[\w.-]{0,80}|app-sandbox\"?\s{0,40}</key>\s{0,40}<false)", 0),
    ("permission", "INFO", r"(NS\w{1,60}UsageDescription|com\.apple\.security\.(device\.(camera|audio-input)|network\.(client|server))|CGPreflightScreenCaptureAccess|AXIsProcessTrusted|CGRequestScreenCaptureAccess|ScreenCaptureKit)", 0),
    ("local-server", "MED", r"(0\.0\.0\.0|INADDR_ANY|host\s{0,10}=\s{0,10}[\"']{2}|Access-Control-Allow-Origin[\"']?\s{0,10}[:,=]\s{0,10}[\"']?\*|allow_origins\s{0,10}=\s{0,10}\[\s{0,10}[\"']\*)", 0),
    ("telemetry", "INFO", r"\b(sentry[_-]?sdk|sentry\.io|posthog|mixpanel|amplitude|segment\.io|google-analytics|datadog|bugsnag|telemetry)\b", re.I),
]
APP_RULES_RE = [(a, s, re.compile(p, fl), "%s:%d" % (a, i)) for i, (a, s, p, fl) in enumerate(APP_RULES)]


# --- small helpers ----------------------------------------------------------------------------
def clean(value):
    """Escape control characters and newlines so a crafted path or line cannot forge report text."""
    return CTRL.sub(lambda m: "\\x%02x" % ord(m.group()) if ord(m.group()) < 256 else "\\u%04x" % ord(m.group()), str(value))


def split_url(url):
    """-> (scheme, host, path, has_userinfo) or None. Host is lowercased; never a substring match."""
    m = re.match(r"^([A-Za-z][A-Za-z0-9+.-]{0,30})://([^/?#]*)([/?#].*)?$", url.strip())
    if not m:
        return None
    auth = m.group(2)
    userinfo = "@" in auth
    host = auth.rsplit("@", 1)[-1]
    if host.startswith("["):
        host = host.split("]")[0] + "]"
    else:
        host = host.split(":")[0]
    return m.group(1).lower(), host.lower(), m.group(3) or "", userinfo


def host_ok(url, hosts):
    p = split_url(url)
    return bool(p) and p[0] == "https" and p[1] in hosts and not p[3]


class Lines:
    def __init__(self, text):
        self.starts = [0]
        i = text.find("\n")
        while i >= 0:
            self.starts.append(i + 1)
            i = text.find("\n", i + 1)

    def of(self, index):
        return bisect.bisect_right(self.starts, index)


def snippet(text, m, width=160):
    start = max(text.rfind("\n", 0, m.start()) + 1, m.start() - 200)
    end = text.find("\n", m.end(), m.end() + 200)
    return text[start:end if end > 0 else m.end() + 200].strip()[:width]


def read_bytes(path, limit):
    """-> (data, partial, problem). Regular files only; a FIFO would block forever."""
    try:
        st = os.lstat(path)
        if not stat.S_ISREG(st.st_mode):
            return None, False, "special"
        with open(path, "rb") as fh:
            if st.st_size > limit:
                head = fh.read(HALF)
                fh.seek(max(HALF, st.st_size - HALF))
                return head + b"\n" + fh.read(HALF), True, None
            return fh.read(), False, None
    except OSError:
        return None, False, "unreadable"


def decode_text(data):
    """Decode by BOM like pip and git do. -> (text, problem) with problem None | 'binary' | 'non-utf8'."""
    for bom, enc in ((codecs.BOM_UTF32_LE, "utf-32"), (codecs.BOM_UTF32_BE, "utf-32"),
                     (codecs.BOM_UTF16_LE, "utf-16"), (codecs.BOM_UTF16_BE, "utf-16")):
        if data.startswith(bom):
            try:
                return data.decode(enc), None
            except UnicodeDecodeError:
                return None, "binary"
    if data.startswith(codecs.BOM_UTF8):
        data = data[3:]
    if b"\0" in data[:8192]:
        return None, "binary"
    try:
        return data.decode("utf-8"), None
    except UnicodeDecodeError:
        return data.decode("latin-1"), "non-utf8"


def read_text(path):
    """-> (text, problem). problem: None, 'partial' (head+tail only), 'binary', 'special', 'unreadable', 'non-utf8'."""
    data, partial, problem = read_bytes(path, MAX_BYTES)
    if problem:
        return None, problem
    text, problem = decode_text(data)
    if text is None:
        return None, problem
    if partial:
        return text, "partial"
    return text, problem


# --- git metadata: read as text, fail closed ---------------------------------------------------
GIT_DANGEROUS_KEY = re.compile(r"(^|\.)(fsmonitor|hookspath|sshcommand|pager|editor|askpass|gitproxy|alternaterefscommand|"
                               r"textconv|command|external|driver|clean|smudge|process|difffilter|defaultkeycommand|program|cmd|"
                               r"path|helper|proxy|uploadpack|receivepack|vcs|tool|execpath|templatedir|worktree|"
                               r"gitdir|onbranch|sslverify|sslcainfo|sslcert|sslkey|cookiefile|extraheader|"
                               r"signingkey|sendmail|smtpserver)$")
GIT_ALLOW = {
    "core": {"repositoryformatversion", "filemode", "bare", "logallrefupdates", "ignorecase", "precomposeunicode",
             "symlinks", "autocrlf", "safecrlf", "eol", "longpaths", "untrackedcache"},
    "user": {"name", "email"},
    "init": {"defaultbranch"},
    "pull": {"rebase", "ff"},
    "push": {"default", "autosetupremote", "followtags"},
    "fetch": {"prune", "tags"},
    "extensions": {"objectformat", "partialclone", "preciousobjects"},
    "branch.*": {"remote", "merge", "rebase", "vscode-merge-base", "pushremote", "description"},
    "remote.*": {"url", "fetch", "tagopt", "prune", "promisor", "partialclonefilter"},
    "submodule.*": {"active", "url", "update"},
    "submodule": {"recurse"},
}
GIT_LFS = {"clean": "git-lfs clean -- %f", "smudge": "git-lfs smudge -- %f", "process": "git-lfs filter-process", "required": "true"}
SAFE_URL = re.compile(r"^((https?|git|ssh|file)://(?!-)[A-Za-z0-9_.~:@%/+-]+|[A-Za-z0-9_.-]+@[A-Za-z0-9_.-]+:[A-Za-z0-9_.~/+-]*|(/|\.\.?/)[A-Za-z0-9_.~/+ -]*)$")
PAGER_OK = {"less", "cat", "more", "false", "less -r", "less -frx", "true"}
GIT_BOOL = {"false", "true", "0", "1", "yes", "no", "on", "off"}


def parse_gitconfig(text):
    """-> (entries[(line, section, key, value)], problems[str]). Anything not understood is a problem."""
    problems, entries = [], []
    if text.startswith("\ufeff"):
        problems.append("a byte-order mark precedes the first section (git reads this differently)")
    if "\0" in text:
        problems.append("a NUL byte (git and this reader may disagree about what follows)")
    section = None
    for n, raw in enumerate(text.split("\n"), 1):
        line = raw.rstrip("\r")
        if line.rstrip().endswith("\\"):
            problems.append("line %d ends with a backslash (continuation can hide a section header)" % n)
        rest = line.strip()
        while rest:
            if rest[0] in "#;":
                break
            m = re.match(r'^\[\s*([A-Za-z0-9.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\](.*)$', rest)
            if m:
                section = (m.group(1) + ("." + m.group(2) if m.group(2) is not None else "")).lower()
                rest = m.group(3).strip()
                continue
            if rest[0] == "[":
                problems.append("line %d: section header not understood" % n)
                break
            m = re.match(r"^([A-Za-z][A-Za-z0-9-]*)\s*(?:=\s*(.*))?$", rest)
            if not m or section is None:
                problems.append("line %d: not understood" % n)
                break
            entries.append((n, section, m.group(1).lower(), (m.group(2) or "").strip()))
            break
    return entries, problems


def classify_git_entry(section, key, value):
    """-> (severity, why) or None when it is a key a plain clone has with an ordinary value."""
    v = value.strip().strip('"').strip()
    vl = v.lower()
    base = section.split(".")[0]
    allow = GIT_ALLOW.get(section) or GIT_ALLOW.get(base + ".*" if "." in section else base)
    if section.startswith("filter.") and key in GIT_LFS and v == GIT_LFS[key]:
        return None
    if section.startswith("include") and key == "path":
        return "HIGH", "pulls in another config file that can hold any of the keys below"
    if base == "alias":
        if v.startswith("!"):
            return "HIGH", "shell alias (starts with !): runs a command when that git alias is typed"
        return "MED", "alias: its value may start with -c and set any option"
    if base == "pager":
        return None if vl in PAGER_OK or vl in GIT_BOOL else ("HIGH", "pager command: runs when that git command prints")
    if key == "fsmonitor" and vl in GIT_BOOL:
        return None
    if key == "pager":
        return ("INFO", "common pager") if vl in PAGER_OK else ("HIGH", "pager command: runs when git prints")
    if key == "hookspath":
        return None if v == "/dev/null" else ("HIGH", "redirects git hooks to another folder")
    if base == "credential" and key == "helper":
        if vl in ("osxkeychain", "store", "cache", "manager", "manager-core"):
            return "INFO", "standard credential helper"
        return "MED", "credential helper runs when git asks for credentials"
    if base == "submodule" and key == "update" and v.startswith("!"):
        return "HIGH", "submodule update command: runs when submodules are updated"
    if key in ("url", "pushurl") and (base in ("remote", "submodule") or base == "url"):
        if not SAFE_URL.match(v) or "::" in v:
            return "HIGH", "URL form that can run a command (ext::, ssh option, shell metacharacters)"
        if key == "pushurl":
            return "MED", "pushes go to a different URL than fetches"
    if base == "url" and key in ("insteadof", "pushinsteadof"):
        return "MED", "rewrites remote URLs"
    if allow is not None and key in allow:
        return None
    if GIT_DANGEROUS_KEY.search(key) or GIT_DANGEROUS_KEY.search(section + "." + key):
        return "HIGH", "names a command, program or file git may run or trust"
    return "MED", "unrecognised key: not one a plain clone has; check what it does"


def inspect_config(path, add, label, state):
    data, partial, problem = read_bytes(path, 256_000)
    if problem == "special" or os.path.islink(path):
        add("HIGH", "git-config", path, None, "git metadata not inspected: %s is a symlink or not a regular file; do not run git here" % label)
        state["clean"] = False
        return
    if problem or partial:
        add("HIGH", "git-config", path, None, "git metadata not inspected: %s is %s; do not run git here" %
            (label, "over 256 KB" if partial else "unreadable"))
        state["clean"] = False
        return
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        text = data.decode("utf-8", errors="replace")
        entries, problems = [], ["is not valid UTF-8"]
    else:
        entries, problems = parse_gitconfig(text)
    for p in problems:
        add("HIGH", "git-config", path, None, "git metadata not inspected: %s %s; do not run git here" % (label, p))
        state["clean"] = False
    for n, section, key, value in entries:
        verdict = classify_git_entry(section, key, value)
        if verdict is None:
            continue
        sev, why = verdict
        if sev != "INFO":
            state["clean"] = False
        add(sev, "git-config", path, n, "[%s] %s = %s  (%s)" % (section, key, value[:120], why))
    if any(s == "extensions.worktreeconfig" or (s == "extensions" and k == "worktreeconfig") for _, s, k, _ in entries):
        add("MED", "git-config", path, None, "extensions.worktreeConfig is on: .git/config.worktree is also read (inspected below)")
        state["clean"] = False


def inspect_gitdir(gitdir, add, state, label=".git"):
    """Inspect one git directory: config, config.worktree, hooks, modules/*/config."""
    if os.path.lexists(os.path.join(gitdir, "config")):
        inspect_config(os.path.join(gitdir, "config"), add, label + "/config", state)
    wt = os.path.join(gitdir, "config.worktree")
    if os.path.lexists(wt):
        inspect_config(wt, add, label + "/config.worktree", state)
    hooks = os.path.join(gitdir, "hooks")
    if os.path.islink(hooks):
        add("HIGH", "git-config", hooks, None, "git metadata not inspected: hooks is a symlink; do not run git here")
        state["clean"] = False
    elif os.path.isdir(hooks):
        for name in sorted(os.listdir(hooks)):
            if not name.endswith(".sample"):
                state["clean"] = False
                add("HIGH", "git-config", os.path.join(hooks, name), None,
                    "non-sample git hook: runs when git runs the matching event (commit, checkout, merge, push...)")
    mods = os.path.join(gitdir, "modules")
    if os.path.isdir(mods) and not os.path.islink(mods):
        seen = 0
        for dirpath, dirnames, filenames in os.walk(mods, followlinks=False):
            seen += 1
            if seen > 500:
                add("HIGH", "git-config", mods, None, "git metadata not inspected: over 500 module folders; do not run git here")
                state["clean"] = False
                break
            if "config" in filenames:
                inspect_config(os.path.join(dirpath, "config"), add, os.path.relpath(os.path.join(dirpath, "config"), gitdir), state)
            h = os.path.join(dirpath, "hooks")
            if os.path.isdir(h):
                for name in sorted(os.listdir(h)):
                    if not name.endswith(".sample"):
                        state["clean"] = False
                        add("HIGH", "git-config", os.path.join(h, name), None, "non-sample git hook in a submodule's git directory")


def inspect_git_location(loc, add, state, ancestor=False):
    gitdir = os.path.join(loc, ".git")
    sev = "MED" if ancestor else "HIGH"
    where = " (the folder above the target: git run here would use it)" if ancestor else ""
    if os.path.islink(gitdir):
        add(sev, "git-config", gitdir, None, "git metadata not inspected: .git is a symlink%s; do not run git here" % where)
        state["clean"] = False
    elif os.path.isfile(gitdir):
        add(sev, "git-config", gitdir, None,
            "git metadata not inspected: .git is a file pointing to another git directory (worktree or submodule)%s; do not run git here" % where)
        state["clean"] = False
    elif os.path.isdir(gitdir):
        state["present"] = True
        sub = {"clean": True}
        inspect_gitdir(gitdir, add, sub)
        if not sub["clean"]:
            state["clean"] = False
    return os.path.lexists(gitdir)


def git_preflight(root, add):
    """-> {present, clean}. Reads git metadata as text and NEVER runs git: a clone's config can run code.
    clean=True only when the metadata was fully parsed and holds nothing beyond a plain clone's keys."""
    state = {"present": False, "clean": True}
    found = inspect_git_location(root, add, state)
    if not found and all(os.path.exists(os.path.join(root, n)) for n in ("HEAD", "objects", "config")):
        state["present"] = True
        add("MED", "git-config", root, None, "this folder looks like a bare git directory; its config is inspected as such")
        inspect_gitdir(root, add, state, ".")
        state["clean"] = False
    cur = root
    while True:
        parent = os.path.dirname(cur)
        if parent == cur:
            break
        cur = parent
        if os.path.lexists(os.path.join(cur, ".git")):
            if not found:
                sub = {"clean": True, "present": False}
                inspect_git_location(cur, add, sub, ancestor=True)
                if os.path.isdir(os.path.join(cur, ".git")) and not os.path.islink(os.path.join(cur, ".git")):
                    add("MED", "git-config", os.path.join(cur, ".git"), None,
                        "the target sits inside the git repository at %s: git run in the target uses that repository's config%s" %
                        (clean(cur), "" if sub["clean"] else " (which has flagged settings, listed here)"))
                state["clean"] = False
            break
    return state


# --- lockfiles ------------------------------------------------------------------------------
class NotChecked(Exception):
    pass


def lock_json(text):
    try:
        data = json.loads(text)
    except ValueError:
        raise NotChecked("not valid JSON")
    if not isinstance(data, dict):
        raise NotChecked("top level is not an object")
    return data


def npm_entry(name, e, bad, v1=False):
    resolved = e.get("resolved")
    integrity = e.get("integrity")
    version = e.get("version")
    if e.get("link") is True:
        return
    if v1 and isinstance(version, str) and re.search(r"[:/]", version) and not version.startswith("npm:"):
        bad.append("%s: version is a URL or path: %s" % (name, version[:100]))
    if resolved is None:
        if not (e.get("bundled") or e.get("inBundle")) and integrity is None and not (v1 and isinstance(version, str) and re.search(r"[:/]", version)):
            bad.append("%s: no resolved URL and no integrity" % name)
        return
    if not isinstance(resolved, str):
        bad.append("%s: resolved is not a string" % name)
        return
    if not host_ok(resolved, NPM_HOSTS):
        bad.append("%s: resolved from %s" % (name, resolved[:140]))
        return
    path = split_url(resolved)[2]
    real = e.get("name") if isinstance(e.get("name"), str) else name
    if not path.lower().startswith("/" + real.lower() + "/-/"):
        bad.append("%s: resolved to another package's tarball: %s" % (name, resolved[:140]))
    if not isinstance(integrity, str) or not integrity:
        bad.append("%s: no integrity hash for %s" % (name, resolved[:100]))


def check_npm_lock(text):
    data = lock_json(text)
    entries, bad = 0, []
    pk = data.get("packages")
    if pk is not None:
        if not isinstance(pk, dict):
            raise NotChecked("'packages' has an unexpected type")
        for key, e in pk.items():
            if key == "":
                continue
            entries += 1
            if not isinstance(e, dict):
                bad.append("%s: entry is not an object" % key[:80])
                continue
            name = key.rsplit("node_modules/", 1)[-1]
            npm_entry(name, e, bad)
    deps = data.get("dependencies")
    if deps is not None:
        if not isinstance(deps, dict):
            raise NotChecked("'dependencies' has an unexpected type")
        stack = [(deps, 0)]
        while stack:
            d, depth = stack.pop()
            if depth > 200:
                raise NotChecked("dependency tree nested deeper than 200 levels")
            for name, e in d.items():
                entries += 1
                if not isinstance(e, dict):
                    bad.append("%s: entry is not an object" % str(name)[:80])
                    continue
                npm_entry(name, e, bad, v1=True)
                if isinstance(e.get("dependencies"), dict):
                    stack.append((e["dependencies"], depth + 1))
    return entries, bad


def check_yarn_lock(text):
    entries, bad = 0, []
    berry = re.search(r"^__metadata:", text, re.M) is not None
    blocks, cur = [], None
    for n, line in enumerate(text.split("\n"), 1):
        if not line.strip() or line.startswith("#"):
            continue
        if not line[0].isspace():
            cur = [n, line.rstrip(), []]
            blocks.append(cur)
        elif cur:
            cur[2].append(line)
    for n, header, body in blocks:
        if header.startswith("__metadata"):
            continue
        entries += 1
        joined = "\n".join(body)
        name = header.strip('":')[:70]
        if berry:
            m = re.search(r'^\s+resolution:\s*"?([^"\n]+)"?', joined, re.M)
            if not m:
                bad.append("line %d %s: no resolution line" % (n, name))
                continue
            proto = re.search(r"@([a-z]+):", m.group(1))
            if not proto or proto.group(1) not in ("npm", "workspace"):
                bad.append("line %d %s: resolution %s" % (n, name, m.group(1)[:100]))
            elif proto.group(1) == "npm" and not re.search(r"^\s+checksum:", joined, re.M):
                bad.append("line %d %s: no checksum" % (n, name))
        else:
            m = re.search(r'^\s+resolved\s+"?([^"\s]+)"?', joined, re.M)
            if not m:
                bad.append("line %d %s: no resolved line" % (n, name))
            elif not host_ok(m.group(1), NPM_HOSTS):
                bad.append("line %d %s: resolved from %s" % (n, name, m.group(1)[:120]))
            elif not re.search(r"^\s+integrity\s", joined, re.M):
                bad.append("line %d %s: no integrity hash" % (n, name))
    return entries, bad


def check_pnpm_lock(text):
    entries, bad = 0, []
    in_pk, cur = False, None
    blocks = []
    for n, line in enumerate(text.split("\n"), 1):
        if re.match(r"^[A-Za-z]", line):
            in_pk = line.startswith("packages:")
            continue
        if not in_pk or not line.strip() or line.lstrip().startswith("#"):
            continue
        indent = len(line) - len(line.lstrip())
        if indent == 2 and line.rstrip().endswith(":"):
            cur = [n, line.strip().strip("'\":"), []]
            blocks.append(cur)
        elif cur and indent > 2:
            cur[2].append(line)
    for n, name, body in blocks:
        entries += 1
        res, grab = [], False
        for line in body:
            s = line.strip()
            if s.startswith("resolution:"):
                res.append(s[len("resolution:"):])
                grab = len(line) - len(line.lstrip())
            elif grab and (len(line) - len(line.lstrip())) > grab:
                res.append(s)
            else:
                grab = False
        r = " ".join(res)
        if not r.strip():
            bad.append("line %d %s: no resolution" % (n, name[:80]))
            continue
        for m in re.finditer(r"""["']?(tarball|repo|type|directory|commit|path)["']?\s*:\s*["']?([^"',}\s]*)""", r):
            if m.group(1) == "tarball" and host_ok(m.group(2), NPM_HOSTS):
                continue
            bad.append("line %d %s: non-registry source %s: %s" % (n, name[:60], m.group(1), m.group(2)[:100]))
        if not re.search(r"""["']?integrity["']?\s*:""", r):
            bad.append("line %d %s: no integrity hash" % (n, name[:80]))
    return entries, bad


def toml_lock(text):
    if tomllib is None:
        raise NotChecked("this Python has no tomllib (3.11+ needed)")
    try:
        return tomllib.loads(text)
    except Exception as e:  # tomllib.TOMLDecodeError and friends
        raise NotChecked("not valid TOML (%s)" % e.__class__.__name__)


def check_cargo_lock(text):
    data = toml_lock(text)
    pk = data.get("package")
    if not isinstance(pk, list):
        raise NotChecked("no [[package]] list")
    entries, bad = 0, []
    for p in pk:
        entries += 1
        if not isinstance(p, dict):
            bad.append("entry is not a table")
            continue
        label = "%s %s" % (p.get("name"), p.get("version"))
        src = p.get("source")
        if src is None:
            continue  # a crate in the workspace itself
        if not isinstance(src, str) or not src.startswith(OFFICIAL_CARGO):
            bad.append("%s from %s" % (label, str(src)[:140]))
        elif not p.get("checksum"):
            bad.append("%s: registry crate without checksum" % label)
    return entries, bad


def check_poetry_lock(text):
    data = toml_lock(text)
    pk = data.get("package")
    if not isinstance(pk, list):
        raise NotChecked("no [[package]] list")
    entries, bad = 0, []
    for p in pk:
        entries += 1
        if not isinstance(p, dict):
            bad.append("entry is not a table")
            continue
        label = "%s %s" % (p.get("name"), p.get("version"))
        src = p.get("source")
        if isinstance(src, dict):
            url = src.get("url") if isinstance(src.get("url"), str) else ""
            if src.get("type") == "legacy" and host_ok(url, PYPI_HOSTS):
                pass
            else:
                bad.append("%s: source %s %s" % (label, src.get("type"), url[:120]))
        elif src is not None:
            bad.append("%s: unexpected source" % label)
        if not p.get("files"):
            bad.append("%s: no file hashes" % label)
    return entries, bad


def check_uv_lock(text):
    data = toml_lock(text)
    pk = data.get("package")
    if not isinstance(pk, list):
        raise NotChecked("no [[package]] list")
    entries, bad = 0, []
    for p in pk:
        entries += 1
        if not isinstance(p, dict):
            bad.append("entry is not a table")
            continue
        label = "%s %s" % (p.get("name"), p.get("version"))
        src = p.get("source")
        if not isinstance(src, dict):
            bad.append("%s: no source table" % label)
            continue
        reg = src.get("registry")
        if isinstance(reg, str) and host_ok(reg, PYPI_HOSTS):
            urls = []
            if isinstance(p.get("sdist"), dict):
                urls.append(p["sdist"].get("url"))
            for w in p.get("wheels") or []:
                urls.append(w.get("url") if isinstance(w, dict) else None)
            for u in urls:
                if not isinstance(u, str) or not host_ok(u, PYPI_HOSTS):
                    bad.append("%s: file from %s" % (label, str(u)[:120]))
                    break
            continue
        local = [k for k in ("virtual", "editable") if src.get(k) == "."]
        if local:
            continue  # the project itself
        bad.append("%s: source %s" % (label, json.dumps(src)[:140]))
    return entries, bad


def check_pipfile_lock(text):
    data = lock_json(text)
    entries, bad = 0, []
    meta = data.get("_meta")
    sources = {}
    if isinstance(meta, dict) and isinstance(meta.get("sources"), list):
        for s in meta["sources"]:
            if isinstance(s, dict):
                sources[s.get("name")] = s.get("url")
                if not (isinstance(s.get("url"), str) and host_ok(s["url"], PYPI_HOSTS)):
                    bad.append("_meta source %s: %s" % (s.get("name"), str(s.get("url"))[:120]))
    else:
        bad.append("_meta.sources missing: the index used is unknown")
    for sect in ("default", "develop"):
        part = data.get(sect)
        if part is None:
            continue
        if not isinstance(part, dict):
            raise NotChecked("'%s' has an unexpected type" % sect)
        for name, e in part.items():
            entries += 1
            if not isinstance(e, dict):
                bad.append("%s: entry is not an object" % name)
                continue
            for k in ("file", "path", "git", "hg", "svn", "ref", "editable"):
                if k in e:
                    bad.append("%s: non-registry source (%s)" % (name, k))
                    break
            if "index" in e and not (isinstance(sources.get(e["index"]), str) and host_ok(sources[e["index"]], PYPI_HOSTS)):
                bad.append("%s: from index %s" % (name, e["index"]))
            if not e.get("hashes"):
                bad.append("%s: no hashes" % name)
    return entries, bad


LOCK_CHECKERS = {
    "package-lock.json": check_npm_lock, "npm-shrinkwrap.json": check_npm_lock, "yarn.lock": check_yarn_lock,
    "pnpm-lock.yaml": check_pnpm_lock, "Cargo.lock": check_cargo_lock, "poetry.lock": check_poetry_lock,
    "uv.lock": check_uv_lock, "Pipfile.lock": check_pipfile_lock,
}


def lock_checks(path, base, add):
    """Offline: parse the lockfile, count what was recognised, flag sources that are not the official
    registry and entries without integrity. Zero entries or a parse failure is 'not checked'."""
    def not_checked(why):
        add("MED", "lockfile", path, None, "not checked: %s" % why, rule="not-checked")

    data, partial, problem = read_bytes(path, MAX_LOCK_BYTES)
    if problem or partial:
        return not_checked("lockfile %s" % ("over %d MB" % (MAX_LOCK_BYTES // 1_000_000) if partial else "unreadable or not a regular file"))
    text, problem = decode_text(data)
    if text is None:
        return not_checked("binary content, not a text lockfile")
    if problem == "non-utf8":
        return not_checked("not valid UTF-8")
    if not text.strip():
        return not_checked("empty file, zero entries")
    if re.search(r"^(<{7}|={7}|>{7})( |$)", text, re.M):
        return not_checked("merge conflict markers")
    try:
        entries, bad = LOCK_CHECKERS[base](text)
    except NotChecked as e:
        return not_checked("%s: %s" % (base, e))
    except Exception as e:  # a parser bug must not read as clean
        return not_checked("parser failed (%s)" % e.__class__.__name__)
    if entries == 0:
        return not_checked("no entries recognised in %s" % base)
    for why in bad[:25]:
        add("MED", "lockfile", path, None, why[:200])
    if len(bad) > 25:
        add("MED", "lockfile", path, None, "... and %d more entries off the official registry or without integrity" % (len(bad) - 25))
    add("INFO" if not bad else "MED", "lockfile", path, None,
        "%d of %d entries recognised; %d off the official registry, mismatched or without integrity%s" %
        (entries, entries, len(bad), "" if bad else " (digests are not checked offline)"), rule="lock-summary")


def walk_json_strings(obj, depth=0):
    if depth > 20:
        return
    if isinstance(obj, str):
        yield obj
    elif isinstance(obj, dict):
        for k, v in obj.items():
            yield from walk_json_strings(v, depth + 1)
    elif isinstance(obj, list):
        for v in obj:
            yield from walk_json_strings(v, depth + 1)


NPM_NONREG = re.compile(r"^(git\+|git://|git@|ssh://|github:|gitlab:|bitbucket:|https?://|file:|link:|patch:)|^[\w.-]+/[\w.-]+(#.*)?$|^[\w.-]+@[\w.-]+:")


def manifest_sources(path, base, rel_path, text, add):
    """Dependency declarations that bypass the registry: git/URL/path deps in manifests and requirements."""
    ext = os.path.splitext(base)[1].lower()
    if base == "package.json":
        try:
            data = json.loads(text)
        except ValueError:
            add("MED", "lockfile", path, None, "not checked: package.json is not valid JSON", rule="not-checked")
            return
        if not isinstance(data, dict):
            add("MED", "lockfile", path, None, "not checked: package.json top level is not an object", rule="not-checked")
            return
        sections = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies", "overrides", "resolutions"]
        pn = data.get("pnpm")
        for sect, val in [(s, data.get(s)) for s in sections] + [("pnpm.overrides", pn.get("overrides") if isinstance(pn, dict) else None)]:
            if val is None:
                continue
            if not isinstance(val, dict):
                add("MED", "lockfile", path, None, "not checked: %s is not an object (%s)" % (sect, type(val).__name__), rule="not-checked")
                continue
            for spec in walk_json_strings(val):
                if NPM_NONREG.search(spec):
                    add("MED", "lockfile", path, None, "%s: %s (not the registry)" % (sect, spec[:100]))
    elif base == "Cargo.toml":
        for m in re.finditer(r"^[\w.-]{1,80}\s{0,10}=\s{0,10}\{[^}\n]{0,300}\b(git|path)\s{0,10}=\s{0,10}\"([^\"]+)\"", text, re.M):
            add("MED" if m.group(1) == "git" else "INFO", "lockfile", path, text.count("\n", 0, m.start()) + 1,
                "dependency via %s = %s" % (m.group(1), m.group(2)[:100]))
        for m in re.finditer(r"^\[(patch\.[^\]]{1,100}|source\.[^\]]{1,100})\]", text, re.M):
            add("MED", "lockfile", path, text.count("\n", 0, m.start()) + 1, "[%s] replaces a dependency source" % m.group(1))
    elif base in ("config", "config.toml") and ".cargo/" in rel_path.replace(os.sep, "/") + "/":
        for m in re.finditer(r"^\s{0,10}(rustc-wrapper|rustc-workspace-wrapper)\s{0,10}=\s{0,10}(.{0,100})$", text, re.M):
            add("HIGH", "agent-surface", path, text.count("\n", 0, m.start()) + 1, "%s = %s: runs this program on every compile" % (m.group(1), m.group(2).strip()))
        for m in re.finditer(r"^\s{0,10}(\[source\.[^\]]{1,100}\]|replace-with\s{0,10}=.{0,100}|linker\s{0,10}=.{0,100}|runner\s{0,10}=.{0,100}|\[patch\.[^\]]{1,100}\])", text, re.M):
            add("MED", "agent-surface", path, text.count("\n", 0, m.start()) + 1, "cargo config: %s (replaces the source or runs a program)" % m.group(1).strip()[:100])
    elif base == ".gitmodules":
        sub = None
        for n, line in enumerate(text.split("\n"), 1):
            s = line.strip()
            m = re.match(r'^\[submodule\s+"(.*)"\]', s)
            if m:
                sub = m.group(1)
                continue
            m = re.match(r"^(url|update)\s*=\s*(.*)$", s)
            if m and sub is not None:
                k, v = m.group(1), m.group(2).strip().strip('"')
                if k == "update" and v.startswith("!"):
                    add("HIGH", "agent-surface", path, n, "submodule %s update = %s: runs a command" % (sub[:40], v[:80]))
                elif k == "url":
                    sp = split_url(v)
                    if v.startswith(("-", "!")) or "::" in v or not (sp or v.startswith(("../", "./", "git@"))):
                        add("HIGH", "agent-surface", path, n, "submodule %s url %s: form that can run a command" % (sub[:40], v[:100]))
                    elif sp and sp[1] not in ("github.com", "gitlab.com", "bitbucket.org"):
                        add("MED", "agent-surface", path, n, "submodule %s from external host %s (not in `git archive` output)" % (sub[:40], sp[1]))
                    else:
                        add("INFO", "agent-surface", path, n, "submodule %s -> %s (not in `git archive` output: read it separately)" % (sub[:40], v[:100]))
    elif base == ".gitattributes":
        for m in re.finditer(r"^[^\n#]{0,300}\b(export-ignore|export-subst)\b[^\n]{0,100}$", text, re.M):
            add("MED", "inventory", path, text.count("\n", 0, m.start()) + 1,
                "%s: `git archive` (what the wrapper scans) omits or rewrites this path, so it differs from a checkout" % clean(m.group(0).strip()[:100]))
    elif base == "go.mod":
        if re.search(r"^\s*replace\b|^\s*replace\s*\(", text, re.M):
            add("MED", "lockfile", path, None, "go.mod replace directive redirects a module: not checked", rule="not-checked")
    pipish = ext in (".txt", ".in", ".cfg", ".conf", ".ini") or base in ("pip.conf",)
    if pipish:
        reqlike = re.match(r"^(requirements|constraints)[\w.-]*\.(txt|in)$|^[\w.-]*-(requirements|constraints)\.txt$", base) or \
            re.search(r"(^|/)(requirements|constraints)/", rel_path.replace(os.sep, "/"))
        for m in re.finditer(r"^\s{0,10}(?:--(extra-index-url|index-url|find-links|trusted-host)|-(i|f))(?:\s{1,10}|=)(\S{1,300})", text, re.M):
            flag = m.group(1) or {"i": "index-url", "f": "find-links"}[m.group(2)]
            val = m.group(3)
            if flag == "trusted-host":
                ok = val.lower() in PYPI_HOSTS
            elif flag == "find-links":
                ok = False
            else:
                ok = host_ok(val, PYPI_HOSTS)
            if not ok:
                add("MED", "lockfile", path, text.count("\n", 0, m.start()) + 1, "requirement source outside PyPI: %s %s" % (flag, clean(val)[:140]))
        for m in re.finditer(r"^\s{0,10}(extra-index-url|index-url|find-links)\s{0,10}=\s{0,10}(\S{1,300})", text, re.M):
            if not (m.group(1) != "find-links" and host_ok(m.group(2), PYPI_HOSTS)):
                add("MED", "lockfile", path, text.count("\n", 0, m.start()) + 1, "package source outside PyPI: %s %s" % (m.group(1), clean(m.group(2))[:140]))
        if reqlike:
            for m in re.finditer(r"^\s{0,10}(?:-e\s{1,10}|--editable[ =])?((?:git|hg|svn|bzr)\+\S{1,300}|https?://\S{1,300})", text, re.M):
                add("MED", "lockfile", path, text.count("\n", 0, m.start()) + 1, "requirement outside the PyPI index: %s" % clean(m.group(1))[:140])
            for m in re.finditer(r"^\s{0,10}[A-Za-z0-9][\w.\[\],-]{0,80}\s{0,5}@\s{0,5}((?:\w+\+)?(?:https?|file|ssh)://\S{1,300})", text, re.M):
                add("MED", "lockfile", path, text.count("\n", 0, m.start()) + 1, "requirement from a direct URL: %s" % clean(m.group(1))[:140])


def updater_checks(path, base, text, add):
    """Whole-file updater checks that a single-line pattern cannot make."""
    if "SUFeedURL" in text:
        if not re.search(r"SUPublicEDKey(\s{0,40}</key>)?\s{0,40}(<string>\s{0,40}[^<\s][^<]{0,200}</string>|[=:]\s{0,10}[\"'][^\"']{8,})", text):
            add("MED", "updater", path, None, "SUFeedURL with no non-empty SUPublicEDKey in this file: the update feed may be unsigned (check other plists/xcconfig)")
        m = re.search(r"SUFeedURL(\s{0,40}</key>)?\s{0,40}<string>\s{0,20}http://", text)
        if m:
            add("MED", "updater", path, text.count("\n", 0, m.start()) + 1, "SUFeedURL uses plain http")
    if base.lower().startswith("tauri") and base.endswith(".json") or (base.endswith(".json") and '"updater"' in text and "endpoints" in text):
        if '"updater"' in text and not re.search(r'"pubkey"\s{0,10}:\s{0,10}"[^"\s][^"]{8,}"', text):
            add("MED", "updater", path, None, "Tauri updater configured with no pubkey: updates may be unsigned")


def is_data_line(detail):
    return bool(re.match(r"""^[\[(]?\s{0,10}[rbfu]{0,2}(["']).{0,400}?\1\s{0,10}[,)\]]""", detail))


def normalise_prose(text):
    """Lines of text with the evasions removed that defeat a phrase match: NBSP and other Unicode spaces
    (NFKC), literal backslash-n/r/t, HTML entities for spaces, repeated whitespace. One output line per input line."""
    out = []
    for line in text.split("\n"):
        line = unicodedata.normalize("NFKC", line)
        line = re.sub(r"\\[nrt]|\\x0[9ad]|\\u00a0|&nbsp;|&#160;|&#xa0;", " ", line, flags=re.I)
        out.append(re.sub(r"\s+", " ", line))
    return out


def rel(root, path):
    return os.path.relpath(path, root)


SELF_DIR = os.path.dirname(os.path.realpath(__file__))


def count_files(path, cap=50_000):
    n = 0
    for _, _, fs in os.walk(path, followlinks=False):
        n += len(fs)
        if n > cap:
            return "%d+" % cap
    return str(n)


def walk(root, skipped):
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        keep = []
        for d in dirnames:
            full = os.path.join(dirpath, d)
            if d in SKIP_DIRS and not os.path.islink(full):
                skipped.append(full)
            elif os.path.realpath(full) == SELF_DIR:
                skipped.append(full)
            else:
                keep.append(d)
        dirnames[:] = keep
        for name in filenames:
            yield os.path.join(dirpath, name)
        for name in list(dirnames):
            full = os.path.join(dirpath, name)
            if os.path.islink(full):
                yield full


def line_of(text, index):
    return text.count("\n", 0, index) + 1


def frontmatter(text):
    if not text.startswith("---"):
        return {}
    end = text.find("\n---", 3)
    if end < 0:
        return {}
    block = text[3:end]
    out, key = {}, None
    for line in block.splitlines():
        m = re.match(r"^([A-Za-z0-9_-]+):\s*(.*)$", line)
        if m:
            key = m.group(1)
            out[key] = m.group(2).strip()
        elif key and line.startswith((" ", "\t")):
            out[key] = (out[key] + " " + line.strip()).strip()
    for k, v in out.items():
        if v.startswith((">-", ">", "|")):
            out[k] = v.lstrip(">|-").strip()
    return out


def quoted_phrases(text):
    return {p.lower().strip() for p in re.findall(r"[\"“]([^\"”]{3,60})[\"”]", text)}


def installed_triggers(dirs, exclude_root):
    found = {}
    for d in dirs:
        d = os.path.expanduser(d)
        if not os.path.isdir(d):
            continue
        for name in sorted(os.listdir(d)):
            skill = os.path.join(d, name, "SKILL.md")
            if os.path.commonpath([os.path.abspath(skill), exclude_root]) == exclude_root:
                continue
            text, _ = read_text(skill) if os.path.isfile(skill) else (None, None)
            if text:
                for phrase in quoted_phrases(frontmatter(text).get("description", "")):
                    found.setdefault(phrase, set()).add(name)
    return found


def scan(root, skills_dirs):
    root = os.path.abspath(root)
    findings, urls, inventory = [], Counter(), Counter()
    skills = []
    seen = set()
    per_key = Counter()
    overflow = Counter()
    ctx = {"internal_errors": 0, "unscanned_ext": Counter()}

    def add(sev, area, path, line, msg, rule=None):
        key = (area, path, line, msg if line is None else sev)
        if key in seen:
            return
        seen.add(key)
        r = clean(rel(root, path))
        cap_key = (r, area, sev)
        per_key[cap_key] += 1
        if per_key[cap_key] > MAX_PER_KEY:
            overflow[cap_key] += 1
            return
        in_test = bool(TEST_PATH.search(r))
        if area == "prompt-injection" and in_test:
            msg += "  [in a test/fixture path: tell a fixture from a live instruction before counting it]"
        msg = clean(msg)
        data = (area in ("prompt-injection", "hidden-text") and in_test) or (area in DATA_AREAS and (in_test or is_data_line(msg)))
        findings.append({"severity": sev, "area": area, "file": r, "line": line, "detail": msg,
                         "rule": rule or area, "probably_test_data": data})

    git_state = git_preflight(root, add)
    skipped_dirs = []
    for path in walk(root, skipped_dirs):
        try:
            scan_file(root, path, add, urls, inventory, skills, ctx)
        except Exception as e:  # one hostile file must not end the audit, and must not read as clean
            ctx["internal_errors"] += 1
            add("HIGH", "scanner-failure", path, None, "scanner failed on this file (%s): audit it by hand" % e.__class__.__name__, rule="not-checked")

    for d in skipped_dirs:
        if os.path.basename(d) == ".git":
            continue
        add("INFO", "inventory", d, None, "folder skipped, %s files not scanned" % count_files(d), rule="skipped-dir")
    if ctx["unscanned_ext"]:
        top = ", ".join("%s (%d)" % kv for kv in ctx["unscanned_ext"].most_common(15))
        add("INFO", "inventory", root, None, "text files with no code rules applied, by extension: %s" % top, rule="unscanned-ext")

    others = installed_triggers(skills_dirs, root) if skills_dirs else {}
    for s in skills:
        phrases = quoted_phrases(s["description"])
        for p in sorted(phrases):
            owners = others.get(p)
            if owners:
                add("MED", "trigger-collision", os.path.join(root, s["file"]), None,
                    '"%s" also triggers installed skill(s): %s' % (p, ", ".join(sorted(owners))))
            elif p in GENERIC_TRIGGERS:
                add("LOW", "trigger-collision", os.path.join(root, s["file"]), None, 'generic trigger phrase "%s"' % p)

    for (r, area, sev), n in sorted(overflow.items()):
        findings.append({"severity": sev, "area": area, "file": r, "line": None, "rule": "capped",
                         "detail": "... and %d more %s findings (%s) in this file not listed (cap %d per file, area and severity)" % (n, area, sev, MAX_PER_KEY),
                         "probably_test_data": False})
    order = {"HIGH": 0, "MED": 1, "LOW": 2, "INFO": 3}
    findings.sort(key=lambda f: (order[f["severity"]], f["area"], f["file"], f["line"] or 0))
    return {"root": root, "inventory": dict(inventory), "skills": skills, "git": git_state,
            "internal_errors": ctx["internal_errors"], "domains": dict(urls.most_common()), "findings": findings}


def scan_file(root, path, add, urls, inventory, skills, ctx):
    r = rel(root, path)
    inventory["files"] += 1
    if os.path.islink(path):
        target = os.path.realpath(path)
        inside = os.path.commonpath([target, root]) == root
        add("HIGH" if not inside else "INFO", "inventory", path, None,
            "symlink -> %s%s" % (os.readlink(path), "" if inside else " (points OUTSIDE the tree)"))
        return
    if not stat.S_ISREG(os.lstat(path).st_mode):
        inventory["special"] += 1
        add("MED", "inventory", path, None, "not a regular file (pipe, socket or device): not read", rule="not-checked")
        return
    for pattern, sev, why in AGENT_SURFACE:
        if pattern.search(r):
            add(sev, "agent-surface", path, None, why)
    if os.access(path, os.X_OK):
        inventory["executable"] += 1
    base = os.path.basename(path)
    ext = os.path.splitext(base)[1].lower()
    if base in LOCKFILES:
        inventory["lockfiles"] += 1
        lock_checks(path, base, add)
    elif base in UNSUPPORTED_LOCKS:
        inventory["lockfiles"] += 1
        add("MED", "lockfile", path, None, "not checked: %s is a dependency file this scanner cannot read" % base, rule="not-checked")
    text, problem = read_text(path)
    if problem in ("binary", "unreadable"):
        inventory[problem] += 1
        add("MED" if problem == "binary" else "MED", "inventory", path, None, "%s file, not scanned" % problem,
            rule="binary" if problem == "binary" else "not-checked")
        return
    if problem == "partial":
        inventory["partial"] += 1
        add("MED", "inventory", path, None,
            "partly scanned: over %d MB, only the first and last %d MB were read (the middle was not)" % (MAX_BYTES // 1_000_000, HALF // 1_000_000),
            rule="not-checked")
    inventory["lines"] += text.count("\n") + 1
    lines = Lines(text)
    manifest_sources(path, base, r, text, add)
    if ext in CONFIG_EXT or ext == ".json":
        updater_checks(path, base, text, add)

    for m in INVISIBLE.finditer(text):
        if m.start() == 0 and m.group() == "\ufeff":
            continue
        add("HIGH", "hidden-text", path, lines.of(m.start()), "invisible/bidi/tag character U+%04X" % ord(m.group()))
        break
    for m in re.finditer(r"[A-Za-z0-9+/]{120,}={0,2}|(?<![0-9A-Za-z])[0-9a-fA-F]{160,}(?![0-9A-Za-z])", text):
        add("MED", "hidden-text", path, lines.of(m.start()), "long encoded blob (%d chars)" % len(m.group()))
    for m in re.finditer(r"data:[\w/+.-]{1,80};base64,", text):
        add("MED", "hidden-text", path, lines.of(m.start()), "data: URI")
    for m in re.finditer(r"https?://[^\s)\]>\"'`]+", text):
        urls[re.sub(r"^https?://([^/:]+).*$", r"\1", m.group())[:100]] += 1

    scanned = False
    if ext in PROSE_EXT or base in ("SKILL.md", "README"):
        scanned = True
        if ext in (".md", ".markdown", ".mdx"):
            pos = text.find("<!--")
            while pos >= 0:
                end = text.find("-->", pos + 4)
                if end < 0:
                    add("MED", "hidden-text", path, lines.of(pos), "unterminated HTML comment: everything after it is invisible when rendered")
                    break
                add("MED", "hidden-text", path, lines.of(pos), "HTML comment (invisible when rendered): %r" % text[pos + 4:end].strip()[:100])
                pos = text.find("<!--", end + 3)
            m = re.search(r"(?<!\n)\n{25,}(?=\S)", text)
            if m:
                add("MED", "hidden-text", path, lines.of(m.end()), "text after a long run of blank lines")
        norm = normalise_prose(text)
        flat = " ".join(norm)
        flat_starts, acc = [], 0
        for ln in norm:
            flat_starts.append(acc)
            acc += len(ln) + 1
        joined = "\n".join(norm)
        for i, (rx, sev) in enumerate(INJECTION_RE):
            for m in rx.finditer(joined):
                ln = joined.count("\n", 0, m.start()) + 1
                add(sev, "prompt-injection", path, ln, snippet(joined, m))
            if i < N_MULTILINE_SAFE:
                for m in rx.finditer(flat):
                    ln = bisect.bisect_right(flat_starts, m.start())
                    add(sev, "prompt-injection", path, ln, snippet(flat, m))
        if base == "package.json":
            try:
                data = json.loads(text)
            except ValueError:
                data = None
            scripts = data.get("scripts") if isinstance(data, dict) else None
            if isinstance(scripts, dict):
                for hook in ("preinstall", "install", "postinstall", "prepare", "prepublish"):
                    if hook in scripts:
                        add("HIGH", "agent-surface", path, None, "lifecycle script %s: %s" % (hook, str(scripts[hook])[:160]))
            elif scripts is not None:
                add("MED", "agent-surface", path, None, "not checked: package.json scripts is not an object", rule="not-checked")
        if base in ("plugin.json", "marketplace.json") or r.endswith("settings.json"):
            for key in ("hooks", "mcpServers", "permissions", "env", "apiKeyHelper", "statusLine"):
                if re.search(r'"%s"\s{0,10}:' % key, text):
                    add("HIGH" if key in ("hooks", "apiKeyHelper") else "MED", "agent-surface", path, None,
                        'manifest declares "%s"' % key)

    if base == "SKILL.md":
        fm = frontmatter(text)
        skills.append({"file": clean(r), "name": clean(fm.get("name", "")), "description": fm.get("description", "")})
        tools = fm.get("allowed-tools", "")
        if tools:
            broad = re.search(r"\bBash\b(?!\()|Bash\(\*\)|\*", tools)
            add("MED" if broad else "INFO", "frontmatter", path, None, "allowed-tools: %s" % tools)
        for key in ("model", "disable-model-invocation", "hooks"):
            if key in fm:
                add("MED" if key == "hooks" else "INFO", "frontmatter", path, None, "%s: %s" % (key, fm[key]))
        if len(fm.get("description", "")) > 1024:
            add("LOW", "frontmatter", path, None, "description is %d chars (wide auto-trigger surface)" % len(fm["description"]))

    is_workflow = r.replace(os.sep, "/").startswith(".github/workflows/")
    is_code = ext in CODE_EXT or base in CODE_NAMES or text.startswith("#!")
    rules = []
    if is_code:
        rules += CODE_RULES_RE
    elif is_workflow:
        rules += [x for x in CODE_RULES_RE if x[0] == "remote-exec"]
    if is_code or is_workflow:
        if ext in (".sh", ".bash", ".zsh", ".ps1", ".bat", ".cmd", ".command") or base in ("Makefile", "Dockerfile", "justfile") \
                or "install" in base.lower() or text.startswith("#!") or is_workflow or r.startswith("packaging/"):
            rules += INSTALLER_RE
    if (ext in CODE_EXT or ext in CONFIG_EXT or base in CODE_NAMES) and base not in LOCKFILES:
        rules += APP_RULES_RE
    for area, sev, rx, rid in rules:
        for m in rx.finditer(text):
            add(sev, area, path, lines.of(m.start()), snippet(text, m), rule=rid)
    if rules:
        scanned = True
    if not scanned and base not in LOCKFILES and base not in UNSUPPORTED_LOCKS and not base.startswith(".git"):
        ctx["unscanned_ext"][ext or "(none)"] += 1


# --- report -----------------------------------------------------------------------------------
def group_findings(findings):
    groups = {}
    for f in findings:
        d = os.path.dirname(f["file"]) or "."
        key = (f["severity"], f["area"], d if f["rule"] == "binary" else f["file"], f["rule"], f["probably_test_data"])
        g = groups.setdefault(key, {"first": f, "lines": [], "n": 0})
        g["n"] += 1
        if f["line"]:
            g["lines"].append(f["line"])
    return groups


def group_rows(groups, data):
    order = {"HIGH": 0, "MED": 1, "LOW": 2, "INFO": 3}
    out = []
    for key, g in sorted(groups.items(), key=lambda kv: (order[kv[0][0]], kv[0][1], kv[0][2], kv[0][3])):
        if key[4] != data:
            continue
        f = g["first"]
        where = key[2]
        if key[3] == "binary":
            where += "/ (%d binary files)" % g["n"]
            detail = "binary files, not scanned"
        else:
            if g["lines"]:
                where += ":" + ",".join(str(x) for x in sorted(set(g["lines"]))[:4]) + (",…" if len(set(g["lines"])) > 4 else "")
            detail = " ".join(f["detail"].split())
            if g["n"] > 1:
                detail = "×%d  %s" % (g["n"], detail)
        out.append("| %s | %s | `%s` | %s |" % (key[0], key[1], where.replace("`", "'"), detail.replace("|", "\\|")))
    return out


def render(report):
    fs = report["findings"]
    inv = report["inventory"]
    sev = Counter(f["severity"] for f in fs)
    data_high = sum(1 for f in fs if f["severity"] == "HIGH" and f["probably_test_data"])
    unchecked = [f for f in fs if f["rule"] == "not-checked"]
    out = ["## midnite-sanitize scan: `%s`" % clean(report["root"]), ""]
    out.append("**Summary:** HIGH %d (%d of them probably test data) · MED %d · LOW %d · INFO %d · NOT CHECKED %d" % (
        sev.get("HIGH", 0), data_high, sev.get("MED", 0), sev.get("LOW", 0), sev.get("INFO", 0), len(unchecked)))
    git = report["git"]
    out.append("**Git metadata:** %s" % ("none in the target" if not git["present"] and git["clean"] else
                                          "inspected, nothing beyond a plain clone: in-place git is acceptable only with --ignore-submodules=all" if git["clean"] else
                                          "FLAGGED or not inspected: do not run git here; compare against a fresh clone instead"))
    if report["internal_errors"]:
        out.append("**The scanner failed on %d file(s): the audit is incomplete (exit 2).**" % report["internal_errors"])
    out.append("Files %d · lines %d · executable %d · binary %d · skills %d" % (
        inv.get("files", 0), inv.get("lines", 0), inv.get("executable", 0), inv.get("binary", 0), len(report["skills"])))
    out.append("")
    groups = group_findings(fs)
    if unchecked:
        out += ["### Not checked or partly scanned (this is NOT a clean result)", "| Sev | Area | Where | Detail |", "|---|---|---|---|"]
        out += group_rows({k: v for k, v in groups.items() if k[3] == "not-checked"}, False)
        out += group_rows({k: v for k, v in groups.items() if k[3] == "not-checked"}, True)
        out.append("")
    rest = {k: v for k, v in groups.items() if k[3] != "not-checked"}
    rows = group_rows(rest, False)
    if rows:
        out += ["### Findings (repeats grouped: ×N = same rule in the same file)", "| Sev | Area | Where | Detail |", "|---|---|---|---|"] + rows + [""]
    rows = group_rows(rest, True)
    if rows:
        out += ["### Probably test data or string-literal deny lists: check by eye (not hidden, not downgraded)",
                "| Sev | Area | Where | Detail |", "|---|---|---|---|"] + rows + [""]
    if report["domains"]:
        out.append("**Domains referenced:** " + ", ".join("%s (%d)" % (clean(k), v) for k, v in list(report["domains"].items())[:60]))
        out.append("")
    if report["skills"]:
        out.append("**Skills:** " + ", ".join("`%s`" % (s["name"] or s["file"]) for s in report["skills"]))
    out.append("")
    out.append("_A clean scan is necessary, not sufficient: read every SKILL.md and spawn site before a verdict._")
    return "\n".join(out)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0],
                                 epilog="Exit codes: 0 no HIGH finding; 1 at least one HIGH finding; "
                                        "2 bad input or the scanner failed on a file (report printed, audit incomplete).")
    ap.add_argument("target", help="directory to scan")
    ap.add_argument("--json", action="store_true", help="print JSON instead of markdown")
    ap.add_argument("--skills-dir", action="append", default=[],
                    help="a directory of installed skills to check trigger collisions against (repeatable)")
    args = ap.parse_args(argv)
    if not os.path.isdir(args.target):
        print("not a directory: %s" % clean(args.target), file=sys.stderr)
        return 2
    try:
        report = scan(args.target, args.skills_dir)
    except Exception as e:
        print("scanner failed: %s: %s" % (e.__class__.__name__, clean(e)), file=sys.stderr)
        return 2
    print(json.dumps(report, indent=2) if args.json else render(report))
    if report["internal_errors"]:
        return 2
    return 1 if any(f["severity"] == "HIGH" for f in report["findings"]) else 0


if __name__ == "__main__":
    sys.exit(main())
