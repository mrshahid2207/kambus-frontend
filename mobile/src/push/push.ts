import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { api } from '../api/client';
import type { Session } from '../session/session';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

async function register(role: Session['role'], deviceToken: string) {
  if (role === 'parent') await api.post('/parent/device-token', { device_token: deviceToken });
  else await api.post('/notifications/device-token', { token: deviceToken, platform: Platform.OS });
}

/**
 * Sends this phone's FCM token to the backend, as the Android app does now.
 * The backend talks to FCM only, so an iPhone (whose raw token is an APNs one)
 * must not register until the backend supports it.
 */
export function usePushRegistration(session: Session | null) {
  useEffect(() => {
    if (!session || Platform.OS !== 'android') return;
    let active = true;
    const { role } = session;
    void (async () => {
      try {
        await Notifications.setNotificationChannelAsync('kambus_alerts', {
          name: 'Bus alerts',
          // eslint-disable-next-line import/namespace -- exported through a types file the rule cannot follow
          importance: Notifications.AndroidImportance.HIGH,
        });
        const { granted } = await Notifications.requestPermissionsAsync();
        if (!granted || !active) return;
        const { data } = await Notifications.getDevicePushTokenAsync();
        if (active && typeof data === 'string') await register(role, data);
      } catch {
        // No Play services or offline: the app still works, and tries again next launch.
      }
    })();
    const sub = Notifications.addPushTokenListener(({ data }) => {
      if (typeof data === 'string') void register(role, data).catch(() => {});
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, [session]);
}

export async function localAlert(title: string, body: string) {
  if (Platform.OS === 'web') return;
  await Notifications.scheduleNotificationAsync({ content: { title, body, sound: true }, trigger: null }).catch(() => {});
}
