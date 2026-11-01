import { describe, expect, it } from 'vitest';
import { parseReplyJson, repairJson } from './formRepair';

const parse = (text: string) => JSON.parse(repairJson(text));

describe('repairJson', () => {
  it('leaves valid JSON as it is', () => {
    const text = '{"a":[1,{"b":"x]}"}],"c":{}}';
    expect(repairJson(text)).toBe(text);
  });

  it('closes a form before its fields list was closed (seen on DeepSeek in JSON mode)', () => {
    const broken =
      '{"variables":[],"forms":[{"taskId":"t","fields":[{"key":"a","kind":"text","label":"A","rules":{"maxLength":9}}}]}';
    expect(() => JSON.parse(broken)).toThrow();
    expect(parse(broken)).toEqual({
      variables: [],
      forms: [
        { taskId: 't', fields: [{ key: 'a', kind: 'text', label: 'A', rules: { maxLength: 9 } }] },
      ],
    });
  });

  it('closes what is left open at the end, and drops a stray closer', () => {
    expect(parse('{"a":[{"b":1}')).toEqual({ a: [{ b: 1 }] });
    expect(parse('{"a":1}}')).toEqual({ a: 1 });
  });

  it('removes trailing commas and adds the comma missing between two objects of a list', () => {
    expect(parse('{"a":[1,2,],"b":{"c":1,},}')).toEqual({ a: [1, 2], b: { c: 1 } });
    expect(parse('{"a":[{"x":1}{"x":2}]}')).toEqual({ a: [{ x: 1 }, { x: 2 }] });
  });

  it('never changes a string, even one that holds brackets, commas or escaped quotes', () => {
    const text = '{"a":"}{],[ \\" ,}","b":["]"]}';
    expect(parse(text)).toEqual({ a: '}{],[ " ,}', b: [']'] });
  });

  it('unfolds a condition value written as `"op":"eq":false`', () => {
    const broken =
      '{"showIf":{"field":"ok","op":"eq":false},"x":[{"showIf":{"field":"n","op":"gt": 5}}]}';
    expect(parse(broken)).toEqual({
      showIf: { field: 'ok', op: 'eq', value: false },
      x: [{ showIf: { field: 'n', op: 'gt', value: 5 } }],
    });
  });

  it('leaves out a property name that lost its value', () => {
    expect(parse('{"a":[{"sectionId","kind":"section","label":"S"},{"x":1,"y"}]}')).toEqual({
      a: [{ kind: 'section', label: 'S' }, { x: 1 }],
    });
    // a key with its value, and strings in a list, are never touched
    expect(parse('{"k":"v","l":["a","b"]}')).toEqual({ k: 'v', l: ['a', 'b'] });
  });

  it('gives up (returns the text) when a string is left open', () => {
    expect(repairJson('{"a":"open')).toBe('{"a":"open');
  });
});

describe('parseReplyJson', () => {
  it('reports whether a repair was needed, strips fences, and fails on prose', () => {
    expect(parseReplyJson('{"a":1}')).toEqual({ value: { a: 1 }, repaired: false });
    expect(parseReplyJson('```json\n{"a":1}\n```')).toEqual({ value: { a: 1 }, repaired: false });
    expect(parseReplyJson('{"a":[1,}')).toEqual({ value: { a: [1] }, repaired: true });
    expect(parseReplyJson('no json here')).toBeUndefined();
  });

  it('merges two objects written one after the other (variables, then forms)', () => {
    const two = '{"variables":[{"key":"a"}]}\n{"forms":[{"taskId":"t"}]}';
    expect(parseReplyJson(two)).toEqual({
      value: { variables: [{ key: 'a' }], forms: [{ taskId: 't' }] },
      repaired: true,
    });
    // the same key twice is a different mistake: not merged, not guessed
    expect(parseReplyJson('{"a":1}{"a":2}')).toBeUndefined();
  });
});
