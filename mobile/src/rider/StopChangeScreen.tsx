import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { api } from '../api/client';
import type { BusRoute, MyRoute, TripType } from '../api/types';
import { busLabel, formatDay, humanize, isoDate } from '../lib/format';
import type { Point } from '../lib/geo';
import KambusMap from '../map/KambusMap';
import type { Pin } from '../map/types';
import { confirm, notify, notifyError } from '../ui/feedback';
import { Choice, DateField, Select } from '../ui/inputs';
import { Badge, Button, Card, ErrorBox, Field, Line, Loading, Page, Row, Segmented, T } from '../ui/kit';
import { useBusy, useLoad } from '../ui/useLoad';
import { C } from '../ui/theme';

type Pick = { stop_id: number; name: string } | (Point & { stop_id?: undefined; name: string });
interface Candidate { bus_id: number; bus_number: string; route_name?: string | null; is_recommended?: boolean; left_college?: boolean }
interface RouteCheck { on_route: boolean; message: string; candidate_buses: Candidate[] }
interface Temporary { active?: boolean; scheduled?: boolean; pending_approval?: boolean; request_id?: number; temporary_stop_name?: string; start_date?: string; end_date?: string; target_bus_number?: string | null }
interface Permanent { has_request: boolean; status: string | null; can_cancel?: boolean; is_pending?: boolean; is_rejected?: boolean; desired_stop_name?: string; morning_stop_name?: string; effective_date?: string; admin_notes?: string | null }
const TRIPS: TripType[] = ['morning', 'evening'];

/** Temporary or permanent stop change, for a student or (with studentId) a parent's child. */
export function StopChangeScreen({ route }: { route: { params?: { studentId?: number } } }) {
  const studentId = route.params?.studentId;
  const today = isoDate(new Date());
  const [mode, setMode] = useState<'temporary' | 'permanent'>('temporary');
  const [trip, setTrip] = useState<TripType>('morning');
  const [picks, setPicks] = useState<Partial<Record<TripType, Pick>>>({});
  const [checks, setChecks] = useState<Partial<Record<TripType, RouteCheck | string>>>({});
  const [busId, setBusId] = useState<number | null>(null);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [reason, setReason] = useState('');
  const [busy, run] = useBusy();

  const query = useMemo(() => ({ student_id: studentId }), [studentId]);
  const { data, error, loading, reload } = useLoad(
    useCallback(async () => {
      const [mine, all, temporary, permanent] = await Promise.all([
        api.get<MyRoute>('/student/my-route-stops', query),
        api.get<{ buses: BusRoute[] }>('/student/all-bus-routes', query),
        api.get<Temporary>('/student/temporary-stop-change', query),
        api.get<Permanent>('/student/permanent-stop-change', query),
      ]);
      return { mine, all, temporary, permanent };
    }, [query]),
  );

  const stops = useMemo(() => {
    const seen = new Map<number, { id: number; name: string; detail: string; at: Record<TripType, Point> }>();
    for (const b of data?.all.buses ?? []) {
      for (const s of b.stops) {
        const morning = { latitude: s.morning_latitude ?? s.latitude, longitude: s.morning_longitude ?? s.longitude };
        const at = { morning, evening: { latitude: s.evening_latitude ?? morning.latitude, longitude: s.evening_longitude ?? morning.longitude } };
        if (!seen.has(s.stop_id)) seen.set(s.stop_id, { id: s.stop_id, name: s.name, detail: busLabel(b.bus_number), at });
      }
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [data]);

  const location = (p: Pick) => (p.stop_id !== undefined ? { stop_id: p.stop_id } : { latitude: p.latitude, longitude: p.longitude, address: p.name });
  const picked = picks[trip];
  const choose = (p: Pick) => {
    setPicks((x) => ({ ...x, [trip]: p }));
    setChecks((x) => ({ ...x, [trip]: undefined }));
    setBusId(null);
  };
  const checkRoute = useCallback(async (which: TripType, p: Pick, isCurrent: () => boolean) => {
    const result = await api.post<RouteCheck>('/student/temporary-stop-change/check-route', { ...location(p), trip_type: which, student_id: studentId ?? null }).catch((e: Error) => e.message);
    if (isCurrent()) setChecks((x) => ({ ...x, [which]: result }));
  }, [studentId]);
  useEffect(() => {
    if (!picked) return;
    let current = true;
    void checkRoute(trip, picked, () => current);
    return () => {
      current = false;
    };
  }, [picked, trip, checkRoute]);

  const chosen = TRIPS.filter((x) => picks[x]);
  const results = chosen.map((x) => checks[x]);
  const checked = chosen.length > 0 && results.every((r): r is RouteCheck => typeof r === 'object');
  const offRoute = checked ? (results as RouteCheck[]).filter((r) => !r.on_route) : [];
  // One bus must serve every off-route stop that was picked.
  const candidates = offRoute.length ? offRoute[0].candidate_buses.filter((c) => offRoute.every((r) => r.candidate_buses.some((x) => x.bus_id === c.bus_id))) : [];
  const ready = checked && (!offRoute.length || busId !== null) && (mode === 'permanent' || end >= start);

  const submit = () =>
    run(async () => {
      const body = {
        ...(picks.morning ? { morning_location: location(picks.morning) } : {}),
        ...(picks.evening ? { evening_location: location(picks.evening) } : {}),
        target_bus_id: offRoute.length ? busId : null,
        student_id: studentId ?? null,
      };
      try {
        if (mode === 'temporary') {
          const r = await api.post<{ status: string; warning?: string; notice?: string }>('/student/temporary-stop-change', { ...body, start_date: start, end_date: end });
          const note = r.warning ?? r.notice;
          notify(r.warning ? 'warn' : 'ok', r.status === 'pending_admin_approval' ? 'Sent for approval' : 'Stop changed', note ?? (r.status === 'pending_admin_approval' ? 'Your transport office has to approve this.' : `${formatDay(start)} to ${formatDay(end)}`));
        } else {
          const r = await api.post<{ message: string }>('/student/permanent-stop-change', { ...body, effective_date: start, reason: reason.trim() || null });
          notify('ok', 'Sent for approval', r.message);
        }
        setPicks({});
        setChecks({});
        setBusId(null);
        void reload();
      } catch (e) {
        notifyError('Request not sent', e);
      }
    });
  const cancel = (kind: 'temporary' | 'permanent') =>
    run(async () => {
      if (!(await confirm({ title: 'Cancel this stop change?', message: 'The original stop will be used again.', ok: 'Cancel change', cancel: 'Keep it', danger: true }))) return;
      try {
        await api.del(`/student/${kind}-stop-change`, { ...query, ...(kind === 'temporary' ? { request_id: data?.temporary.request_id } : {}) });
        notify('ok', 'Stop change cancelled');
        void reload();
      } catch (e) {
        notifyError('Could not cancel', e);
      }
    });

  const pins = useMemo<Pin[]>(() => {
    const list: Pin[] = stops.map((s) => ({ id: `s${s.id}`, kind: 'stop', ...s.at[trip], label: s.name }));
    if (picked) {
      const at = picked.stop_id !== undefined ? stops.find((s) => s.id === picked.stop_id)?.at[trip] : picked;
      if (at) list.push({ id: 'picked', kind: 'picked', latitude: at.latitude, longitude: at.longitude, label: picked.name });
    }
    return list;
  }, [stops, picked, trip]);

  if (loading) return <Loading />;
  if (!data) return <Page><ErrorBox message={error ?? ''} retry={reload} /></Page>;
  const { temporary: tmp, permanent: perm } = data;
  const hasTemporary = tmp.active || tmp.scheduled || tmp.pending_approval;
  const openPermanent = perm.has_request && perm.can_cancel;
  const check = checks[trip];
  return (
    <Page>
      <Segmented value={mode} onChange={setMode} options={[{ value: 'temporary', label: 'For some days' }, { value: 'permanent', label: 'Permanently' }]} />
      {mode === 'temporary' && hasTemporary && (
        <Card>
          <Badge tone={tmp.active ? 'ok' : 'warn'} text={tmp.active ? 'Active' : tmp.pending_approval ? 'Waiting for approval' : 'Scheduled'} />
          <T semi>{tmp.temporary_stop_name}</T>
          <T color={C.muted}>{`${formatDay(tmp.start_date)} to ${formatDay(tmp.end_date)}${tmp.target_bus_number ? ` · ${busLabel(tmp.target_bus_number)}` : ''}`}</T>
          <Button small kind="secondary" title="Cancel this change" disabled={busy} onPress={() => cancel('temporary')} />
        </Card>
      )}
      {mode === 'permanent' && perm.has_request && (
        <Card>
          <Badge tone={perm.is_pending ? 'warn' : perm.is_rejected ? 'danger' : 'ok'} text={perm.is_pending ? 'Waiting for approval' : humanize(perm.status)} />
          <Line label="New stop" value={perm.desired_stop_name ?? perm.morning_stop_name} />
          <Line label="Starts" value={formatDay(perm.effective_date)} />
          {!!perm.admin_notes && <T>{perm.admin_notes}</T>}
          {openPermanent && <Button small kind="secondary" title="Cancel request" disabled={busy} onPress={() => cancel('permanent')} />}
        </Card>
      )}
      {!(mode === 'permanent' && openPermanent) && (
        <>
          <T color={C.muted}>Pick a stop for the morning, the evening, or both. A trip you leave empty keeps its usual stop.</T>
          <Segmented value={trip} onChange={setTrip} options={[{ value: 'morning', label: picks.morning ? 'Morning ✓' : 'Morning' }, { value: 'evening', label: picks.evening ? 'Evening ✓' : 'Evening' }]} />
          <Select label="Stop" value={picked?.stop_id} placeholder={picked ? picked.name : 'Choose from the list'} options={stops.map((s) => ({ value: s.id, label: s.name, detail: s.detail }))}
            onChange={(v) => { const s = stops.find((x) => x.id === v); if (s) choose({ stop_id: s.id, name: s.name }); }} />
          <T size={13} color={C.muted}>Or tap the map to choose any point on the road.</T>
          <View style={{ height: 300, borderRadius: 12, overflow: 'hidden' }}>
            <KambusMap pins={pins} fitKey="stops" onPick={(p) => choose({ ...p, name: 'Pinned location' })}
              onPinPress={(id) => { const s = stops.find((x) => `s${x.id}` === id); if (s) choose({ stop_id: s.id, name: s.name }); }} />
          </View>
          {picked && check === undefined && <Loading />}
          {typeof check === 'string' && <ErrorBox message={check} />}
          {typeof check === 'object' && <Card tone={check.on_route ? 'ok' : 'warn'}><T>{check.message}</T></Card>}
          {picked && <Button small kind="ghost" title={`Clear ${trip} stop`} onPress={() => { setPicks((x) => ({ ...x, [trip]: undefined })); setChecks((x) => ({ ...x, [trip]: undefined })); setBusId(null); }} />}
          {offRoute.length > 0 && (candidates.length
            ? <><T semi>Your bus does not go there. Choose another:</T>{candidates.map((c) => <Choice key={c.bus_id} label={busLabel(c.bus_number)} detail={[c.route_name, c.is_recommended && 'Closest match', c.left_college && 'Already left today'].filter(Boolean).join(' · ')} selected={busId === c.bus_id} onPress={() => setBusId(c.bus_id)} />)}</>
            : <Card tone="danger"><T>No single bus serves the stops you picked. Try a different one.</T></Card>)}
          {mode === 'temporary' ? (
            <Row style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}><DateField label="From" value={start} min={today} onChange={(v) => { setStart(v); if (end < v) setEnd(v); }} /></View>
              <View style={{ flex: 1 }}><DateField label="To" value={end} min={start} onChange={setEnd} /></View>
            </Row>
          ) : (
            <>
              <DateField label="Start using it from" value={start} min={today} onChange={setStart} />
              <Field label="Reason (optional)" value={reason} onChangeText={setReason} multiline maxLength={500} />
            </>
          )}
          <Button title={mode === 'temporary' ? 'Change stop' : 'Send for approval'} busy={busy} disabled={!ready} onPress={submit} />
        </>
      )}
    </Page>
  );
}
