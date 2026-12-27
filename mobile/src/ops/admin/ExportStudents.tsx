import { api } from '../../api/client';
import { confirm, notifyError } from '../../ui/feedback';
import { Button } from '../../ui/kit';
import { useBusy } from '../../ui/useLoad';
import { saveFile, XLSX } from './files';

export function ExportStudents() {
  const [busy, run] = useBusy();
  const start = () => run(async () => {
    if (!(await confirm({ title: 'Export students?', message: 'You get a file with all students of your college, deactivated ones too. It holds their phone numbers and emails, so keep it safe.', ok: 'Export' }))) return;
    try {
      await saveFile('kambus-student-list.xlsx', XLSX, await api.download('/admin/students/export'));
    } catch (e) {
      notifyError('Could not export the students', e);
    }
  });
  return <Button flex kind="secondary" icon="download-outline" title="Export students" busy={busy} disabled={busy} onPress={start} />;
}
