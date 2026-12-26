import * as DocumentPicker from 'expo-document-picker';
import { useState } from 'react';
import { View } from 'react-native';
import { api, ApiError } from '../../api/client';
import { confirm, notify, notifyError } from '../../ui/feedback';
import { Card, Button, ErrorBox, Line, Row, Sheet, T } from '../../ui/kit';
import { C } from '../../ui/theme';
import { useBusy } from '../../ui/useLoad';
import { fileForm, saveFile } from './files';
import { groupErrors, ImportReport, isReport } from './importReport';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
// Phones and file apps name CSV files in several ways.
const TYPES = [XLSX, 'text/csv', 'text/comma-separated-values', 'application/csv', 'application/vnd.ms-excel', 'text/plain'];
const MAX_BYTES = 2 * 1024 * 1024;
const SHOWN = 100;
const WAIT_MS = 180_000;
const students = (n: number) => `${n} ${n === 1 ? 'student' : 'students'}`;

export function ImportStudents({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [file, setFile] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<'template' | 'check' | 'save' | null>(null);
  const [busy, run] = useBusy();
  const during = (name: NonNullable<typeof step>, fn: () => Promise<unknown>) => run(async () => {
    setStep(name);
    try {
      await fn();
    } finally {
      setStep(null);
    }
  });

  const template = () => during('template', async () => {
    try {
      await saveFile('kambus-students.xlsx', XLSX, await api.download('/admin/students/import-template'));
    } catch (e) {
      notifyError('Could not get the template', e);
    }
  });

  const choose = () => during('check', async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: TYPES, copyToCacheDirectory: true, base64: false });
      if (picked.canceled) return;
      const chosen = picked.assets[0];
      setFile(chosen);
      setReport(null);
      setError(null);
      if ((chosen.size ?? 0) > MAX_BYTES) throw new Error('The file is larger than 2 MB.');
      setReport(await api.upload<ImportReport>('/admin/students/import', fileForm(chosen), { dry_run: true }, WAIT_MS));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The file could not be read.');
    }
  });

  const save = () => during('save', async () => {
    if (!file || !report) return;
    if (!(await confirm({ title: `Add ${students(report.ready_count)}?`, message: 'They set their own password with “Forgot password” on the sign-in page.', ok: 'Add' }))) return;
    try {
      const saved = await api.upload<ImportReport>('/admin/students/import', fileForm(file), { dry_run: false }, WAIT_MS);
      onSaved();
      onClose();
      notify('ok', `${students(saved.imported_count)} added`);
    } catch (e) {
      if (e instanceof ApiError && isReport(e.data)) setReport(e.data); // something changed since the check
      else setReport(null);
      // Without an answer nobody knows whether the server finished. Checking the file again tells.
      setError(e instanceof ApiError && e.status === 0
        ? 'No answer from the server, so the students may or may not have been added. Choose the file again: if they were, it says “already registered”.'
        : e instanceof Error ? e.message : 'The students were not added.');
      onSaved();
    }
  });

  const rows = report ? groupErrors(report.errors) : [];
  return (
    <Sheet title="Import students" open onClose={() => !busy && onClose()}>
      <T color={C.muted}>Fill in the template, one row for each student, then choose the file here. Nothing is saved until you confirm.</T>
      <Row>
        <Button flex kind="secondary" icon="download-outline" title="Get template" busy={step === 'template'} disabled={busy} onPress={template} />
        <Button flex kind={report && !rows.length ? 'secondary' : 'primary'} icon="document-outline" title={file ? 'Choose again' : 'Choose file'} busy={step === 'check'} disabled={busy} onPress={choose} />
      </Row>
      {file && <T size={13} color={C.muted}>{file.name}</T>}
      {error && <ErrorBox message={error} />}
      {report && (
        <Card tone={rows.length ? 'warn' : 'ok'}>
          <Line label="Students in the file" value={report.total_rows} />
          <Line label="Ready to add" value={report.ready_count} />
          <Line label="Rows with errors" value={rows.length} />
          {!!rows.length && <T size={13}>Correct these rows in the file and choose it again. Students are only added when every row is right.</T>}
        </Card>
      )}
      {rows.slice(0, SHOWN).map((r) => (
        <View key={r.row} style={{ borderTopWidth: 1, borderColor: C.line, paddingTop: 8, gap: 2 }}>
          <T semi size={14}>Row {r.row}</T>
          {r.problems.map((p) => <T key={p.field} size={14} color={C.danger}>{p.label}: {p.reason}</T>)}
        </View>
      ))}
      {rows.length > SHOWN && <T size={13} color={C.muted}>And {rows.length - SHOWN} more rows with errors.</T>}
      {report && !rows.length && <Button title={`Add ${students(report.ready_count)}`} icon="checkmark" busy={step === 'save'} disabled={busy} onPress={save} />}
    </Sheet>
  );
}
