import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ARRANGED_STORAGE_KEY,
  arrangedFlagKnown,
  clearArrangedByHand,
  isArrangedByHand,
  markArrangedByHand,
  shapeBoundsDiffer,
} from './arrangedByHand';
import { setStoragePort } from './storagePort';
import { taskDiagram } from './testing/layoutXml';
import { memoryStoragePort } from './testing/memoryStoragePort';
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

describe('arranged-by-hand flag: only a change of shape bounds sets it', () => {
  const tasks: [string, number, number][] = [['a', 0, 100], ['b', 200, 100]];
  const route = (points: Array<[number, number]>): [string, string, string, Array<[number, number]>] => ['f', 'a', 'b', points];
  const app = taskDiagram(tasks, [route([[100, 140], [200, 140]])]);
  beforeEach(() => markProgrammaticCanvasXml(app));

  // The user's change as the draft save sees it: still a manual draft, whatever it did to the layout.
  const manual = (xml: string) => {
    expect(saveCanvasDraftIfManual(xml, 'rev-1')).toBe(true);
    return isArrangedByHand();
  };

  it('is not set by a rename or a property edit', () => {
    expect(manual(app.replace('<bpmn:task id="a"/>', '<bpmn:task id="a" name="Check"/>'))).toBe(false);
  });

  it('is not set by a delete', () => {
    expect(manual(taskDiagram([tasks[0]]))).toBe(false);
  });

  it('is not set by a moved label or a new route', () => {
    const label = '<bpmndi:BPMNLabel><dc:Bounds x="5" y="5" width="30" height="14"/></bpmndi:BPMNLabel>';
    expect(manual(app.replace('</bpmndi:BPMNShape>', `${label}</bpmndi:BPMNShape>`))).toBe(false);
    expect(manual(taskDiagram(tasks, [route([[100, 140], [150, 140], [150, 120], [200, 120]])]))).toBe(false);
  });

  it('is set by moving a shape', () => {
    expect(manual(taskDiagram([tasks[0], ['b', 200, 160]]))).toBe(true);
  });

  it('is set by resizing a shape', () => {
    expect(manual(app.replace('width="100"', 'width="140"'))).toBe(true);
  });

  it('is set by a shape the user added', () => {
    expect(manual(taskDiagram([...tasks, ['c', 400, 100]]))).toBe(true);
  });

  it('stays set once it is set', () => {
    markArrangedByHand();
    expect(manual(app.replace('<bpmn:task id="a"/>', '<bpmn:task id="a" name="Check"/>'))).toBe(true);
  });

  it('assumes an arrangement when it cannot tell', () => {
    expect(shapeBoundsDiffer(null, app)).toBe(true);
    expect(shapeBoundsDiffer(app, '<bpmn:definitions')).toBe(true);
    expect(shapeBoundsDiffer('not xml', app)).toBe(true);
    expect(shapeBoundsDiffer(app, app)).toBe(false);
  });
});

describe('arranged-by-hand flag: edits that move shapes without the user arranging anything', () => {
  const NS =
    'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"';
  type Box = [id: string, x: number, y: number, width: number, height: number];
  const diagram = (semantic: string, boxes: Box[]) =>
    `<?xml version="1.0"?><bpmn:definitions ${NS} id="D"><bpmn:process id="P">${semantic}</bpmn:process>` +
    `<bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="P">${boxes
      .map(
        ([id, x, y, width, height]) =>
          `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"><dc:Bounds x="${x}" y="${y}" width="${width}" height="${height}"/></bpmndi:BPMNShape>`,
      )
      .join('')}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;
  const note = '<bpmn:textAnnotation id="n"><bpmn:text>old</bpmn:text></bpmn:textAnnotation>';
  const lanes = (ids: string[]) =>
    `<bpmn:laneSet id="LS">${ids.map((id) => `<bpmn:lane id="${id}"/>`).join('')}</bpmn:laneSet>`;
  const both = lanes(['L1', 'L2']) + '<bpmn:task id="a"/>' + note;
  const shapes: Box[] = [['L1', 0, 0, 600, 150], ['L2', 0, 150, 600, 150], ['a', 100, 30, 100, 80], ['n', 300, 40, 100, 30]];
  const app = diagram(both, shapes);
  beforeEach(() => markProgrammaticCanvasXml(app));

  const manual = (xml: string) => {
    expect(saveCanvasDraftIfManual(xml, 'rev-1')).toBe(true);
    return isArrangedByHand();
  };

  it('is not set by renaming a text annotation, which resizes it', () => {
    expect(manual(diagram(both, [shapes[0], shapes[1], shapes[2], ['n', 300, 40, 100, 62]]))).toBe(false);
  });

  it('is not set by deleting a lane, whose neighbour grows into the room', () => {
    const xml = diagram(lanes(['L1']) + '<bpmn:task id="a"/>' + note, [['L1', 0, 0, 600, 300], shapes[2], shapes[3]]);
    expect(manual(xml)).toBe(false);
  });

  it('is set by resizing a lane when none was deleted', () => {
    expect(manual(diagram(both, [['L1', 0, 0, 600, 200], ['L2', 0, 200, 600, 100], shapes[2], shapes[3]]))).toBe(true);
  });

  it('is not set by replacing the type of a shape: fresh id, same corner, size of the new type', () => {
    const xml = diagram(
      lanes(['L1', 'L2']) + '<bpmn:exclusiveGateway id="g"/>' + note,
      [shapes[0], shapes[1], ['g', 100, 30, 50, 50], shapes[3]],
    );
    expect(manual(xml)).toBe(false);
  });

  it('is set by a replaced shape that also moved, and by a shape added elsewhere', () => {
    const replaced = (x: number) =>
      diagram(lanes(['L1', 'L2']) + '<bpmn:exclusiveGateway id="g"/>' + note, [shapes[0], shapes[1], ['g', x, 30, 50, 50], shapes[3]]);
    expect(manual(replaced(160))).toBe(true);
    clearArrangedByHand();
    expect(manual(diagram(both + '<bpmn:task id="b"/>', [...shapes, ['b', 400, 30, 100, 80]]))).toBe(true);
  });

  it('parses the app-written XML once, however many changes follow', () => {
    const baseline = diagram(both + '<bpmn:task id="unique"/>', [...shapes, ['unique', 400, 30, 100, 80]]);
    markProgrammaticCanvasXml(baseline);
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString');
    try {
      for (const name of ['a', 'b', 'c']) saveCanvasDraftIfManual(baseline.replace('old', name), 'rev-1');
      // Three canvases, one baseline.
      expect(parse).toHaveBeenCalledTimes(4);
    } finally {
      parse.mockRestore();
    }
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

describe('through the storage port', () => {
  afterEach(() => setStoragePort(null));

  it('keeps the arranged flag in the installed port only', () => {
    const port = memoryStoragePort();
    setStoragePort(port);
    const key = scopedKey(ARRANGED_STORAGE_KEY);
    markArrangedByHand();
    expect(port.data.get(key)).toBe('1');
    expect(isArrangedByHand()).toBe(true);
    clearArrangedByHand();
    expect(port.data.get(key)).toBe('0');
    expect(arrangedFlagKnown()).toBe(true);
    expect(localStorage.getItem(key)).toBeNull();
  });
});
