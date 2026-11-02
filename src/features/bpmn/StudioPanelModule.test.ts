import { describe, expect, it } from 'vitest';
import { MARKER } from '@/lib/enginePlaceholders';
import { hideMarker, StudioPanel } from './StudioPanelModule';

const item = (label: string, index: number) => ({ id: `task-extensionProperty-${index}`, label });
const group = (id: string, labels: string[]) => ({ id, label: 'Extension properties', items: labels.map(item), add: () => {} });

describe('hideMarker', () => {
  it.each(['Zeebe__ExtensionProperties', 'CamundaPlatform__ExtensionProperties'])('drops the marker row of %s and keeps the others with their ids', (id) => {
    const [out] = hideMarker([group(id, ['a', MARKER, 'b'])]);
    expect(out.items).toEqual([item('a', 0), item('b', 2)]);
  });

  it('keeps the group, with its add handler, when only the marker was there', () => {
    const source = group('Zeebe__ExtensionProperties', [MARKER]);
    const [out] = hideMarker([source]);
    expect(out.items).toEqual([]);
    expect((out as typeof source).add).toBe(source.add);
  });

  it('leaves other groups and a group without the marker as they are', () => {
    const other = { id: 'Zeebe__Input', items: [item(MARKER, 0)] };
    const plain = group('CamundaPlatform__ExtensionProperties', ['a']);
    const noItems = { id: 'General' };
    const groups = [other, plain, noItems];
    const out = hideMarker(groups);
    expect(out[0]).toBe(other);
    expect(out[1]).toBe(plain);
    expect(out[2]).toBe(noItems);
  });

  it('does not change the groups it was given', () => {
    const source = group('Zeebe__ExtensionProperties', [MARKER, 'a']);
    hideMarker([source]);
    expect(source.items).toHaveLength(2);
  });
});

describe('StudioPanel', () => {
  it('registers a provider below the engine ones (500) that hides the marker', () => {
    const calls: { priority: number; provider: { getGroups: () => typeof hideMarker } }[] = [];
    new StudioPanel({ registerProvider: (priority, provider) => calls.push({ priority, provider }) });
    expect(calls).toHaveLength(1);
    expect(calls[0].priority).toBeLessThan(500);
    expect(calls[0].provider.getGroups()).toBe(hideMarker);
  });
});
