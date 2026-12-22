import { ReactNode, useMemo, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { api } from '../../api/client';
import { confirm, notify, notifyError } from '../../ui/feedback';
import { DateField, Option, Select } from '../../ui/inputs';
import { Button, Card, Empty, ErrorBox, Field, Loading, Sheet, T, Toggle } from '../../ui/kit';
import { useBusy, useLoad } from '../../ui/useLoad';
import { C } from '../../ui/theme';

/** Admin endpoints answer with a list, or with an object holding one list under `key`. */
export async function fetchList<R>(path: string, key?: string, query?: Record<string, string | number | null | undefined>): Promise<R[]> {
  const data = await api.get<R[] | Record<string, R[]>>(path, query);
  return Array.isArray(data) ? data : (key && data[key]) || [];
}

export function ListPage<R>({ load, id, text, render, header, empty, pollMs, show }: {
  load: () => Promise<R[]>;
  id: (r: R) => string | number;
  /** What the search box looks through. Leave out for no search box. */
  text?: (r: R) => string;
  render: (r: R, reload: () => void) => ReactNode;
  header?: (reload: () => void, rows: R[]) => ReactNode;
  empty: string;
  pollMs?: number;
  /** An extra filter, such as the tabs above the list. */
  show?: (r: R) => boolean;
}) {
  const { data, error, loading, reload, refresh, refreshing } = useLoad(load, pollMs);
  const [query, setQuery] = useState('');
  const rows = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (data ?? []).filter((r) => (!show || show(r)) && (!words.length || words.every((w) => (text?.(r) ?? '').toLowerCase().includes(w))));
  }, [data, query, text, show]);
  return (
    <FlatList
      style={{ backgroundColor: C.bg }}
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32, width: '100%', maxWidth: 720, alignSelf: 'center' }}
      keyboardShouldPersistTaps="handled"
      data={rows}
      keyExtractor={(r) => String(id(r))}
      renderItem={({ item }) => <Card>{render(item, reload)}</Card>}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      ListHeaderComponent={
        <View style={{ gap: 12 }}>
          {header?.(reload, data ?? [])}
          {text && <Field label="Search" value={query} onChangeText={setQuery} autoCorrect={false} autoCapitalize="none" />}
          {error && <ErrorBox message={error} retry={reload} />}
          {text && !!data?.length && <T size={13} color={C.muted}>{rows.length === data.length ? `${data.length} in total` : `${rows.length} of ${data.length}`}</T>}
        </View>
      }
      ListEmptyComponent={loading ? <Loading /> : error ? undefined : <Empty title={data?.length ? 'Nothing matches' : empty} />}
    />
  );
}

export type Values = Record<string, string | number | boolean | null>;
export interface FieldSpec {
  key: string;
  label: string;
  kind?: 'text' | 'number' | 'phone' | 'email' | 'password' | 'long' | 'select' | 'toggle' | 'date';
  options?: Option[];
  required?: boolean;
  clearable?: boolean;
  hint?: string;
}

/** Turns what was typed into what the API expects. Exported for tests. */
export function toBody(fields: FieldSpec[], values: Values, initial: Values, editing: boolean): { body: Values; error?: string } {
  const body: Values = {};
  for (const f of fields) {
    let v = values[f.key] ?? null;
    if (typeof v === 'string' && f.kind !== 'password') v = v.trim();
    if (v === '') v = null;
    if (f.required && v === null) return { body, error: `${f.label} is required.` };
    if (f.kind === 'number' && v !== null) {
      v = Number(v);
      if (!Number.isFinite(v)) return { body, error: `${f.label} must be a number.` };
    }
    const before = initial[f.key] === '' || initial[f.key] === undefined ? null : initial[f.key];
    // An edit sends only what changed; a blank password means "keep the old one".
    if (editing && (v === before || (f.kind === 'password' && v === null))) continue;
    body[f.key] = v;
  }
  return { body };
}

export function FormSheet({ title, fields, initial = {}, editing = false, submit, onClose, children, saveLabel = 'Save' }: {
  title: string; fields: FieldSpec[]; initial?: Values; editing?: boolean; submit: (body: Values) => Promise<unknown>; onClose: () => void; children?: ReactNode; saveLabel?: string;
}) {
  const [values, setValues] = useState<Values>(initial);
  const [error, setError] = useState('');
  const [busy, run] = useBusy();
  const set = (k: string) => (v: string | number | boolean | null) => setValues((x) => ({ ...x, [k]: v }));
  const save = () =>
    run(async () => {
      const { body, error: problem } = toBody(fields, values, initial, editing);
      setError(problem ?? '');
      if (problem) return;
      try {
        await submit(body);
        onClose();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  return (
    <Sheet title={title} open onClose={onClose}>
      {fields.map((f) => {
        const v = values[f.key];
        if (f.kind === 'select') return <Select key={f.key} label={f.label} value={v as string | number | null} options={f.options ?? []} clearable={f.clearable} onChange={set(f.key)} />;
        if (f.kind === 'toggle') return <Toggle key={f.key} label={f.label} value={v === true} onChange={set(f.key)} />;
        if (f.kind === 'date') return <DateField key={f.key} label={f.label} value={String(v ?? '')} onChange={set(f.key)} />;
        return (
          <Field key={f.key} label={f.label + (f.required ? '' : ' (optional)')} hint={f.hint} value={v === null || v === undefined ? '' : String(v)} onChangeText={set(f.key)}
            secure={f.kind === 'password'} multiline={f.kind === 'long'} autoComplete={f.kind === 'password' ? 'new-password' : 'off'}
            autoCapitalize={f.kind === 'email' ? 'none' : undefined}
            keyboardType={f.kind === 'number' ? 'numbers-and-punctuation' : f.kind === 'phone' ? 'phone-pad' : f.kind === 'email' ? 'email-address' : 'default'} />
        );
      })}
      {children}
      {!!error && <T color={C.danger} accessibilityRole="alert">{error}</T>}
      <Button title={saveLabel} busy={busy} onPress={save} />
    </Sheet>
  );
}

/** Confirm, call, report, refresh: the shape of nearly every admin button. */
export function useAction(reload: () => void) {
  const [busy, run] = useBusy();
  const act = (q: { ask?: { title: string; message?: string; ok?: string; danger?: boolean }; call: () => Promise<unknown>; done: string }) =>
    run(async () => {
      if (q.ask && !(await confirm(q.ask))) return;
      try {
        const r = (await q.call()) as { message?: unknown } | null;
        notify('ok', q.done, typeof r?.message === 'string' ? r.message : undefined);
        reload();
      } catch (e) {
        notifyError('That did not work', e);
      }
    });
  return [busy, act] as const;
}

export function useOptions<R>(load: () => Promise<R[]>, map: (r: R) => Option): Option[] {
  const { data } = useLoad(load);
  return useMemo(() => (data ?? []).map(map), [data, map]);
}
