import * as Crypto from 'expo-crypto';
import { secure } from './storage';

const KEY = 'kambus_device_id';
/** A random ID for "trust this device". It identifies this install, not the phone's hardware. */
export async function getDeviceId(): Promise<string> {
  const saved = await secure.get(KEY).catch(() => null);
  if (saved) return saved;
  const id = Crypto.randomUUID();
  await secure.set(KEY, id).catch(() => {});
  return id;
}
