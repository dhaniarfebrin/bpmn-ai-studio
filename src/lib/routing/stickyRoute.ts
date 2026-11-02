/**
 * The route of the last assistant turn, kept for the next one. A short answer to a form or decisions question ("Collect
 * Documents and Extend Probation", "yes", "high") carries no form or decisions word, so the gate would stay shut and the
 * answer would be read as a diagram edit. Only the immediate next user turn is sticky, and only a short one without a
 * clear diagram edit in it.
 */

export type StickyRoute = 'form' | 'dmn';

const MAX_CHARS = 120;
const MAX_WORDS = 16;

const EDIT_VERB = /\b(add|insert|create|delete|remove|rename|connect|move|replace|tambah(?:kan)?|hapus|buat(?:kan)?|ganti|ubah|pindah(?:kan)?|sambung(?:kan)?|hubungkan)\b/i;
const DIAGRAM_NOUN =
  /\b(tasks?|gateways?|lanes?|pools?|swimlanes?|events?|sub-?process(?:es)?|flows?|connections?|steps?|diagram|tugas|gerbang|jalur|kolam|langkah|alur)\b/i;

/** A clear diagram edit: an edit verb and a diagram word in one short prompt. */
export function strongDiagramEdit(prompt: string): boolean {
  return EDIT_VERB.test(prompt) && DIAGRAM_NOUN.test(prompt);
}

/** Whether a prompt can continue the previous form or decisions turn. */
export function stickyApplies(prompt: string): boolean {
  const text = prompt.trim();
  if (!text || text.length > MAX_CHARS || text.split(/\s+/).length > MAX_WORDS) return false;
  return !strongDiagramEdit(text);
}
