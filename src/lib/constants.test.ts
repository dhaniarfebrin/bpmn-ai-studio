import { describe, expect, it } from 'vitest';
import { BLANK_START_EVENT_ID, emptyBpmnXML } from './constants';

describe('blank canvas', () => {
  it('holds exactly one start event, with the shared id', () => {
    expect(emptyBpmnXML.match(/<bpmn:startEvent /g)).toHaveLength(1);
    expect(emptyBpmnXML).toContain(`<bpmn:startEvent id="${BLANK_START_EVENT_ID}" />`);
    expect(emptyBpmnXML).toContain(`bpmnElement="${BLANK_START_EVENT_ID}"`);
  });
});
