import { STUDIO_NAMESPACE, STUDIO_PREFIX } from './decisionLink';
import { MAX_DMN_XML_CHARS, looksLikeDmnXml } from './dmnRecord';

/**
 * The decisions travel inside the .bpmn as `<studio:decisions format="dmn13">` (DMN XML in CDATA), a child of the
 * `bpmn:extensionElements` of the first process. The engines validate against the BPMN schema, which allows any
 * content there and nothing foreign directly under `definitions`. The app owns the decisions (dmnStorage); the
 * file is only the carrier, so a tool that drops the element loses nothing the app keeps.
 */

const BPMN_NS = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const FORMAT = 'dmn13';

function parse(xml: string): Document | null {
  try {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    return doc.getElementsByTagName('parsererror').length > 0 ? null : doc;
  } catch {
    return null;
  }
}

function firstProcess(doc: Document): Element | null {
  return doc.getElementsByTagNameNS(BPMN_NS, 'process')[0] ?? null;
}

function carriersIn(extensions: Element): Element[] {
  return Array.from(extensions.children).filter(
    (child) => child.namespaceURI === STUDIO_NAMESPACE && child.localName === 'decisions',
  );
}

function extensionsOf(process: Element): Element | undefined {
  return Array.from(process.children).find((c) => c.namespaceURI === BPMN_NS && c.localName === 'extensionElements');
}

/** Removes the carrier from every process (an emptied `extensionElements` goes too). True when something was removed. */
function stripCarriers(doc: Document): boolean {
  let removed = false;
  for (const process of Array.from(doc.getElementsByTagNameNS(BPMN_NS, 'process'))) {
    const extensions = extensionsOf(process);
    if (!extensions) continue;
    const found = carriersIn(extensions);
    if (found.length === 0) continue;
    found.forEach((carrier) => extensions.removeChild(carrier));
    if (extensions.children.length === 0 && !extensions.textContent?.trim()) process.removeChild(extensions);
    removed = true;
  }
  return removed;
}

function serialize(doc: Document): string {
  const out = new XMLSerializer().serializeToString(doc);
  return /^<\?xml/.test(out) ? out : `<?xml version="1.0" encoding="UTF-8"?>\n${out}`;
}

/**
 * The BPMN with `dmnXml` written into the first process, and no other copy left in any process. With `null` (the
 * diagram has no decisions) a copy the file came with is removed, so deleted decisions do not travel on. The input
 * is returned unchanged when there is nothing to do or it cannot be done (no process, unreadable, DMN too large).
 */
export function embedDecisions(bpmnXml: string, dmnXml: string | null): string {
  const doc = parse(bpmnXml);
  const process = doc && firstProcess(doc);
  if (!doc || !process) return bpmnXml;
  const stripped = stripCarriers(doc);
  if (dmnXml === null || !looksLikeDmnXml(dmnXml) || dmnXml.length > MAX_DMN_XML_CHARS) {
    return stripped ? serialize(doc) : bpmnXml;
  }
  let extensions = extensionsOf(process);
  if (!extensions) {
    extensions = doc.createElementNS(BPMN_NS, `${process.prefix ? `${process.prefix}:` : ''}extensionElements`);
    process.insertBefore(extensions, process.firstChild);
  }
  const carrier = doc.createElementNS(STUDIO_NAMESPACE, `${STUDIO_PREFIX}:decisions`);
  carrier.setAttribute('format', FORMAT);
  // "]]>" cannot sit inside one CDATA section: cut it between "]]" and ">".
  const parts = dmnXml.split(']]>');
  parts.forEach((part, i) => {
    const text = (i > 0 ? '>' : '') + part + (i < parts.length - 1 ? ']]' : '');
    carrier.appendChild(doc.createCDATASection(text));
  });
  extensions.insertBefore(carrier, extensions.firstChild);
  return serialize(doc);
}

/**
 * The BPMN without the decisions carrier, for the graph import: the app keeps the decisions in dmnStorage, so a copy
 * in the graph would only add its size to the stored graph and to every snapshot. Returned as is when it has none.
 */
export function withoutDecisions(bpmnXml: string): string {
  return bpmnXml.includes('decisions') ? embedDecisions(bpmnXml, null) : bpmnXml;
}

/** The embedded DMN XML, or null when the file has none (or it is not readable DMN). */
export function extractDecisions(bpmnXml: string): string | null {
  if (!bpmnXml.includes('decisions')) return null;
  const doc = parse(bpmnXml);
  if (!doc) return null;
  for (const process of Array.from(doc.getElementsByTagNameNS(BPMN_NS, 'process'))) {
    const extensions = extensionsOf(process);
    for (const carrier of extensions ? carriersIn(extensions) : []) {
      const text = carrier.textContent?.trim();
      if (text && looksLikeDmnXml(text)) return text;
    }
  }
  return null;
}
