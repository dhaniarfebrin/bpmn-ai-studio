import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDiagramXml } from '@/features/bpmn/canvasSync';
import { saveChatMessages } from '@/features/chat/chatHistoryStorage';
import { saveCanvasDraftIfManual } from './canvasDraftStorage';
import { pushGraphSnapshot } from './graphSnapshotStorage';
import { importBpmnXml } from './bpmnImport';
import { saveRichGraph } from './richGraphStorage';
import { STORAGE_BUDGET_CHARS, getStoragePort, storageUsage, storageUsageAsync } from './storagePort';
import { resetPageState } from './workspace';
import { memoryStoragePort } from './testing/memoryStoragePort';
import { writeGraph } from './storageSchema';
import { blackBoxGraph } from './testing/blackBoxGraph';

const c7 = Object.entries(
  import.meta.glob<string>('./fixtures/camunda/c7/*.bpmn', { query: '?raw', import: 'default', eager: true }),
).map(([path, xml]) => [path.split('/').pop() as string, xml] as const);

const MAX_SNAPSHOTS = 5; // graphSnapshotStorage.ts
const MAX_CHAT = 50; // chatHistoryStorage.ts

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});

/** Fills one diagram the way a long session does and returns what each part costs, in UTF-16 chars. */
async function fill(name: string, source: string) {
  const { graph } = await importBpmnXml(source, name);
  const { xml } = await buildDiagramXml(graph);
  const port = getStoragePort()!;
  const used = () => port.estimateSize();

  expect(saveRichGraph(graph)).toBe(true);
  const graphChars = used();
  for (let i = 0; i < MAX_SNAPSHOTS + 1; i += 1) {
    const updatedAt = `2026-06-0${i + 1}T00:00:00.000Z`;
    pushGraphSnapshot({ graph: { ...graph, meta: { ...graph.meta, updatedAt } }, xml, label: `edit ${i}` });
  }
  const snapshotChars = used() - graphChars;
  expect(saveCanvasDraftIfManual(`${xml}<!-- edited -->`, graph.meta.updatedAt)).toBe(true);
  const draftChars = used() - graphChars - snapshotChars;
  // Worst chat: every assistant turn carries the whole graph as its payload.
  const payload = JSON.stringify(graph);
  saveChatMessages(
    Array.from({ length: MAX_CHAT }, (_, i) => ({
      role: i % 2 ? ('assistant' as const) : ('user' as const),
      display: 'turn',
      payload: i % 2 ? payload : 'change it',
    })),
  );
  const chatChars = used() - graphChars - snapshotChars - draftChars;
  return { graphChars, snapshotChars, draftChars, chatChars, total: used(), sourceChars: source.length, xmlChars: xml.length };
}

describe('storage budget', () => {
  it('finds the C7 fixtures', () => {
    expect(c7.length).toBeGreaterThan(0);
  });

  it('keeps the largest C7 fixture with 5 snapshots, a draft and a full chat well under the quota', async () => {
    const results: Record<string, Awaited<ReturnType<typeof fill>>> = {};
    for (const [name, xml] of c7) {
      localStorage.clear();
      resetPageState();
      results[name] = await fill(name, xml);
    }
    const [largest, worst] = Object.entries(results).sort((a, b) => b[1].total - a[1].total)[0];
    const pct = (chars: number) => `${((chars / STORAGE_BUDGET_CHARS) * 100).toFixed(1)}%`;
    const byBiggestSource = Object.entries(results).sort((a, b) => b[1].sourceChars - a[1].sourceChars)[0];
    // Printed so the real sizes can be re-read with --silent=false.
    console.info(
      `[storage budget] budget ${STORAGE_BUDGET_CHARS} chars (~${(STORAGE_BUDGET_CHARS * 2) / 1048576} MiB UTF-16)\n` +
        `largest source: ${byBiggestSource[0]} ${JSON.stringify(byBiggestSource[1])}\n` +
        `heaviest stored: ${largest} ${JSON.stringify(worst)} = ${pct(worst.total)}`,
    );

    // 5 snapshots + draft + full chat of the heaviest fixture: at most a quarter of the quota, so a
    // handful of such diagrams (each has its own keys) fit before the quota warning shows.
    expect(worst.total).toBeLessThan(STORAGE_BUDGET_CHARS * 0.25);
    expect(storageUsage(getStoragePort()!).fraction).toBeLessThan(0.25);
  });

  it('counts keys and values in the estimate', () => {
    const port = memoryStoragePort();
    port.set('ab', 'cde');
    expect(storageUsage(port)).toEqual({ used: 5, budget: STORAGE_BUDGET_CHARS, fraction: 5 / STORAGE_BUDGET_CHARS });
  });
});

describe('storageUsageAsync', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function withPort() {
    const port = memoryStoragePort();
    port.set('ab', 'cde');
    return port;
  }

  it('uses half the real quota for a small quota', async () => {
    vi.stubGlobal('navigator', { storage: { estimate: async () => ({ quota: 100 }) } });
    expect(await storageUsageAsync(withPort())).toEqual({ used: 5, budget: 50, fraction: 0.1 });
  });

  it('uses half the real quota for a large quota', async () => {
    const quota = 10 * 1024 * 1024 * 1024;
    vi.stubGlobal('navigator', { storage: { estimate: async () => ({ quota }) } });
    expect((await storageUsageAsync(withPort())).budget).toBe(quota / 2);
  });

  it('falls back to the default budget without a storage API', async () => {
    vi.stubGlobal('navigator', {});
    expect((await storageUsageAsync(withPort())).budget).toBe(STORAGE_BUDGET_CHARS);
  });

  it('falls back to the default budget when estimate throws', async () => {
    vi.stubGlobal('navigator', {
      storage: {
        estimate: async () => {
          throw new Error('blocked');
        },
      },
    });
    expect((await storageUsageAsync(withPort())).budget).toBe(STORAGE_BUDGET_CHARS);
  });

  it.each([0, NaN, -1])('falls back to the default budget for quota %s', async (quota) => {
    vi.stubGlobal('navigator', { storage: { estimate: async () => ({ quota }) } });
    expect((await storageUsageAsync(withPort())).budget).toBe(STORAGE_BUDGET_CHARS);
  });

  it('keeps the 5 Mi budget for the localStorage adapter without calling estimate', async () => {
    const estimate = vi.fn(async () => ({ quota: 100 }));
    vi.stubGlobal('navigator', { storage: { estimate } });
    const port = getStoragePort()!;
    expect((await storageUsageAsync(port)).budget).toBe(STORAGE_BUDGET_CHARS);
    expect(estimate).not.toHaveBeenCalled();
  });
});

describe('quota failures', () => {
  it('leaves the stored graph as it was when a v2 write does not fit, and throws', () => {
    const graph = blackBoxGraph();
    const small = memoryStoragePort();
    writeGraph(small, (base) => base, graph, 'a');
    const limit = small.estimateSize();
    // Same data again fits (it replaces itself); a bigger graph does not.
    const port = memoryStoragePort(limit);
    writeGraph(port, (base) => base, graph, 'a');
    const before = [...port.data];
    const big = { ...graph, description: 'x'.repeat(limit) };
    expect(() => writeGraph(port, (base) => base, big, 'b')).toThrow();
    expect([...port.data]).toEqual(before);
  });
});
