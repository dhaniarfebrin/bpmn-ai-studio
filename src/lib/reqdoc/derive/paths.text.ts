import type { DocLang } from '../model';
import { fill } from '../templates/text';

/**
 * Wording of the acceptance criteria derived from the paths. `{name}` marks a value filled in by
 * `fill`; the code puts the quotes around names. The `id` table has the same keys as `en` (the type
 * enforces it), so a later step can fold both into the shared template tables.
 */
const EN = {
  'line.given': 'Given {text}',
  'line.when': 'When {text}',
  'line.then': 'Then {text}',
  'line.and': 'And {text}',

  'given.start': 'the process starts at {start}',
  'given.startUnnamed': 'the process starts',

  'when.none': 'the process runs straight through, without a decision',
  'when.answer': 'the answer to {gateway} is {branch}',
  'when.branch': 'the process takes the branch {branch}',
  'when.towards': 'at {gateway} the process continues with {target}',
  'when.towardsAnon': 'the process continues with {target}',
  'when.event': 'the event {event} happens first',

  'then.steps': 'these steps are done in this order: {steps}',
  'then.parallel': 'some of these steps can run at the same time',
  'then.end': 'the process ends at {end}',
  'then.endUnnamed': 'the process ends',
  'then.endDead': 'the path stops after {last} and no end event follows',

  'step.unnamed': 'unnamed step',

  'note.none':
    'No path from a start to an end could be found. Check that the diagram has a start event and connected steps.',
  'note.more': '{count} more paths are not listed.',
  'note.moreUnknown': 'The process has more paths than the limit of {max}; the list is partial.',
  'note.tooLong': '{count} paths with more than {max} steps are not listed.',
} as const;

type PathsTextKey = keyof typeof EN;

const ID: Record<PathsTextKey, string> = {
  'line.given': 'Diketahui {text}',
  'line.when': 'Ketika {text}',
  'line.then': 'Maka {text}',
  'line.and': 'Dan {text}',

  'given.start': 'proses dimulai di {start}',
  'given.startUnnamed': 'proses dimulai',

  'when.none': 'proses berjalan lurus, tanpa keputusan',
  'when.answer': 'jawaban untuk {gateway} adalah {branch}',
  'when.branch': 'proses mengambil cabang {branch}',
  'when.towards': 'pada {gateway} proses berlanjut ke {target}',
  'when.towardsAnon': 'proses berlanjut ke {target}',
  'when.event': 'kejadian {event} terjadi lebih dulu',

  'then.steps': 'langkah berikut dikerjakan dengan urutan ini: {steps}',
  'then.parallel': 'sebagian langkah ini dapat berjalan bersamaan',
  'then.end': 'proses berakhir di {end}',
  'then.endUnnamed': 'proses berakhir',
  'then.endDead': 'jalur berhenti setelah {last} dan tidak ada event akhir sesudahnya',

  'step.unnamed': 'langkah tanpa nama',

  'note.none':
    'Tidak ditemukan jalur dari awal ke akhir. Pastikan diagram punya event awal dan langkah yang saling terhubung.',
  'note.more': '{count} jalur lain tidak ditampilkan.',
  'note.moreUnknown': 'Proses punya lebih banyak jalur dari batas {max}; daftar ini tidak lengkap.',
  'note.tooLong': '{count} jalur dengan lebih dari {max} langkah tidak ditampilkan.',
};

export const PATHS_TEXT: Record<DocLang, Record<PathsTextKey, string>> = { en: EN, id: ID };

export type { PathsTextKey };

export function pathsPhrase(
  lang: DocLang,
  key: PathsTextKey,
  vars?: Record<string, string | number>,
): string {
  return fill(PATHS_TEXT[lang][key], vars);
}
