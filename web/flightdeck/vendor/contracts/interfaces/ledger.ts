import type { Actor } from '../common';
import type { LedgerEntry, LedgerSubject } from '../entities/ledger';
import type {
  LedgerVerifyResult,
  ListLedgerQuery,
  ListLedgerResponse,
} from '../api/ledger';
export interface LedgerAppendInput {
  actor: Actor;
  type: string;
  subject: LedgerSubject;
  payload: Record<string, unknown>;
  policyVersion: number;
}
export interface LedgerWriter {
  append(input: LedgerAppendInput): Promise<LedgerEntry>;
  appendMany?(inputs: LedgerAppendInput[]): Promise<LedgerEntry[]>;
}
export interface LedgerReader {
  list(query: ListLedgerQuery): Promise<ListLedgerResponse>;
  get(seq: number): Promise<LedgerEntry | undefined>;
  head(): Promise<{ seq: number; hash: string } | undefined>;
}
export interface LedgerVerifier {
  verify(entries?: LedgerEntry[]): Promise<LedgerVerifyResult>;
}
export interface Signer {
  readonly publicKey: string;
  sign(hashHex: string): string;
  verify(hashHex: string, sig: string, publicKey: string): boolean;
}
