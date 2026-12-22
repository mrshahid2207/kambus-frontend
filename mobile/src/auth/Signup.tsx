import { useState } from 'react';
import { api, ApiError } from '../api/client';
import type { LoginResponse } from '../api/types';
import { useSession } from '../session/session';
import { Button, Field, Segmented, Sheet, T } from '../ui/kit';
import { useBusy } from '../ui/useLoad';
import { notify } from '../ui/feedback';
import { C } from '../ui/theme';

export const GENDERS = [{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }, { value: 'other', label: 'Other' }];

export function SignupSheet({ open, onClose, campusId, onVerify }: { open: boolean; onClose: () => void; campusId: number | null; onVerify: (email: string, note: string) => void }) {
  const [form, setForm] = useState({ name: '', roll_number: '', email: '', phone: '', password: '' });
  const [gender, setGender] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, run] = useBusy();
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = () =>
    run(async () => {
      setError('');
      if (Object.values(form).some((v) => !v.trim()) || !gender) return setError('Fill in every field.');
      const email = form.email.trim();
      try {
        await api.post('/auth/student/signup', {
          ...form, name: form.name.trim(), email, phone: form.phone.trim(), roll_number: form.roll_number.trim().toUpperCase(), gender, campus_id: campusId,
        });
        onVerify(email, `We sent a 6-digit code to ${email}. It is valid for 10 minutes.`);
      } catch (e) {
        if (e instanceof ApiError && e.status === 502) {
          onVerify(email, 'Your account was created, but the email could not be sent. Ask for a new code below.');
        } else setError(e instanceof Error ? e.message : 'Registration failed.');
      }
    });

  return (
    <Sheet title="Register as a student" open={open} onClose={onClose}>
      <Field label="Full name" value={form.name} onChangeText={set('name')} autoComplete="name" />
      <Field label="Roll number" value={form.roll_number} onChangeText={set('roll_number')} autoCapitalize="characters" autoCorrect={false} />
      <T semi size={13}>Gender</T>
      <Segmented options={GENDERS} value={gender} onChange={setGender} />
      <Field label="Email" value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
      <Field label="Phone" value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" autoComplete="tel" />
      <Field label="Password" value={form.password} onChangeText={set('password')} secure autoComplete="new-password" />
      {!!error && <T color={C.danger}>{error}</T>}
      <Button title="Register" busy={busy} onPress={submit} />
      <Button kind="ghost" title="I already have a code" onPress={() => onVerify(form.email.trim(), 'Enter the code from your email.')} />
    </Sheet>
  );
}

export function VerifySheet({ open, onClose, email: initial, note }: { open: boolean; onClose: () => void; email: string; note: string }) {
  const { signIn } = useSession();
  const [email, setEmail] = useState(initial);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, run] = useBusy();
  const act = (fn: () => Promise<void>) =>
    run(async () => {
      setError('');
      if (!email.includes('@')) return setError('Enter the email you registered with.');
      await fn().catch((e: Error) => setError(e.message));
    });
  const address = email.trim().toLowerCase();
  const verify = () =>
    act(async () => {
      if (code.length !== 6) return setError('Enter the 6-digit code.');
      const r = await api.post<LoginResponse>('/auth/student/verify-otp', { email: address, otp_code: code });
      onClose();
      if (r.access_token) await signIn(r);
      else notify('ok', 'Email verified', 'Please sign in.');
    });
  const resend = () =>
    act(async () => {
      await api.post('/auth/student/resend-otp', { email: address });
      notify('ok', 'New code sent', `Check ${address}.`);
    });
  return (
    <Sheet title="Verify your email" open={open} onClose={onClose}>
      <T color={C.muted}>{note}</T>
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
      <Field label="6-digit code" value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" autoComplete="one-time-code" />
      {!!error && <T color={C.danger}>{error}</T>}
      <Button title="Verify" busy={busy} onPress={verify} />
      <Button kind="secondary" title="Send new code" disabled={busy} onPress={resend} />
    </Sheet>
  );
}
