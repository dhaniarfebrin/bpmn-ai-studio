import { beforeEach, describe, expect, it } from 'vitest';
import { saveDmn } from '@/lib/dmn/dmnStorage';
import { richLeaveInput } from '@/lib/reqdoc/fixtures';
import { resetPageState } from '@/lib/workspace';
import { assembleInput } from './reqdocInput';

beforeEach(() => {
  localStorage.clear();
  resetPageState();
});

describe('assembleInput', () => {
  it('has no decisions when none are stored, and checks the forms', async () => {
    const { graph, forms } = richLeaveInput();
    const input = await assembleInput(graph, forms, 'en', []);
    expect(input.dmn).toBeNull();
    expect(input.issues.dmnUnreadable).toBe(false);
    expect(input.issues.form).toEqual(expect.any(Array));
    expect(input.issues.engine).toEqual([]);
    // The rich fixture's task links to a decision that is not stored here.
    expect(input.issues.link?.length).toBeGreaterThan(0);
  });

  it('projects the stored decisions and checks them', async () => {
    const { graph, forms, dmn } = richLeaveInput();
    const decision = dmn!.decisions[0];
    saveDmn(
      `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" id="defs" name="Decisions" namespace="x">
  <decision id="${decision.id}" name="Leave approval">
    <decisionTable id="t1" hitPolicy="UNIQUE">
      <input id="i1" label="Days"><inputExpression id="ie1" typeRef="number"><text>days</text></inputExpression></input>
      <output id="o1" name="route" typeRef="string"/>
      <rule id="r1"><inputEntry id="e1"><text>&gt; 5</text></inputEntry><outputEntry id="oe1"><text>"hr"</text></outputEntry></rule>
    </decisionTable>
  </decision>
</definitions>`,
      'none'
    );
    const input = await assembleInput(graph, forms, 'en', []);
    expect(input.dmn?.decisions.map((d) => d.id)).toEqual([decision.id]);
    expect(input.issues.dmn).toEqual(expect.any(Array));
    expect(input.issues.dmnUnreadable).toBe(false);
  });

  it('says so when the stored decisions cannot be read', async () => {
    const { graph, forms } = richLeaveInput();
    saveDmn('<definitions><decision id="a"><broken></definitions>', 'none');
    const input = await assembleInput(graph, forms, 'en', []);
    expect(input.dmn).toBeNull();
    expect(input.issues.dmnUnreadable).toBe(true);
  });
});
