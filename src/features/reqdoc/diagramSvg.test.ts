import { describe, expect, it } from 'vitest';
import { cleanDiagramSvg, readDiagramSvg } from './diagramSvg';

const SVG =
  '<svg><g class="djs-element djs-shape ai-changed selected" data-element-id="a"><rect class="djs-hit"/></g>' +
  '<g class="selected"/><g class="wk-current djs-hover djs-element"/><g class="djs-dragging"/></svg>';

describe('cleanDiagramSvg', () => {
  it('drops the canvas state classes and keeps the others', () => {
    const out = cleanDiagramSvg(SVG);
    for (const token of ['ai-changed', 'selected', 'wk-current', 'djs-hover', 'djs-dragging'])
      expect(out).not.toContain(token);
    expect(out).toContain('class="djs-element djs-shape" data-element-id="a"');
    expect(out).toContain('class="djs-hit"');
    expect(out).toContain('class="djs-element"');
  });

  it('removes a class attribute that ends up empty', () => {
    expect(cleanDiagramSvg('<g class="selected"/>')).toBe('<g/>');
  });

  it('leaves a label that only looks like a class attribute alone', () => {
    const label = '<text>My class="selected" step</text>';
    expect(cleanDiagramSvg(label)).toBe(label);
  });
});

describe('readDiagramSvg', () => {
  it('reads and cleans the SVG of the canvas', async () => {
    const svg = await readDiagramSvg({ saveSVG: async () => ({ svg: SVG }) });
    expect(svg).toContain('djs-shape');
    expect(svg).not.toContain('ai-changed');
  });

  it('gives null without a canvas or when drawing fails', async () => {
    expect(await readDiagramSvg(null)).toBeNull();
    expect(
      await readDiagramSvg({
        saveSVG: async () => {
          throw new Error('x');
        },
      })
    ).toBeNull();
  });
});
