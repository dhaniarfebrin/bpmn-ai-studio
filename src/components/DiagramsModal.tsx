import { useState } from 'react';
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
  getActiveDiagramId,
  listDiagrams,
  renameDiagram,
  setActiveDiagramId,
} from '@/lib/workspace';

interface DiagramsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fires after a rename or non-reloading delete, so the header can re-read the name. */
  onChanged?: () => void;
}

export function DiagramsModal({ open, onOpenChange, onChanged }: DiagramsModalProps) {
  const [, setVersion] = useState(0);
  const refresh = () => {
    setVersion((v) => v + 1);
    onChanged?.();
  };
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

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
    const entry = createDiagram(newName);
    openDiagram(entry.id);
  };

  const handleRename = (id: string) => {
    renameDiagram(id, renameValue);
    setRenamingId(null);
    refresh();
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
          <DialogTitle>Diagrams</DialogTitle>
          <DialogDescription>
            Each diagram keeps its own graph, chat and snapshots in this browser.
          </DialogDescription>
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
                    aria-label="Diagram name"
                  />
                  <Button type="submit" size="sm" disabled={!renameValue.trim()}>
                    Save
                  </Button>
                </form>
              ) : (
                <>
                  <div className="flex-1 min-w-0">
                    <div className="truncate text-sm font-medium text-slate-800">{d.name}</div>
                    <div className="text-xs text-slate-500">
                      {d.id === activeId ? 'Active' : `Updated ${new Date(d.updatedAt).toLocaleString()}`}
                    </div>
                  </div>
                  {d.id !== activeId && (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Open ${d.name}`}
                      onClick={() => openDiagram(d.id)}
                    >
                      Open
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Rename ${d.name}`}
                    onClick={() => {
                      setConfirmDeleteId(null);
                      setRenamingId(d.id);
                      setRenameValue(d.name);
                    }}
                  >
                    Rename
                  </Button>
                  {diagrams.length > 1 && (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`${confirmDeleteId === d.id ? 'Confirm delete' : 'Delete'} ${d.name}`}
                      className={confirmDeleteId === d.id ? 'text-red-600 border-red-300' : undefined}
                      onClick={() => handleDelete(d.id)}
                    >
                      {confirmDeleteId === d.id ? 'Confirm delete' : 'Delete'}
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
            placeholder="New diagram name"
            aria-label="New diagram name"
          />
          <Button type="submit">New diagram</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
