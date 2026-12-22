import Ionicons from '@expo/vector-icons/Ionicons';
import { ComponentProps, ReactNode, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text,
  TextInput, TextInputProps, TextProps, View, ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { FeedbackHost } from './feedback';
import { C, F, RADIUS, Tone, TONE } from './theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];
export const Icon = ({ name, size = 20, color = C.navy }: { name: IconName; size?: number; color?: string }) => (
  <Ionicons name={name} size={size} color={color} />
);

export function T({ size = 15, semi, color = C.navy, style, ...rest }: TextProps & { size?: number; semi?: boolean; color?: string }) {
  return <Text {...rest} style={[{ fontFamily: semi ? F.semi : F.regular, fontSize: size, lineHeight: Math.round(size * 1.4), color }, style]} />;
}

export function Button({ title, onPress, kind = 'primary', icon, busy, disabled, flex, small }: {
  title: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; icon?: IconName; busy?: boolean;
  disabled?: boolean; flex?: boolean; small?: boolean;
}) {
  const filled = kind === 'primary' || kind === 'danger';
  const fg = filled ? '#fff' : C.navy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        s.button, small && s.buttonSmall, flex && { flex: 1 },
        { backgroundColor: kind === 'primary' ? C.navy : kind === 'danger' ? C.danger : kind === 'ghost' ? 'transparent' : C.surface },
        kind === 'secondary' && { borderWidth: 1, borderColor: C.line },
        (disabled || busy) && { opacity: 0.5 }, pressed && { opacity: 0.75 },
      ]}>
      {busy ? <ActivityIndicator size="small" color={fg} /> : icon ? <Icon name={icon} size={small ? 16 : 19} color={fg} /> : null}
      <T semi size={small ? 13 : 15} color={fg} style={{ textAlign: 'center', flexShrink: 1 }}>{title}</T>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, color, badge }: { icon: IconName; label: string; onPress: () => void; color?: string; badge?: number }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={badge ? `${label}, ${badge} new` : label} onPress={onPress} style={s.iconButton}>
      <Icon name={icon} size={23} color={color} />
      {!!badge && <View style={s.dot}><T semi size={10} color="#fff">{badge > 99 ? '99+' : badge}</T></View>}
    </Pressable>
  );
}

export const Card = ({ children, style, tone }: { children: ReactNode; style?: ViewStyle; tone?: Tone }) => (
  <View style={[s.card, tone && { backgroundColor: TONE[tone].bg, borderColor: TONE[tone].bg }, style]}>{children}</View>
);
export const Row = ({ children, style }: { children: ReactNode; style?: ViewStyle }) => <View style={[s.row, style]}>{children}</View>;
export const Badge = ({ text, tone = 'info' }: { text: string; tone?: Tone }) => (
  <View style={[s.badge, { backgroundColor: TONE[tone].bg }]}><T semi size={12} color={TONE[tone].fg}>{text}</T></View>
);

export function Line({ label, value }: { label: string; value: string | number | null | undefined }) {
  return (
    <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
      <T color={C.muted}>{label}</T>
      <T semi style={{ flexShrink: 1, textAlign: 'right' }}>{value === null || value === undefined || value === '' ? '—' : value}</T>
    </Row>
  );
}

export function Field({ label, hint, error, secure, ...input }: TextInputProps & { label: string; hint?: string; error?: string; secure?: boolean }) {
  const [hidden, setHidden] = useState(true);
  return (
    <View style={{ gap: 5 }}>
      <T semi size={13}>{label}</T>
      <View style={[s.input, input.multiline && { minHeight: 96, alignItems: 'flex-start' }, !!error && { borderColor: C.danger }]}>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={C.muted}
          autoCorrect={!secure}
          autoCapitalize={secure ? 'none' : undefined}
          {...input}
          secureTextEntry={secure && hidden}
          style={[s.inputText, input.multiline && { minHeight: 80, textAlignVertical: 'top' }]}
        />
        {secure && <IconButton icon={hidden ? 'eye-outline' : 'eye-off-outline'} label={hidden ? 'Show password' : 'Hide password'} onPress={() => setHidden(!hidden)} color={C.muted} />}
      </View>
      {!!(error || hint) && <T size={12} color={error ? C.danger : C.muted}>{error || hint}</T>}
    </View>
  );
}

export function Segmented<V extends string | number>({ options, value, onChange }: { options: { value: V; label: string }[]; value: V | null; onChange: (v: V) => void }) {
  return (
    <View style={s.segmented} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="tab" accessibilityLabel={o.label} accessibilityState={{ selected: on }} onPress={() => onChange(o.value)} style={[s.segment, on && { backgroundColor: C.navy }]}>
            <T semi size={14} color={on ? '#fff' : C.navy} style={{ textAlign: 'center' }}>{o.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked: value }} onPress={() => onChange(!value)} style={[s.row, { minHeight: 44 }]}>
      <Icon name={value ? 'checkbox' : 'square-outline'} size={22} />
      <T style={{ flex: 1 }}>{label}</T>
    </Pressable>
  );
}

export const Empty = ({ icon = 'file-tray-outline', title, text }: { icon?: IconName; title: string; text?: string }) => (
  <View style={{ alignItems: 'center', padding: 32, gap: 6 }}>
    <Icon name={icon} size={34} color={C.tint} />
    <T semi style={{ textAlign: 'center' }}>{title}</T>
    {!!text && <T size={14} color={C.muted} style={{ textAlign: 'center' }}>{text}</T>}
  </View>
);
export const Loading = () => <View style={{ padding: 40 }}><ActivityIndicator color={C.navy} accessibilityLabel="Loading" /></View>;
export const ErrorBox = ({ message, retry }: { message: string; retry?: () => void }) => (
  <Card tone="danger">
    <T color={C.danger}>{message}</T>
    {retry && <Button small kind="secondary" title="Try again" icon="refresh" onPress={retry} />}
  </Card>
);

/** A scrolling page. Navigation headers and tab bars already handle the top and bottom edges. */
export function Page({ children, onRefresh, refreshing = false }: { children: ReactNode; onRefresh?: () => void; refreshing?: boolean }) {
  return (
    <SafeAreaView edges={['left', 'right']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.page}
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.navy} /> : undefined}>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function Sheet({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.sheetWrap}>
        <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T semi size={18} style={{ flex: 1 }}>{title}</T>
            <IconButton icon="close" label="Close" onPress={onClose} />
          </Row>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14, paddingBottom: 8 }}>{children}</ScrollView>
        </View>
        <FeedbackHost />
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Tile({ icon, title, onPress, disabled }: { icon: IconName; title: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({ flexGrow: 1, flexBasis: '46%', minHeight: 64, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: disabled ? 0.45 : pressed ? 0.7 : 1 })}>
      <Icon name={icon} />
      <T semi size={14} style={{ flex: 1 }}>{title}</T>
    </Pressable>
  );
}

const s = StyleSheet.create({
  button: { minHeight: 48, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  buttonSmall: { minHeight: 44, paddingHorizontal: 12 },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 3, right: 1, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  card: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: RADIUS, padding: 14, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' },
  input: { borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, borderRadius: 10, minHeight: 48, flexDirection: 'row', alignItems: 'center' },
  inputText: { flex: 1, minWidth: 0, paddingHorizontal: 12, paddingVertical: 10, fontFamily: F.regular, fontSize: 16, color: C.navy },
  segmented: { flexDirection: 'row', borderWidth: 1, borderColor: C.line, borderRadius: 10, backgroundColor: C.surface, padding: 3, gap: 3 },
  segment: { flex: 1, minHeight: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  page: { padding: 16, gap: 12, paddingBottom: 32, width: '100%', maxWidth: 720, alignSelf: 'center' },
  sheetWrap: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(23,53,65,0.45)' },
  sheet: { backgroundColor: C.bg, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 16, paddingTop: 10, gap: 8, maxHeight: '90%', width: '100%', maxWidth: 720, alignSelf: 'center' },
});
