import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { api } from '../../api/client';
import { busLabel, formatDay } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Field, Line, Loading, Page, Row, T } from '../../ui/kit';
import { useBusy, useLoad } from '../../ui/useLoad';
import { C, Tone } from '../../ui/theme';
import type { Bus, Driver, RouteRow, StopRow, Student } from './data';

interface Today {
  date: string;
  students_summary: { total_registered: number; travelling_today: number; not_travelling_today: number };
  trips_summary: { active_now: number; completed_today: number };
  active_buses: Bus[]; not_started_buses: Bus[]; offline_buses: Bus[]; deactivated_buses: Bus[];
}
export function TodayScreen() {
  const { data, error, reload, refresh, refreshing } = useLoad(useCallback(() => api.get<Today>('/admin/today-operations'), []), 30_000);
  if (!data) return <Page>{error ? <ErrorBox message={error} retry={reload} /> : <Loading />}</Page>;
  const groups: [string, Bus[], Tone][] = [['On a trip', data.active_buses, 'ok'], ['Not started', data.not_started_buses, 'warn'], ['Offline', data.offline_buses, 'danger'], ['Deactivated', data.deactivated_buses, 'info']];
  return (
    <Page onRefresh={refresh} refreshing={refreshing}>
      <Card>
        <T semi>{formatDay(data.date)}</T>
        <Line label="Trips finished" value={data.trips_summary.completed_today} />
        <Line label="Students not travelling" value={data.students_summary.not_travelling_today} />
      </Card>
      {groups.filter(([, buses]) => buses.length).map(([title, buses, tone]) => (
        <Card key={title}>
          <Row style={{ justifyContent: 'space-between' }}><T semi>{title}</T><Badge text={String(buses.length)} tone={tone} /></Row>
          {buses.map((b) => <Line key={b.bus_id} label={busLabel(b.bus_number)} value={b.driver_name ?? 'No driver'} />)}
        </Card>
      ))}
    </Page>
  );
}

interface Found { buses: Bus[]; drivers: Driver[]; students: Student[]; routes: RouteRow[]; stops: StopRow[] }
export function SearchScreen() {
  const [text, setText] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState('');
  const [busy, run] = useBusy();
  const search = () => run(async () => {
    if (!text.trim()) return;
    try {
      setFound(await api.get<Found>('/admin/search', { q: text.trim() }));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  });
  const rows: [string, string, string][] = found ? [
    ...found.buses.map((b): [string, string, string] => ['Bus', busLabel(b.bus_number), [b.route_name, b.driver_name].filter(Boolean).join(' · ')]),
    ...found.drivers.map((d): [string, string, string] => ['Driver', d.name, [d.driver_code, d.phone].join(' · ')]),
    ...found.students.map((s): [string, string, string] => ['Student', s.name, [s.roll_number, s.bus_number && busLabel(s.bus_number), s.stop_name].filter(Boolean).join(' · ')]),
    ...found.routes.map((r): [string, string, string] => ['Route', r.name, `${r.stops.length} stops`]),
    ...found.stops.map((s): [string, string, string] => ['Stop', s.name, s.route_name ?? '']),
  ] : [];
  return (
    <Page>
      <Field label="Name, roll number, bus, route or stop" value={text} onChangeText={setText} autoCorrect={false} onSubmitEditing={search} returnKeyType="search" />
      <Button title="Search" icon="search" busy={busy} disabled={!text.trim()} onPress={search} />
      {!!error && <ErrorBox message={error} retry={search} />}
      {found && !rows.length && <Empty title="Nothing found" />}
      {rows.map(([kind, name, detail], i) => <Card key={i}><Row><View style={{ flex: 1 }}><T semi>{name}</T><T size={13} color={C.muted}>{detail}</T></View><Badge text={kind} /></Row></Card>)}
    </Page>
  );
}
