import { useState } from 'react';
import { api } from '../api/client';
import type { TravelStatus } from '../api/types';
import { isoDate } from '../lib/format';
import { notify, notifyError } from '../ui/feedback';
import { DateField } from '../ui/inputs';
import { Button, Card, Sheet, T } from '../ui/kit';
import { useBusy } from '../ui/useLoad';

/** Used by students for themselves and by parents for a child. */
export function TravelSheet({ open, status, studentId, name, onClose, onChanged }: {
  open: boolean; status: Pick<TravelStatus, 'status'> & Partial<TravelStatus> | null; studentId?: number; name?: string; onClose: () => void; onChanged: () => void;
}) {
  const today = isoDate(new Date());
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [busy, run] = useBusy();
  const who = name ?? 'you';
  const send = (body: Record<string, unknown>, message: string) =>
    run(async () => {
      try {
        await api.post('/student/travel-status', { ...body, student_id: studentId ?? null });
        notify('ok', 'Status updated', message);
        onChanged();
        onClose();
      } catch (e) {
        notifyError('Could not update', e);
      }
    });
  return (
    <Sheet title={status?.status === 'not_travelling' ? 'Travelling again?' : 'Not travelling'} open={open} onClose={onClose}>
      {status?.status === 'not_travelling' ? (
        <>
          <T>{`The driver will expect ${who} at the stop again.`}</T>
          {status.can_revoke === false && <Card tone="warn"><T>This can be undone once a week, and it has been used already.</T></Card>}
          <Button title="Mark as travelling" busy={busy} disabled={status.can_revoke === false} onPress={() => send({ status: 'travelling' }, 'Marked as travelling.')} />
        </>
      ) : (
        <>
          <T>{`The driver will be told not to expect ${who} on these days.`}</T>
          <DateField label="From" value={start} min={today} onChange={(v) => { setStart(v); if (end < v) setEnd(v); }} />
          <DateField label="To" value={end} min={start} onChange={setEnd} />
          <T size={13}>You can undo this once a week.</T>
          <Button title="Mark as not travelling" busy={busy} disabled={end < start} onPress={() => send({ status: 'not_travelling', start_date: start, end_date: end }, 'Marked as not travelling.')} />
        </>
      )}
    </Sheet>
  );
}
