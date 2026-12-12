import type { z } from 'zod';

import { fail } from './respond';

/** The request's JSON body parsed by `schema`, or a 400 `Response` to return. */
export async function readBody<S extends z.ZodType>(request: Request, schema: S): Promise<z.output<S> | Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return fail('invalid', 'Body must be JSON');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return fail('invalid', parsed.error.issues[0]?.message ?? 'Invalid body');
  return parsed.data;
}
