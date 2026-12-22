import { useCallback } from 'react';
import { Pressable, View } from 'react-native';
import { api } from '../api/client';
import type { AppNotification } from '../api/types';
import { formatDateTime } from '../lib/format';
import { useLive, useSession } from '../session/session';
import { Button, Card, Empty, ErrorBox, Loading, Page, Row, T } from '../ui/kit';
import { useLoad } from '../ui/useLoad';
import { C } from '../ui/theme';

interface Feed { notifications: AppNotification[]; unread_count: number }

export function NotificationsScreen() {
  const { session } = useSession();
  const parent = session?.role === 'parent';
  const { data, error, loading, reload, refresh, refreshing, setData } = useLoad(
    useCallback(() => api.get<Feed>(parent ? '/parent/notifications' : '/notifications', { limit: 50 }), [parent]),
  );
  useLive(() => void reload());
  const mark = (id: number | null) => {
    setData((d) => d && {
      unread_count: id === null ? 0 : Math.max(0, d.unread_count - 1),
      notifications: d.notifications.map((n) => (id === null || n.id === id ? { ...n, is_read: true } : n)),
    });
    void api.patch(id === null ? '/notifications/read-all' : `/notifications/${id}/read`).catch(() => void reload());
  };
  return (
    <Page onRefresh={refresh} refreshing={refreshing}>
      {loading && <Loading />}
      {error && <ErrorBox message={error} retry={reload} />}
      {!parent && !!data?.unread_count && <Button small kind="secondary" title="Mark all as read" onPress={() => mark(null)} />}
      {data?.notifications.length === 0 && <Empty icon="notifications-outline" title="No notifications yet" />}
      {data?.notifications.map((n) => {
        const unread = !parent && !n.is_read;
        return (
          <Pressable key={`${n.type}-${n.id}`} accessibilityRole={unread ? 'button' : undefined} accessibilityHint={unread ? 'Marks as read' : undefined} disabled={!unread} onPress={() => mark(n.id)}>
            <Card>
              <Row style={{ alignItems: 'flex-start' }}>
                {unread && <View style={{ width: 9, height: 9, borderRadius: 5, marginTop: 6, backgroundColor: C.danger }} />}
                <T semi style={{ flex: 1 }}>{n.title}</T>
              </Row>
              <T>{n.message}</T>
              <T size={12} color={C.muted}>{formatDateTime(n.created_at)}</T>
            </Card>
          </Pressable>
        );
      })}
    </Page>
  );
}
