import { beforeEach, describe, expect, it } from 'vitest';
import {
  ARRANGED_STORAGE_KEY,
  clearArrangedByHand,
  isArrangedByHand,
  markArrangedByHand,
} from './arrangedByHand';
import {
  markProgrammaticCanvasXml,
  runProgrammaticRender,
  saveCanvasDraftIfManual,
} from './canvasDraftStorage';
import {
  SCOPED_BASE_KEYS,
  createDiagram,
  deleteDiagram,
  exportWorkspace,
  importWorkspace,
  listDiagrams,
  markTabStale,
  resetPageState,
  scopedKey,
} from './workspace';

beforeEach(() => {
  localStorage.clear();
  resetPageState();
  markProgrammaticCanvasXml(null);
});

const graph = {
  version: 1,
  description: 'd',
  meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: '', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'S' }],
  flows: [],
};

function storeGraph() {
  localStorage.setItem('bpmn-studio.richGraph.v1', JSON.stringify({ version: 1, savedAt: 'x', graph }));
}

const importedId = () => listDiagrams().find((d) => d.name.endsWith('(imported)'))?.id;

describe('arranged-by-hand flag', () => {
  it('is off until a manual canvas change is saved', () => {
    expect(isArrangedByHand()).toBe(false);
    expect(saveCanvasDraftIfManual('<xml>manual</xml>', 'rev-1')).toBe(true);
    expect(isArrangedByHand()).toBe(true);
  });

  it('is not set by XML the app wrote or by a render in flight', async () => {
    markProgrammaticCanvasXml('<xml>app</xml>');
    saveCanvasDraftIfManual('<xml>app</xml>', 'rev-1');
    await runProgrammaticRender(async () => {
      saveCanvasDraftIfManual('<xml>moving</xml>', 'rev-1');
    });
    expect(isArrangedByHand()).toBe(false);
  });

  it('stays set when the draft cannot be written', () => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith('bpmn-studio.canvasDraft')) throw new Error('quota');
      return setItem.call(this, key, value);
    };
    try {
      saveCanvasDraftIfManual('<xml>manual</xml>', 'rev-1');
    } finally {
      Storage.prototype.setItem = setItem;
    }
    expect(isArrangedByHand()).toBe(true);
  });

  it('is kept per diagram', () => {
    const other = createDiagram('Other');
    markArrangedByHand();
    expect(isArrangedByHand()).toBe(true);
    expect(isArrangedByHand(other.id)).toBe(false);
    expect(localStorage.getItem(ARRANGED_STORAGE_KEY)).not.toBeNull();
    expect(localStorage.getItem(scopedKey(ARRANGED_STORAGE_KEY, other.id))).toBeNull();
  });

  it('clears', () => {
    markArrangedByHand();
    clearArrangedByHand();
    expect(isArrangedByHand()).toBe(false);
  });

  it('is not written by a stale tab', () => {
    markTabStale();
    markArrangedByHand();
    expect(isArrangedByHand()).toBe(false);
  });
});

describe('arranged-by-hand flag and the workspace', () => {
  it('is one of the per-diagram keys, so delete covers it', () => {
    expect(SCOPED_BASE_KEYS).toContain(ARRANGED_STORAGE_KEY);
    const other = createDiagram('Other');
    markArrangedByHand(other.id);
    deleteDiagram(other.id);
    expect(isArrangedByHand(other.id)).toBe(false);
  });

  it('travels through a backup together with the manual draft that holds the positions', () => {
    storeGraph();
    saveCanvasDraftIfManual('<xml>manual</xml>', 'x');
    expect(isArrangedByHand()).toBe(true);

    importWorkspace(exportWorkspace());

    expect(isArrangedByHand(importedId())).toBe(true);
  });

  it('is not kept by a backup that carries the flag but no draft: the positions are gone', () => {
    storeGraph();
    markArrangedByHand();
    const backup = JSON.parse(exportWorkspace());
    backup.diagrams[0].arranged = true;

    importWorkspace(JSON.stringify(backup));

    expect(importedId()).toBeDefined();
    expect(isArrangedByHand(importedId())).toBe(false);
  });

  it('is not set by importing a diagram that was never arranged', () => {
    storeGraph();
    importWorkspace(exportWorkspace());
    expect(importedId()).toBeDefined();
    expect(isArrangedByHand(importedId())).toBe(false);
  });
});
