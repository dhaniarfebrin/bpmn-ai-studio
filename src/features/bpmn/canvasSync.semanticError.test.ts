import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { importBpmnXml } from '@/lib/bpmnImport';
import { useAppStore } from '@/store/useAppStore';
import { buildDiagramXml, SemanticValidationError } from './canvasSync';

// Valid Camunda files the semantic checks refuse to render: they must fail with plain sentences.
const fixtures = import.meta.glob(
  '../../lib/fixtures/camunda/c8/{execution-listeners,message-subscription,properties-provider}.bpmn',
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;

const byName = (name: string) => {
  const entry = Object.entries(fixtures).find(([path]) => path.endsWith(`/${name}.bpmn`));
  if (!entry) throw new Error(`missing fixture ${name}`);
  return entry[1];
};

async function blocked(name: string): Promise<SemanticValidationError> {
  const { graph } = await importBpmnXml(byName(name), `${name}.bpmn`);
  const error = await buildDiagramXml(graph).then(
    () => null,
    (err: unknown) => err,
  );
  expect(error).toBeInstanceOf(SemanticValidationError);
  return error as SemanticValidationError;
}

beforeEach(() => useAppStore.setState({ locale: 'en', bpmnImportWarnings: [] }));
afterEach(() => useAppStore.setState({ locale: 'en' }));

describe('a file the semantic checks refuse', () => {
  it('keeps the technical message and adds plain sentences in English', async () => {
    const link = await blocked('properties-provider');
    expect(link.message).toBe('Semantic validation failed: LinkEvent_1 is a link event without linkName');
    expect(link.issues).toEqual(['"LinkEvent_1" off-page link has no link name']);

    const eventSubprocess = await blocked('message-subscription');
    expect(eventSubprocess.message).toContain('event subprocess needs exactly one start event, found 2');
    expect(eventSubprocess.issues).toEqual(['An unnamed event sub-process needs exactly one start event, found 2']);

    const gateway = await blocked('execution-listeners');
    expect(gateway.issues).toEqual([
      'An unnamed gateway has no incoming flow',
      'An unnamed gateway has no outgoing flow',
    ]);
  });

  it('has the same sentences in Indonesian', async () => {
    useAppStore.setState({ locale: 'id' });
    const all = [
      ...(await blocked('properties-provider')).issues,
      ...(await blocked('message-subscription')).issues,
      ...(await blocked('execution-listeners')).issues,
    ];
    expect(all).toEqual([
      'Link antar-halaman "LinkEvent_1" belum punya nama link',
      'Sub-proses event tanpa nama harus punya tepat satu start event, ditemukan 2',
      'Gateway tanpa nama belum punya alur masuk',
      'Gateway tanpa nama belum punya alur keluar',
    ]);
  });

  it('shows no raw id in the banner the failed build leaves', async () => {
    await blocked('message-subscription');
    const banner = useAppStore.getState().bpmnImportWarnings.join(' | ');
    expect(banner).not.toMatch(/Process_|EventSubProcess_1/);
    expect(banner).toContain('The diagram');
  });
});
