// The server's one logging seam. Vercel captures stdout/stderr per invocation,
// so a structured line on stderr is the whole story; nothing here ever logs a
// request body, a header or a secret.

export type Logger = (message: string, detail?: Record<string, unknown>) => void;

export const logError: Logger = (message, detail) => {
  // eslint-disable-next-line no-console -- the server's only sink (Vercel log drain)
  console.error(JSON.stringify({ level: 'error', message, ...detail }));
};
