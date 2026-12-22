import { useNavigation } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { api } from '../../api/client';
import type { Campus, College } from '../../api/types';
import { busLabel, formatDateTime, humanize, parseServerTime } from '../../lib/format';
import { isValidPoint } from '../../lib/geo';
import KambusMap from '../../map/KambusMap';
import type { MapHandle, Pin } from '../../map/types';
import { useLive, useSession } from '../../session/session';
import { notify } from '../../ui/feedback';
import { Select } from '../../ui/inputs';
import { Badge, Button, Card, Empty, ErrorBox, IconButton, Line, Loading, Page, Row, T } from '../../ui/kit';
import { useLoad } from '../../ui/useLoad';
import { C } from '../../ui/theme';
import { fetchList, ListPage, useAction } from './crud';
import type { Bus } from './data';

interface Dash {
  total_buses: number; active_buses: number; total_drivers: number; total_students: number; students_travelling_today: number; total_routes: number; total_stops: number;
  active_trips: { trip_id: number; trip_type: string; bus_number: string; driver_name: string; route_name: string; started_at: string }[];
  recent_completed_trips: { trip_id: number; trip_type: string; bus_number: string; driver_name: string; ended_at: string }[];
}

/** Platform super admins have no campus of their own, so they choose which one to look at. */
export function CampusPicker() {
  const { isPlatformAdmin, campusId, setCampusId } = useSession();
  const [campuses, setCampuses] = useState<Campus[]>([]);
  useEffect(() => {
    if (isPlatformAdmin) fetchList<Campus>('/super-admin/campuses', 'campuses').then(setCampuses).catch(() => {});
  }, [isPlatformAdmin]);
  if (!isPlatformAdmin) return null;
  return <Select label="Campus" value={campusId} placeholder="Choose a campus" onChange={(v) => setCampusId(v === null ? null : Number(v))} options={campuses.map((c) => ({ value: c.id, label: c.name }))} />;
}

export function DashboardScreen() {
  const { campusId, isPlatformAdmin } = useSession();
  const waiting = isPlatformAdmin && !campusId;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { data, error, loading, reload, refresh, refreshing } = useLoad(useCallback(async () => (waiting ? null : api.get<Dash>('/admin/dashboard')), [waiting, campusId]), 30_000);
  useEffect(() => void reload(), [campusId, reload]);
  useLive((e) => {
    if (/^(bus_breakdown|emergency_sos|detour_alert)$/.test(e.type)) {
      notify(e.type === 'detour_alert' ? 'warn' : 'danger', e.title ?? 'Alert', e.message);
      void reload();
    }
  });
  return (
    <Page onRefresh={refresh} refreshing={refreshing}>
      <CampusPicker />
      {waiting && <Empty icon="business-outline" title="Choose a campus to begin" />}
      {!waiting && loading && <Loading />}
      {error && <ErrorBox message={error} retry={reload} />}
      {data && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Stat n={data.active_trips.length} label="Trips running" />
            <Stat n={data.students_travelling_today} label="Travelling today" />
            <Stat n={`${data.active_buses}/${data.total_buses}`} label="Buses in service" />
            <Stat n={data.total_students} label="Students" />
            <Stat n={data.total_drivers} label="Drivers" />
            <Stat n={data.total_stops} label={`Stops on ${data.total_routes} routes`} />
          </View>
          <Card>
            <T semi>Running now</T>
            {!data.active_trips.length && <T color={C.muted}>No trips are running.</T>}
            {data.active_trips.map((t) => <View key={t.trip_id}><T semi>{`${busLabel(t.bus_number)} · ${humanize(t.trip_type)}`}</T><T size={13} color={C.muted}>{`${t.driver_name}, ${t.route_name}, since ${formatDateTime(t.started_at)}`}</T></View>)}
          </Card>
          {!!data.recent_completed_trips?.length && (
            <Card>
              <T semi>Finished recently</T>
              {data.recent_completed_trips.map((t) => <View key={t.trip_id}><T>{`${busLabel(t.bus_number)} · ${humanize(t.trip_type)}`}</T><T size={13} color={C.muted}>{`${t.driver_name}, ${formatDateTime(t.ended_at)}`}</T></View>)}
            </Card>
          )}
        </>
      )}
    </Page>
  );
}
const Stat = ({ n, label }: { n: number | string; label: string }) => (
  <Card style={{ flexGrow: 1, flexBasis: '46%', gap: 0 }}><T semi size={26}>{n}</T><T size={13} color={C.muted}>{label}</T></Card>
);

const STALE_MS = 2 * 60_000;
export function LiveMapScreen() {
  const map = useRef<MapHandle>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const { data, error, loading, reload } = useLoad(useCallback(async () => ({ ...(await api.get<{ college: College; buses: Bus[] }>('/admin/live-tracking')), at: Date.now() }), []), 6000);
  const buses = useMemo(() => (data?.buses ?? []).filter((b) => b.has_active_trip && isValidPoint(b.latest_location)), [data]);
  const pins = useMemo<Pin[]>(() => [
    ...(data ? [{ id: 'college', kind: 'college' as const, latitude: data.college.latitude, longitude: data.college.longitude, label: data.college.name ?? 'College' }] : []),
    ...buses.map((b) => ({
      id: String(b.bus_id), kind: 'bus' as const, latitude: b.latest_location!.latitude, longitude: b.latest_location!.longitude, label: b.bus_number,
      dim: data!.at - (parseServerTime(b.latest_location!.timestamp)?.getTime() ?? 0) > STALE_MS,
    })),
  ], [data, buses]);
  const bus = buses.find((b) => b.bus_id === picked);
  if (loading) return <Loading />;
  return (
    <View style={{ flex: 1 }}>
      <KambusMap ref={map} pins={pins} fitKey={`${buses.length}`} onPinPress={(id) => setPicked(Number(id) || null)} />
      <View style={{ position: 'absolute', left: 12, right: 12, bottom: 12, gap: 8 }}>
        <View style={{ alignSelf: 'flex-end', backgroundColor: '#fff', borderRadius: 22 }}><IconButton icon="locate" label="Show all buses" onPress={() => map.current?.recenter()} /></View>
        {error && <ErrorBox message={error} retry={reload} />}
        <Card>
          {bus ? (
            <>
              <T semi>{`${busLabel(bus.bus_number)} · ${humanize(bus.trip_type)}`}</T>
              <Line label="Driver" value={bus.driver_name} />
              <Line label="Speed" value={bus.latest_location?.speed != null ? `${bus.latest_location.speed} km/h` : 'Unknown'} />
              <Line label="Last seen" value={formatDateTime(bus.latest_location?.timestamp)} />
              {!!bus.driver_phone && <Button small kind="secondary" icon="call-outline" title="Call driver" onPress={() => void Linking.openURL(`tel:${bus.driver_phone}`)} />}
            </>
          ) : <T>{buses.length ? `${buses.length} ${buses.length === 1 ? 'bus is' : 'buses are'} live. Tap one for details.` : 'No buses are sending a location right now.'}</T>}
        </Card>
      </View>
    </View>
  );
}

interface Alert {
  id: number; type: string; title: string; message: string; is_read: boolean; bus_id: number | null; bus_number: string | null; driver_name: string | null; driver_phone: string | null;
  latitude: number | null; longitude: number | null; reassigned_count: number | null; shortfall_count: number | null; created_at: string;
}
const loadAlerts = () => fetchList<Alert>('/admin/alerts', 'alerts');
export function AlertsScreen() {
  return <ListPage<Alert> load={loadAlerts} id={(a) => a.id} empty="No alerts" pollMs={20_000} render={(a, reload) => <AlertRow alert={a} reload={reload} />} />;
}
function AlertRow({ alert: a, reload }: { alert: Alert; reload: () => void }) {
  const nav = useNavigation<{ navigate: (s: string, p?: object) => void }>();
  const [busy, act] = useAction(reload);
  const serious = a.type === 'bus_breakdown' || a.type === 'emergency_sos';
  return (
    <>
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><T semi style={{ flex: 1 }}>{a.title}</T><Badge tone={serious ? 'danger' : a.type === 'detour_alert' ? 'warn' : 'info'} text={humanize(a.type)} /></Row>
      <T>{a.message}</T>
      <T size={12} color={C.muted}>{[a.bus_number && busLabel(a.bus_number), a.driver_name, formatDateTime(a.created_at)].filter(Boolean).join(' · ')}</T>
      {a.reassigned_count != null && <T>{`${a.reassigned_count} students moved to other buses${a.shortfall_count ? `, ${a.shortfall_count} still need one` : ''}.`}</T>}
      <Row style={{ flexWrap: 'wrap' }}>
        {!!a.driver_phone && <Button small kind="secondary" icon="call-outline" title="Driver" onPress={() => void Linking.openURL(`tel:${a.driver_phone}`)} />}
        {a.latitude != null && a.longitude != null && <Button small kind="secondary" icon="map-outline" title="Place" onPress={() => void Linking.openURL(`https://maps.google.com/?q=${a.latitude},${a.longitude}`)} />}
        {!!a.shortfall_count && !!a.bus_id && <Button small title="Send a replacement" onPress={() => nav.navigate('BusChanges', { source: a.bus_id })} />}
        {!a.is_read && <Button small kind="secondary" title="Acknowledge" disabled={busy} onPress={() => act({ call: () => api.post(`/admin/alerts/${a.id}/acknowledge`), done: 'Acknowledged' })} />}
      </Row>
    </>
  );
}
