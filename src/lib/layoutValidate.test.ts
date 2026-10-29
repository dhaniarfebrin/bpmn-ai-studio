import { describe, expect, it } from 'vitest';
import { validateLayoutXml } from './layoutValidate';
import { taskDiagram, type Task } from './testing/layoutXml';

const diagram = taskDiagram;
// The same diagram with task `id` turned into a gateway.
const gateway = (xml: string, id: string) => xml.replace(`<bpmn:task id="${id}"/>`, `<bpmn:exclusiveGateway id="${id}"/>`);

const codes = (issues: { code: string }[]) => issues.map((issue) => issue.code);

describe('edge-through-shape', () => {
  it('reports every node an edge crosses, one issue per node', async () => {
    const xml = diagram(
      [['a', 0, 100], ['m1', 200, 100], ['m2', 400, 100], ['b', 600, 100]],
      [['f', 'a', 'b', [[100, 140], [600, 140]]]],
    );

    const { issues } = await validateLayoutXml(xml);

    expect(issues.filter((issue) => issue.code === 'edge-through-shape').map((issue) => [issue.subject, issue.message])).toEqual([
      ['f', 'edge crosses node m1'],
      ['f', 'edge crosses node m2'],
    ]);
  });
});

describe('edge-overlap', () => {
  const [a, b, c, d] = [['a', 0, 100], ['b', 300, 0], ['c', 300, 200], ['d', 600, 100]] as Task[];
  // a -> b and a -> c leave a's right side and share the first stretch along y = 140.
  const taskFork = (second: Array<[number, number]>) =>
    diagram([a, b, c], [
      ['f1', 'a', 'b', [[100, 140], [200, 140], [200, 40], [300, 40]]],
      ['f2', 'a', 'c', second],
    ]);
  const fork = (second: Array<[number, number]>) => gateway(taskFork(second), 'a');
  const shared: Array<[number, number]> = [[100, 140], [250, 140], [250, 240], [300, 240]];
  const apart: Array<[number, number]> = [[50, 180], [50, 240], [300, 240]];

  it('is not part of the default result: auto-layout routinely forks flows from one vertex', async () => {
    expect(codes((await validateLayoutXml(fork(shared))).issues)).not.toContain('edge-overlap');
  });

  it('reports two flows leaving a gateway on one stretch of a line when asked', async () => {
    const { issues } = await validateLayoutXml(fork(shared), { edgeOverlap: true });

    expect(issues.filter((issue) => issue.code === 'edge-overlap').map((issue) => issue.message)).toEqual([
      'edges f1 and f2 share a segment',
    ]);
  });

  it('finds an overlap on a vertical line too', async () => {
    const xml = gateway(
      diagram([['a', 0, 0], ['b', 0, 300], ['c', 300, 300]], [
        ['f1', 'a', 'b', [[50, 80], [50, 300]]],
        ['f2', 'a', 'c', [[50, 80], [50, 340], [300, 340]]],
      ]),
      'a',
    );

    const { issues } = await validateLayoutXml(xml, { edgeOverlap: true });

    expect(codes(issues)).toContain('edge-overlap');
  });

  it('ignores flows that leave on different lines, or only touch at an end', async () => {
    expect(codes((await validateLayoutXml(fork(apart), { edgeOverlap: true })).issues)).not.toContain('edge-overlap');
    const touching = diagram([a, b, c, d], [
      ['f1', 'a', 'b', [[100, 140], [200, 140]]],
      ['f2', 'c', 'd', [[200, 140], [300, 140]]],
    ]);
    expect(codes((await validateLayoutXml(touching, { edgeOverlap: true })).issues)).not.toContain('edge-overlap');
  });

  it('lets a task fork: two flows leave its side on one stretch, as bpmn.io draws them', async () => {
    const { issues } = await validateLayoutXml(taskFork(shared), { edgeOverlap: true });

    expect(codes(issues)).not.toContain('edge-overlap');
  });

  it('lets flows merge into one target: their arrowheads meet on one stretch', async () => {
    const xml = diagram([b, c, d], [
      ['f1', 'b', 'd', [[400, 40], [500, 40], [500, 140], [600, 140]]],
      ['f2', 'c', 'd', [[400, 240], [500, 240], [500, 140], [600, 140]]],
    ]);

    const { issues } = await validateLayoutXml(xml, { edgeOverlap: true });

    expect(codes(issues)).not.toContain('edge-overlap');
  });
});

describe('gateway-same-row', () => {
  // Gateway g at x 300 with a step w to its left and n, k to its right, all on one row.
  const tasks: Task[] = [['w', 0, 100], ['g', 300, 100], ['n', 600, 100], ['k', 900, 100]];
  const toW: [string, string, string, Array<[number, number]>] = ['fw', 'g', 'w', [[350, 180], [350, 220], [50, 220], [50, 180]]];
  const toN: [string, string, string, Array<[number, number]>] = ['fn', 'g', 'n', [[400, 140], [600, 140]]];
  const toK: [string, string, string, Array<[number, number]>] = ['fk', 'g', 'k', [[350, 100], [350, 60], [950, 60], [950, 100]]];

  it('ignores a loop back to a step on the row of the forward branch', async () => {
    const xml = gateway(diagram(tasks, [toW, toN]), 'g');
    expect(codes((await validateLayoutXml(xml)).issues)).not.toContain('gateway-same-row');
  });

  it('still reports two forward branches on one row', async () => {
    const xml = gateway(diagram(tasks, [toW, toN, toK]), 'g');
    expect(codes((await validateLayoutXml(xml)).issues)).toContain('gateway-same-row');
  });
});
