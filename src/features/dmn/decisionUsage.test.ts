import { describe, expect, it } from 'vitest';
import { getTemplate } from '@/features/chat/templates';
import { linkDecision } from '@/lib/dmn/decisionLink';
import type { RichGraph } from '@/lib/richGraphSchema';
import { checkDecisionId, decisionUsers, idsInXml, removedIds, retargetReferences } from './decisionUsage';

const brt = (): { graph: RichGraph; id: string } => {
  const base: RichGraph = { ...getTemplate('leave-request', 'en'), target: 'none' };
  const task = base.elements.find((e) => e.type === 'bpmn:UserTask')!;
  const converted: RichGraph = {
    ...base,
    elements: base.elements.map((e) => (e.id === task.id ? { ...e, type: 'bpmn:BusinessRuleTask', name: 'Check risk' } : e)),
  };
  return { graph: converted, id: task.id };
};

describe('decisionUsers', () => {
  it('lists the Business Rule Tasks that link to the decision', () => {
    const { graph, id } = brt();
    const linked = linkDecision(graph, id, { decisionId: 'risk' });
    expect(linked.ok).toBe(true);
    if (!linked.ok) return;
    expect(decisionUsers(linked.graph, 'risk')).toEqual([{ id, name: 'Check risk' }]);
    expect(decisionUsers(linked.graph, 'other')).toEqual([]);
  });

  it('is empty without a process', () => {
    expect(decisionUsers(null, 'risk')).toEqual([]);
  });
});

describe('removedIds', () => {
  it('returns the ids that are no longer there', () => {
    expect(removedIds(['a', 'b', 'c'], ['a', 'c', 'd'])).toEqual(['b']);
    expect(removedIds([], ['a'])).toEqual([]);
  });
});

describe('checkDecisionId', () => {
  const xml = '<definitions id="Defs"><decision id="risk"/><decision id="label"/></definitions>';

  it('accepts a new NCName and the id it already has', () => {
    expect(checkDecisionId(xml, 'risk', 'riskLevel')).toBe('ok');
    expect(checkDecisionId(xml, 'risk', 'risk')).toBe('ok');
    expect(checkDecisionId(xml, 'risk', 'Risk_1.a-b')).toBe('ok');
  });

  it('refuses an empty id, a name XML cannot use, and an id another element has', () => {
    expect(checkDecisionId(xml, 'risk', '  ')).toBe('empty');
    expect(checkDecisionId(xml, 'risk', '1abc')).toBe('invalid');
    expect(checkDecisionId(xml, 'risk', 'has space')).toBe('invalid');
    expect(checkDecisionId(xml, 'risk', 'label')).toBe('taken');
    expect(checkDecisionId(xml, 'risk', 'Defs')).toBe('taken');
  });

  it('reads ids written with single quotes too', () => {
    expect([...idsInXml(`<a id='x'/><b id="y"/>`)]).toEqual(['x', 'y']);
  });
});

describe('retargetReferences', () => {
  it('points every href at the new id, in nested requirements', () => {
    const tree = [
      {
        $type: 'dmn:Decision',
        informationRequirement: [{ $type: 'dmn:InformationRequirement', requiredDecision: { $type: 'dmn:DMNElementReference', href: '#old' } }],
        knowledgeRequirement: [{ $type: 'dmn:KnowledgeRequirement', requiredKnowledge: { $type: 'dmn:DMNElementReference', href: '#kept' } }],
      },
    ];
    expect(retargetReferences(tree, 'old', 'fresh')).toBe(1);
    expect(tree[0].informationRequirement[0].requiredDecision.href).toBe('#fresh');
    expect(tree[0].knowledgeRequirement[0].requiredKnowledge.href).toBe('#kept');
  });

  it('survives a back reference to the parent', () => {
    const parent: Record<string, unknown> = { $type: 'dmn:Decision' };
    parent.child = { $type: 'dmn:DMNElementReference', href: '#a', $parent: parent, other: parent };
    expect(retargetReferences(parent, 'a', 'b')).toBe(1);
  });
});
