import { FORM_RE } from '@/lib/forms/formChatContext';

// Casual Indonesian suffixes ("cekin", "analisanya", "rangkumkan") the way formSignals.ts allows them.
const word = (list: string[]) => `\\b(?:${list.join('|')})(?:nya|kan|in)?\\b`;

const QUESTION_WORDS = [
  'what', 'why', 'how', 'explain', 'describe', 'who', 'when', 'where', 'which',
  'apa', 'mengapa', 'kenapa', 'bagaimana', 'jelaskan', 'siapa', 'kapan', 'di mana',
];

// Advice, review and analysis requests are not questions but must not be drawn blindly either. Shape only sends the
// prompt to the classifier, which decides: "tambahkan langkah cek dokumen" still becomes a modify there.
const ADVICE_WORDS = [
  'apakah', 'gimana', 'saran', 'sarankan', 'analisa', 'analisis', 'review', 'evaluasi', 'cek', 'periksa',
  'rangkum', 'ringkas', 'ringkasan', 'menurut', 'menurutmu', 'sebutkan', 'tunjukkan', 'kok',
  'suggest', 'recommend', 'analy[sz]e', 'assess', 'evaluate', 'check', 'summari[sz]e', 'summary', 'overview',
  'list', 'tell me', 'show me',
];

export const QUESTION_RE = new RegExp(
  `${word(QUESTION_WORDS)}|${word(ADVICE_WORDS)}|^\\s*(?:is|are|does|do|can|could|should|would)\\b`,
  'i',
);

// On an empty canvas a generic question word ("describe", "when", "apa") starts a description of a
// process to draw, so only a question mark or a question about the app itself counts. "jelaskan", "explain" and
// "describe" stay out for the same reason.
export const APP_QUESTION_RE =
  /\b(support|supports|supported|dukung|mendukung|export|ekspor|dmn|camunda|form builder|can i|can you|do you|does it|apakah|bisakah|apa itu|what is|what are|bedanya|perbedaan|difference between|artinya|meaning of)\b/i;

// A request about a form ("add a field", "buatkan form") is never a diagram edit on its own: the router decides.
export function looksLikeQuestion(prompt: string, hasDiagram: boolean): boolean {
  if (prompt.includes('?')) return true;
  return hasDiagram ? QUESTION_RE.test(prompt) || FORM_RE.test(prompt) : APP_QUESTION_RE.test(prompt);
}

// A prompt that opens with a clear edit verb ("tambahkan...", "delete...") is an instruction. On a diagram it goes straight
// to the edit call; every other prompt takes the intent check first, whatever words it uses. A miss here costs one extra
// small call, never a wrong edit, so the list can stay short. Eval: eval/intent.eval.test.ts (configuration A').
const CLEAR_EDIT_RE =
  /^\s*(?:(?:tolong|dong|pls|please)\s+)*(?:(?:tambah|hapus|ganti|ubah|pindah|buat|bikin|sambung|hubung|tukar|pisah|gabung|atur|jadikan|masukkan|tandai)\w*|(?:add|remove|delete|rename|change|move|insert|swap|create|make|set|update|replace|connect|link|split|merge|duplicate|attach|assign)\b)/i;

/**
 * Whether the classifier (`determineIntent`) judges the prompt before the edit call. On a diagram it runs unless the
 * prompt is a clear edit command with no question or advice words; on an empty canvas it runs for question-shaped prompts.
 */
export function needsIntentCheck(prompt: string, hasDiagram: boolean): boolean {
  if (!hasDiagram) return looksLikeQuestion(prompt, false);
  // A quoted element name ("Manual check", "Review application") is not an instruction: its words do not make the prompt a question.
  return !(CLEAR_EDIT_RE.test(prompt) && !looksLikeQuestion(withoutQuoted(prompt), true));
}

/** The prompt with quoted spans removed; a quote opens after a space or bracket and closes before a space or punctuation, so "don't" and "it's" stay. */
const QUOTED_RE = /(?<![\w])(?:'[^'\n]+'|"[^"\n]+"|“[^”\n]+”|‘[^’\n]+’)(?![\w])/g;
function withoutQuoted(prompt: string): string {
  return prompt.replace(QUOTED_RE, ' ');
}
