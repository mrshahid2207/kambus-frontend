import { useState } from 'react';
import { api } from '../api/client';
import { Key, useLang } from '../i18n';
import type { Point } from '../lib/geo';
import { notify } from '../ui/feedback';
import { Choice } from '../ui/inputs';
import { Button, ErrorBox, Segmented, Sheet, T } from '../ui/kit';
import { useBusy } from '../ui/useLoad';
import { Linking } from 'react-native';

/** The values are what the backend and admin screens expect; only labels are translated. */
const DETOURS: { value: string; key: Key }[] = [
  { value: 'Road Construction', key: 'detour_road_work' }, { value: 'Heavy Traffic', key: 'detour_traffic_jam' },
  { value: 'Waterlogging', key: 'detour_weather' }, { value: 'Road Blocked', key: 'detour_road_closed' },
];
const INCIDENTS: { value: string; key: Key }[] = [
  { value: 'Vehicle Breakdown', key: 'sos_breakdown' }, { value: 'Medical Emergency', key: 'sos_medical' },
  { value: 'Accident', key: 'sos_accident' }, { value: 'Security Alert', key: 'sos_security' },
];

export function DetourSheet({ open, onClose, onSent }: { open: boolean; onClose: () => void; onSent: (text: string) => void }) {
  const { t } = useLang();
  const [reason, setReason] = useState(DETOURS[0]);
  const [delay, setDelay] = useState(10);
  const [error, setError] = useState('');
  const [busy, run] = useBusy();
  const send = () => run(async () => {
    setError('');
    try {
      const r = await api.post<{ message?: string }>('/driver/report-detour', { reason: reason.value, delay_minutes: delay });
      onSent(t('active_detour_banner_text', { reason: t(reason.key), delay }));
      notify('warn', t('toast_detour_broadcasted'), r.message);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  });
  return (
    <Sheet title={t('report_detour_modal_title')} open={open} onClose={onClose}>
      <T semi size={13}>{t('reason_for_detour')}</T>
      {DETOURS.map((d) => <Choice key={d.value} label={t(d.key)} selected={d === reason} onPress={() => setReason(d)} />)}
      <T semi size={13}>{t('estimated_delay')}</T>
      <Segmented value={delay} onChange={setDelay} options={[5, 10, 15, 20].map((m) => ({ value: m, label: `+${m}` }))} />
      {!!error && <ErrorBox message={error} />}
      <Button title={busy ? t('broadcasting') : t('broadcast_detour_btn')} busy={busy} onPress={send} />
    </Sheet>
  );
}

export function SosSheet({ open, onClose, position, onSent }: { open: boolean; onClose: () => void; position: Point | null; onSent: (text: string) => void }) {
  const { t } = useLang();
  const [incident, setIncident] = useState<(typeof INCIDENTS)[number] | null>(null);
  const [error, setError] = useState('');
  const [busy, run] = useBusy();
  const send = () => run(async () => {
    if (!incident) return;
    setError('');
    try {
      const r = await api.post<{ message?: string }>('/driver/emergency-sos', { incident_type: incident.value, latitude: position?.latitude ?? null, longitude: position?.longitude ?? null });
      onSent(t('active_sos_banner_text', { type: t(incident.key) }));
      notify('danger', t('toast_sos_dispatched'), r.message);
      setIncident(null);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  });
  return (
    <Sheet title={t('sos_modal_title')} open={open} onClose={onClose}>
      <Button kind="secondary" icon="call" title={`${t('police_emergency')}: 112`} onPress={() => void Linking.openURL('tel:112')} />
      <Button kind="secondary" icon="call" title={`${t('college_transport_cell')}: 0870 256 4888`} onPress={() => void Linking.openURL('tel:08702564888')} />
      <T semi size={13}>{t('select_incident_type')}</T>
      {INCIDENTS.map((d) => <Choice key={d.value} label={t(d.key)} selected={d === incident} onPress={() => setIncident(d)} />)}
      {!!error && <ErrorBox message={error} />}
      <Button kind="danger" title={busy ? t('transmitting_sos') : t('transmit_sos_btn')} busy={busy} disabled={!incident} onPress={send} />
    </Sheet>
  );
}
