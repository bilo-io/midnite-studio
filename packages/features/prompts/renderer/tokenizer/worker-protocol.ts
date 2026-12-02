import type { TokenCounts } from './engine';

/** Messages between the tokenizer client and its worker (Phase 110 Theme C). */
export interface TokenizerRequest {
  id: number;
  text: string;
}
export interface TokenizerResponse {
  id: number;
  counts: TokenCounts;
}
