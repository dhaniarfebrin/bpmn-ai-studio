// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { getTemplate } from '@/features/chat/templates';
import { errorsOf, validateBpmn } from '../../scripts/validate-bpmn.mjs';
import { clearDiagnostics, getDiagnostics } from './diagnostics';
import { ensureEdgeWaypoints } from './diGuard';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import { richGraphToRenderGraph } from './richGraphToRender';
import { diIssues } from './testing/diShape';

const stripWaypoints = (xml: string) => xml.replace(/\s*<di:waypoint [^>]*\/>/g, '');
const fixture = (path: string) => readFileSync(join(process.cwd(), 'src/lib/fixtures/camunda', path), 'utf8');
const template = () => graphToXml(richGraphToRenderGraph(normalizeRichGraph(getTemplate('leave-request', 'en')).graph));
const count = (xml: string, re: RegExp) => xml.match(re)?.length ?? 0;

beforeEach(() => clearDiagnostics());

describe('ensureEdgeWaypoints', () => {
  it('returns valid XML as the same string', async () => {
    const xml = template();
    expect(await ensureEdgeWaypoints(xml)).toBe(xml);
  });

  it('gives bare edges waypoints, and the result passes the XSD', async () => {
    const bare = stripWaypoints(template());
    expect(await diIssues(bare)).not.toEqual([]);
    const fixed = await ensureEdgeWaypoints(bare);
    expect(await diIssues(fixed)).toEqual([]);
    expect(errorsOf(await validateBpmn(fixed)).filter((e) => e.startsWith('xsd:'))).toEqual([]);
  });

  it('repairs self-closing edges', async () => {
    const bare = stripWaypoints(template()).replace(/(<bpmndi:BPMNEdge [^>]*>)\s*<\/bpmndi:BPMNEdge>/g, (_m, open: string) => open.replace(/>$/, ' />'));
    expect(bare).toContain('<bpmndi:BPMNEdge id="Edge_');
    expect(await diIssues(await ensureEdgeWaypoints(bare))).toEqual([]);
  });

  it('is idempotent', async () => {
    const once = await ensureEdgeWaypoints(stripWaypoints(template()));
    expect(await ensureEdgeWaypoints(once)).toBe(once);
  });

  it.each([
    ['c7/handwritten-events-listeners-data.bpmn', 'camunda:'],
    ['c8/handwritten-user-task-listeners-data.bpmn', 'zeebe:'],
  ])('%s keeps the engine extensions and data associations', async (path, prefix) => {
    const bare = stripWaypoints(fixture(path));
    const fixed = await ensureEdgeWaypoints(bare);
    expect(await diIssues(fixed)).toEqual([]);
    expect(count(fixed, new RegExp(`<${prefix}`, 'g'))).toBe(count(bare, new RegExp(`<${prefix}`, 'g')));
    expect(count(fixed, /<bpmn:data(Input|Output)Association\b/g)).toBe(count(bare, /<bpmn:data(Input|Output)Association\b/g));
  });

  it('returns input that is not XML as it was', async () => {
    const junk = '<bpmndi:BPMNEdge id="e" />not xml';
    expect(await ensureEdgeWaypoints(junk)).toBe(junk);
    expect(await ensureEdgeWaypoints('')).toBe('');
  });

  it('records a diagnostic for an edge whose end has no shape, and repairs the rest', async () => {
    const bare = stripWaypoints(template());
    // Drop the shape of one flow target, so that flow cannot be routed.
    const target = /<bpmn:sequenceFlow id="[^"]+" sourceRef="[^"]+" targetRef="([^"]+)"/.exec(bare)?.[1] ?? '';
    const flow = /<bpmn:sequenceFlow id="([^"]+)" sourceRef="[^"]+" targetRef="[^"]+"/.exec(bare)?.[1] ?? '';
    const orphaned = bare.replace(new RegExp(`\\s*<bpmndi:BPMNShape id="[^"]+" bpmnElement="${target}"[^>]*>[\\s\\S]*?</bpmndi:BPMNShape>`), '');
    expect(orphaned).not.toBe(bare);
    const fixed = await ensureEdgeWaypoints(orphaned);
    expect(fixed).not.toBe(orphaned);
    const warning = getDiagnostics().find((entry) => entry.message === 'Edge without waypoints left as is');
    expect(warning?.level).toBe('warn');
    expect(warning?.detail).toContain(flow);
  });

  it('records no diagnostic when every edge is repaired', async () => {
    await ensureEdgeWaypoints(stripWaypoints(template()));
    expect(getDiagnostics()).toEqual([]);
  });
});
