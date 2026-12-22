import { useNavigation } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { api } from '../api/client';
import type { StudentProfile } from '../api/types';
import { GENDERS } from '../auth/Signup';
import { AccountCard } from '../common/AccountCard';
import { busLabel, COMPLAINT_REASONS, formatDateTime } from '../lib/format';
import { useSession } from '../session/session';
import { notify, notifyError } from '../ui/feedback';
import { Choice, Select } from '../ui/inputs';
import { Badge, Button, Card, Empty, ErrorBox, Field, Line, Loading, Page, Segmented, Sheet, T } from '../ui/kit';
import { useBusy, useLoad } from '../ui/useLoad';
import { C } from '../ui/theme';

const loadProfile = () => api.get<StudentProfile>('/student/profile');

export function PassScreen() {
  const { data, error, reload } = useLoad(loadProfile);
  if (error && !data) return <Page><ErrorBox message={error} retry={reload} /></Page>;
  if (!data) return <Loading />;
  return (
    <Page>
      <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
        <View accessible accessibilityLabel={`Pass QR code for roll number ${data.roll_number}`} style={{ backgroundColor: '#fff', padding: 12 }}>
          {/* The driver app reads the roll number, exactly as in the web app. */}
          <QRCode value={data.roll_number.trim().toUpperCase()} size={220} color="#0F172A" backgroundColor="#FFFFFF" ecl="M" />
        </View>
        <T semi size={22}>{data.name}</T>
        <T>{data.roll_number}</T>
      </Card>
      <Card>
        <Line label="Bus" value={busLabel(data.bus_number)} />
        <Line label="Stop" value={data.stop_name} />
        <Line label="Route" value={data.route_name} />
      </Card>
    </Page>
  );
}

const DRIVER_REASONS = ['driver_not_on_time', 'over_speeding_rash_driving', 'improper_behaviour', 'foul_language', 'other'];
const STUDENT_REASONS = ['harassment', 'nuisance', 'other'];
interface Peers { gender_restriction: string | null; peers: { student_id: number; name: string; roll_number: string }[] }

export function ComplaintScreen() {
  const nav = useNavigation();
  const [about, setAbout] = useState<'driver' | 'student'>('driver');
  const [reason, setReason] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [target, setTarget] = useState<number | null>(null);
  const [audience, setAudience] = useState('both');
  const [busy, run] = useBusy();
  const peers = useLoad(useCallback(() => api.get<Peers>('/student/bus-peers'), []));
  const needsText = reason === 'other' || reason === 'harassment' || reason === 'nuisance';
  const submit = () =>
    run(async () => {
      try {
        await api.post('/student/driver-complaint', {
          reason, description: description.trim() || null, target_student_id: about === 'student' ? target : null, audience: about === 'student' ? audience : 'both',
        });
        notify('ok', 'Report sent', 'Your transport office can see it now.');
        nav.goBack();
      } catch (e) {
        notifyError('Report not sent', e);
      }
    });
  return (
    <Page>
      <Segmented value={about} onChange={(v) => { setAbout(v); setReason(null); }} options={[{ value: 'driver', label: 'About the driver' }, { value: 'student', label: 'About a student' }]} />
      {about === 'student' && (
        <>
          {peers.error && <ErrorBox message={peers.error} retry={peers.reload} />}
          <Select label="Student" value={target} onChange={(v) => setTarget(Number(v))} options={(peers.data?.peers ?? []).map((p) => ({ value: p.student_id, label: p.name, detail: p.roll_number }))} />
        </>
      )}
      <T semi size={13}>What happened?</T>
      {(about === 'driver' ? DRIVER_REASONS : STUDENT_REASONS).map((r) => <Choice key={r} label={COMPLAINT_REASONS[r]} selected={reason === r} onPress={() => setReason(r)} />)}
      <Field label={needsText ? 'Describe it' : 'Describe it (optional)'} value={description} onChangeText={setDescription} multiline maxLength={1000} />
      {about === 'student' && !peers.data?.gender_restriction && (
        <><T semi size={13}>Who should be asked to confirm it?</T>
          <Segmented value={audience} onChange={setAudience} options={[{ value: 'both', label: 'Everyone' }, { value: 'girls', label: 'Girls' }, { value: 'boys', label: 'Boys' }]} /></>
      )}
      <T size={13} color={C.muted}>Other students on your bus may be asked whether they noticed this too.</T>
      <Button title="Send report" busy={busy} disabled={!reason || (needsText && !description.trim()) || (about === 'student' && !target)} onPress={submit} />
    </Page>
  );
}

interface Message { id: number; category: string; message: string; status: string; created_at: string; reply: string | null; replied_at: string | null; admin_name: string | null }

export function MessagesScreen() {
  const [text, setText] = useState('');
  const [category, setCategory] = useState('general');
  const [busy, run] = useBusy();
  const { data, error, loading, reload, refresh, refreshing } = useLoad(useCallback(async () => {
    const r = await api.get<Message[] | { messages: Message[] }>('/student/messages');
    return Array.isArray(r) ? r : r.messages;
  }, []));
  const send = () =>
    run(async () => {
      try {
        await api.post('/student/message-admin', { message: text.trim(), category });
        setText('');
        notify('ok', 'Message sent');
        void reload();
      } catch (e) {
        notifyError('Message not sent', e);
      }
    });
  return (
    <Page onRefresh={refresh} refreshing={refreshing}>
      <Card>
        <Segmented value={category} onChange={setCategory} options={[{ value: 'general', label: 'General' }, { value: 'bus-related', label: 'Bus and route' }]} />
        <Field label="Message to the transport office" value={text} onChangeText={setText} multiline maxLength={2000} />
        <Button title="Send" busy={busy} disabled={!text.trim()} onPress={send} />
      </Card>
      {loading && <Loading />}
      {error && <ErrorBox message={error} retry={reload} />}
      {data?.length === 0 && <Empty icon="chatbubbles-outline" title="No messages yet" />}
      {data?.map((m) => (
        <Card key={m.id}>
          <T>{m.message}</T>
          <T size={12} color={C.muted}>{formatDateTime(m.created_at)}</T>
          {m.reply ? <Card tone="ok"><T semi size={13}>{m.admin_name ?? 'Transport office'}</T><T>{m.reply}</T><T size={12} color={C.muted}>{formatDateTime(m.replied_at)}</T></Card> : <Badge text="Waiting for a reply" tone="warn" />}
        </Card>
      ))}
    </Page>
  );
}

export function ProfileScreen() {
  const { has } = useSession();
  const nav = useNavigation<{ navigate: (s: string) => void }>();
  const [editing, setEditing] = useState(false);
  const { data, error, loading, reload, refresh, refreshing } = useLoad(loadProfile);
  return (
    <Page onRefresh={refresh} refreshing={refreshing}>
      {loading && <Loading />}
      {error && <ErrorBox message={error} retry={reload} />}
      {data && (
        <Card>
          <T semi size={20}>{data.name}</T>
          <Line label="Roll number" value={data.roll_number} />
          <Line label="Department" value={data.department} />
          <Line label="Phone" value={data.phone} />
          <Line label="Email" value={data.email} />
          <Line label="Bus" value={busLabel(data.bus_number)} />
          <Line label="Stop" value={data.stop_name} />
          <Button small kind="secondary" title="Edit profile" onPress={() => setEditing(true)} />
        </Card>
      )}
      {has('student_to_admin_query') && <Button kind="secondary" icon="chatbubbles-outline" title="Message the transport office" onPress={() => nav.navigate('Messages')} />}
      <AccountCard />
      {data && editing && <EditProfile profile={data} onClose={() => setEditing(false)} onSaved={reload} />}
    </Page>
  );
}

function EditProfile({ profile, onClose, onSaved }: { profile: StudentProfile; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ name: profile.name, phone: profile.phone ?? '', email: profile.email ?? '', department: profile.department ?? '', password: '' });
  const [gender, setGender] = useState(profile.gender?.toLowerCase() || null);
  const [busy, run] = useBusy();
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const save = () =>
    run(async () => {
      const before = { name: profile.name, phone: profile.phone ?? '', email: profile.email ?? '', department: profile.department ?? '', password: '' };
      // Send only what changed, so an untouched blank field is never saved.
      const body: Record<string, string> = {};
      for (const k of Object.keys(form) as (keyof typeof form)[]) {
        const value = k === 'password' ? form[k] : form[k].trim();
        if (value !== before[k]) body[k] = value;
      }
      if (gender && gender !== profile.gender?.toLowerCase()) body.gender = gender;
      try {
        if (Object.keys(body).length) await api.patch('/student/profile', body);
        notify('ok', 'Profile saved');
        onSaved();
        onClose();
      } catch (e) {
        notifyError('Could not save', e);
      }
    });
  return (
    <Sheet title="Edit profile" open onClose={onClose}>
      <Field label="Name" value={form.name} onChangeText={set('name')} />
      <Field label="Phone" value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
      <Field label="Email" value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" />
      <Field label="Department" value={form.department} onChangeText={set('department')} />
      <T semi size={13}>Gender</T>
      <Segmented options={GENDERS} value={gender} onChange={setGender} />
      <Field label="New password (optional)" value={form.password} onChangeText={set('password')} secure autoComplete="new-password" />
      <Button title="Save" busy={busy} onPress={save} />
    </Sheet>
  );
}
