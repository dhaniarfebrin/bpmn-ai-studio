// jsdom has no SVG layout or transform API; diagram-js reads both when a diagram is set. Enough
// of them is stubbed for a real bpmn-js Modeler to import and edit XML in a test.
export function stubSvg(): void {
  const proto = SVGElement.prototype as unknown as Record<string, unknown>;
  if (proto.getBBox) return;
  class SVGMatrixStub {
    a = 1;
    b = 0;
    c = 0;
    d = 1;
    e = 0;
    f = 0;
    translate() {
      return this;
    }
    scale() {
      return this;
    }
    multiply() {
      return this;
    }
    inverse() {
      return this;
    }
  }
  const matrix = () => new SVGMatrixStub();
  (globalThis as Record<string, unknown>).SVGMatrix = SVGMatrixStub;
  proto.getBBox = () => ({ x: 0, y: 0, width: 0, height: 0 });
  Object.defineProperty(SVGElement.prototype, 'transform', {
    get: () => ({
      baseVal: {
        consolidate: () => null,
        numberOfItems: 0,
        appendItem() {},
        clear() {},
        initialize() {},
        createSVGTransformFromMatrix: () => ({ matrix: matrix() }),
      },
    }),
  });
  const svg = SVGSVGElement.prototype as unknown as Record<string, unknown>;
  svg.createSVGMatrix = matrix;
  svg.createSVGTransform = () => ({
    matrix: matrix(),
    setMatrix() {},
    setTranslate() {},
    setScale() {},
    setRotate() {},
  });
}

// diagram-js wraps label text by measuring boxes jsdom cannot give; that loop never ends, so
// labels get fixed boxes and no text node instead.
class StubTextRenderer {
  getExternalLabelBounds(bounds: { x: number; y: number; width: number; height: number }) {
    return {
      x: bounds.x + bounds.width / 2 - 45,
      y: bounds.y + bounds.height / 2 - 10,
      width: 90,
      height: 20,
    };
  }
  getTextAnnotationBounds(bounds: { x: number; y: number; width: number; height: number }) {
    return { ...bounds };
  }
  getDimensions() {
    return { width: 90, height: 20 };
  }
  createText() {
    return document.createElementNS('http://www.w3.org/2000/svg', 'text');
  }
  getDefaultStyle() {
    return {};
  }
  getExternalStyle() {
    return {};
  }
}

export const stubTextModule = { textRenderer: ['type', StubTextRenderer] };
