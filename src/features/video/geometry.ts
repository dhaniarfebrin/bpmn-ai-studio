export interface Pt {
  x: number;
  y: number;
}
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  type?: string;
}

/** Where everything is on the diagram, plus the diagram itself drawn once into a bitmap the frames reuse. */
export interface Geometry {
  /** Diagram bounds with padding, in diagram units. */
  vb: Box;
  bitmap: OffscreenCanvas;
  /** Bitmap pixels per diagram unit. */
  scale: number;
  boxes: Record<string, Box>;
  flows: Record<string, Pt[]>;
}

/** The slice of the bpmn-js modeler the video reads. */
export interface GeometrySource {
  saveSVG(options: { format: boolean }): Promise<{ svg?: string }>;
  get(name: 'elementRegistry'): {
    getAll(): { id: string; x: number; y: number; width?: number; height?: number; type: string; waypoints?: Pt[] }[];
  };
}

const PAD = 40;
/** The bitmap stays under 24 megapixels and 8192 px on a side, so a large diagram cannot exhaust memory. */
const MAX_PIXELS = 24e6;
const MAX_SIDE = 8192;

/** Reads boxes and waypoints from the live canvas and rasterises its SVG export once (cached by the queue between videos). */
export async function loadGeometry(modeler: GeometrySource): Promise<Geometry> {
  const { svg } = await modeler.saveSVG({ format: false });
  if (!svg) throw new Error('The diagram could not be drawn.');
  const boxes: Record<string, Box> = {};
  const flows: Record<string, Pt[]> = {};
  for (const el of modeler.get('elementRegistry').getAll()) {
    if (el.waypoints) flows[el.id] = el.waypoints.map((p) => ({ x: p.x, y: p.y }));
    else if (el.width) boxes[el.id] = { x: el.x, y: el.y, width: el.width, height: el.height ?? 0, type: el.type };
  }
  const match = /viewBox="([^"]+)"/.exec(svg);
  if (!match) throw new Error('The diagram has no size.');
  const [vx, vy, vw, vh] = match[1].split(/\s+/).map(Number);
  const vb: Box = { x: vx - PAD, y: vy - PAD, width: vw + PAD * 2, height: vh + PAD * 2 };
  const scale = Math.min(3, MAX_SIDE / Math.max(vb.width, vb.height), Math.sqrt(MAX_PIXELS / (vb.width * vb.height)));

  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('The diagram image could not be read.'));
      img.src = url;
    });
    const bitmap = new OffscreenCanvas(Math.ceil(vb.width * scale), Math.ceil(vb.height * scale));
    const ctx = bitmap.getContext('2d');
    if (!ctx) throw new Error('No canvas is available.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, bitmap.width, bitmap.height);
    ctx.drawImage(img, PAD * scale, PAD * scale, vw * scale, vh * scale);
    return { vb, bitmap, scale, boxes, flows };
  } finally {
    URL.revokeObjectURL(url);
  }
}
