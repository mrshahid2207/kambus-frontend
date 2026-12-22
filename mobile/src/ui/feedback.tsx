import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '../api/client';
import { Button, T } from './kit';
import { C, RADIUS, Tone, TONE } from './theme';

interface Toast { id: number; tone: Tone; title: string; message?: string }
interface Question { title: string; message?: string; ok: string; cancel: string; danger?: boolean; resolve: (yes: boolean) => void }

/**
 * Every open Sheet mounts its own host, because a native modal covers anything
 * drawn by the root. Toasts go to all hosts; a question goes to the top one.
 */
interface Host { show: (t: Toast) => void; ask: (q: Question) => void }
const hosts: Host[] = [];
let nextId = 1;

export function notify(tone: Tone, title: string, message?: string) {
  const toast = { id: nextId++, tone, title, message };
  hosts.forEach((h) => h.show(toast));
}
export function notifyError(title: string, error: unknown) {
  // A 401 already sends the user to the sign-in screen with its own message.
  if (error instanceof ApiError && error.status === 401) return;
  notify('danger', title, error instanceof Error ? error.message : undefined);
}
export const confirm = (q: { title: string; message?: string; ok?: string; cancel?: string; danger?: boolean }) =>
  new Promise<boolean>((resolve) => {
    const top = hosts[hosts.length - 1];
    if (top) top.ask({ ok: 'Confirm', cancel: 'Cancel', ...q, resolve });
    else resolve(false);
  });

export function FeedbackHost() {
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<Toast | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  useEffect(() => {
    const host = { show: setToast, ask: setQuestion };
    hosts.push(host);
    return () => void hosts.splice(hosts.indexOf(host), 1);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.tone === 'danger' ? 7000 : 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  const answer = (yes: boolean) => {
    question?.resolve(yes);
    setQuestion(null);
  };
  return (
    <>
      {toast && (
        <Pressable
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          onPress={() => setToast(null)}
          style={[s.toast, { top: insets.top + 8, backgroundColor: TONE[toast.tone].bg, borderColor: TONE[toast.tone].fg }]}>
          <T semi color={TONE[toast.tone].fg}>{toast.title}</T>
          {!!toast.message && <T size={13} color={TONE[toast.tone].fg}>{toast.message}</T>}
        </Pressable>
      )}
      <Modal visible={!!question} transparent animationType="fade" onRequestClose={() => answer(false)}>
        <View style={s.backdrop}>
          <View style={s.dialog}>
            <T semi size={18}>{question?.title}</T>
            {!!question?.message && <T color={C.muted}>{question.message}</T>}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
              <Button flex kind="secondary" title={question?.cancel ?? ''} onPress={() => answer(false)} />
              <Button flex kind={question?.danger ? 'danger' : 'primary'} title={question?.ok ?? ''} onPress={() => answer(true)} />
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}
const s = StyleSheet.create({
  toast: { position: 'absolute', left: 12, right: 12, zIndex: 100, borderWidth: 1, borderRadius: RADIUS, padding: 12, gap: 2 },
  backdrop: { flex: 1, backgroundColor: 'rgba(23,53,65,0.45)', justifyContent: 'center', padding: 24 },
  dialog: { backgroundColor: C.surface, borderRadius: RADIUS, padding: 20, gap: 10, width: '100%', maxWidth: 440, alignSelf: 'center' },
});
