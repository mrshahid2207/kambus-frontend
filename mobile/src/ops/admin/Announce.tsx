import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { api } from '../../api/client';
import { busLabel, formatDateTime, formatDay, humanize, isoDate } from '../../lib/format';
import { confirm, notify, notifyError } from '../../ui/feedback';
import { DateField, Select } from '../../ui/inputs';
import { Badge, Button, Card, Field, Row, Segmented, T, Toggle } from '../../ui/kit';
import { useBusy, useLoad } from '../../ui/useLoad';
import { C } from '../../ui/theme';
import { busChangeText, fill, TEMPLATES } from './announcements';
import { fetchList, ListPage, useAction, useOptions } from './crud';
import { busOption, loadBuses, loadRoutes, loadStops, loadStudents, routeOption, studentOption } from './data';

interface Past { id: number; title: string; message: string; target_type: string; recipient_count: number; sender_name: string | null; created_at: string }
const loadHistory = () => fetchList<Past>('/admin/notifications/history', 'announcements', { limit: 50 });
const TARGETS = [
  { value: 'all', label: 'All students' }, { value: 'bus', label: 'One bus' }, { value: 'route', label: 'One route' }, { value: 'stop', label: 'One stop' }, { value: 'student', label: 'One student' }, { value: 'parents', label: 'All parents' },
];
const stopChoice = (s: { stop_id: number; name: string; route_name: string | null }) => ({ value: s.stop_id, label: s.name, detail: s.route_name ?? undefined });
const LABELS: Record<string, string> = { bus: 'Bus number', route: 'Route name', date: 'Date', time: 'Start time', old_time: 'Old time', new_time: 'New time', date_range: 'For (for example: morning trip)', old_stop: 'Old stop', new_stop: 'New stop' };

export function AnnounceScreen() {
  return (
    <ListPage<Past>
      load={loadHistory} id={(a) => a.id} empty="Nothing sent yet" header={(reload) => <><Composer onSent={reload} /><T semi size={17}>Sent earlier</T></>}
      render={(a) => (
        <>
          <Row style={{ justifyContent: 'space-between' }}><T semi style={{ flex: 1 }}>{a.title}</T><Badge text={`${a.recipient_count} people`} /></Row>
          <T>{a.message}</T>
          <T size={12} color={C.muted}>{[humanize(a.target_type), a.sender_name, formatDateTime(a.created_at)].filter(Boolean).join(' · ')}</T>
        </>
      )}
    />
  );
}
function Composer({ onSent }: { onSent: () => void }) {
  const [templateId, setTemplateId] = useState('CUSTOM');
  const [values, setValues] = useState<Record<string, string>>({});
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [target, setTarget] = useState('all');
  const [targetId, setTargetId] = useState<number | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [busy, run] = useBusy();
  const buses = useOptions(loadBuses, busOption);
  const routes = useOptions(loadRoutes, routeOption);
  const stops = useOptions(loadStops, stopChoice);
  const students = useOptions(loadStudents, studentOption);
  const template = TEMPLATES.find((t) => t.id === templateId)!;
  const options = { bus: buses, route: routes, stop: stops, student: students }[target];
  const ready = !options || targetId !== null;

  useEffect(() => {
    if (!ready) return;
    let current = true;
    api.post<{ recipient_count: number }>('/admin/notifications/calculate-recipients', { target_type: target, target_id: targetId }).then((r) => current && setCount(r.recipient_count)).catch(() => current && setCount(null));
    return () => {
      current = false;
    };
  }, [target, targetId, ready]);

  const choose = (id: string) => {
    const t = TEMPLATES.find((x) => x.id === id)!;
    const start: Record<string, string> = t.ask.includes('date') ? { date: formatDay(isoDate(new Date())) } : {};
    setTemplateId(id);
    setValues(start);
    setTitle(t.title);
    setMessage(fill(t.text, start));
  };
  const change = (k: string, v: string) => {
    const next = { ...values, [k]: v };
    setValues(next);
    setMessage(fill(template.text, next));
  };
  const unfilled = /\{\w+\}/.test(message);
  const send = () => run(async () => {
    const who = target === 'all' ? 'all students' : target === 'parents' ? 'all parents' : options?.find((o) => o.value === targetId)?.label ?? '';
    if (!(await confirm({ title: `Send to ${count === null ? who : `${count} people`}?`, message: `To ${who}: ${title}`, ok: 'Send' }))) return;
    try {
      const body = { title: title.trim(), message: message.trim(), target_type: target, target_id: targetId };
      const r = templateId === 'CUSTOM'
        ? await api.post<{ message: string; warning?: string }>('/admin/notifications/custom', body)
        : await api.post<{ message: string; warning?: string }>('/admin/notifications/broadcast', { ...body, template_type: templateId });
      notify(r.warning ? 'warn' : 'ok', 'Announcement sent', r.warning ?? r.message);
      choose('CUSTOM');
      onSent();
    } catch (e) {
      notifyError('Not sent', e);
    }
  });
  return (
    <Card>
      <Select label="Start from" value={templateId} onChange={(v) => choose(String(v))} options={TEMPLATES.map((t) => ({ value: t.id, label: t.name }))} />
      {template.ask.map((k) => <Field key={k} label={LABELS[k]} value={values[k] ?? ''} onChangeText={(v) => change(k, v)} />)}
      <Select label="Send to" value={target} onChange={(v) => { setTarget(String(v)); setTargetId(null); setCount(null); }} options={TARGETS} />
      {options && <Select label="Which one" value={targetId} options={options} onChange={(v) => { setTargetId(Number(v)); setCount(null); }} />}
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={160} />
      <Field label="Message" value={message} onChangeText={setMessage} multiline maxLength={500} error={unfilled ? 'Fill in the details above, or edit the text in { }.' : undefined} />
      {ready && count !== null && <T color={C.muted}>{`Reaches ${count} people`}</T>}
      <Button title="Send" icon="send" busy={busy} disabled={!title.trim() || !message.trim() || unfilled || !ready} onPress={send} />
    </Card>
  );
}

interface Change { id: number; source_bus_number: string; target_bus_number: string; start_date: string; end_date: string; status: string }
const loadChanges = () => fetchList<Change>('/admin/bus-changes', 'bus_changes');
export function BusChangesScreen({ route }: { route: { params?: { source?: number } } }) {
  return (
    <ListPage<Change>
      load={loadChanges} id={(c) => c.id} empty="No bus changes" header={(reload) => <><ChangeForm source={route.params?.source ?? null} onDone={reload} /><T semi size={17}>Bus changes</T></>}
      render={(c, reload) => <ChangeRow c={c} reload={reload} />}
    />
  );
}
function ChangeRow({ c, reload }: { c: Change; reload: () => void }) {
  const [busy, act] = useAction(reload);
  const open = ['active', 'scheduled'].includes(c.status);
  return (
    <>
      <Row style={{ justifyContent: 'space-between' }}><T semi>{`${busLabel(c.source_bus_number)} → ${busLabel(c.target_bus_number)}`}</T><Badge text={humanize(c.status)} tone={open ? 'ok' : 'info'} /></Row>
      <T color={C.muted}>{`${formatDay(c.start_date)} to ${formatDay(c.end_date)}`}</T>
      {open && <Button small kind="secondary" title="Cancel change" disabled={busy} onPress={() => act({ ask: { title: 'Cancel this bus change?', message: `Students go back to ${busLabel(c.source_bus_number)}.`, ok: 'Cancel change', danger: true }, call: () => api.post(`/admin/bus-changes/${c.id}/cancel`), done: 'Bus change cancelled' })} />}
    </>
  );
}
function ChangeForm({ source, onDone }: { source: number | null; onDone: () => void }) {
  const today = isoDate(new Date());
  const [kind, setKind] = useState<'TEMPLATE_B' | 'TEMPLATE_D'>('TEMPLATE_D');
  const [from, setFrom] = useState<number | null>(source);
  const [to, setTo] = useState<number | null>(null);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [repair, setRepair] = useState(false);
  const [busy, run] = useBusy();
  const { data } = useLoad(loadBuses);
  const active = useMemo(() => (data ?? []).filter((b) => b.is_active), [data]);
  const number = useCallback((id: number | null) => active.find((b) => b.bus_id === id)?.bus_number ?? '', [active]);
  const text = busChangeText(kind, number(from), number(to), formatDay(start), formatDay(end));
  const save = () => run(async () => {
    if (!(await confirm({ title: `Move everyone from ${busLabel(number(from))} to ${busLabel(number(to))}?`, message: 'The students are told straight away.', ok: 'Move and tell them' }))) return;
    try {
      const r = await api.post<{ message: string; failure_count?: number }>('/admin/bus-changes', { source_bus_id: from, target_bus_id: to, start_date: start, end_date: end, template_type: kind, mark_source_under_repair: repair, ...text });
      notify(r.failure_count ? 'warn' : 'ok', 'Bus change saved', r.failure_count ? `${r.message} ${r.failure_count} students could not be moved.` : r.message);
      setFrom(null);
      setTo(null);
      onDone();
    } catch (e) {
      notifyError('Bus change not saved', e);
    }
  });
  return (
    <Card>
      <Segmented value={kind} onChange={setKind} options={[{ value: 'TEMPLATE_D', label: 'Replace a bus' }, { value: 'TEMPLATE_B', label: 'Move students' }]} />
      <Select label="From bus" value={from} options={active.map(busOption)} onChange={(v) => setFrom(Number(v))} />
      <Select label="To bus" value={to} options={active.filter((b) => b.bus_id !== from).map(busOption)} onChange={(v) => setTo(Number(v))} />
      <Row style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}><DateField label="From" value={start} min={today} onChange={(v) => { setStart(v); if (end < v) setEnd(v); }} /></View>
        <View style={{ flex: 1 }}><DateField label="To" value={end} min={start} onChange={setEnd} /></View>
      </Row>
      <Toggle label="The first bus is under repair" value={repair} onChange={setRepair} />
      {from && to && <T size={13} color={C.muted}>{text.message}</T>}
      <Button title="Save bus change" busy={busy} disabled={!from || !to || from === to || end < start} onPress={save} />
    </Card>
  );
}
