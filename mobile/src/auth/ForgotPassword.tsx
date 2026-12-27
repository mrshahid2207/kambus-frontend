import { useState } from 'react';
import { api } from '../api/client';
import type { Campus } from '../api/types';
import { useLang } from '../i18n';
import { Select } from '../ui/inputs';
import { Button, Card, ErrorBox, Field, Sheet, T } from '../ui/kit';
import { C } from '../ui/theme';
import { useBusy } from '../ui/useLoad';

/** Emails a student a link; the new password is chosen on the page it opens. Mount it anew for each opening. */
export function ForgotPasswordSheet({ onClose, initial, campuses, campusId, onCampus }: {
  onClose: () => void; initial: string; campuses: Campus[]; campusId: number | null; onCampus: (id: number) => void;
}) {
  const { t } = useLang();
  const [identifier, setIdentifier] = useState(initial);
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  const [busy, run] = useBusy();

  const submit = () =>
    run(async () => {
      setError('');
      const id = identifier.trim();
      if (campuses.length > 1 && !campusId) return setError('Choose your campus.');
      if (!id) return setError('Enter your roll number or email.');
      try {
        setSent((await api.post<{ message: string }>('/auth/student/forgot-password', { identifier: id, campus_id: campusId })).message);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'The link could not be sent.');
      }
    });

  return (
    <Sheet title={t('forgot_password')} open onClose={onClose}>
      {sent ? (
        <>
          <Card tone="ok"><T accessibilityRole="alert">{sent}</T></Card>
          <T color={C.muted}>Open the link in the email, choose a new password, then come back here to sign in.</T>
          <Button title="Back to sign in" onPress={onClose} />
        </>
      ) : (
        <>
          <T color={C.muted}>We send a link to the email saved on your account. With it you choose a new password.</T>
          {campuses.length > 1 && (
            <Select label="Campus" value={campusId} placeholder="Choose your campus" onChange={(v) => { setError(''); onCampus(Number(v)); }} options={campuses.map((c) => ({ value: c.id, label: c.name }))} />
          )}
          <Field label="Roll number or email" value={identifier} onChangeText={setIdentifier} maxLength={120} autoCapitalize="none" autoCorrect={false} autoComplete="username" onSubmitEditing={submit} returnKeyType="send" />
          {!!error && <ErrorBox message={error} />}
          <Button title="Email me a link" icon="mail-outline" busy={busy} onPress={submit} />
        </>
      )}
    </Sheet>
  );
}
