import type { DocTemplate } from '@/lib/reqdoc/model';

/**
 * The gate for "make a PRD": does this prompt ask for the requirements document? Pure code, English and Indonesian
 * words, no model call. It needs a request verb and a document term in one prompt, and misses when the prompt names a
 * diagram element ("add a task Write PRD" stays a diagram edit). A miss only falls back to the normal path.
 */

const VERB =
  /\b(?:make|create|write|generate|draft|prepare|produce|build|give me|buat(?:kan)?|bikin(?:kan)?|tulis(?:kan)?|susun|hasilkan|siapkan)\b/i;

const SRS_TERM = /\bsrs\b|\bsoftware requirements?\b|\bspesifikasi\b/i;
const DOC_TERM =
  /\bprd\b|\bproduct requirements?\b|\brequirements? (?:document|doc)\b|\bdokumen (?:kebutuhan|persyaratan)\b/i;

// A diagram-element noun: the prompt is about the diagram, not the document.
const ELEMENT_NOUN =
  /\b(?:tasks?|steps?|lanes?|gateways?|events?|pools?|nodes?|elements?|activity|activities|tugas|langkah|jalur|gerbang|kolam|elemen|aktivitas)\b/i;

export function reqdocRequest(prompt: string): { template: DocTemplate } | null {
  if (!VERB.test(prompt) || ELEMENT_NOUN.test(prompt)) return null;
  const srs = SRS_TERM.test(prompt);
  if (!srs && !DOC_TERM.test(prompt)) return null;
  return { template: srs ? 'srs' : 'prd' };
}
