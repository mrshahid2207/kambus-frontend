import { useKeepAwake } from 'expo-keep-awake';
import * as Speech from 'expo-speech';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { api } from '../api/client';
import type { TripType, WaitGroup } from '../api/types';
import { AccountCard } from '../common/AccountCard';
import { SPEECH_LANG, useLang } from '../i18n';
import { etaMinutes, formatDistance, haversine, routeDistance } from '../lib/geo';
import KambusMap from '../map/KambusMap';
import type { MapHandle, Pin } from '../map/types';
import { getDeviceId } from '../session/device';
import { useLive, useSession } from '../session/session';
import { confirm, notify, notifyError } from '../ui/feedback';
import { Badge, Button, Card, ErrorBox, IconButton, Loading, Page, Row, Segmented, T } from '../ui/kit';
import { clock, useCountdown } from '../ui/useCountdown';
import { useBusy } from '../ui/useLoad';
import { C, Tone } from '../ui/theme';
import { DetourSheet, SosSheet } from './Incidents';
import { ScanSheet } from './ScanSheet';
import { Trip, useTrip } from './useTrip';

const ANNOUNCE_M = 400;
type Sheets = 'scan' | 'detour' | 'sos' | null;

export function DriverHome() {
  const { t } = useLang();
  const trip = useTrip();
  const [sheet, setSheet] = useState<Sheets>(null);
  const [detour, setDetour] = useState<string | null>(null);
  const [sos, setSos] = useState<string | null>(null);
  const close = () => setSheet(null);
  return (
    <Page>
      <TrustPrompt />
      {trip.error && <ErrorBox message={trip.error} retry={trip.sync} />}
      {sos && (
        <Card tone="danger">
          <T semi color={C.danger}>{sos}</T>
          <Row>
            <Button flex small kind="danger" icon="call" title={t('call_112')} onPress={() => void Linking.openURL('tel:112')} />
            <Button flex small kind="secondary" title={t('clear')} onPress={() => setSos(null)} />
          </Row>
        </Card>
      )}
      {detour && <Card tone="warn"><T semi color={C.warn}>{detour}</T><Button small kind="secondary" title={t('clear_detour')} onPress={() => setDetour(null)} /></Card>}
      {!trip.trip && !trip.error ? <Loading /> : trip.active ? <ActiveTrip trip={trip} open={setSheet} /> : trip.trip && <PreTrip trip={trip} open={setSheet} />}
      <AccountCard warning={trip.active ? t('confirm_logout_active_trip') : undefined} />
      <ScanSheet open={sheet === 'scan'} onClose={close} position={trip.fix} active={trip.active} />
      <DetourSheet open={sheet === 'detour'} onClose={close} onSent={setDetour} />
      <SosSheet open={sheet === 'sos'} onClose={close} position={trip.fix} onSent={setSos} />
    </Page>
  );
}

function PreTrip({ trip, open }: { trip: Trip; open: (s: Sheets) => void }) {
  const { t } = useLang();
  const [type, setType] = useState<TripType | null>(null);
  const [busy, run] = useBusy();
  const { bus, route } = trip;
  if (!bus?.bus_id) return <Card tone="warn"><T semi>{t('toast_bus_not_assigned')}</T><T>{t('toast_bus_not_assigned_msg')}</T></Card>;
  return (
    <>
      <Card>
        <T color={C.muted}>{bus.driver_name}</T>
        <T semi size={26}>{t('bus_badge', { num: bus.bus_number })}</T>
        <T>{bus.route_name ?? t('assigned_route')}</T>
        {route && <T color={C.muted}>{`${t('stops_count', { count: route.stops.length })} · ${t('students_expected', { count: route.total_students_today })}`}</T>}
        <T semi size={13}>{t('select_trip_type')}</T>
        <Segmented value={type} options={[{ value: 'morning', label: t('morning') }, { value: 'evening', label: t('evening') }]}
          onChange={(v) => { setType(v); void trip.loadRoute(v).catch((e) => notifyError(t('loading_route'), e)); }} />
        <Button title={busy ? t('starting_trip') : type === 'morning' ? t('start_morning_trip') : type === 'evening' ? t('start_evening_trip') : t('start_trip_select')} icon="play" busy={busy} disabled={!type} onPress={() => run(() => trip.start(type!))} />
      </Card>
      <ExtraPickups trip={trip} />
      <Button kind="secondary" icon="warning-outline" title={t('sos_breakdown_footer')} onPress={() => open('sos')} />
      {route && <StopList trip={trip} />}
    </>
  );
}

function useAnnouncer(trip: Trip) {
  const { t, lang } = useLang();
  const { has } = useSession();
  const enabled = has('driver_voice_announcements');
  const [muted, setMuted] = useState(false);
  const say = useCallback((text: string, urgent = false) => {
    if (!enabled || muted) return;
    if (urgent) void Speech.stop();
    Speech.speak(text, { language: SPEECH_LANG[lang], rate: 0.95 });
  }, [enabled, muted, lang]);
  const said = useRef<number | null>(null);
  const { next, fix } = trip;
  useEffect(() => {
    if (!next || !fix || said.current === next.stop_id || haversine(fix, next) > ANNOUNCE_M) return;
    said.current = next.stop_id;
    const n = next.student_count;
    say(n === 0 ? t('voice_no_need_stop', { name: next.name }) : n === 1 ? t('voice_next_stop_singular', { name: next.name }) : t('voice_next_stop_plural', { name: next.name, count: n }));
  }, [next, fix, say, t]);
  useEffect(() => () => void Speech.stop(), []);
  return { say, enabled, muted, toggle: () => { if (!muted) void Speech.stop(); setMuted(!muted); } };
}

function ActiveTrip({ trip, open }: { trip: Trip; open: (s: Sheets) => void }) {
  useKeepAwake();
  const { t } = useLang();
  const { has } = useSession();
  const map = useRef<MapHandle>(null);
  const [navMode, setNavMode] = useState(true);
  const [ending, run] = useBusy();
  const voice = useAnnouncer(trip);
  const { fix, next, college, evening, line, route, progress, remaining } = trip;
  const target = next ?? (evening ? null : college);
  const distance = fix && target ? routeDistance(line, fix, target).metres : null;
  const last = evening ? remaining[remaining.length - 1] ?? null : college;
  const finish = fix && last ? etaMinutes(routeDistance(line, fix, last).metres, fix.speed, Math.max(0, remaining.length - (evening ? 1 : 0))) : null;

  const pins = useMemo<Pin[]>(() => {
    const list: Pin[] = (route?.stops ?? []).map((s) => ({ id: `s${s.stop_id}`, kind: s.stop_id === next?.stop_id ? 'mystop' : 'stop', latitude: s.latitude, longitude: s.longitude, label: s.name, dim: progress.passed.has(s.stop_id) }));
    list.push({ id: 'college', kind: 'college', ...college, label: college.name });
    if (fix) list.push({ id: 'bus', kind: 'bus', latitude: fix.latitude, longitude: fix.longitude });
    return list;
  }, [route, next, progress, college, fix]);
  const follow = useMemo(() => (navMode && fix ? { latitude: fix.latitude, longitude: fix.longitude, bearing: fix.speed && fix.speed > 2 ? fix.heading : null } : null), [navMode, fix]);

  const end = () => run(async () => {
    if (await confirm({ title: t('confirm_end_trip_title'), message: t('confirm_end_trip_msg'), ok: t('confirm_end_trip_ok'), cancel: t('cancel'), danger: true })) await trip.end();
  });
  const position = next && route ? route.stops.findIndex((s) => s.stop_id === next.stop_id) + 1 : 0;
  return (
    <>
      <GpsStatus trip={trip} />
      {has('wait_request') && <WaitCard say={voice.say} />}
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <T semi size={13} color={C.muted}>{next ? t('next_stop_header') : evening ? t('trip_complete') : t('final_destination')}</T>
          {next && route && <Badge text={t('stop_order_badge', { order: position, total: route.stops.length })} />}
        </Row>
        <T semi size={26}>{next?.name ?? (evening ? t('all_stops_completed') : college.name)}</T>
        {next && <T semi color={next.student_count ? C.ok : C.warn}>{next.student_count === 0 ? t('no_pickups_badge') : next.student_count === 1 ? t('student_expected_single') : t('students_expected', { count: next.student_count })}</T>}
        {distance !== null && <T>{`${formatDistance(distance)} · ${t('next_stop_eta', { min: etaMinutes(distance, fix?.speed ?? null) })}`}</T>}
        {finish !== null && <T size={13} color={C.muted}>{`${evening ? t('eta_to_final_stop') : t('eta_to_college')}: ${t('duration_approx_min', { min: finish })}`}</T>}
      </Card>
      <View style={{ height: 340, borderRadius: 12, overflow: 'hidden' }}>
        <KambusMap ref={map} pins={pins} line={line} follow={follow} fitKey={navMode ? 'nav' : 'overview'} />
        <Row style={{ position: 'absolute', right: 8, bottom: 8, backgroundColor: '#fff', borderRadius: 22, gap: 0 }}>
          <IconButton icon={navMode ? 'map-outline' : 'navigate-outline'} label={navMode ? t('overview') : t('nav_mode')} onPress={() => setNavMode(!navMode)} />
          <IconButton icon="locate" label={t('recenter')} onPress={() => map.current?.recenter()} />
          {voice.enabled && <IconButton icon={voice.muted ? 'volume-mute-outline' : 'volume-high-outline'} label={voice.muted ? 'Turn voice on' : 'Turn voice off'} onPress={voice.toggle} />}
        </Row>
      </View>
      <Row>
        <Button flex kind="secondary" icon="qr-code-outline" title={t('scan_pass_btn')} onPress={() => open('scan')} />
        <Button flex kind="secondary" icon="git-branch-outline" title={t('detour_btn')} onPress={() => open('detour')} />
        <Button flex kind="danger" icon="warning-outline" title={t('sos_btn')} onPress={() => open('sos')} />
      </Row>
      <ExtraPickups trip={trip} />
      <StopList trip={trip} />
      <Button kind="danger" icon="stop" title={t('end_trip')} busy={ending} onPress={end} />
    </>
  );
}

function GpsStatus({ trip }: { trip: Trip }) {
  const { t } = useLang();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const age = trip.sentAt ? Math.max(0, Math.round((now - trip.sentAt) / 1000)) : null;
  const [tone, title, detail]: [Tone, string, string] =
    trip.problem === 'blocked' ? ['danger', t('status_location_blocked'), t('status_location_blocked_sub')]
    : trip.problem === 'off' ? ['danger', t('status_gps_off'), t('status_gps_off_sub')]
    : age === null ? ['warn', t('status_acquiring_gps'), t('status_waiting_fix')]
    : [age > 20 ? 'warn' : 'ok', age > 20 ? t('status_slow_gps') : t('status_live'), t('status_sending_elapsed', { s: age })];
  return (
    <Card tone={tone}>
      <Row style={{ justifyContent: 'space-between' }}><T semi>{`${t('bus_badge', { num: trip.bus?.bus_number ?? '' })} · ${title}`}</T><T size={13}>{detail}</T></Row>
      {trip.problem && <Button small kind="secondary" title={trip.problem === 'blocked' ? 'Open settings' : 'Check again'} onPress={() => (trip.problem === 'blocked' ? void Linking.openSettings() : void trip.sync())} />}
    </Card>
  );
}

function WaitCard({ say }: { say: (text: string, urgent?: boolean) => void }) {
  const { t } = useLang();
  const [groups, setGroups] = useState<WaitGroup[]>([]);
  const [busy, run] = useBusy();
  const loading = useRef(false);
  const load = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      setGroups((await api.get<{ requests?: WaitGroup[] }>('/driver/wait-requests')).requests ?? []);
    } catch {
      // Shown again by the next poll.
    } finally {
      loading.current = false;
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 8000);
    return () => clearInterval(timer);
  }, [load]);
  useLive((e) => {
    if (e.type === 'wait_request_boarded') notify('ok', t('toast_student_boarded'), t('toast_student_boarded_msg'));
    if (e.type.startsWith('wait')) void load();
  });
  const group = groups[0];
  const requestId = group?.students[0]?.request_id;
  const left = useCountdown(group?.status === 'waiting' ? group.wait_until : group?.auto_accept_at);
  const announced = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!group || announced.current === requestId) return;
    announced.current = requestId;
    say(t('voice_wait_request', { stop: group.stop_name ?? t('upcoming_stop'), minutes: group.minutes, unit: t(group.minutes === 1 ? 'min_singular' : 'min_plural') }), true);
  }, [group, requestId, say, t]);
  if (!group) return null;
  const act = (action: 'skip' | 'complete-early') => run(async () => {
    try {
      await api.post(`/driver/wait-request/${requestId}/${action}`);
      notify(action === 'skip' ? 'warn' : 'ok', t(action === 'skip' ? 'toast_wait_skipped' : 'toast_student_boarded'));
    } catch (e) {
      notifyError(t('toast_failed'), e);
    }
    await load();
  });
  const countdown = group.status === 'accepted' ? t('wait_accepted_arrival')
    : group.status === 'waiting' ? (left ? t('wait_resume_in', { min: Math.floor(left / 60), sec: String(left % 60).padStart(2, '0') }) : t('wait_continue_trip'))
    : left === null ? t('auto_accepting_soon') : left ? t('auto_accepting_in', { time: clock(left) }) : t('auto_accepted');
  return (
    <Card tone="warn">
      <T semi>{t('wait_request_title', { stop: group.stop_name ?? t('upcoming_stop') })}</T>
      <T>{t('wait_students_waiting', { count: group.student_count, student_str: t(group.student_count === 1 ? 'student_singular' : 'students_plural'), min: group.minutes }) + (groups.length > 1 ? t('wait_more_stops', { count: groups.length - 1 }) : '')}</T>
      <T semi size={18}>{countdown}</T>
      {group.status === 'pending' ? <Button kind="secondary" title={t('skip')} busy={busy} onPress={() => act('skip')} /> : <Button title={t('wait_continue_now')} busy={busy} onPress={() => act('complete-early')} />}
    </Card>
  );
}

function ExtraPickups({ trip }: { trip: Trip }) {
  const extra = trip.route?.extra_pickups ?? [];
  if (!extra.length) return null;
  return (
    <Card tone="info">
      <T semi>{`Extra pickups today: ${extra.length}`}</T>
      {extra.map((p) => <T key={p.student_id}>{`${p.student_name}, ${p.stop_name}${p.source_bus_number ? ` (from bus ${p.source_bus_number})` : ''}`}</T>)}
    </Card>
  );
}

function StopList({ trip }: { trip: Trip }) {
  const { t } = useLang();
  const { progress, next, route } = trip;
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <T semi>{t('route_stops_header')}</T>
        {trip.active && <T size={13} color={C.muted}>{t('summary_passed_ratio', { passed: progress.passed.size, total: route?.stops.length ?? 0 })}</T>}
      </Row>
      {route?.stops.map((s, i) => {
        const passed = progress.passed.has(s.stop_id);
        return (
          <Row key={s.stop_id} style={{ opacity: passed ? 0.5 : 1, minHeight: 36 }}>
            <T semi color={C.muted} style={{ width: 26 }}>{passed ? '✓' : i + 1}</T>
            <T semi={s.stop_id === next?.stop_id} style={{ flex: 1 }}>{s.name}</T>
            <T size={13} color={C.muted}>{t('summary_exp', { count: s.student_count })}</T>
          </Row>
        );
      })}
    </Card>
  );
}

function TrustPrompt() {
  const { t } = useLang();
  const { session } = useSession();
  const [open, setOpen] = useState(session?.askTrust === true);
  const [busy, run] = useBusy();
  useEffect(() => {
    if (session?.askTrust !== undefined) return;
    void getDeviceId().then((id) => api.get<{ needs_trust_prompt: boolean }>('/driver/trusted-device/status', { device_id: id })).then((r) => setOpen(r.needs_trust_prompt)).catch(() => {});
  }, [session]);
  if (!open) return null;
  const trust = () => run(async () => {
    try {
      await api.post('/driver/trust-device', { device_id: await getDeviceId() });
      notify('ok', t('device_trusted_success'));
      setOpen(false);
    } catch (e) {
      notifyError(t('toast_failed'), e);
    }
  });
  return (
    <Card tone="info">
      <T semi>{t('trusted_device_title')}</T>
      <T>{t('trusted_device_prompt')}</T>
      <Row>
        <Button flex small title={t('trusted_device_confirm')} busy={busy} onPress={trust} />
        <Button flex small kind="secondary" title={t('trusted_device_dismiss')} onPress={() => setOpen(false)} />
      </Row>
    </Card>
  );
}
