## Brief (verbatim from the orchestrator)
Fleet worker: finish Phase 119 Theme K (#1693) after PR #1755 (K.1-K.3). Scope: K.4 Git over SSH (Forgejo built-in SSH non-22 port, only when exposure on; off = today's); K.5 accounts for others (registration off, admin creates users via Forgejo admin API, show lockout/2FA recommendation); K.6 remote runners over exposed URL with one-repo token + fix LAN self-trust gap (local clients trust local CA or use loopback in LAN mode); K.7 egress registry entries for Tailscale calls (packages/shared/src/egress.ts, regen docs/PRIVACY.md via PRIVACY_DOC_WRITE=1 privacy-doc.test.ts) + threat-model paragraph docs/MIDNITE_GIT.md; dashboard rows (exposure URL, CA fingerprint, trust steps). Tests against fakes only. Switch off = exactly today's. Rules: no AskUserQuestion, no midnite-build, no graphify; commit each step (Bilo Lwabona, no trailers, ends with Claude-Session line), push via scripts/skills/push.sh; draft PR as bilo-io; self-review; ready; do NOT merge; headlines via tracker.mjs for #1450 theme K. Board: /private/tmp/claude-501/-Users-bilo-ekko-Dev-midnite-midnite-studio/a5a7da45-db61-4708-9a04-ea6d439300a1/scratchpad/BOARD-p119-w2.md

## Goal
Finish Phase 119 Theme K (#1693): K.4-K.7, dashboard rows, LAN self-trust gap. Switch off == today's behaviour.

## Decisions
- SSH default-on when exposure on (`ssh:false` opts out); host port = http port + 1 (3940), container 2222; tailscale uses `serve --tcp`.
- Self-trust: pinned-CA client fetch over loopback (local-trust.ts), GIT_SSL_CAINFO for import push, runner gets CA mount + SSL_CERT_FILE and host.docker.internal on the cert SANs.
- New ops createForgeUser / remoteRunnerSetup (shared ForgeHostRequest); status.exposure for dashboard rows.

## Todo
- [x] K.4 config+tailnet tcp+plan (code, tests written)
- [x] K.5/K.6 admin api createUser + repoRegistrationToken, host ops, self-trust wiring
- [ ] run forge-host tests, fix; tsc shared/runtime/forge-host
- [ ] dashboard rows (renderer) + users/runner UI + tests
- [ ] K.7 egress entries (*.ts.net, tailscale), PRIVACY.md regen, docs/MIDNITE_GIT.md threat model
- [ ] commit/push, draft PR, self-review, ready, headlines #1450
- [ ] after #1756 merges: merge origin/main into branch (forgejo-config.ts, forgejo-supervisor.ts conflicts likely)

## Gotchas
- J touches forgejo-config.ts/forgejo-supervisor.ts; E touches runner-config.ts.
