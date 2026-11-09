// A prompt that names no business subject ("buat diagram", "make a process"). Drawing it would be a guess.
// Words that name the request itself, and filler around it. A prompt of filler alone ("a") is not a request.
const CORE = new Set([
  'make', 'create', 'draw', 'build', 'process', 'diagram', 'bpmn', 'flow', 'workflow',
  'buat', 'buatkan', 'buatin', 'bikin', 'bikinin', 'bikinkan', 'gambar', 'gambarkan', 'gambarin', 'proses', 'alur', 'bagan',
]);
const FILLER = new Set(['a', 'an', 'the', 'me', 'please', 'tolong', 'saya', 'sebuah', 'dong', 'aja', 'ya', 'deh', 'nih', 'yuk', 'sih']);
const STOP_LIKE = new Set(['new', 'baru']);
const MAX_WORDS = 7;

export function isBareRequest(prompt: string): boolean {
  if (/[0-9"'“”‘’`]/.test(prompt)) return false;
  const words = prompt
    .toLowerCase()
    .replace(/[^\p{L}\s]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/(nya|lah)$/, '')) // "prosesnya", "buatlah"
    .filter(Boolean);
  if (words.length === 0 || words.length > MAX_WORDS) return false;
  const rest = words.filter((w) => !CORE.has(w) && !FILLER.has(w));
  if (!words.some((w) => CORE.has(w))) return false;
  return rest.length === 0 || (rest.length === 1 && STOP_LIKE.has(rest[0]));
}

const MAX_SHORT_WORDS = 10;

/** A first prompt short enough that it may carry no subject, so the subject check is worth one call. Longer ones nearly always name one. */
export function isShortPrompt(prompt: string): boolean {
  if (/[0-9"'“”‘’`]/.test(prompt)) return false;
  const words = prompt.split(/\s+/).filter(Boolean);
  return words.length > 0 && words.length <= MAX_SHORT_WORDS;
}
