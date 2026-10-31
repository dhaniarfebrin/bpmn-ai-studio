import { afterEach, describe, expect, it } from 'vitest';
import { measureInsets } from './canvasSync';
import { CANVAS_INSETS } from '@/lib/fitViewport';

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

function place(el: HTMLElement, box: DOMRect) {
  el.getBoundingClientRect = () => box;
  document.body.appendChild(el);
  return el;
}

function chrome(side: string, box: DOMRect, style = '') {
  const el = document.createElement('div');
  el.setAttribute('data-chrome', side);
  el.setAttribute('style', style);
  return place(el, box);
}

const canvas = () => place(document.createElement('div'), rect(0, 0, 1440, 900));

afterEach(() => {
  document.body.innerHTML = '';
});

describe('measureInsets', () => {
  it('falls back to the floor without a measurable canvas', () => {
    expect(measureInsets(undefined)).toEqual(CANVAS_INSETS);
    expect(measureInsets(place(document.createElement('div'), rect(0, 0, 0, 0)))).toEqual(CANVAS_INSETS);
  });

  it('keeps the floor with no chrome showing', () => {
    expect(measureInsets(canvas())).toEqual(CANVAS_INSETS);
  });

  it('reserves each card plus a gap on its own side', () => {
    chrome('left', rect(12, 64, 360, 824)); // Assistant card, right edge 372
    chrome('right', rect(1088, 64, 340, 824)); // Properties card
    chrome('top', rect(12, 12, 400, 40));
    chrome('bottom', rect(1141, 848, 203, 40));
    const insets = measureInsets(canvas());
    expect(insets.left).toBe(372 + 16);
    expect(insets.right).toBe(1440 - 1088 + 16);
    expect(insets.top).toBe(Math.max(52 + 16, CANVAS_INSETS.top));
    expect(insets.bottom).toBe(Math.max(900 - 848 + 16, CANVAS_INSETS.bottom));
  });

  it('measures the palette beside the left card', () => {
    chrome('left', rect(12, 64, 360, 824));
    const palette = document.createElement('div');
    palette.className = 'djs-palette';
    place(palette, rect(388, 174, 48, 551));
    expect(measureInsets(canvas()).left).toBe(436 + 16);
  });

  it('ignores a card that is hidden', () => {
    chrome('right', rect(1088, 64, 340, 824), 'visibility: hidden');
    chrome('left', rect(12, 64, 360, 824), 'display: none');
    expect(measureInsets(canvas())).toEqual(CANVAS_INSETS);
  });

  it('lets a tall issues popover push the top inset down', () => {
    chrome('top', rect(461, 64, 414, 126));
    expect(measureInsets(canvas()).top).toBe(190 + 16);
  });
});
