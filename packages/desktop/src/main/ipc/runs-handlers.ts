import { CHANNELS, failure, ok, schemas } from '@midnite/studio-shared';

import type { RunsService } from '../runs';
import { handle } from './handle';

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * `mstudio:runs:*` (Phase 94 Theme D): the four run ledgers as one read-only list. Both verbs answer the
 * envelope — a ledger that cannot be read is an error the tab renders, never a throw across the bridge.
 */
export function registerRunsHandlers(service: RunsService): void {
  handle(
    CHANNELS.runsList,
    schemas.RunsListRequest,
    async (query) => {
      try {
        return ok(await service.list(query));
      } catch (err) {
        return failure(message(err));
      }
    },
    (issue) => failure(issue),
  );

  handle(
    CHANNELS.runsGet,
    schemas.RunsGetRequest,
    async (ref) => {
      try {
        const detail = await service.get(ref);
        return detail ? ok(detail) : failure('That run is no longer in its ledger.');
      } catch (err) {
        return failure(message(err));
      }
    },
    (issue) => failure(issue),
  );
}
