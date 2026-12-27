import { useState } from 'react';
import { Linking, View } from 'react-native';
import { api } from '../../api/client';
import { busLabel, humanize } from '../../lib/format';
import type { Point } from '../../lib/geo';
import KambusMap from '../../map/KambusMap';
import { Badge, Button, IconButton, Line, Row, Segmented, T } from '../../ui/kit';
import { useSession } from '../../session/session';
import { C } from '../../ui/theme';
import { FieldSpec, FormSheet, ListPage, useAction, useOptions, Values } from './crud';
import { Bus, busOption, Driver, driverOption, loadBuses, loadDrivers, loadRoutes, loadStops, loadStudents, RouteRow, routeOption, StopRow, Student, studentOption } from './data';
import { ExportStudents } from './ExportStudents';
import { ImportStudents } from './ImportStudents';

const Title = ({ name, badge, tone = 'info' }: { name: string; badge?: string; tone?: 'ok' | 'warn' | 'danger' | 'info' }) => (
  <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
    <T semi size={17} style={{ flex: 1 }}>{name}</T>
    {!!badge && <Badge text={badge} tone={tone} />}
  </Row>
);
type Editing<R> = R | 'new' | null;
const existing = <R,>(e: Editing<R>): R | null => (e === 'new' ? null : e);

// ---------------------------------------------------------------- Buses
const RESTRICTION = [{ value: 'boys_only', label: 'Boys only' }, { value: 'girls_only', label: 'Girls only' }];

export function BusesScreen() {
  const [edit, setEdit] = useState<Editing<Bus>>(null);
  const drivers = useOptions(loadDrivers, driverOption);
  const routes = useOptions(loadRoutes, routeOption);
  const fields: FieldSpec[] = [
    { key: 'bus_number', label: 'Bus number', required: true },
    { key: 'registration_number', label: 'Registration number' },
    { key: 'route_id', label: 'Route', kind: 'select', options: routes, clearable: true },
    { key: 'driver_id', label: 'Driver', kind: 'select', options: drivers, clearable: true },
    { key: 'gender_restriction', label: 'Reserved for', kind: 'select', options: RESTRICTION, clearable: true },
  ];
  return (
    <ListPage<Bus>
      load={loadBuses} id={(b) => b.bus_id} empty="No buses yet"
      text={(b) => `${b.bus_number} ${b.registration_number} ${b.route_name} ${b.driver_name}`}
      header={(reload) => (
        <>
          <Button icon="add" title="Add bus" onPress={() => setEdit('new')} />
          {edit && (
            <FormSheet title={existing(edit) ? busLabel(existing(edit)!.bus_number) : 'Add bus'} fields={fields} editing={edit !== 'new'} onClose={() => setEdit(null)}
              initial={existing(edit) ? pick(existing(edit)!, fields) : {}}
              submit={async (body) => {
                const old = existing(edit);
                await (old ? api.patch(`/admin/buses/${old.bus_id}`, body) : api.post('/admin/buses', body));
                reload();
              }} />
          )}
        </>
      )}
      render={(b, reload) => <BusRow bus={b} reload={reload} onEdit={() => setEdit(b)} />}
    />
  );
}
const pick = <R extends object>(row: R, fields: FieldSpec[]): Values => Object.fromEntries(fields.map((f) => [f.key, ((row as Record<string, unknown>)[f.key] ?? null) as string | number | null]));

function BusRow({ bus: b, reload, onEdit }: { bus: Bus; reload: () => void; onEdit: () => void }) {
  const [busy, act] = useAction(reload);
  const name = busLabel(b.bus_number);
  return (
    <>
      <Title name={name} badge={!b.is_active ? 'Deactivated' : b.has_active_trip ? `On ${b.trip_type ?? ''} trip` : humanize(b.status)} tone={!b.is_active ? 'danger' : b.has_active_trip ? 'ok' : b.status === 'active' ? 'info' : 'warn'} />
      <Line label="Route" value={b.route_name} />
      <Line label="Driver" value={b.driver_name} />
      <Line label="Students" value={`${b.student_count} (${b.travelling_today_count} today)`} />
      {!!b.gender_restriction && <Line label="Reserved for" value={humanize(b.gender_restriction)} />}
      <Row>
        <Button flex small kind="secondary" title="Edit" onPress={onEdit} />
        {b.is_active
          ? <Button flex small kind="secondary" title="Deactivate" disabled={busy} onPress={() => act({ ask: { title: `Deactivate ${name}?`, message: 'Its students will need another bus.', ok: 'Deactivate', danger: true }, call: () => api.del(`/admin/buses/${b.bus_id}`), done: 'Bus deactivated' })} />
          : <Button flex small kind="secondary" title="Reactivate" disabled={busy} onPress={() => act({ call: () => api.post(`/admin/buses/${b.bus_id}/reactivate`), done: 'Bus reactivated' })} />}
      </Row>
      {!b.is_active && <DeleteForever what={name} path={`/admin/buses/${b.bus_id}/permanent`} reload={reload} />}
    </>
  );
}

function DeleteForever({ what, path, reload }: { what: string; path: string; reload: () => void }) {
  const [busy, act] = useAction(reload);
  return <Button small kind="ghost" title="Delete permanently" disabled={busy} onPress={() => act({ ask: { title: `Delete ${what} permanently?`, message: 'This cannot be undone.', ok: 'Delete', danger: true }, call: () => api.del(path), done: 'Deleted' })} />;
}

// ---------------------------------------------------------------- Drivers
export function DriversScreen() {
  const [edit, setEdit] = useState<Editing<Driver>>(null);
  const fields: FieldSpec[] = [
    { key: 'name', label: 'Name', required: true },
    { key: 'phone', label: 'Phone', kind: 'phone', required: true },
    { key: 'driver_code', label: 'Driver code', required: true, hint: 'The driver signs in with this.' },
    { key: 'license_number', label: 'Licence number' },
    { key: 'password', label: edit === 'new' ? 'Password' : 'New password', kind: 'password', required: edit === 'new' },
  ];
  return (
    <ListPage<Driver>
      load={loadDrivers} id={(d) => d.driver_id} empty="No drivers yet" text={(d) => `${d.name} ${d.driver_code} ${d.phone} ${d.bus_number}`}
      header={(reload) => (
        <>
          <Button icon="add" title="Add driver" onPress={() => setEdit('new')} />
          {edit && <FormSheet title={existing(edit)?.name ?? 'Add driver'} fields={fields} editing={edit !== 'new'} initial={existing(edit) ? pick(existing(edit)!, fields) : {}} onClose={() => setEdit(null)}
            submit={async (body) => { const old = existing(edit); await (old ? api.patch(`/admin/drivers/${old.driver_id}`, body) : api.post('/admin/drivers', body)); reload(); }} />}
        </>
      )}
      render={(d, reload) => <DriverRow driver={d} reload={reload} onEdit={() => setEdit(d)} />}
    />
  );
}
function DriverRow({ driver: d, reload, onEdit }: { driver: Driver; reload: () => void; onEdit: () => void }) {
  const [busy, act] = useAction(reload);
  return (
    <>
      <Title name={d.name} badge={d.is_active ? busLabel(d.bus_number) : 'Deactivated'} tone={d.is_active ? 'info' : 'danger'} />
      <Line label="Code" value={d.driver_code} />
      <Line label="Route" value={d.route_name} />
      {d.complaints_count > 0 && <Line label="Complaints" value={d.complaints_count} />}
      <Row>
        <Button flex small kind="secondary" title="Edit" onPress={onEdit} />
        <Button flex small kind="secondary" icon="call-outline" title="Call" onPress={() => void Linking.openURL(`tel:${d.phone}`)} />
        {d.is_active
          ? <Button flex small kind="secondary" title="Deactivate" disabled={busy} onPress={() => act({ ask: { title: `Deactivate ${d.name}?`, message: 'They will not be able to sign in.', ok: 'Deactivate', danger: true }, call: () => api.del(`/admin/drivers/${d.driver_id}`), done: 'Driver deactivated' })} />
          : <Button flex small kind="secondary" title="Reactivate" disabled={busy} onPress={() => act({ call: () => api.post(`/admin/drivers/${d.driver_id}/reactivate`), done: 'Driver reactivated' })} />}
      </Row>
      {!d.is_active && <DeleteForever what={d.name} path={`/admin/drivers/${d.driver_id}/permanent`} reload={reload} />}
    </>
  );
}

// ---------------------------------------------------------------- Students
type Filter = 'all' | 'unassigned' | 'moved';
export function StudentsScreen() {
  const [edit, setEdit] = useState<Editing<Student>>(null);
  const [assign, setAssign] = useState<Student | null>(null);
  const [bulk, setBulk] = useState<Set<number> | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const { session } = useSession();
  const [filter, setFilter] = useState<Filter>('all');
  const buses = useOptions(loadBuses, busOption);
  const stops = useOptions(loadStops, stopOption);
  const fields: FieldSpec[] = [
    { key: 'name', label: 'Name', required: true },
    { key: 'roll_number', label: 'Roll number', required: true },
    { key: 'phone', label: 'Phone', kind: 'phone', required: true },
    { key: 'email', label: 'Email', kind: 'email', hint: '“Forgot password” sends its link here.' },
    { key: 'gender', label: 'Gender', kind: 'select', options: ['male', 'female', 'other'].map((value) => ({ value, label: humanize(value) })), clearable: true },
    { key: 'department', label: 'Department' },
    ...(edit === 'new' ? ([{ key: 'bus_id', label: 'Bus', kind: 'select', options: buses, clearable: true }, { key: 'stop_id', label: 'Stop', kind: 'select', options: stops, clearable: true }] as FieldSpec[]) : []),
    { key: 'password', label: edit === 'new' ? 'Password' : 'New password', kind: 'password', required: edit === 'new' },
  ];
  const visible = (s: Student) => filter === 'all' || (filter === 'moved' ? s.is_reallocated : !s.bus_id || !s.stop_id);
  return (
    <ListPage<Student>
      load={loadStudents} id={(s) => s.student_id} empty="No students yet" show={visible}
      text={(s) => `${s.name} ${s.roll_number} ${s.phone} ${s.email ?? ''} ${s.bus_number} ${s.stop_name} ${s.department}`}
      header={(reload, rows) => (
        <>
          <Row>
            <Button flex icon="add" title="Add student" onPress={() => setEdit('new')} />
            <Button flex kind="secondary" title={bulk ? 'Cancel selection' : 'Move several'} onPress={() => setBulk(bulk ? null : new Set())} />
          </Row>
          {/* The server takes the college from the login, so this is not for the KAMBUS team. */}
          {session?.role === 'admin' && (
            <Row>
              <Button flex kind="secondary" icon="cloud-upload-outline" title="Import students" onPress={() => setImporting(true)} />
              <ExportStudents />
            </Row>
          )}
          {importing && <ImportStudents onClose={() => setImporting(false)} onSaved={reload} />}
          {bulk && <Button title={`Move ${bulk.size} to another bus`} disabled={!bulk.size} onPress={() => setBulkOpen(true)} />}
          <Segmented value={filter} onChange={setFilter} options={[
            { value: 'all', label: 'All' },
            { value: 'unassigned', label: `Unassigned ${rows.filter((s) => !s.bus_id || !s.stop_id).length}` },
            { value: 'moved', label: `Moved ${rows.filter((s) => s.is_reallocated).length}` },
          ]} />
          {edit && <FormSheet title={existing(edit)?.name ?? 'Add student'} fields={fields} editing={edit !== 'new'} initial={existing(edit) ? pick(existing(edit)!, fields) : {}} onClose={() => setEdit(null)}
            submit={async (body) => { const old = existing(edit); await (old ? api.patch(`/admin/students/${old.student_id}`, body) : api.post('/admin/students', body)); reload(); }} />}
          {assign && <FormSheet title={`Bus and stop for ${assign.name}`} editing initial={{ bus_id: assign.bus_id, stop_id: assign.stop_id }} onClose={() => setAssign(null)}
            fields={[{ key: 'bus_id', label: 'Bus', kind: 'select', options: buses, clearable: true }, { key: 'stop_id', label: 'Stop', kind: 'select', options: stops, clearable: true }]}
            submit={async (body) => {
              const path = `/admin/students/${assign.student_id}`;
              if (body.bus_id !== undefined) await api.patch(`${path}/bus`, { bus_id: body.bus_id });
              if (body.stop_id !== undefined) await api.patch(`${path}/stop`, { stop_id: body.stop_id });
              reload();
            }} />}
          {bulk && bulkOpen && <FormSheet title={`Move ${bulk.size} students`} fields={[{ key: 'bus_id', label: 'New bus', kind: 'select', options: buses, required: true }]} saveLabel="Move" onClose={() => setBulkOpen(false)}
            submit={async (body) => {
              const r = await api.post<{ failure_count: number; failed: { name: string; reason: string }[] }>('/admin/students/bulk-reassign-bus', { student_ids: [...bulk], bus_id: body.bus_id });
              reload();
              if (r.failure_count) throw new Error(`Not moved:\n${r.failed.map((f) => `${f.name}: ${f.reason}`).join('\n')}`);
              setBulk(null);
            }} />}
        </>
      )}
      render={(s, reload) => (
          <StudentRow student={s} reload={reload} selected={bulk?.has(s.student_id)} onEdit={() => setEdit(s)} onAssign={() => setAssign(s)}
            onSelect={bulk ? () => setBulk((b) => { const n = new Set(b); if (!n.delete(s.student_id)) n.add(s.student_id); return n; }) : undefined} />
      )}
    />
  );
}
function StudentRow({ student: s, reload, selected, onSelect, onEdit, onAssign }: { student: Student; reload: () => void; selected?: boolean; onSelect?: () => void; onEdit: () => void; onAssign: () => void }) {
  const [busy, act] = useAction(reload);
  return (
    <>
      <Row>
        {onSelect && <IconButton icon={selected ? 'checkbox' : 'square-outline'} label={`Select ${s.name}`} onPress={onSelect} />}
        <View style={{ flex: 1 }}><Title name={s.name} badge={!s.is_active ? 'Deactivated' : !s.travelling_today ? 'Not travelling' : s.is_reallocated ? 'Moved' : undefined} tone={!s.is_active ? 'danger' : 'warn'} /><T size={13} color={C.muted}>{[s.roll_number, s.department].filter(Boolean).join(' · ')}</T></View>
      </Row>
      {!onSelect && (
        <>
          {/* An older server does not send the email at all. */}
          {s.email === null && <Row><Badge text="No email saved" tone="warn" /></Row>}
          <Line label="Bus" value={s.bus_number ? busLabel(s.bus_number) + (s.is_reallocated && s.source_bus_number ? ` (from ${s.source_bus_number})` : '') : null} />
          <Line label="Stop" value={s.stop_name} />
          <Row>
            <Button flex small kind="secondary" title="Edit" onPress={onEdit} />
            <Button flex small kind="secondary" title="Bus and stop" onPress={onAssign} />
            {s.is_active
              ? <Button flex small kind="secondary" title="Remove" disabled={busy} onPress={() => act({ ask: { title: `Remove ${s.name}?`, message: 'A student with past trips is deactivated instead of deleted.', ok: 'Remove', danger: true }, call: () => api.del(`/admin/students/${s.student_id}`), done: 'Student removed' })} />
              : <Button flex small kind="secondary" title="Reactivate" disabled={busy} onPress={() => act({ call: () => api.post(`/admin/students/${s.student_id}/reactivate`), done: 'Student reactivated' })} />}
          </Row>
          {s.is_reallocated && <Button small kind="ghost" title="Return to original bus and stop" disabled={busy} onPress={() => act({ call: () => api.post(`/admin/students/${s.student_id}/normalize-stop`, { revert_to_original: true }), done: 'Returned to original bus' })} />}
          <Button small kind="ghost" title="Issue a new pass code" disabled={busy} onPress={() => act({ ask: { title: 'Issue a new pass code?', message: 'Any printed card with the old signed code stops working.', ok: 'Issue' }, call: () => api.post(`/admin/students/${s.student_id}/reissue-card-token`), done: 'New pass code issued' })} />
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Parents
interface Parent { id: number; name: string; phone: string; email: string | null; login_id: string; linked_children_count: number }
interface LinkedChild { student_id: number; name: string; roll_number: string; relationship_type: string | null; link_id: number }
const loadParents = async () => (await api.get<{ parents: Parent[] }>('/admin/parents', { limit: 500 })).parents;

export function ParentsScreen() {
  const [edit, setEdit] = useState<Editing<Parent>>(null);
  const [link, setLink] = useState<Parent | null>(null);
  const [version, setVersion] = useState(0);
  const students = useOptions(loadStudents, studentOption);
  const fields: FieldSpec[] = [
    { key: 'name', label: 'Name', required: true },
    { key: 'phone', label: 'Phone', kind: 'phone', required: true, hint: 'Parents sign in with this.' },
    { key: 'email', label: 'Email', kind: 'email' },
    { key: 'password', label: edit === 'new' ? 'Password' : 'New password', kind: 'password', required: edit === 'new' },
  ];
  return (
    <ListPage<Parent>
      load={loadParents} id={(p) => p.id} empty="No parents yet" text={(p) => `${p.name} ${p.phone} ${p.email} ${p.login_id}`}
      header={(reload) => (
        <>
          <Button icon="add" title="Add parent" onPress={() => setEdit('new')} />
          {edit && <FormSheet title={existing(edit)?.name ?? 'Add parent'} fields={fields} editing={edit !== 'new'} initial={existing(edit) ? pick(existing(edit)!, fields) : {}} onClose={() => setEdit(null)}
            submit={async (body) => { const old = existing(edit); await (old ? api.patch(`/admin/parents/${old.id}`, body) : api.post('/parent/create', body)); reload(); }} />}
          {link && <FormSheet title={`Link a child to ${link.name}`} onClose={() => setLink(null)} saveLabel="Link"
            fields={[{ key: 'student_id', label: 'Student', kind: 'select', options: students, required: true }, { key: 'relationship_type', label: 'Relationship', kind: 'select', clearable: true, options: ['father', 'mother', 'guardian'].map((value) => ({ value, label: humanize(value) })) }]}
            submit={async (body) => { await api.post('/parent/link-child', { ...body, parent_id: link.id }); setVersion((v) => v + 1); reload(); }} />}
        </>
      )}
      render={(p, reload) => <ParentRow key={version} parent={p} reload={reload} onEdit={() => setEdit(p)} onLink={() => setLink(p)} />}
    />
  );
}
function ParentRow({ parent: p, reload, onEdit, onLink }: { parent: Parent; reload: () => void; onEdit: () => void; onLink: () => void }) {
  const [children, setChildren] = useState<LinkedChild[] | null>(null);
  const [busy, act] = useAction(() => { setChildren(null); reload(); });
  const show = () => act({ call: async () => {
    const r = await api.get<LinkedChild[] | { children: LinkedChild[] }>(`/admin/parents/${p.id}/children`);
    setTimeout(() => setChildren(Array.isArray(r) ? r : r.children));
  }, done: 'Children loaded' });
  return (
    <>
      <Title name={p.name} badge={`${p.linked_children_count} linked`} tone={p.linked_children_count ? 'ok' : 'warn'} />
      <T color={C.muted}>{[p.phone, p.email].filter(Boolean).join(' · ')}</T>
      {children?.map((c) => (
        <Row key={c.link_id}>
          <View style={{ flex: 1 }}><T semi>{c.name}</T><T size={13} color={C.muted}>{[c.roll_number, humanize(c.relationship_type)].filter(Boolean).join(' · ')}</T></View>
          <Button small kind="secondary" title="Unlink" disabled={busy} onPress={() => act({ ask: { title: `Unlink ${c.name}?`, message: `${p.name} will stop seeing this student.`, ok: 'Unlink', danger: true }, call: () => api.del('/parent/unlink-child', { link_id: c.link_id }), done: 'Unlinked' })} />
        </Row>
      ))}
      <Row>
        <Button flex small kind="secondary" title="Edit" onPress={onEdit} />
        {p.linked_children_count > 0 && !children && <Button flex small kind="secondary" title="Children" disabled={busy} onPress={show} />}
        <Button flex small kind="secondary" title="Link child" onPress={onLink} />
      </Row>
    </>
  );
}

// ---------------------------------------------------------------- Routes
export function RoutesScreen() {
  const [edit, setEdit] = useState<Editing<RouteRow>>(null);
  const [open, setOpen] = useState<number | null>(null);
  const fields: FieldSpec[] = [{ key: 'name', label: 'Route name', required: true }, { key: 'description', label: 'Description', kind: 'long' }];
  return (
    <ListPage<RouteRow>
      load={loadRoutes} id={(r) => r.route_id} empty="No routes yet" text={(r) => `${r.name} ${r.description} ${r.stops.map((s) => s.name).join(' ')}`}
      header={(reload) => (
        <>
          <Button icon="add" title="Add route" onPress={() => setEdit('new')} />
          {edit && <FormSheet title={existing(edit)?.name ?? 'Add route'} fields={fields} editing={edit !== 'new'} initial={existing(edit) ? pick(existing(edit)!, fields) : {}} onClose={() => setEdit(null)}
            submit={async (body) => { const old = existing(edit); await (old ? api.patch(`/admin/routes/${old.route_id}`, body) : api.post('/admin/routes', body)); reload(); }} />}
        </>
      )}
      render={(r, reload) => <RouteCard route={r} reload={reload} open={open === r.route_id} onToggle={() => setOpen(open === r.route_id ? null : r.route_id)} onEdit={() => setEdit(r)} />}
    />
  );
}
function RouteCard({ route: r, reload, open, onToggle, onEdit }: { route: RouteRow; reload: () => void; open: boolean; onToggle: () => void; onEdit: () => void }) {
  const [busy, act] = useAction(reload);
  const move = (i: number, by: number) => {
    const ids = r.stops.map((s) => s.stop_id);
    [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
    void act({ call: () => api.post(`/admin/routes/${r.route_id}/reorder-stops`, { stop_ids: ids }), done: 'Order saved' });
  };
  return (
    <>
      <Title name={r.name} badge={`${r.stops.length} stops`} />
      {!!r.description && <T color={C.muted}>{r.description}</T>}
      <T size={13}>{r.buses.length ? r.buses.map((b) => busLabel(b.bus_number)).join(', ') : 'No bus on this route'}</T>
      {open && (
        <>
          <View style={{ height: 240, borderRadius: 10, overflow: 'hidden' }}>
            <KambusMap pins={r.stops.map((s) => ({ id: `s${s.stop_id}`, kind: 'mystop', latitude: s.latitude, longitude: s.longitude, label: `${s.stop_order}. ${s.name}` }))} fitKey={`${r.route_id}`} />
          </View>
          {r.stops.map((s, i) => (
            <Row key={s.stop_id} style={{ gap: 2 }}>
              <T style={{ flex: 1 }}>{`${i + 1}. ${s.name}`}</T>
              {i > 0 && !busy && <IconButton icon="arrow-up" label={`Move ${s.name} up`} onPress={() => move(i, -1)} />}
              {i < r.stops.length - 1 && !busy && <IconButton icon="arrow-down" label={`Move ${s.name} down`} onPress={() => move(i, 1)} />}
            </Row>
          ))}
        </>
      )}
      <Row>
        <Button flex small kind="secondary" title={open ? 'Hide stops' : 'Stops'} onPress={onToggle} />
        <Button flex small kind="secondary" title="Edit" onPress={onEdit} />
        <Button flex small kind="secondary" title="Delete" disabled={busy} onPress={() => act({ ask: { title: `Delete ${r.name}?`, message: `Its ${r.stops.length} stops are deleted too, and its buses lose their route.`, ok: 'Delete', danger: true }, call: () => api.del(`/admin/routes/${r.route_id}`), done: 'Route deleted' })} />
      </Row>
    </>
  );
}

// ---------------------------------------------------------------- Stops
const stopOption = (s: StopRow) => ({ value: s.stop_id, label: s.name, detail: s.route_name ?? undefined });

export function StopsScreen() {
  const [edit, setEdit] = useState<Editing<StopRow>>(null);
  const routes = useOptions(loadRoutes, routeOption);
  return (
    <ListPage<StopRow>
      load={loadStops} id={(s) => s.stop_id} empty="No stops yet" text={(s) => `${s.name} ${s.route_name}`}
      header={(reload, rows) => (
        <>
          <Button icon="add" title="Add stop" onPress={() => setEdit('new')} />
          {edit && <StopForm stop={existing(edit)} all={rows} routes={routes} onClose={() => setEdit(null)} onSaved={reload} />}
        </>
      )}
      render={(s, reload) => <StopCard stop={s} reload={reload} onEdit={() => setEdit(s)} />}
    />
  );
}
function StopForm({ stop, all, routes, onClose, onSaved }: { stop: StopRow | null; all: StopRow[]; routes: { value: string | number; label: string }[]; onClose: () => void; onSaved: () => void }) {
  const [mode, setMode] = useState<'morning' | 'evening'>('morning');
  const [morning, setMorning] = useState<Point | null>(stop && { latitude: stop.latitude, longitude: stop.longitude });
  const [evening, setEvening] = useState<Point | null>(stop?.evening_latitude != null && stop.evening_longitude != null ? { latitude: stop.evening_latitude, longitude: stop.evening_longitude } : null);
  const fields: FieldSpec[] = [
    { key: 'name', label: 'Stop name', required: true },
    { key: 'route_id', label: 'Route', kind: 'select', options: routes, required: true },
    { key: 'stop_order', label: 'Position on the route', kind: 'number', hint: 'Leave empty to add it at the end.' },
  ];
  return (
    <FormSheet title={stop?.name ?? 'Add stop'} fields={fields} editing={!!stop} initial={stop ? pick(stop, fields) : {}} onClose={onClose}
      submit={async (body) => {
        if (!morning) throw new Error('Tap the map to place the morning stop.');
        const place = { latitude: morning.latitude, longitude: morning.longitude, evening_latitude: evening?.latitude ?? null, evening_longitude: evening?.longitude ?? null };
        if (stop) await api.patch(`/admin/stops/${stop.stop_id}`, { ...body, ...place });
        else {
          const { route_id, ...rest } = body;
          const order = Math.max(0, ...all.filter((s) => s.route_id === route_id).map((s) => s.stop_order)) + 1;
          await api.post(`/admin/routes/${route_id}/stops`, { ...rest, ...place, stop_order: rest.stop_order ?? order });
        }
        onSaved();
      }}>
      <Segmented value={mode} onChange={setMode} options={[{ value: 'morning', label: 'Morning point' }, { value: 'evening', label: 'Evening point' }]} />
      <T size={13} color={C.muted}>{mode === 'morning' ? 'Tap the map where students board.' : 'Optional: tap where students get off in the evening, if it is different.'}</T>
      <View style={{ height: 280, borderRadius: 10, overflow: 'hidden' }}>
        <KambusMap fitKey={stop ? 'stop' : 'new'} onPick={mode === 'morning' ? setMorning : setEvening}
          pins={[...(morning ? [{ id: 'm', kind: 'picked' as const, ...morning, label: 'Morning' }] : []), ...(evening ? [{ id: 'e', kind: 'mystop' as const, ...evening, label: 'Evening' }] : [])]} />
      </View>
    </FormSheet>
  );
}
function StopCard({ stop: s, reload, onEdit }: { stop: StopRow; reload: () => void; onEdit: () => void }) {
  const [busy, act] = useAction(reload);
  return (
    <>
      <Title name={s.name} badge={s.is_active ? `${s.student_count} students` : 'Deactivated'} tone={s.is_active ? 'info' : 'danger'} />
      <T color={C.muted}>{`${s.route_name ?? 'No route'} · stop ${s.stop_order}`}</T>
      <Row>
        <Button flex small kind="secondary" title="Edit" onPress={onEdit} />
        {s.is_active
          ? <Button flex small kind="secondary" title="Remove" disabled={busy} onPress={() => act({ ask: { title: `Remove ${s.name}?`, message: s.student_count ? `${s.student_count} students use this stop.` : undefined, ok: 'Remove', danger: true }, call: () => api.del(`/admin/stops/${s.stop_id}`), done: 'Stop removed' })} />
          : <Button flex small kind="secondary" title="Reactivate" disabled={busy} onPress={() => act({ call: () => api.post(`/admin/stops/${s.stop_id}/reactivate`), done: 'Stop reactivated' })} />}
      </Row>
      {!s.is_active && <DeleteForever what={s.name} path={`/admin/stops/${s.stop_id}/permanent`} reload={reload} />}
    </>
  );
}
