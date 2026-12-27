import { useEffect, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, ApiError } from '../api/client';
import type { Campus, LoginResponse } from '../api/types';
import { VARIANT } from '../config';
import { Key, LANGS, useLang } from '../i18n';
import { getDeviceId } from '../session/device';
import { useSession } from '../session/session';
import { readJson, removeKey, writeJson } from '../session/storage';
import { Button, Card, Field, Segmented, T, Toggle } from '../ui/kit';
import { Select } from '../ui/inputs';
import { useBusy } from '../ui/useLoad';
import { ForgotPasswordSheet } from './ForgotPassword';
import { cleanPhone } from './phone';
import { SignupSheet, VerifySheet } from './Signup';
import { C } from '../ui/theme';

const REMEMBER_KEY = 'kambus_remembered_login';
interface Remembered { identifier: string; as: 'student' | 'parent'; campusId: number | null }
const rider = VARIANT === 'rider';

export function LoginScreen() {
  const { t, lang, setLang } = useLang();
  const { signIn } = useSession();
  const [as, setAs] = useState<'student' | 'parent'>('student');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [campusId, setCampusId] = useState<number | null>(null);
  const [sheet, setSheet] = useState<'signup' | 'verify' | 'forgot' | null>(null);
  const [verify, setVerify] = useState({ email: '', note: '' });
  const [busy, run] = useBusy();

  useEffect(() => {
    void readJson<Remembered>(REMEMBER_KEY).then((r) => {
      if (!r) return;
      setIdentifier(r.identifier);
      setAs(r.as);
      setCampusId((c) => c ?? r.campusId);
    });
    // Signing in still works without the list: the server falls back to the first campus.
    api.get<Campus[]>('/auth/campuses').then(setCampuses).catch(() => {});
  }, []);

  const campus = campuses.find((c) => c.id === campusId) ?? (campuses.length === 1 ? campuses[0] : undefined);
  const parent = rider && as === 'parent';
  const askVerify = (email: string, note: string) => {
    setVerify({ email, note });
    setSheet('verify');
  };

  const submit = () =>
    run(async () => {
      setError('');
      const id = parent ? cleanPhone(identifier) : identifier.trim();
      if (!id || !password) return setError('Enter your ID and password.');
      if (campuses.length > 1 && !campus) return setError('Choose your campus.');
      try {
        const result = await api.post<LoginResponse>(rider ? '/auth/login/rider' : '/auth/login/ops', {
          identifier: id, password, campus_id: campus?.id ?? null, device_id: rider ? null : await getDeviceId(),
        });
        if (remember) await writeJson(REMEMBER_KEY, { identifier: id, as, campusId: campus?.id ?? null });
        else await removeKey(REMEMBER_KEY);
        await signIn(result);
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Could not sign in.';
        if (rider && e instanceof ApiError && e.status === 403 && /not verified/i.test(message)) {
          askVerify(id.includes('@') ? id : '', 'Your email is not verified yet. Enter the code we emailed you, or ask for a new one.');
        }
        setError(message);
      }
    });

  const label: Key = parent ? 'label_phone' : 'label_roll';
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 20, gap: 18, width: '100%', maxWidth: 480, alignSelf: 'center' }}>
          <View style={{ gap: 6 }}>
            <Image source={rider ? require('../../assets/rider/logo.png') : require('../../assets/ops/logo.png')} accessibilityLabel="KAMBUS" style={{ width: 96, height: 96 }} resizeMode="contain" />
            <T semi size={26}>{rider ? t('login_headline') : 'KAMBUS Ops'}</T>
            {!rider && <T color={C.muted}>For drivers and transport staff</T>}
          </View>
          <Card>
            {rider && <Segmented value={as} onChange={setAs} options={[{ value: 'student', label: t('role_student') }, { value: 'parent', label: t('role_parent') }]} />}
            {campuses.length > 1 && (
              <Select label="Campus" value={campus?.id} placeholder="Choose your campus" onChange={(v) => setCampusId(Number(v))} options={campuses.map((c) => ({ value: c.id, label: c.name }))} />
            )}
            <Field
              label={rider ? t(label) : 'Driver code or admin ID'}
              value={identifier}
              onChangeText={setIdentifier}
              placeholder={rider ? t(parent ? 'placeholder_phone' : 'placeholder_roll') : undefined}
              keyboardType={parent ? 'phone-pad' : 'default'}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete={parent ? 'tel' : 'username'}
            />
            <Field label={t('label_password')} value={password} onChangeText={setPassword} secure autoComplete="current-password" onSubmitEditing={submit} returnKeyType="go" />
            <Toggle label={t('remember_me')} value={remember} onChange={setRemember} />
            {!!error && <T color={C.danger} accessibilityRole="alert">{error}</T>}
            <Button title={busy ? t('signing_in') : t('sign_in')} busy={busy} onPress={submit} />
            {/* Only students can get a link by email. Everyone else asks the office, as the line below says. */}
            {rider && !parent && <Button kind="ghost" title={t('forgot_password')} onPress={() => setSheet('forgot')} />}
            <T size={13} color={C.muted} style={{ textAlign: 'center' }}>{t('login_help')}</T>
          </Card>
          {rider && !parent && campus?.campus_type !== 'school' && (
            <Button kind="ghost" title={`${t('new_student')} ${t('register_here')}`} onPress={() => setSheet('signup')} />
          )}
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
            {LANGS.map((l) => (
              <Pressable key={l.id} accessibilityRole="button" accessibilityState={{ selected: l.id === lang }} onPress={() => setLang(l.id)} style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' }}>
                <T semi={l.id === lang} color={l.id === lang ? C.navy : C.muted}>{l.name}</T>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      {rider && sheet === 'forgot' && <ForgotPasswordSheet onClose={() => setSheet(null)} initial={identifier.trim()} campuses={campuses} campusId={campus?.id ?? null} onCampus={setCampusId} />}
      {rider && <SignupSheet open={sheet === 'signup'} onClose={() => setSheet(null)} campusId={campus?.id ?? null} onVerify={askVerify} />}
      {rider && <VerifySheet key={verify.email + verify.note} open={sheet === 'verify'} onClose={() => setSheet(null)} {...verify} />}
    </SafeAreaView>
  );
}
