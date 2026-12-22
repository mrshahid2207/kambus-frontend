import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { GENDERS } from '../auth/Signup';
import { notifyError } from '../ui/feedback';
import { Select } from '../ui/inputs';
import { Button, Card, Segmented, T } from '../ui/kit';
import { useBusy } from '../ui/useLoad';

interface Status { is_completed: boolean; bus_assigned: boolean; bus_number: string | null; needs_gender: boolean; stop_id: number | null; available_stops: { stop_id: number; name: string }[] }

/** Asks a new student for their stop, and for a gender if the college has not recorded one. */
export function OnboardingGate({ onDone }: { onDone: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [stop, setStop] = useState<number | null>(null);
  const [gender, setGender] = useState<string | null>(null);
  const [busy, run] = useBusy();
  useEffect(() => {
    api.get<Status>('/student/onboarding-status').then(setStatus).catch(() => {});
  }, []);
  if (!status) return null;
  const needsStop = status.bus_assigned && !status.stop_id && status.available_stops.length > 0;
  if (!needsStop && !status.needs_gender) return null;
  const save = () =>
    run(async () => {
      try {
        if (needsStop) await api.post('/student/select-stop', { stop_id: stop, gender });
        else await api.patch('/student/gender', { gender });
        setStatus(null);
        onDone();
      } catch (e) {
        notifyError('Could not save', e);
      }
    });
  return (
    <Card>
      <T semi size={18}>{needsStop ? 'Choose your stop' : 'One more detail'}</T>
      {needsStop && <Select label="Where do you board?" value={stop} onChange={(v) => setStop(Number(v))} options={status.available_stops.map((s) => ({ value: s.stop_id, label: s.name }))} />}
      {status.needs_gender && (<><T size={13}>Gender, used for buses reserved for boys or girls</T><Segmented options={GENDERS} value={gender} onChange={setGender} /></>)}
      <Button title="Save" busy={busy} disabled={(needsStop && !stop) || (status.needs_gender && !gender)} onPress={save} />
    </Card>
  );
}
