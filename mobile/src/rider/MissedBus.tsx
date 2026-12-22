import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { Allotment, BusRoute } from '../api/types';
import { busLabel } from '../lib/format';
import { confirm, notify, notifyError } from '../ui/feedback';
import { Option, Select } from '../ui/inputs';
import { Button, Card, Loading, Sheet, T } from '../ui/kit';
import { useBusy } from '../ui/useLoad';
import { C } from '../ui/theme';

interface Check { stop_id: number; stop_name: string; any_eligible: boolean; options: { bus_id: number; bus_number: string; is_current: boolean; eligible: boolean; reason: string | null }[] }

/** Location helps the server pick a bus but is not required. */
async function whereAmI() {
  try {
    const { granted } = await Location.requestForegroundPermissionsAsync();
    if (!granted) return {};
    const fix = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((r) => setTimeout(() => r(null), 6000)),
    ]);
    return fix ? { latitude: fix.coords.latitude, longitude: fix.coords.longitude } : {};
  } catch {
    return {};
  }
}

export function MissedBusSheet({ open, allotment, onClose, onChanged }: { open: boolean; allotment: Allotment | null; onClose: () => void; onChanged: () => void }) {
  const [busy, run] = useBusy();
  const done = () => {
    onChanged();
    onClose();
  };
  const find = () =>
    run(async () => {
      try {
        const r = await api.post<{ alternative_bus_number: string; stop_name: string | null; eta_minutes: number | null; trip_type: string }>('/student/missed-bus/allot', await whereAmI());
        const bus = busLabel(r.alternative_bus_number);
        const board = r.trip_type === 'evening' ? `Board ${bus} at college before it leaves.` : `Board ${bus} today.`;
        const eta = r.eta_minutes != null ? ` It should reach ${r.stop_name ?? 'your stop'} in about ${Math.max(1, Math.round(r.eta_minutes))} min.` : '';
        notify('ok', 'Replacement bus found', board + eta);
        done();
      } catch (e) {
        notifyError('No replacement bus', e);
      }
    });
  const cancel = () =>
    run(async () => {
      if (!(await confirm({ title: 'Cancel the replacement bus?', message: 'You will be back on your usual bus.', ok: 'Cancel it', cancel: 'Keep it', danger: true }))) return;
      try {
        await api.del('/student/missed-bus/allotment');
        done();
      } catch (e) {
        notifyError('Could not cancel', e);
      }
    });
  return (
    <Sheet title={allotment?.active ? 'Your replacement bus' : 'Missed your bus?'} open={open} onClose={onClose}>
      {allotment?.active ? (
        <>
          <Card tone="ok"><T semi>{busLabel(allotment.alternative_bus_number)}</T><T>{`Boards at ${allotment.stop_name ?? 'your stop'}`}</T></Card>
          <ChangeAllotment onDone={done} />
          <Button kind="secondary" title="Cancel replacement" busy={busy} onPress={cancel} />
        </>
      ) : (
        <>
          <T>We will look for another bus that can still pick you up today. Your location, if you allow it, helps find a closer stop.</T>
          <Button title={busy ? 'Finding a bus…' : 'Find a replacement bus'} busy={busy} onPress={find} />
        </>
      )}
    </Sheet>
  );
}

function ChangeAllotment({ onDone }: { onDone: () => void }) {
  const [stops, setStops] = useState<Option[]>([]);
  const [stopId, setStopId] = useState<number | null>(null);
  const [check, setCheck] = useState<Check | null>(null);
  const [error, setError] = useState('');
  const [busy, run] = useBusy();
  const version = useRef(0);
  useEffect(() => {
    api.get<{ buses: BusRoute[] }>('/student/all-bus-routes')
      .then(({ buses }) => {
        const names = new Map(buses.flatMap((b) => b.stops.map((s) => [s.stop_id, s.name] as const)));
        setStops([...names].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)));
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  const choose = async (id: number) => {
    const mine = ++version.current;
    setStopId(id);
    setCheck(null);
    setError('');
    try {
      const result = await api.post<Check>('/student/missed-bus/allotment/check', { stop_id: id });
      if (mine === version.current) setCheck(result);
    } catch (e) {
      if (mine === version.current) setError((e as Error).message);
    }
  };
  const change = (busId: number | null) =>
    run(async () => {
      try {
        const r = await api.post<{ message: string }>('/student/missed-bus/allotment/change', { stop_id: stopId, bus_id: busId });
        notify('ok', 'Replacement updated', r.message);
        onDone();
      } catch (e) {
        notifyError('Change not made', e);
      }
    });
  return (
    <>
      <Select label="Board at a different stop" value={stopId} options={stops} onChange={(v) => void choose(Number(v))} />
      {stopId !== null && !check && !error && <Loading />}
      {!!error && <T color={C.danger}>{error}</T>}
      {check && !check.any_eligible && <T>{`No bus can pick you up at ${check.stop_name} now. Your replacement has not changed.`}</T>}
      {check?.options.map((o) => o.eligible
        ? <Button key={o.bus_id} kind="secondary" disabled={busy} title={o.is_current ? `Use this stop with ${busLabel(o.bus_number)}` : `Switch to ${busLabel(o.bus_number)}`} onPress={() => change(o.is_current ? null : o.bus_id)} />
        : <T key={o.bus_id} size={13} color={C.muted}>{o.reason ?? `${busLabel(o.bus_number)} is not available`}</T>)}
    </>
  );
}
