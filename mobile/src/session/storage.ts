import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * The login token lives in the phone's keystore. Web exists only as a
 * development preview of the screens, and has no keystore.
 */
const web = Platform.OS === 'web';
// The driver's location task must read the token while the phone is locked.
const options = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export const secure = {
  get: (key: string) => (web ? AsyncStorage.getItem(key) : SecureStore.getItemAsync(key, options)),
  set: (key: string, value: string) => (web ? AsyncStorage.setItem(key, value) : SecureStore.setItemAsync(key, value, options)),
  remove: (key: string) => (web ? AsyncStorage.removeItem(key) : SecureStore.deleteItemAsync(key, options)),
};

export async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
export const writeJson = (key: string, value: unknown) => AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {});
export const removeKey = (key: string) => AsyncStorage.removeItem(key).catch(() => {});
