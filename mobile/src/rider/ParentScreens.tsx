import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { api } from '../api/client';
import type { Child } from '../api/types';
import { AccountCard } from '../common/AccountCard';
import { busLabel, formatDay } from '../lib/format';
import { isValidPoint } from '../lib/geo';
import KambusMap from '../map/KambusMap';
import type { MapHandle, Pin } from '../map/types';
import { useLive, useSession } from '../session/session';
import { Badge, Button, Card, Empty, ErrorBox, IconButton, Line, Loading, Page, Row, Segmented, T } from '../ui/kit';
import { useLoad } from '../ui/useLoad';
import { C } from '../ui/theme';
import type { RiderStack } from './RiderApp';
import { TravelSheet } from './Travel';

export function ParentHome() {
  const nav = useNavigation<NativeStackNavigationProp<RiderStack>>();
  const { has } = useSession();
  const map = useRef<MapHandle>(null);
  const [travel, setTravel] = useState<Child | null>(null);
  const { data, error, loading, reload, refresh, refreshing } = useLoad(useCallback(async () => (await api.get<{ children: Child[] }>('/parent/my-children')).children, []), 6000);
  useLive(() => void reload());

  const pins = useMemo<Pin[]>(() => {
    const buses = new Map<number, Pin>();
    const list: Pin[] = [];
    for (const c of data ?? []) {
      const stop = { latitude: c.stop_latitude, longitude: c.stop_longitude };
      if (isValidPoint(stop)) list.push({ id: `stop-${c.student_id}`, kind: 'mystop', ...stop, label: `${c.name.split(' ')[0]}: ${c.stop_name ?? 'stop'}` });
      const at = c.bus_status?.location;
      if (c.bus_status?.active_trip && isValidPoint(at)) buses.set(c.bus_status.bus_id, { id: `bus-${c.bus_status.bus_id}`, kind: 'bus', latitude: at.latitude, longitude: at.longitude, label: busLabel(c.bus_status.bus_number) });
    }
    return [...list, ...buses.values()];
  }, [data]);

  if (loading) return <Loading />;
  return (
    <Page onRefresh={refresh} refreshing={refreshing}>
      {error && <ErrorBox message={error} retry={reload} />}
      {data?.length === 0 && <Empty icon="people-outline" title="No children linked yet" text="Ask the school transport office to link your child to this phone number." />}
      {!!pins.length && (
        <View style={{ height: 280, borderRadius: 12, overflow: 'hidden' }}>
          <KambusMap ref={map} pins={pins} fitKey={pins.map((p) => p.id).join()} />
          <View style={{ position: 'absolute', right: 8, bottom: 8, backgroundColor: '#fff', borderRadius: 22 }}><IconButton icon="locate" label="Show everything" onPress={() => map.current?.recenter()} /></View>
        </View>
      )}
      {data?.map((c) => (
        <Card key={c.student_id}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><T semi size={18}>{c.name}</T><T size={13} color={C.muted}>{c.roll_number}</T></View>
            <Badge tone={!c.is_travelling_today ? 'warn' : c.bus_status?.active_trip ? 'ok' : 'info'} text={!c.is_travelling_today ? 'Not travelling' : c.bus_status?.active_trip ? 'Bus running' : 'No trip now'} />
          </Row>
          <T semi>{c.live_status_label}</T>
          <Line label="Bus" value={busLabel(c.bus_status?.bus_number)} />
          <Line label="Stop" value={c.stop_name} />
          <Line label="Boarded" value={c.boarding_scan?.formatted_time} />
          <Line label="Dropped" value={c.drop_scan?.formatted_time} />
          {!!c.bus_status?.driver_phone && <Button small kind="secondary" icon="call-outline" title={`Call driver${c.bus_status.driver_name ? `, ${c.bus_status.driver_name}` : ''}`} onPress={() => void Linking.openURL(`tel:${c.bus_status?.driver_phone}`)} />}
          <Row>
            <Button flex small kind="secondary" title={c.is_travelling_today ? 'Not travelling' : 'Travelling again'} onPress={() => setTravel(c)} />
            {has('temporary_stop_change') && !!c.stop_id && <Button flex small kind="secondary" title="Change stop" onPress={() => nav.navigate('StopChange', { studentId: c.student_id })} />}
          </Row>
        </Card>
      ))}
      {travel && <TravelSheet open status={{ status: travel.is_travelling_today ? 'travelling' : 'not_travelling' }} studentId={travel.student_id} name={travel.name} onClose={() => setTravel(null)} onChanged={reload} />}
    </Page>
  );
}

interface History { children: { student_id: number; student_name: string; events: { id: number; date: string; time: string; direction: string; bus_number: string }[] }[] }

export function ParentHistory() {
  const [days, setDays] = useState(7);
  const [child, setChild] = useState(0);
  const { data, error, loading, reload, refresh, refreshing } = useLoad(useCallback(() => api.get<History>('/parent/trip-history', { days: 90 }), []));
  const since = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return d.toLocaleDateString('en-CA');
  }, [days]);
  const events = (data?.children ?? [])
    .filter((c) => !child || c.student_id === child)
    .flatMap((c) => c.events.map((e) => ({ ...e, name: c.student_name })))
    .filter((e) => e.date > since)
    .sort((a, b) => b.id - a.id);
  return (
    <Page onRefresh={refresh} refreshing={refreshing}>
      <Segmented value={days} onChange={setDays} options={[{ value: 7, label: '7 days' }, { value: 30, label: '30 days' }, { value: 90, label: '90 days' }]} />
      {(data?.children.length ?? 0) > 1 && <Segmented value={child} onChange={setChild} options={[{ value: 0, label: 'All' }, ...data!.children.map((c) => ({ value: c.student_id, label: c.student_name.split(' ')[0] }))]} />}
      {loading && <Loading />}
      {error && <ErrorBox message={error} retry={reload} />}
      {data && !events.length && <Empty icon="time-outline" title="No trips in this period" />}
      {events.map((e) => (
        <Card key={e.id}>
          <Row style={{ justifyContent: 'space-between' }}><T semi>{e.name}</T><Badge tone={e.direction === 'boarding' ? 'ok' : 'info'} text={e.direction === 'boarding' ? 'Boarded' : 'Dropped'} /></Row>
          <T color={C.muted}>{`${formatDay(e.date)}, ${e.time} · ${busLabel(e.bus_number)}`}</T>
        </Card>
      ))}
    </Page>
  );
}

export const ParentAccount = () => <Page><AccountCard /></Page>;
