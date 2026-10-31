import { useRef, useState } from 'react';
import { FilePlus2 } from 'lucide-react';
import type { ChangeEvent } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  createDiagram,
  deleteDiagram,
  exportWorkspace,
  getActiveDiagramId,
  importWorkspace,
  listDiagrams,
  renameDiagram,
  setActiveDiagramId,
} from '@/lib/workspace';
import { downloadBlob } from '@/lib/download';
import { recordBackupDone } from '@/lib/backupReminder';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/i18n';

interface DiagramsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fires after a rename or non-reloading delete, so the header can re-read the name. */
  onChanged?: () => void;
  /** Starts a reset of the open diagram (the caller asks for confirmation); the row is hidden without it. */
  onReset?: () => void;
}

export function DiagramsModal({ open, onOpenChange, onChanged, onReset }: DiagramsModalProps) {
  const t = useT();
  const assistantBusy = useAppStore((state) => state.assistantBusy);
  const [, setVersion] = useState(0);
  const refresh = () => {
    setVersion((v) => v + 1);
    onChanged?.();
  };
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [backupStatus, setBackupStatus] = useState<{ text: string; error: boolean } | null>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const activeId = getActiveDiagramId();
  const diagrams = [...listDiagrams()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const handleOpenChange = (next: boolean) => {
    if (!next) setConfirmDeleteId(null);
    onOpenChange(next);
  };

  const openDiagram = (id: string) => {
    setActiveDiagramId(id);
    window.location.reload();
  };

  const handleCreate = () => {
    try {
      openDiagram(createDiagram(newName).id);
    } catch (err) {
      setBackupStatus({ text: err instanceof Error ? err.message : t('errors.storageFull'), error: true });
    }
  };

  const handleRename = (id: string) => {
    renameDiagram(id, renameValue);
    setRenamingId(null);
    refresh();
  };

  const handleDownloadBackup = () => {
    try {
      downloadBlob(
        new Blob([exportWorkspace()], { type: 'application/json' }),
        `bpmn-ai-studio-backup-${new Date().toISOString().slice(0, 10)}.json`
      );
      recordBackupDone();
    } catch (err) {
      setBackupStatus({ text: err instanceof Error ? err.message : t('errors.storageFull'), error: true });
    }
  };

  const handleRestore = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const { imported, skipped } = importWorkspace(await file.text());
      if (imported === 0 && skipped > 0) {
        setBackupStatus({ text: t('workspace.nothingImported'), error: true });
        return;
      }
      const text =
        t(imported === 1 ? 'workspace.importedOne' : 'workspace.importedMany', { n: imported }) +
        (skipped > 0 ? t('workspace.skippedSuffix', { n: skipped }) : '');
      setBackupStatus({ text, error: false });
      refresh();
    } catch (err) {
      setBackupStatus({ text: err instanceof Error ? err.message : t('workspace.restoreFailed'), error: true });
      refresh();
    }
  };

  const handleDelete = (id: string) => {
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    const wasActive = id === activeId;
    deleteDiagram(id);
    setConfirmDeleteId(null);
    if (wasActive) window.location.reload();
    else refresh();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('workspace.title')}</DialogTitle>
          <DialogDescription>{t('workspace.description')}</DialogDescription>
        </DialogHeader>

        <ul className="max-h-72 overflow-y-auto divide-y divide-slate-100">
          {diagrams.map((d) => (
            <li key={d.id} className="flex items-center gap-2 py-2" data-testid="diagram-row">
              {renamingId === d.id ? (
                <form
                  className="flex flex-1 gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleRename(d.id);
                  }}
                >
                  <Input
                    autoFocus
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    aria-label={t('workspace.nameLabel')}
                  />
                  <Button type="submit" size="sm" disabled={!renameValue.trim()}>
                    {t('common.save')}
                  </Button>
                </form>
              ) : (
                <>
                  <div className="flex-1 min-w-0">
                    <div className="truncate text-sm font-medium text-slate-800">{d.name}</div>
                    <div className="text-xs text-slate-500">
                      {d.id === activeId
                        ? t('workspace.active')
                        : t('workspace.updated', { date: new Date(d.updatedAt).toLocaleString() })}
                    </div>
                  </div>
                  {d.id !== activeId && (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={t('workspace.openNamed', { name: d.name })}
                      onClick={() => openDiagram(d.id)}
                    >
                      {t('common.open')}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={t('workspace.renameNamed', { name: d.name })}
                    onClick={() => {
                      setConfirmDeleteId(null);
                      setRenamingId(d.id);
                      setRenameValue(d.name);
                    }}
                  >
                    {t('common.rename')}
                  </Button>
                  {diagrams.length > 1 && (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={t(
                        confirmDeleteId === d.id ? 'workspace.confirmDeleteNamed' : 'workspace.deleteNamed',
                        { name: d.name },
                      )}
                      className={confirmDeleteId === d.id ? 'text-red-600 border-red-300' : undefined}
                      onClick={() => handleDelete(d.id)}
                    >
                      {confirmDeleteId === d.id ? t('workspace.confirmDelete') : t('common.delete')}
                    </Button>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>

        <form
          className="flex gap-2 pt-2"
          onSubmit={(e) => {
            e.preventDefault();
            handleCreate();
          }}
        >
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t('workspace.newNamePlaceholder')}
            aria-label={t('workspace.newNamePlaceholder')}
          />
          <Button type="submit">{t('workspace.newDiagram')}</Button>
        </form>

        <div className="flex gap-2 border-t border-slate-100 pt-3">
          <Button variant="outline" size="sm" onClick={handleDownloadBackup}>
            {t('workspace.downloadBackup')}
          </Button>
          <Button variant="outline" size="sm" onClick={() => restoreInputRef.current?.click()}>
            {t('workspace.restoreBackup')}
          </Button>
          <input
            ref={restoreInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={handleRestore}
            aria-label={t('workspace.backupFile')}
          />
        </div>
        {onReset && (
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <p className="text-xs text-slate-500">{t('workspace.resetHint')}</p>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0 text-red-600 hover:text-red-700"
              disabled={assistantBusy}
              title={assistantBusy ? t('canvas.lockedWhileBusy') : t('canvas.reset')}
              aria-label={t('canvas.reset')}
              onClick={() => {
                handleOpenChange(false);
                onReset();
              }}
            >
              <FilePlus2 className="mr-2 h-4 w-4" />
              {t('canvas.reset')}
            </Button>
          </div>
        )}
        {backupStatus && (
          <p role="status" className={`text-xs ${backupStatus.error ? 'text-red-600' : 'text-slate-600'}`}>
            {backupStatus.text}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
