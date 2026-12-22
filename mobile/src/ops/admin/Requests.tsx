import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { api } from '../../api/client';
import { busLabel, COMPLAINT_REASONS, formatDateTime, formatDay, humanize, parseServerTime } from '../../lib/format';
import { Badge, Button, ErrorBox, Line, Loading, Row, Segmented, Sheet, T } from '../../ui/kit';
import { useLoad } from '../../ui/useLoad';
import { C } from '../../ui/theme';
import { fetchList, FormSheet, ListPage, useAction } from './crud';

interface StopRequest {
  request_id: number; student_name: string; student_roll_number: string; original_stop_name: string | null; temporary_stop_name?: string | null; desired_stop_name?: string | null;
  morning_temporary_stop_name?: string | null; evening_temporary_stop_name?: string | null; morning_stop_name?: string | null; evening_stop_name?: string | null;
  target_bus_number: string | null; status: string; start_date?: string; end_date?: string; effective_date?: string; reason?: string | null; admin_notes?: string | null; created_at: string;
}
const PENDING = 'pending_admin_approval';
const loadTemporary = () => fetchList<StopRequest>('/admin/temporary-stop-requests');
const loadPermanent = () => fetchList<StopRequest>('/admin/permanent-stop-requests');

export function StopRequestsScreen() {
  const [kind, setKind] = useState<'temporary' | 'permanent'>('temporary');
  const [pendingOnly, setPendingOnly] = useState<'pending' | 'all'>('pending');
  const [reject, setReject] = useState<{ r: StopRequest; reload: () => void } | null>(null);
  const show = useCallback((r: StopRequest) => pendingOnly === 'all' || r.status === PENDING, [pendingOnly]);
  return (
    <ListPage<StopRequest>
      key={kind}
      load={kind === 'temporary' ? loadTemporary : loadPermanent} id={(r) => r.request_id} show={show}
      empty="No requests" text={(r) => `${r.student_name} ${r.student_roll_number} ${r.temporary_stop_name} ${r.desired_stop_name} ${r.target_bus_number}`}
      header={() => (
        <>
          <Segmented value={kind} onChange={setKind} options={[{ value: 'temporary', label: 'Temporary' }, { value: 'permanent', label: 'Permanent' }]} />
          <Segmented value={pendingOnly} onChange={setPendingOnly} options={[{ value: 'pending', label: 'Waiting' }, { value: 'all', label: 'All' }]} />
          {reject && <FormSheet title={`Reject ${reject.r.student_name}'s request`} saveLabel="Reject" onClose={() => setReject(null)} fields={[{ key: 'reason', label: 'Reason', kind: 'long', hint: 'The student will see this.' }]}
            submit={async (body) => { await api.post(`/admin/${kind}-stop-requests/${reject.r.request_id}/reject`, body); reject.reload(); }} />}
        </>
      )}
      render={(r, reload) => <StopRequestRow kind={kind} r={r} reload={reload} onReject={() => setReject({ r, reload })} />}
    />
  );
}
function StopRequestRow({ kind, r, reload, onReject }: { kind: string; r: StopRequest; reload: () => void; onReject: () => void }) {
  const [busy, act] = useAction(reload);
  const path = `/admin/${kind}-stop-requests/${r.request_id}`;
  const pending = r.status === PENDING;
  return (
    <>
      <Row style={{ justifyContent: 'space-between' }}><T semi style={{ flex: 1 }}>{r.student_name}</T><Badge text={pending ? 'Waiting' : humanize(r.status)} tone={pending ? 'warn' : /reject|cancel/.test(r.status) ? 'danger' : 'ok'} /></Row>
      <T size={13} color={C.muted}>{r.student_roll_number}</T>
      <Line label="From" value={r.original_stop_name} />
      <Line label="Morning" value={r.morning_temporary_stop_name ?? r.morning_stop_name ?? 'No change'} />
      <Line label="Evening" value={r.evening_temporary_stop_name ?? r.evening_stop_name ?? 'No change'} />
      {!!r.target_bus_number && <Line label="Bus" value={busLabel(r.target_bus_number)} />}
      <Line label="When" value={kind === 'temporary' ? `${formatDay(r.start_date)} to ${formatDay(r.end_date)}` : `From ${formatDay(r.effective_date)}`} />
      {!!r.admin_notes && <T>{r.admin_notes}</T>}
      {pending && (
        <Row>
          <Button flex small title="Approve" busy={busy} onPress={() => act({ call: () => api.post(`${path}/approve`, {}), done: 'Approved' })} />
          <Button flex small kind="secondary" title="Reject" disabled={busy} onPress={onReject} />
        </Row>
      )}
      {!pending && kind === 'temporary' && ['active', 'scheduled'].includes(r.status) && <Button small kind="ghost" title="Remove this change" disabled={busy} onPress={() => act({ ask: { title: 'Remove this stop change?', message: 'The student goes back to the original stop.', ok: 'Remove', danger: true }, call: () => api.del(path), done: 'Removed' })} />}
    </>
  );
}

interface Message { id: number; student_name: string; student_roll_number: string; category: string; message: string; status: string; created_at: string; reply: string | null; admin_name: string | null }
const loadMessages = () => fetchList<Message>('/admin/messages', 'messages');
export function AdminMessagesScreen() {
  const [reply, setReply] = useState<{ m: Message; reload: () => void } | null>(null);
  return (
    <ListPage<Message>
      load={loadMessages} id={(m) => m.id} empty="No messages" text={(m) => `${m.student_name} ${m.student_roll_number} ${m.message}`}
      header={() => reply && <FormSheet title={`Reply to ${reply.m.student_name}`} saveLabel="Send" onClose={() => setReply(null)} fields={[{ key: 'reply', label: 'Reply', kind: 'long', required: true }]}
        submit={async (body) => { await api.post(`/admin/messages/${reply.m.id}/reply`, body); reply.reload(); }} />}
      render={(m, reload) => <MessageRow m={m} reload={reload} onReply={() => setReply({ m, reload })} />}
    />
  );
}
function MessageRow({ m, reload, onReply }: { m: Message; reload: () => void; onReply: () => void }) {
  const [busy, act] = useAction(reload);
  const unread = m.status === 'unread';
  return (
    <>
      <Row style={{ justifyContent: 'space-between' }}><T semi style={{ flex: 1 }}>{m.student_name}</T><Badge text={m.reply ? 'Replied' : unread ? 'New' : 'Read'} tone={m.reply ? 'ok' : unread ? 'warn' : 'info'} /></Row>
      <T size={12} color={C.muted}>{[m.student_roll_number, humanize(m.category), formatDateTime(m.created_at)].join(' · ')}</T>
      <T>{m.message}</T>
      {m.reply && <T color={C.ok}>{`${m.admin_name ?? 'Reply'}: ${m.reply}`}</T>}
      <Row>
        {unread && <Button flex small kind="secondary" title="Mark as read" disabled={busy} onPress={() => act({ call: () => api.patch(`/admin/messages/${m.id}/read`), done: 'Marked as read' })} />}
        {!m.reply && <Button flex small title="Reply" onPress={onReply} />}
      </Row>
    </>
  );
}

interface Votes { yes_count: number; no_count: number; total_votes: number; is_corroborated: boolean }
interface Complaint { complaint_id: number; reason: string; description: string | null; created_at: string; driver_name: string | null; driver_total_complaints: number | null; target_student_name: string | null; bus_number: string | null; student_name: string | null; roll_number: string | null; corroboration: Votes }
interface ComplaintDetail { complainant: { student_name: string; roll_number: string; phone: string | null }; voters: { student_id: number; student_name: string; roll_number: string; response: string }[] }
const loadComplaints = () => fetchList<Complaint>('/admin/complaints', 'complaints');
export function ComplaintsScreen() {
  const [open, setOpen] = useState<Complaint | null>(null);
  const [filter, setFilter] = useState<'all' | 'confirmed'>('all');
  const show = useCallback((c: Complaint) => filter === 'all' || c.corroboration.is_corroborated, [filter]);
  return (
    <ListPage<Complaint>
      load={loadComplaints} id={(c) => c.complaint_id} empty="No complaints" show={show} text={(c) => `${c.driver_name} ${c.target_student_name} ${c.bus_number} ${c.description} ${COMPLAINT_REASONS[c.reason]}`}
      header={() => (
        <>
          <Segmented value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'confirmed', label: 'Confirmed by others' }]} />
          <Sheet title="Complaint" open={!!open} onClose={() => setOpen(null)}>{open && <Detail id={open.complaint_id} />}</Sheet>
        </>
      )}
      render={(c) => (
        <>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <T semi style={{ flex: 1 }}>{COMPLAINT_REASONS[c.reason] ?? humanize(c.reason)}</T>
            <Badge tone={c.corroboration.is_corroborated ? 'danger' : 'info'} text={`${c.corroboration.yes_count} of ${c.corroboration.total_votes} agree`} />
          </Row>
          <T color={C.muted}>{[c.target_student_name ? `Student: ${c.target_student_name}` : c.driver_name && `Driver: ${c.driver_name}`, c.bus_number && busLabel(c.bus_number), formatDateTime(c.created_at)].filter(Boolean).join(' · ')}</T>
          {!!c.description && <T>{c.description}</T>}
          <Button small kind="secondary" title="Who reported and voted" onPress={() => setOpen(c)} />
        </>
      )}
    />
  );
}
function Detail({ id }: { id: number }) {
  const { data, error, reload } = useLoad(useCallback(() => api.get<ComplaintDetail>(`/admin/complaints/${id}/detail`), [id]));
  if (error) return <ErrorBox message={error} retry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <Line label="Reported by" value={`${data.complainant.student_name} (${data.complainant.roll_number})`} />
      <Line label="Phone" value={data.complainant.phone} />
      {!data.voters.length && <T color={C.muted}>Nobody else has answered yet.</T>}
      {data.voters.map((v) => <Line key={v.student_id} label={`${v.student_name} (${v.roll_number})`} value={humanize(v.response)} />)}
    </>
  );
}

interface Session { user_id: number; name: string; role: string; driver_code?: string; roll_number?: string; phone?: string; bus_number?: string | null; last_login_at: string | null; is_online: boolean }
const loadSessions = () => fetchList<Session>('/admin/sessions');
export function SessionsScreen() {
  const [role, setRole] = useState('all');
  const show = useCallback((s: Session) => role === 'all' || s.role.includes(role), [role]);
  return (
    <ListPage<Session>
      load={loadSessions} id={(s) => `${s.role}-${s.user_id}`} empty="Nobody is signed in" show={show} text={(s) => `${s.name} ${s.driver_code} ${s.roll_number} ${s.phone} ${s.bus_number}`}
      header={() => <Segmented value={role} onChange={setRole} options={[{ value: 'all', label: 'All' }, { value: 'driver', label: 'Drivers' }, { value: 'student', label: 'Students' }, { value: 'parent', label: 'Parents' }, { value: 'admin', label: 'Admins' }]} />}
      render={(s, reload) => <SessionRow s={s} reload={reload} />}
    />
  );
}
function SessionRow({ s, reload }: { s: Session; reload: () => void }) {
  const [busy, act] = useAction(reload);
  return (
    <>
      <Row style={{ justifyContent: 'space-between' }}><T semi style={{ flex: 1 }}>{s.name}</T><Badge text={s.is_online ? 'Online' : 'Signed in'} tone={s.is_online ? 'ok' : 'info'} /></Row>
      <T size={13} color={C.muted}>{[humanize(s.role), s.driver_code ?? s.roll_number ?? s.phone, s.last_login_at && `since ${formatDateTime(s.last_login_at)}`].filter(Boolean).join(' · ')}</T>
      <Button small kind="secondary" title="Sign out" disabled={busy} onPress={() => act({ ask: { title: `Sign out ${s.name}?`, message: s.role === 'driver' ? 'A running trip will be ended.' : undefined, ok: 'Sign out', danger: true }, call: () => api.post(`/admin/sessions/${s.role}/${s.user_id}/force-logout`), done: 'Signed out' })} />
    </>
  );
}

type Log = Record<string, string | number | boolean | null> & { id: number };
const LOGS = {
  scans: { label: 'Scans', load: () => fetchList<Log>('/admin/attendance-logs', 'logs') },
  waits: { label: 'Waits', load: () => fetchList<Log>('/admin/wait-requests', 'wait_requests', { limit: 100 }) },
  activity: { label: 'Admin', load: () => fetchList<Log>('/admin/activity-logs', 'logs', { limit: 100 }) },
  audit: { label: 'Sign-ins', load: () => fetchList<Log>('/admin/audit-logs', 'logs', { limit: 100 }) },
};
type LogKind = keyof typeof LOGS;
const line = (l: Log, kind: LogKind): [string, string, string] => {
  if (kind === 'scans') return [String(l.student_name ?? busLabel(l.bus_number as string)), [l.roll_number, busLabel(l.bus_number as string), humanize((l.direction ?? l.scan_type) as string)].filter(Boolean).join(' · '), String(l.entry_time ?? '')];
  if (kind === 'waits') return [String(l.student_name ?? ''), [busLabel(l.bus_number as string), l.stop_name, `${l.minutes} min`, humanize(l.status as string)].filter(Boolean).join(' · '), String(l.created_at ?? '')];
  if (kind === 'activity') return [humanize(l.action as string), [l.details, l.admin_name].filter(Boolean).join(' · '), String(l.created_at ?? '')];
  return [`${l.user_name ?? 'Unknown'}: ${humanize(l.event_type as string)}`, [humanize(l.user_role as string), l.ip_address].filter(Boolean).join(' · '), String(l.created_at ?? '')];
};
export function LogsScreen() {
  const [kind, setKind] = useState<LogKind>('scans');
  return (
    <ListPage<Log>
      key={kind} load={LOGS[kind].load} id={(l) => l.id} empty="Nothing here yet" text={(l) => line(l, kind).slice(0, 2).join(' ')}
      header={() => <Segmented value={kind} onChange={setKind} options={(Object.keys(LOGS) as LogKind[]).map((value) => ({ value, label: LOGS[value].label }))} />}
      render={(l) => { const [title, detail, at] = line(l, kind); return <View><T semi>{title}</T><T size={13}>{detail}</T><T size={12} color={C.muted}>{parseServerTime(at) ? formatDateTime(at) : ''}</T></View>; }}
    />
  );
}
