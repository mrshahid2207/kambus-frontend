import { api } from '../api/client';
import type { AppNotification } from '../api/types';
import { busLabel, COMPLAINT_REASONS } from '../lib/format';
import { notify, notifyError } from '../ui/feedback';
import { Button, Card, Row, T } from '../ui/kit';
import { useBusy } from '../ui/useLoad';
import { C } from '../ui/theme';

export interface Poll { notificationId: number; message: string; complaint_id?: number; reason?: string; description?: string; driver_name?: string; bus_number?: string }

export function parsePayload(p: AppNotification['payload']): Partial<Poll> {
  if (typeof p !== 'string') return (p ?? {}) as Partial<Poll>;
  try {
    return JSON.parse(p) ?? {};
  } catch {
    return {};
  }
}

/** Another student reported a problem: did you see it too? */
export function PollCard({ poll, more, onDone }: { poll: Poll; more: number; onDone: () => void }) {
  const [busy, run] = useBusy();
  const answer = (response: 'yes' | 'no') =>
    run(async () => {
      try {
        await api.post('/student/driver-complaint/verify', { complaint_id: poll.complaint_id, response });
        notify('ok', 'Thanks for answering');
        onDone();
      } catch (e) {
        notifyError('Answer not saved', e);
      }
    });
  return (
    <Card>
      <T semi>Did you notice this too?</T>
      <T>{poll.description || (poll.reason && COMPLAINT_REASONS[poll.reason]) || poll.message}</T>
      <T size={13} color={C.muted}>{[poll.bus_number && busLabel(poll.bus_number), poll.driver_name].filter(Boolean).join(' · ')}</T>
      <Row>
        <Button flex small title="Yes" disabled={busy} onPress={() => answer('yes')} />
        <Button flex small kind="secondary" title="No" disabled={busy} onPress={() => answer('no')} />
        <Button flex small kind="ghost" title="Not now" onPress={onDone} />
      </Row>
      {more > 0 && <T size={12} color={C.muted}>{`${more} more to answer`}</T>}
    </Card>
  );
}
