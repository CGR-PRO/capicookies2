import { useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, Download, FolderOpen, HardDrive, KeyRound, ShieldCheck, Upload } from 'lucide-react';
import { useData } from '../../store/DataProvider';
import { useToast } from '../../store/ToastProvider';
import { useConfirm } from '../ui/ConfirmDialog';
import { Button } from '../ui/Button';
import { Field, FormRow } from '../ui/Field';
import { Toggle } from '../ui/Toggle';
import { Modal } from '../ui/Modal';
import {
  ALL_SECTIONS,
  SECTION_LABELS,
  backupFileName,
  decryptBackup,
  describeBackup,
  encryptBackup,
  isEncrypted,
  isFullBackup,
  normalizeBackup,
  type BackupData,
  type BackupSection,
  type EncryptedBackup,
} from '../../lib/backup';
import { native, saveFile } from '../../platform';

/** Backup e restauração (formato compatível entre computador e celular). */
export function BackupPanel() {
  const { exportBackup, restoreBackup, resetAll, transactions, events, recurring, services, storage } = useData();
  const toast = useToast();
  const confirm = useConfirm();
  const fileRef = useRef<HTMLInputElement>(null);
  const [sections, setSections] = useState<BackupSection[]>([...ALL_SECTIONS]);
  const [protect, setProtect] = useState(true);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState<EncryptedBackup | null>(null);
  const [unlockPw, setUnlockPw] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const toggle = (s: BackupSection, on: boolean) => setSections((cur) => (on ? [...new Set([...cur, s])] : cur.filter((x) => x !== s)));

  const doExport = async (e: FormEvent) => {
    e.preventDefault();
    if (!sections.length) return setExportError('Escolha pelo menos uma seção.');
    if (protect) {
      if (pw.length < 6) return setExportError('Use uma senha com pelo menos 6 caracteres.');
      if (pw !== pw2) return setExportError('As senhas não conferem.');
    }
    setExportError(null);
    setBusy(true);
    try {
      const data = await exportBackup(sections);
      const payload = protect ? await encryptBackup(data, pw) : data;
      const blob = new Blob([JSON.stringify(payload, null, protect ? 0 : 2)], { type: 'application/json' });
      const where = await saveFile(backupFileName(sections, protect), blob);
      if (where) toast.success(protect ? 'Backup protegido por senha exportado.' : 'Backup exportado.');
      setPw('');
      setPw2('');
    } catch (er) {
      toast.error((er as Error).message || 'Não foi possível exportar.');
    } finally {
      setBusy(false);
    }
  };

  const applyRestore = async (data: BackupData) => {
    const full = isFullBackup(data);
    const ok = await confirm({
      title: full ? 'Restaurar backup completo?' : 'Restaurar parte dos dados?',
      message: (
        <>
          O backup contém {describeBackup(data)}.
          <br />
          {full
            ? 'Todos os dados atuais serão substituídos.'
            : `Serão substituídos apenas: ${data.sections.map((s) => SECTION_LABELS[s].title.toLowerCase()).join(', ')}. O restante é mantido.`}{' '}
          Uma cópia de segurança dos dados atuais é criada antes.
        </>
      ),
      confirmLabel: 'Restaurar',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await restoreBackup(data);
      toast.success('Backup restaurado.');
    } catch (er) {
      toast.error((er as Error).message || 'Não foi possível restaurar.');
    } finally {
      setBusy(false);
    }
  };

  const doImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      if (isEncrypted(raw)) {
        setUnlockPw('');
        setUnlockError(null);
        setLocked(raw);
        return;
      }
      await applyRestore(normalizeBackup(raw));
    } catch (er) {
      toast.error(er instanceof SyntaxError ? 'Arquivo inválido (não é um JSON).' : (er as Error).message);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const unlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!locked) return;
    setBusy(true);
    try {
      const data = await decryptBackup(locked, unlockPw);
      setLocked(null);
      setBusy(false);
      await applyRestore(data);
    } catch (er) {
      setUnlockError((er as Error).message);
      setBusy(false);
    }
  };

  const doReset = async () => {
    const ok = await confirm({
      title: 'Apagar todos os dados?',
      message: 'Lançamentos, contas, gastos fixos, eventos, serviços, clientes, categorias, fundos e configurações serão apagados. Se estiver salvando em arquivo, uma cópia de segurança é guardada antes.',
      confirmLabel: 'Apagar tudo',
      danger: true,
    });
    if (!ok) return;
    await resetAll();
    toast.success('Dados apagados.');
  };

  const n = native();

  return (
    <div className="form">
      {storage?.kind === 'file' ? (
        <p className="status-text status-text--good" role="status">
          <HardDrive size={14} aria-hidden /> Salvando automaticamente no arquivo <code className="path">{storage.path}</code>. Cópias diárias e antes de atualizações ficam na pasta <code className="path">backups</code> ao lado dele.
        </p>
      ) : (
        <p className="status-text status-text--warning" role="status">
          <AlertTriangle size={14} aria-hidden /> Seus dados estão só no armazenamento deste navegador e podem sumir se ele for limpo. {storage?.reason} Exporte um backup com frequência.
        </p>
      )}
      {n?.openDataFolder && (
        <div>
          <Button size="sm" variant="ghost" icon={<FolderOpen size={15} />} onClick={() => n.openDataFolder!()}>
            Abrir pasta dos dados
          </Button>
        </div>
      )}
      <p className="muted small">
        {transactions.length} lançamento(s) · {recurring.length} gasto(s) fixo(s) · {events.length} evento(s) · {services.length} serviço(s).
      </p>

      <form className="backup-export" onSubmit={doExport} noValidate>
        <fieldset className="form-section">
          <legend>Exportar backup</legend>
          <div className="backup-sections">
            {ALL_SECTIONS.map((s) => (
              <label key={s} className="check-row">
                <input type="checkbox" checked={sections.includes(s)} onChange={(e) => toggle(s, e.target.checked)} />
                <span>
                  <strong>{SECTION_LABELS[s].title}</strong>
                  <span className="muted small">{SECTION_LABELS[s].detail}</span>
                </span>
              </label>
            ))}
          </div>
          <Toggle checked={protect} onChange={setProtect} label="Proteger com senha" description="Recomendado: o arquivo contém dados pessoais e financeiros. Sem a senha, ninguém consegue abri-lo (nem você)." />
          {protect && (
            <FormRow>
              <Field label="Senha do backup" required>
                <input className="input" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
              </Field>
              <Field label="Confirmar senha" required>
                <input className="input" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
              </Field>
            </FormRow>
          )}
          {exportError && <p className="field__error">{exportError}</p>}
          <div className="row gap wrap">
            <Button type="submit" variant="primary" icon={protect ? <ShieldCheck size={16} /> : <Download size={16} />} loading={busy}>
              {sections.length === ALL_SECTIONS.length ? 'Exportar tudo' : 'Exportar seleção'}
            </Button>
          </div>
        </fieldset>
      </form>

      <fieldset className="form-section">
        <legend>Importar / restaurar</legend>
        <p className="muted small">Aceita backups deste app (computador ou celular, com ou sem senha) e o arquivo de dados <code className="path">agenda-financeira.json</code>.</p>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => doImport(e.target.files?.[0])} />
        <div className="row gap wrap">
          <Button icon={<Upload size={16} />} onClick={() => fileRef.current?.click()} loading={busy}>
            Restaurar backup
          </Button>
          <Button variant="danger" onClick={doReset}>
            Apagar todos os dados
          </Button>
        </div>
      </fieldset>

      <Modal
        open={!!locked}
        onClose={() => setLocked(null)}
        size="sm"
        title="Backup protegido"
        footer={
          <>
            <Button variant="ghost" onClick={() => setLocked(null)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" form="unlock-form" icon={<KeyRound size={16} />} loading={busy}>
              Abrir backup
            </Button>
          </>
        }
      >
        <form id="unlock-form" className="form" onSubmit={unlock} noValidate>
          <p className="muted small">Digite a senha usada ao exportar este backup.</p>
          <Field label="Senha" error={unlockError} required>
            <input className="input" type="password" autoComplete="current-password" value={unlockPw} onChange={(e) => setUnlockPw(e.target.value)} />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
