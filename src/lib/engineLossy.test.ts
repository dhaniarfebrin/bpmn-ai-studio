import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '@/i18n';
import { useAppStore } from '@/store/useAppStore';
import {
  discardHeldEngineLossy,
  holdEngineLossy,
  lossySummary,
  splitSkipped,
} from './engineLossy';
import { releaseHeldEngineLossy, reportEngineLossy } from '@/store/engineLossyReport';
import type { RichGraph } from './richGraphSchema';

const graph = (target?: RichGraph['target']): RichGraph => ({
  version: 1,
  description: 'x',
  meta: { createdAt: 'x', updatedAt: 'x', originalPrompt: '', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  elements: [{ id: 'Task_1', type: 'bpmn:ServiceTask', name: 'Pay invoice' }],
  flows: [],
  ...(target ? { target } : {}),
});

const lossy = () => useAppStore.getState().engineLossy;

beforeEach(() => {
  useAppStore.getState().resetEngineLossy();
  discardHeldEngineLossy();
});
afterEach(() => useAppStore.setState({ locale: 'en' }));

describe('lossySummary', () => {
  it('names the engine and lists the items', () => {
    expect(lossySummary(['a', 'b'], 'c7')).toBe('Some Camunda 7 engine settings could not be kept: a; b');
    expect(lossySummary(['a'], 'c8')).toBe('Some Camunda 8 engine settings could not be kept: a');
    expect(lossySummary(['a'], undefined)).toBe('Some engine settings could not be kept: a');
  });

  it('shows a few items and counts the rest', () => {
    expect(lossySummary(['a', 'b', 'c', 'd', 'e'], 'c7')).toBe(
      'Some Camunda 7 engine settings could not be kept: a; b; c and 2 more',
    );
  });

  it('is in Indonesian when the locale is', () => {
    useAppStore.setState({ locale: 'id' });
    expect(lossySummary(['a', 'b', 'c', 'd'], 'c8')).toBe(
      'Beberapa pengaturan mesin Camunda 8 tidak bisa dipertahankan: a; b; c dan 1 lainnya',
    );
    expect(t('dialog.exportLossy.confirm')).toBe('Tetap ekspor');
  });
});

describe('splitSkipped', () => {
  it('takes the entries about content that is not written back, and leaves the rest', () => {
    const engine = [
      '<foo:x> skipped: unknown content inside a typed element (line 6)',
      'bpmn:Definitions Defs_1 skipped: imports is not preserved',
      'bpmn:LaneSet LS skipped: its own properties are not preserved',
      '<bpmn:task> attribute skipped: its prefix "camunda" has no namespace declaration, the element is kept',
      'bpmn:Message M skipped: foreign content <foo:z> is not preserved',
    ];
    const other = ['bpmn:ComplexGateway G skipped: unsupported element'];
    expect(splitSkipped([...engine, ...other])).toEqual({ engine, other });
  });
});

describe('the combined list', () => {
  it('shows element names instead of ids, once per distinct item', () => {
    reportEngineLossy(['element Task_1: property foo dropped, bpmn:Task does not have it'], graph('c7'));
    reportEngineLossy(['element Task_1: property foo dropped, bpmn:Task does not have it'], graph('c7'));
    expect(lossy()).toEqual(['element "Pay invoice": property foo dropped, bpmn:Task does not have it']);
  });

  it('collects what decorate, an edit and the import report into one list', () => {
    reportEngineLossy(['element Task_1: attribute camunda:x not written (not an XML name)'], graph('c7'));
    holdEngineLossy(['element Task_1: extension camunda:Properties dropped, not allowed in bpmn:Task']);
    releaseHeldEngineLossy(graph('c7'));
    reportEngineLossy(['bpmn:Definitions D skipped: imports is not preserved'], graph('c7'));
    expect(lossy()).toHaveLength(3);
  });

  it('reports nothing for plain BPMN or without a graph', () => {
    reportEngineLossy(['x'], graph());
    reportEngineLossy(['x'], graph('none'));
    reportEngineLossy(['x'], null);
    expect(lossy()).toEqual([]);
  });

  it('holds what an edit dropped until the edit is applied, and forgets it when it is not', () => {
    holdEngineLossy(['one']);
    discardHeldEngineLossy();
    releaseHeldEngineLossy(graph('c8'));
    expect(lossy()).toEqual([]);

    holdEngineLossy(['two']);
    expect(lossy()).toEqual([]);
    releaseHeldEngineLossy(graph('c8'));
    expect(lossy()).toEqual(['two']);
    // Released once: a later release has nothing left.
    releaseHeldEngineLossy(graph('c8'));
    expect(lossy()).toEqual(['two']);
  });

  it('does not announce an item again after the user saw it, until another diagram is loaded', () => {
    reportEngineLossy(['a'], graph('c7'));
    useAppStore.getState().markEngineLossySeen();
    expect(lossy()).toEqual([]);
    reportEngineLossy(['a', 'b'], graph('c7'));
    expect(lossy()).toEqual(['b']);
    useAppStore.getState().resetEngineLossy();
    reportEngineLossy(['a'], graph('c7'));
    expect(lossy()).toEqual(['a']);
  });
});
