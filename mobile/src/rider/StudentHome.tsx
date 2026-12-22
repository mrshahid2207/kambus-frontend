import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { api } from '../api/client';
import type { Allotment, AppNotification, TravelStatus, WaitStatus } from '../api/types';
import { BusState } from '../lib/busEta';
import { formatDistance } from '../lib/geo';
import { busLabel, formatDay, parseServerTime } from '../lib/format';
import KambusMap from '../map/KambusMap';
import type { MapHandle, Pin } from '../map/types';
import { useLive, useSession } from '../session/session';
import { notify } from '../ui/feedback';
import { Badge, Button, Card, Empty, ErrorBox, Icon, IconButton, Loading, Page, Row, T, Tile } from '../ui/kit';
import { useLoad } from '../ui/useLoad';
import { C, Tone } from '../ui/theme';
import { MissedBusSheet } from './MissedBus';
import { OnboardingGate } from './Onboarding';
import { parsePayload, Poll, PollCard } from './Polls';
import { TravelSheet } from './Travel';
import { useStudentBus } from './useStudentBus';
import { WaitSheet } from './Wait';
import type { RiderStack } from './RiderApp';

const TONE_FOR: Record<BusState, Tone> = { ended: 'info', offline: 'warn', locating: 'info', live: 'ok', waiting: 'ok', arriving: 'ok', passed: 'warn' };
const STATE_LABEL: Record<BusState, string> = { ended: 'No trip', offline: 'Offline', locating: 'Locating', live: 'Live', waiting: 'Waiting', arriving: 'Arriving', passed: 'Passed' };
const ALERTS = ['emergency_sos', 'detour_alert', 'bus_breakdown'];
const ALERT_MAX_AGE = 30 * 60_000;
type Sheets = 'missed' | 'wait' | 'travel' | null;

export function StudentHome() {
  const nav = useNavigation<NativeStackNavigationProp<RiderStack>>();
  const { has } = useSession();
  const map = useRef<MapHandle>(null);
  const [sheet, setSheet] = useState<Sheets>(null);
  const live = useStudentBus();
  const canWait = has('wait_request');

  const extra = useLoad(
    useCallback(async () => {
      const [travel, allotment, feed, wait] = await Promise.all([
        api.get<TravelStatus>('/student/travel-status'),
        api.get<Allotment>('/student/missed-bus/allotment').catch(() => ({ active: false }) as Allotment),
        api.get<{ notifications: AppNotification[]; unread_count: number }>('/notifications', { limit: 30 }),
        canWait ? api.get<WaitStatus>('/student/wait-request/status').catch(() => null) : null,
      ]);
      const cutoff = Date.now() - ALERT_MAX_AGE;
      const alertIds = feed.notifications.filter((n) => ALERTS.includes(n.type) && (parseServerTime(n.created_at)?.getTime() ?? 0) > cutoff).map((n) => n.id);
      return { travel, allotment, feed, wait, alertIds };
    }, [canWait]),
    15_000,
  );
  const reloadAll = () => {
    void live.reloadAll();
    void extra.reload();
  };
  useLive((e) => {
    if (/^(wait_|trip_|emergency|detour|bus_breakdown)/.test(e.type) && e.title) notify(/rejected|sos|detour|breakdown/.test(e.type) ? 'warn' : 'info', e.title, e.message);
    void extra.reload();
  });

  const { bus, stop, route, eta, line } = live.data ?? { bus: null, stop: null, route: null, eta: null, line: [] };
  const { travel, allotment, feed, wait } = extra.data ?? { travel: null, allotment: null, feed: null, wait: null };
  const away = travel?.status === 'not_travelling';
  const unread = (feed?.notifications ?? []).filter((n) => !n.is_read);
  const polls: Poll[] = unread.filter((n) => n.type === 'driver_complaint_poll').map((n) => ({ notificationId: n.id, message: n.message, ...parsePayload(n.payload) })).filter((p) => p.complaint_id);
  const alerts = unread.filter((n) => extra.data?.alertIds.includes(n.id));

  const pins = useMemo<Pin[]>(() => {
    const list: Pin[] = (route?.stops ?? []).filter((s) => s.stop_id !== stop?.stop_id).map((s) => ({ id: `s${s.stop_id}`, kind: 'stop', latitude: s.latitude, longitude: s.longitude, label: s.name }));
    if (route) list.push({ id: 'college', kind: 'college', ...route.college_location, label: route.college_location.name });
    if (stop) list.push({ id: 'mine', kind: 'mystop', latitude: stop.latitude, longitude: stop.longitude, label: stop.stop_name });
    if (eta?.position && bus) list.push({ id: 'bus', kind: 'bus', ...eta.position, label: busLabel(bus.bus_number), dim: eta.state === 'offline' });
    return list;
  }, [route, stop, eta, bus]);

  const dismiss = (id: number) => {
    extra.setData((d) => d && { ...d, feed: { ...d.feed, notifications: d.feed.notifications.map((n) => (n.id === id ? { ...n, is_read: true } : n)) } });
    void api.patch(`/notifications/${id}/read`).catch(() => {});
  };

  if (live.loading) return <Loading />;
  return (
    <Page onRefresh={async () => { await Promise.all([live.refresh(), extra.reload()]); }} refreshing={live.refreshing}>
      <OnboardingGate onDone={reloadAll} />
      {live.error && <ErrorBox message={live.error} retry={live.reload} />}
      {alerts.map((n) => (
        <Card key={n.id} tone={n.type === 'detour_alert' ? 'warn' : 'danger'}>
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1, gap: 4 }}><T semi>{n.title}</T><T>{n.message}</T></View>
            <IconButton icon="close" label="Dismiss alert" onPress={() => dismiss(n.id)} />
          </Row>
        </Card>
      ))}
      {!away && polls[0] && <PollCard key={polls[0].notificationId} poll={polls[0]} more={polls.length - 1} onDone={() => dismiss(polls[0].notificationId)} />}

      {away && (
        <Card tone="warn">
          <T semi>You are marked as not travelling</T>
          {!!travel?.end_date && <T>{travel.start_date === travel.end_date ? formatDay(travel.end_date) : `${formatDay(travel.start_date)} to ${formatDay(travel.end_date)}`}</T>}
          <Button small kind="secondary" title="Change" onPress={() => setSheet('travel')} />
        </Card>
      )}

      {!live.error && !bus && <Card><Empty icon="bus-outline" title="No bus assigned yet" text="Your transport office will assign one. Pull down to check again." /></Card>}
      {bus && eta && (
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <T semi>{busLabel(bus.bus_number)}</T>
            <Badge text={STATE_LABEL[eta.state]} tone={TONE_FOR[eta.state]} />
          </Row>
          <View accessibilityLiveRegion="polite">
            <T semi size={28}>{eta.headline}</T>
            <T color={C.muted}>{[eta.detail, eta.distance !== null && eta.minutes ? `${formatDistance(eta.distance)} by road` : ''].filter(Boolean).join(' · ')}</T>
          </View>
          <View style={{ height: 300, borderRadius: 10, overflow: 'hidden' }}>
            <KambusMap ref={map} pins={pins} line={line} fitKey={`${bus.bus_id}-${stop?.stop_id}-${!!eta.position}`} />
            <View style={{ position: 'absolute', right: 8, bottom: 8, backgroundColor: '#fff', borderRadius: 22 }}>
              <IconButton icon="locate" label="Show my bus and stop" onPress={() => map.current?.recenter()} />
            </View>
          </View>
          <Row>
            <Icon name="location-outline" color={C.muted} />
            <View style={{ flex: 1 }}>
              <T semi>{stop?.stop_name ?? 'No stop chosen'}</T>
              <T size={13} color={C.muted}>{stop?.is_temporary ? `Temporary stop until ${formatDay(stop.temporary_end_date)}` : bus.route_name ?? ''}</T>
            </View>
          </Row>
          {bus.alternative_bus && <T size={13} color={C.warn}>{`Replacement for ${busLabel(bus.original_bus_number)}`}</T>}
          {!!bus.driver_name && (
            <Row>
              <Icon name="person-outline" color={C.muted} />
              <T style={{ flex: 1 }}>{bus.driver_name}</T>
              {!!bus.driver_phone && <Button small kind="secondary" icon="call-outline" title="Call driver" onPress={() => void Linking.openURL(`tel:${bus.driver_phone}`)} />}
            </Row>
          )}
          <Row style={{ flexWrap: 'wrap' }}>
            <T size={13} color={C.muted}>Tell me to leave</T>
            {[0, 5, 10, 15].map((m) => (
              <Pressable key={m} accessibilityRole="radio" accessibilityLabel={m ? `${m} minutes before` : 'Off'} accessibilityState={{ checked: live.lead === m }} onPress={() => live.setLead(m)}
                style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: live.lead === m ? C.navy : 'transparent' }}>
                <T semi={live.lead === m} size={13}>{m ? `${m} min` : 'Off'}</T>
              </Pressable>
            ))}
          </Row>
          {live.lead > 0 && <T size={12} color={C.muted}>Works while KAMBUS is open.</T>}
        </Card>
      )}

      {bus && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <Tile icon="qr-code-outline" title="My pass" onPress={() => nav.navigate('Pass')} />
          {canWait && <Tile icon="hand-left-outline" title={wait?.status && ['pending', 'accepted', 'waiting'].includes(wait.status) ? 'Wait requested' : 'Ask bus to wait'} disabled={away} onPress={() => setSheet('wait')} />}
          <Tile icon="swap-horizontal-outline" title={allotment?.active ? 'Replacement bus' : 'I missed my bus'} disabled={away} onPress={() => setSheet('missed')} />
          <Tile icon="calendar-outline" title={away ? 'I am travelling' : 'Not travelling'} onPress={() => setSheet('travel')} />
          {has('temporary_stop_change') && <Tile icon="location-outline" title="Change stop" onPress={() => nav.navigate('StopChange')} />}
          <Tile icon="flag-outline" title="Report a problem" disabled={away} onPress={() => nav.navigate('Complaint')} />
        </View>
      )}
      <MissedBusSheet open={sheet === 'missed'} allotment={allotment} onClose={() => setSheet(null)} onChanged={reloadAll} />
      {canWait && <WaitSheet open={sheet === 'wait'} status={wait} onClose={() => setSheet(null)} onChanged={extra.reload} />}
      <TravelSheet open={sheet === 'travel'} status={travel} onClose={() => setSheet(null)} onChanged={reloadAll} />
    </Page>
  );
}
