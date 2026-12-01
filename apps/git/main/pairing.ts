import { safeStorage } from 'electron';

import { pairingIdentitySource, type PairingIdentity } from '@midnite/studio-runtime';

/**
 * Midnite Git's pairing key with the vault host (docs/APPS.md, "Pairing") — the **only** place its main touches
 * `safeStorage`, and only to keep its own seed under its own keychain item (`<userData>/vault-pairing.json`).
 * The forge's keys and admin token are read and written through Studio's vault host, under the user's grants for
 * `forge-host` and `forge-accounts`. A smoke run never reaches the keychain.
 */
export function gitPairing(userData: string, smoke: boolean): () => PairingIdentity | null {
  return pairingIdentitySource({ userData, cipher: safeStorage, enabled: !smoke });
}
