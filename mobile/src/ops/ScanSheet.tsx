import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRef, useState } from 'react';
import { Linking, Vibration, View } from 'react-native';
import { api } from '../api/client';
import type { ScanResult } from '../api/types';
import { useLang } from '../i18n';
import type { Point } from '../lib/geo';
import { Button, Card, Field, Line, Sheet, T } from '../ui/kit';
import { C } from '../ui/theme';
import { scanBody } from './scan';

const REPEAT_MS = 5000;

export function ScanSheet({ open, onClose, position, active }: { open: boolean; onClose: () => void; position: Point | null; active: boolean }) {
  const { t } = useLang();
  const [permission, askPermission] = useCameraPermissions();
  const [roll, setRoll] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const last = useRef({ value: '', at: 0 });

  const check = async (value: string, manual: boolean) => {
    const query = value.trim();
    if (!query || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const r = await api.post<ScanResult>('/driver/scan-pass', scanBody(query, manual, position));
      if (!r.valid) throw new Error(r.message || t('student_not_found_assigned'));
      setResult(r);
      setRoll('');
      Vibration.vibrate(100);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('network_error'));
      Vibration.vibrate([0, 100, 50, 100]);
    } finally {
      last.current = { value: query, at: Date.now() };
      lock.current = false;
      setBusy(false);
    }
  };
  // The camera reports the same code many times a second while it is in view.
  const scanned = (value: string) => {
    if (value.trim() === last.current.value && Date.now() - last.current.at < REPEAT_MS) return;
    void check(value, false);
  };
  const away = result?.status === 'warning_not_travelling';
  return (
    <Sheet title={t('scan_pass_modal_title')} open={open} onClose={onClose}>
      {!active ? <Card tone="warn"><T>Start the trip first, then scan passes.</T></Card> : (
        <>
          {permission?.granted ? (
            <View style={{ height: 260, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000' }}>
              {open && <CameraView style={{ flex: 1 }} facing="back" onBarcodeScanned={({ data }) => scanned(data)} barcodeScannerSettings={{ barcodeTypes: ['qr', 'code128', 'code39', 'ean13'] }} />}
            </View>
          ) : <Button kind="secondary" icon="camera-outline" title={t('start_camera')} onPress={() => (permission && !permission.canAskAgain ? void Linking.openSettings() : void askPermission())} />}
          <T size={13} color={C.muted}>{t('scanner_instruction')}</T>
          {result && (
            <Card tone={away ? 'warn' : 'ok'}>
              <T semi>{away ? t('marked_not_travelling') : t('pass_valid_active')}</T>
              <T semi size={20}>{result.student_name}</T>
              <Line label="Roll" value={result.roll_number} />
              <Line label={t('stop_label')} value={result.stop_name} />
              <Line label="Scan" value={result.direction === 'drop' ? 'Dropped' : 'Boarded'} />
            </Card>
          )}
          {!!error && <Card tone="danger"><T semi>{t('invalid_pass_title')}</T><T>{error}</T></Card>}
          <Field label={t('or_enter_roll')} value={roll} onChangeText={setRoll} autoCapitalize="characters" autoCorrect={false} onSubmitEditing={() => void check(roll, true)} />
          <Button title={busy ? t('checking') : t('verify')} busy={busy} disabled={!roll.trim()} onPress={() => void check(roll, true)} />
        </>
      )}
    </Sheet>
  );
}
