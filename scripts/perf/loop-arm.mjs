/**
 * Arming the loop driver for an idle measurement (Phase 94 Theme H): `idle-cpu.mjs --loop=armed`.
 *
 * The number wanted is what main's 30 s driver tick costs while the window is hidden and **no
 * iteration is running**. So the loop is armed with a working window that opens two hours from now:
 * the driver ticks, reads the ledger, decides `wait` / `outside-window` and never asks the window to
 * start a session. No agent is ever started. As a backstop the command is `/usr/bin/false`, so even a
 * dispatched iteration could not run an agent, and the run is rejected if one was dispatched at all.
 *
 * The app is driven over a bare DevTools WebSocket rather than Playwright: Playwright emulates focus
 * on the pages it attaches to, which would undo `--blurred`. The socket is closed again straight away.
 */
export const DEVTOOLS_LINE = /^DevTools listening on (ws:\/\/\S+)$/;
export const PERF_LOOP_ID = 'perf-idle';

const hhmm = (hour, minute) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

/** The arm request: every day, one hour long, opening two hours after `now` (local time). */
export function armRequest(now, repo) {
  const from = (now.getHours() + 2) % 24;
  return {
    loopId: PERF_LOOP_ID,
    repoId: PERF_LOOP_ID,
    cwd: repo,
    title: 'Idle measurement',
    composedPrompt: 'never dispatched',
    checkedModifierIds: [],
    agentId: 'perf-noop',
    command: '/usr/bin/false',
    extraArgs: [],
    schedule: {
      enabled: true,
      from: hhmm(from, now.getMinutes()),
      to: hhmm((from + 1) % 24, now.getMinutes()),
      frequency: 'continuous',
    },
    maxIterations: 1,
    stopOn: 'never',
  };
}

/** Why the driver's end-of-window state does not match the mode measured, or `null` when it does. */
export function loopStateProblem(mode, drivers) {
  if (mode === 'disarmed') {
    return drivers.length === 0 ? null : `expected no drivers, got ${JSON.stringify(drivers)}`;
  }
  const [driver] = drivers;
  const ok =
    drivers.length === 1 &&
    driver.status === 'armed' &&
    driver.iterations === 0 &&
    driver.reason === 'outside-window';
  return ok ? null : `expected one armed, waiting driver with 0 iterations, got ${JSON.stringify(drivers)}`;
}

/** Evaluate `expression` in the app's page over the browser-level DevTools socket `wsUrl`. */
export async function evaluateInApp(wsUrl, expression) {
  const socket = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('DevTools socket failed')), { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => reject(new Error(`${method} timed out`)), 15_000);
      pending.set(id, (message) => {
        clearTimeout(timer);
        if (message.error) reject(new Error(`${method}: ${message.error.message}`));
        else resolve(message.result);
      });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  try {
    const { targetInfos } = await send('Target.getTargets');
    const page = targetInfos.find((t) => t.type === 'page' && !t.url.startsWith('devtools://'));
    if (!page) throw new Error('no app page to attach to');
    const { sessionId } = await send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
    const { result, exceptionDetails } = await send(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      sessionId,
    );
    if (exceptionDetails) throw new Error(`evaluate failed: ${exceptionDetails.text}`);
    return result.value;
  } finally {
    socket.close();
  }
}
