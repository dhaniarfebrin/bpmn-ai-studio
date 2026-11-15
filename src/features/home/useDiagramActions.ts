import { useState } from 'react';
import {
  deleteDiagram,
  duplicateDiagram,
  getActiveDiagramId,
  listDiagrams,
  renameDiagram,
  type DiagramEntry,
} from '@/lib/workspace';

interface Options {
  /** Fires after a rename or a delete, so a header showing the name can re-read it. */
  onChanged?: () => void;
  /** Runs after a delete instead of a plain refresh; gets whether the deleted diagram was the active one. */
  onDeleted?: (wasActive: boolean) => void;
}

/** The list, rename and delete (two-step) actions shared by the Diagrams dialog and the cloud Home. */
export function useDiagramActions({ onChanged, onDeleted }: Options = {}) {
  const [, setVersion] = useState(0);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const refresh = () => {
    setVersion((v) => v + 1);
    onChanged?.();
  };

  const activeId = getActiveDiagramId();
  const diagrams: DiagramEntry[] = [...listDiagrams()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return {
    diagrams,
    activeId,
    renamingId,
    renameValue,
    setRenameValue,
    confirmDeleteId,
    clearConfirmDelete: () => setConfirmDeleteId(null),
    refresh,
    startRename: (d: DiagramEntry) => {
      setConfirmDeleteId(null);
      setRenamingId(d.id);
      setRenameValue(d.name);
    },
    submitRename: (id: string) => {
      renameDiagram(id, renameValue);
      setRenamingId(null);
      refresh();
    },
    duplicate: (id: string) => {
      duplicateDiagram(id);
      refresh();
    },
    /** First call asks for confirmation, the second deletes. */
    requestDelete: (id: string) => {
      if (confirmDeleteId !== id) {
        setConfirmDeleteId(id);
        return;
      }
      const wasActive = id === activeId;
      deleteDiagram(id);
      setConfirmDeleteId(null);
      if (onDeleted) onDeleted(wasActive);
      else refresh();
    },
  };
}
