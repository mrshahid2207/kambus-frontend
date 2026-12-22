import { LANGS, useLang } from '../i18n';
import { useSession } from '../session/session';
import { confirm } from '../ui/feedback';
import { Button, Card, Segmented, T } from '../ui/kit';
import { useBusy } from '../ui/useLoad';

/** Language and sign out. `warning` is shown first, for a driver in the middle of a trip. */
export function AccountCard({ warning }: { warning?: string }) {
  const { t, lang, setLang } = useLang();
  const { signOut } = useSession();
  const [busy, run] = useBusy();
  return (
    <Card>
      <T semi size={13}>{t('select_language')}</T>
      <Segmented value={lang} onChange={setLang} options={LANGS.map((l) => ({ value: l.id, label: l.name }))} />
      <Button kind="secondary" icon="log-out-outline" title={t('logout')} busy={busy}
        onPress={() => run(async () => {
          if (await confirm({ title: `${t('logout')}?`, message: warning, ok: t('logout'), cancel: t('cancel'), danger: true })) await signOut();
        })} />
    </Card>
  );
}
