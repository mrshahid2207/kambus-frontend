import DateTimePicker from '@react-native-community/datetimepicker';
import { useMemo, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { formatDay, isoDate } from '../lib/format';
import { Empty, Field, Icon, Sheet, T } from './kit';
import { C } from './theme';

const box = { borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, borderRadius: 10, minHeight: 48, paddingHorizontal: 12, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 };

export interface Option { value: number | string; label: string; detail?: string }

export function Select({ label, value, options, onChange, placeholder = 'Choose', clearable }: {
  label: string; value: number | string | null | undefined; options: Option[]; onChange: (v: number | string | null) => void;
  placeholder?: string; clearable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const current = options.find((o) => o.value === value);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (q ? options.filter((o) => `${o.label} ${o.detail ?? ''}`.toLowerCase().includes(q)) : options).slice(0, 100);
  }, [options, query]);
  const pick = (v: number | string | null) => {
    onChange(v);
    setOpen(false);
    setQuery('');
  };
  return (
    <View style={{ gap: 5 }}>
      <T semi size={13}>{label}</T>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${current?.label ?? placeholder}`} onPress={() => setOpen(true)} style={box}>
        <T size={16} color={current ? C.navy : C.muted} style={{ flex: 1 }}>{current?.label ?? placeholder}</T>
        <Icon name="chevron-down" size={18} color={C.muted} />
      </Pressable>
      <Sheet title={label} open={open} onClose={() => setOpen(false)}>
        {options.length > 8 && <Field label="Search" value={query} onChangeText={setQuery} autoCorrect={false} />}
        {clearable && <Choice label="None" selected={value == null} onPress={() => pick(null)} />}
        {shown.map((o) => <Choice key={o.value} label={o.label} detail={o.detail} selected={o.value === value} onPress={() => pick(o.value)} />)}
        {!shown.length && <Empty title="Nothing found" />}
      </Sheet>
    </View>
  );
}

export function Choice({ label, detail, selected, onPress }: { label: string; detail?: string; selected?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: !!selected }} onPress={onPress} style={[box, { paddingVertical: 10 }, selected && { borderColor: C.navy, backgroundColor: C.infoBg }]}>
      <View style={{ flex: 1 }}>
        <T semi={selected}>{label}</T>
        {!!detail && <T size={13} color={C.muted}>{detail}</T>}
      </View>
      {selected && <Icon name="checkmark-circle" />}
    </Pressable>
  );
}

/** Dates are YYYY-MM-DD strings throughout, as the backend expects. */
export function DateField({ label, value, onChange, min }: { label: string; value: string; onChange: (v: string) => void; min?: string }) {
  const [open, setOpen] = useState(false);
  if (Platform.OS === 'web') return <Field label={label} value={value} onChangeText={onChange} placeholder="YYYY-MM-DD" />;
  const day = (v: string) => new Date(`${v}T12:00:00`);
  return (
    <View style={{ gap: 5 }}>
      <T semi size={13}>{label}</T>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${formatDay(value) || 'not set'}`} onPress={() => setOpen(!open)} style={box}>
        <T size={16} style={{ flex: 1 }}>{formatDay(value) || 'Choose a date'}</T>
        <Icon name="calendar-outline" color={C.muted} />
      </Pressable>
      {open && (
        <DateTimePicker
          mode="date"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          value={value ? day(value) : new Date()}
          minimumDate={min ? day(min) : undefined}
          onChange={(event, picked) => {
            setOpen(false);
            if (event.type === 'set' && picked) onChange(isoDate(picked));
          }}
        />
      )}
    </View>
  );
}
