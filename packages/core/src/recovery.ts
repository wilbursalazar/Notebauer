// Unsaved-draft recovery. The editor checkpoints its unsaved text per vault into app data (never
// into the vault), and the next launch offers it back. Port of recovery.rs.

export interface Draft {
  id: string | null;
  kind: string | null;
  folder?: string | null;
  parent?: string | null;
  continuation?: boolean;
  proposedNumber?: string | null;
  external?: boolean;
  copying?: boolean;
  baseline: string;
  text: string;
}

/** App-data storage for drafts, one entry per vault key; implemented per platform. */
export interface RecoveryStore {
  read(key: string): Promise<Draft | null>;
  write(key: string, draft: Draft | null): Promise<void>;
}

/** SHA-256 of the vault location, hex: the same key the Rust and Swift apps used. */
export async function vaultKey(location: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(location));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function checkKey(key: string): string {
  if (!/^[0-9a-f]{64}$/i.test(key)) throw new Error('Invalid recovery key.');
  return key;
}

export function parseDraft(value: unknown): Draft {
  const draft = value as Draft;
  if (!draft || typeof draft.baseline !== 'string' || typeof draft.text !== 'string') throw new Error('The recovered draft is damaged.');
  return draft;
}
