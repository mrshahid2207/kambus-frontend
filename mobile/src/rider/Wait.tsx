import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { WaitEligibility, WaitStatus } from '../api/types';
import { notify, notifyError } from '../ui/feedback';
import { Button, Card, ErrorBox, Loading, Segmented, Sheet, T } from '../ui/kit';
import { clock, useCountdown } from '../ui/useCountdown';
import { useBusy } from '../ui/useLoad';

const OPEN = ['pending', 'accepted', 'waiting'];

export function WaitSheet({ open, status, onClose, onChanged }: { open: boolean; status: WaitStatus | null; onClose: () => void; onChanged: () => void }) {
  const active = !!status?.status && OPEN.includes(status.status);
  return (
    <Sheet title="Ask the bus to wait" open={open} onClose={onClose}>
      {open && (active ? <ActiveWait status={status!} onChanged={onChanged} onClose={onClose} /> : <NewWait onChanged={onChanged} />)}
    </Sheet>
  );
}

function ActiveWait({ status, onChanged, onClose }: { status: WaitStatus; onChanged: () => void; onClose: () => void }) {
  const [busy, run] = useBusy();
  const left = useCountdown(status.status === 'waiting' ? status.wait_until : status.auto_accept_at);
  const act = (action: 'board' | 'cancel') =>
    run(async () => {
      try {
        await api.post(`/student/wait-request/${status.request_id}/${action}`);
        notify('ok', action === 'board' ? 'Marked as boarded' : 'Request cancelled');
        onChanged();
        onClose();
      } catch (e) {
        notifyError('Could not update', e);
      }
    });
  const text = status.status === 'pending' ? 'Waiting for the driver to respond' : status.status === 'accepted' ? 'Accepted. The bus will wait for you.' : 'The bus is waiting for you now';
  return (
    <>
      <Card tone={status.status === 'pending' ? 'info' : 'ok'}>
        <T semi>{text}</T>
        <T>{`${status.minutes} min at ${status.stop_name ?? 'your stop'}`}</T>
        {left !== null && status.status !== 'accepted' && <T semi size={24}>{clock(left)}</T>}
      </Card>
      {status.status === 'waiting' && <Button title="I have boarded" busy={busy} onPress={() => act('board')} />}
      <Button kind="secondary" title="Cancel request" disabled={busy} onPress={() => act('cancel')} />
    </>
  );
}

function NewWait({ onChanged }: { onChanged: () => void }) {
  const [state, setState] = useState<WaitEligibility | null>(null);
  const [error, setError] = useState('');
  const [minutes, setMinutes] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [busy, run] = useBusy();
  useEffect(() => {
    let current = true;
    api.get<WaitEligibility>('/student/wait-request/eligibility')
      .then((r) => current && (setState(r), setError('')))
      .catch((e: Error) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [attempt]);
  const retry = () => {
    setState(null);
    setError('');
    setAttempt((a) => a + 1);
  };
  if (error) return <ErrorBox message={error} retry={retry} />;
  if (!state) return <Loading />;
  if (!state.eligible) return <><Card tone="warn"><T>{state.reason ?? 'You cannot ask the bus to wait right now.'}</T></Card><Button kind="secondary" title="Check again" onPress={retry} /></>;
  const send = () =>
    run(async () => {
      try {
        await api.post('/student/wait-request', { minutes });
        notify('ok', 'Request sent', 'We will tell you when the driver responds.');
        onChanged();
      } catch (e) {
        notifyError('Request not sent', e);
        retry();
      }
    });
  return (
    <>
      <T>{`Your bus is about ${state.eta_minutes} min away. How long do you need?`}</T>
      <Segmented value={minutes} onChange={setMinutes} options={Array.from({ length: state.max_minutes ?? 1 }, (_, i) => ({ value: i + 1, label: `${i + 1} min` }))} />
      <Button title="Send request" busy={busy} onPress={send} />
    </>
  );
}
