import * as Speech from 'expo-speech';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, ScrollViewInstance, View } from 'react-native';
import { api } from '../../api/client';
import { LANGS, SPEECH_LANG, useLang, type Lang } from '../../i18n';
import { notify } from '../../ui/feedback';
import { Button, Card, Field, IconButton, Row, Segmented, T } from '../../ui/kit';
import { useBusy } from '../../ui/useLoad';
import { C } from '../../ui/theme';

interface Reply { reply?: string; answer?: string; message?: string; speech?: string; lang?: Lang; pending_action?: { token: string } | null }
type Entry = { id: number; who: 'me' | 'kambus'; text: string; speech?: string; lang?: Lang; token?: string };
const PRESETS = ['Which buses are running now?', 'How many students are travelling today?', 'Show open complaints'];

export function AssistantScreen() {
  const { lang, setLang } = useLang();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const [busy, run] = useBusy();
  const scroll = useRef<ScrollViewInstance>(null);
  const nextId = useRef(1);
  const add = (e: Omit<Entry, 'id'>) => setEntries((x) => [...x, { ...e, id: nextId.current++ }]);
  const say = (e: Pick<Entry, 'text' | 'speech' | 'lang'>) => {
    void Speech.stop();
    Speech.speak(e.speech ?? e.text, { language: SPEECH_LANG[e.lang ?? lang] });
  };
  const show = (r: Reply, spoken: boolean) => {
    const entry = { who: 'kambus' as const, text: r.reply ?? r.answer ?? r.message ?? '', speech: r.speech, lang: r.lang, token: r.pending_action?.token };
    // A newer answer, or a spoken yes or no, settles any earlier proposal.
    setEntries((x) => x.map((e) => ({ ...e, token: undefined })));
    add(entry);
    if (spoken) say(entry);
  };
  const ask = (question: string, spoken = false) => run(async () => {
    const q = question.trim();
    if (!q) return;
    setText('');
    add({ who: 'me', text: q });
    try {
      show(await api.post<Reply>('/admin/ai/query', { question: q, lang }), spoken);
    } catch (e) {
      add({ who: 'kambus', text: (e as Error).message });
    }
  });
  const decide = (token: string, yes: boolean) => run(async () => {
    try {
      show(await api.post<Reply>(yes ? '/admin/ai/confirm-action' : '/admin/ai/cancel-action', { token, lang }), false);
    } catch (e) {
      add({ who: 'kambus', text: (e as Error).message });
    }
  });

  useSpeechRecognitionEvent('result', (e) => {
    const said = e.results[0]?.transcript ?? '';
    setText(said);
    if (e.isFinal) {
      setListening(false);
      void ask(said, true);
    }
  });
  useSpeechRecognitionEvent('end', () => setListening(false));
  useSpeechRecognitionEvent('error', (e) => {
    setListening(false);
    if (e.error !== 'aborted' && e.error !== 'no-speech') notify('warn', 'Could not listen', e.message);
  });
  useEffect(() => () => {
    void Speech.stop();
    ExpoSpeechRecognitionModule.abort();
  }, []);
  const mic = async () => {
    if (listening) return ExpoSpeechRecognitionModule.stop();
    void Speech.stop();
    const { granted } = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!granted) return notify('warn', 'Microphone is off', 'Allow it in the phone settings, or type your question.');
    setListening(true);
    ExpoSpeechRecognitionModule.start({ lang: SPEECH_LANG[lang], interimResults: true, continuous: false });
  };
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" onContentSizeChange={() => scroll.current?.scrollToEnd()} contentContainerStyle={{ padding: 16, gap: 10 }}>
        <Segmented value={lang} onChange={setLang} options={LANGS.map((l) => ({ value: l.id, label: l.name }))} />
        {!entries.length && PRESETS.map((p) => <Button key={p} kind="secondary" title={p} onPress={() => ask(p)} />)}
        {entries.map((e) => e.who === 'me'
          ? <View key={e.id} style={{ alignSelf: 'flex-end', maxWidth: '85%', backgroundColor: C.navy, borderRadius: 12, padding: 12 }}><T color="#fff">{e.text}</T></View>
          : (
            <Card key={e.id} style={{ maxWidth: '95%' }}>
              <Row style={{ alignItems: 'flex-start' }}><T style={{ flex: 1 }}>{e.text.replace(/\*\*/g, '')}</T><IconButton icon="volume-medium-outline" label="Listen" onPress={() => say(e)} /></Row>
              {e.token && <Row><Button flex small title="Confirm" disabled={busy} onPress={() => decide(e.token!, true)} /><Button flex small kind="secondary" title="Cancel" disabled={busy} onPress={() => decide(e.token!, false)} /></Row>}
            </Card>
          ))}
        {busy && <T color={C.muted}>Thinking…</T>}
      </ScrollView>
      <Row style={{ padding: 12, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.surface, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}><Field label={listening ? 'Listening…' : 'Ask or give an instruction'} value={text} onChangeText={setText} maxLength={500} onSubmitEditing={() => ask(text)} returnKeyType="send" /></View>
        <IconButton icon={listening ? 'stop-circle' : 'mic'} color={listening ? C.danger : C.navy} label={listening ? 'Stop listening' : 'Speak'} onPress={() => void mic()} />
        <IconButton icon="send" label="Send" onPress={() => ask(text)} />
      </Row>
    </KeyboardAvoidingView>
  );
}
