import { useState } from 'react';
import { api } from '../../api/client';
import type { Campus } from '../../api/types';
import { formatDay, humanize } from '../../lib/format';
import { notify } from '../../ui/feedback';
import { Badge, Button, Line, Row, T } from '../../ui/kit';
import { C } from '../../ui/theme';
import { fetchList, FieldSpec, FormSheet, ListPage, useAction, useOptions } from './crud';

const loadCampuses = () => fetchList<Campus>('/super-admin/campuses', 'campuses');
const campusOption = (c: Campus) => ({ value: c.id, label: c.name });
const options = (...v: string[]) => v.map((value) => ({ value, label: humanize(value) }));

export function CampusesScreen() {
  const [edit, setEdit] = useState<Campus | 'new' | null>(null);
  const [testing, setTesting] = useState(false);
  const old = edit === 'new' ? null : edit;
  const fields: FieldSpec[] = [
    { key: 'name', label: 'Name', required: true },
    ...(old ? [] : [{ key: 'slug', label: 'Short code', required: true, hint: 'Lowercase, used in login IDs. It cannot be changed later.' }]),
    { key: 'campus_type', label: 'Type', kind: 'select', options: options('college', 'school') },
    { key: 'plan_tier', label: 'Plan', kind: 'select', options: options('basic', 'top', 'premium') },
    { key: 'logo_url', label: 'Logo address' },
  ];
  return (
    <ListPage<Campus>
      load={loadCampuses} id={(c) => c.id} empty="No campuses" text={(c) => `${c.name} ${c.slug}`}
      header={(reload) => (
        <>
          <Row>
            <Button flex icon="add" title="Add campus" onPress={() => setEdit('new')} />
            <Button flex kind="secondary" icon="mail-outline" title="Test email" onPress={() => setTesting(true)} />
          </Row>
          {testing && <FormSheet title="Send a test email" saveLabel="Send" fields={[{ key: 'email', label: 'Send to', kind: 'email', required: true, hint: 'Uses the same mail account as sign-up codes and password links.' }]} onClose={() => setTesting(false)}
            submit={async (body) => {
              const r = await api.post<{ sent: boolean; reason: string | null; sent_from: string | null }>('/super-admin/test-email', body);
              if (!r.sent) throw new Error(r.reason ?? 'The email was not sent.');
              notify('ok', 'Email sent', `Sent from ${r.sent_from}. Nothing after a few minutes? Check spam, then the email log of your mail provider.`);
            }} />}
          {edit && <FormSheet title={old?.name ?? 'Add campus'} fields={fields} editing={!!old} onClose={() => setEdit(null)}
            initial={old ? { name: old.name, campus_type: old.campus_type, plan_tier: old.plan_tier ?? 'basic', logo_url: old.logo_url ?? null } : { campus_type: 'college', plan_tier: 'basic' }}
            submit={async (body) => { await (old ? api.patch(`/super-admin/campuses/${old.id}`, body) : api.post('/super-admin/campuses', body)); reload(); }} />}
        </>
      )}
      render={(c, reload) => <CampusRow c={c} reload={reload} onEdit={() => setEdit(c)} />}
    />
  );
}
function CampusRow({ c, reload, onEdit }: { c: Campus; reload: () => void; onEdit: () => void }) {
  const [busy, act] = useAction(reload);
  return (
    <>
      <Row style={{ justifyContent: 'space-between' }}><T semi size={17} style={{ flex: 1 }}>{c.name}</T><Badge text={c.is_active ? 'Active' : 'Inactive'} tone={c.is_active ? 'ok' : 'danger'} /></Row>
      <Line label="Type" value={humanize(c.campus_type)} />
      <Line label="Plan" value={humanize(c.plan_tier)} />
      <Row>
        <Button flex small kind="secondary" title="Edit" onPress={onEdit} />
        <Button flex small kind="secondary" title={c.is_active ? 'Deactivate' : 'Activate'} disabled={busy} onPress={() => act({
          ask: { title: `${c.is_active ? 'Deactivate' : 'Activate'} ${c.name}?`, message: c.is_active ? 'Nobody from this campus will be able to use KAMBUS.' : undefined, ok: c.is_active ? 'Deactivate' : 'Activate', danger: c.is_active },
          call: () => (c.is_active ? api.post(`/super-admin/campuses/${c.id}/deactivate`) : api.post(`/super-admin/campuses/${c.id}/activate`)), done: 'Campus updated',
        })} />
      </Row>
    </>
  );
}

interface Admin { admin_id: number; name: string; phone: string; campus_id: number | null; status: string; created_at: string | null }
const loadAdmins = () => fetchList<Admin>('/admin/admins', 'admins', { all_campuses: 'true' });
export function AdminsScreen() {
  const [sheet, setSheet] = useState<{ kind: 'new' } | { kind: 'password' | 'campus'; admin: Admin } | null>(null);
  const campuses = useOptions(loadCampuses, campusOption);
  const campusField: FieldSpec = { key: 'campus_id', label: 'Campus', kind: 'select', options: campuses, required: true };
  return (
    <ListPage<Admin>
      load={loadAdmins} id={(a) => a.admin_id} empty="No admins" text={(a) => `${a.name} ${a.phone}`}
      header={(reload) => (
        <>
          <Button icon="add" title="Add admin" onPress={() => setSheet({ kind: 'new' })} />
          {sheet?.kind === 'new' && <FormSheet title="Add admin" onClose={() => setSheet(null)} fields={[{ key: 'name', label: 'Name', required: true }, { key: 'phone', label: 'Phone', kind: 'phone', required: true }, { key: 'password', label: 'Password', kind: 'password', required: true }, campusField]}
            submit={async (body) => { await api.post('/admin/create', body); reload(); }} />}
          {sheet?.kind === 'password' && <FormSheet title={`New password for ${sheet.admin.name}`} onClose={() => setSheet(null)} fields={[{ key: 'password', label: 'New password', kind: 'password', required: true }]}
            submit={(body) => api.post(`/admin/admins/${sheet.admin.admin_id}/reset-password`, body)} />}
          {sheet?.kind === 'campus' && <FormSheet title={`Campus for ${sheet.admin.name}`} onClose={() => setSheet(null)} fields={[campusField]} initial={{ campus_id: sheet.admin.campus_id }}
            submit={async (body) => { await api.post(`/super-admin/admins/${sheet.admin.admin_id}/allot-campus`, body); reload(); }} />}
        </>
      )}
      render={(a, reload) => <AdminRow a={a} reload={reload} campus={campuses.find((c) => c.value === a.campus_id)?.label} open={(kind) => setSheet({ kind, admin: a })} />}
    />
  );
}
function AdminRow({ a, reload, campus, open }: { a: Admin; reload: () => void; campus?: string; open: (k: 'password' | 'campus') => void }) {
  const [busy, act] = useAction(reload);
  const active = a.status === 'active';
  return (
    <>
      <Row style={{ justifyContent: 'space-between' }}><T semi style={{ flex: 1 }}>{a.name}</T><Badge text={humanize(a.status)} tone={active ? 'ok' : 'danger'} /></Row>
      <T size={13} color={C.muted}>{[a.phone, campus, formatDay(a.created_at)].filter(Boolean).join(' · ')}</T>
      <Row>
        <Button flex small kind="secondary" title="Password" onPress={() => open('password')} />
        <Button flex small kind="secondary" title="Campus" onPress={() => open('campus')} />
        <Button flex small kind="secondary" title={active ? 'Disable' : 'Enable'} disabled={busy} onPress={() => act({
          ask: { title: `${active ? 'Disable' : 'Enable'} ${a.name}?`, message: active ? 'They will not be able to sign in. If they are signed in now, access can last up to an hour.' : undefined, ok: active ? 'Disable' : 'Enable', danger: active },
          call: () => (active ? api.post(`/admin/admins/${a.admin_id}/disable`) : api.post(`/admin/admins/${a.admin_id}/enable`)), done: 'Admin updated',
        })} />
      </Row>
    </>
  );
}
