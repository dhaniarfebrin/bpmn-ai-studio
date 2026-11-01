import { is } from '../di/DiUtil.js';

// Which branch of a split is the main (happy) one. Read from the flow text (name, then condition)
// and from the end events a branch can reach, in English and Indonesian. The layout draws the main
// branch straight and every other branch below it; without any signal nothing is decided and the
// caller keeps its own rule (the default flow, then document order).

const POSITIVE_WORDS = new Set([
  'yes', 'ya', 'ok', 'okay', 'true', 'approved', 'approve', 'accepted', 'accept', 'valid', 'available', 'success',
  'successful', 'successfully', 'completed', 'complete', 'passed', 'pass', 'confirmed', 'confirm', 'paid', 'found',
  'sufficient', 'ready', 'verified', 'granted', 'disetujui', 'setuju', 'diterima', 'terima', 'tersedia', 'berhasil',
  'selesai', 'lulus', 'dikonfirmasi', 'lunas', 'ditemukan', 'cukup', 'siap', 'sah', 'lengkap', 'sesuai', 'delivered',
  'terkirim', 'shipped', 'dikirim', 'resolved', 'terselesaikan', 'fulfilled'
]);

const NEGATIVE_WORDS = new Set([
  'rejected', 'reject', 'ditolak', 'tolak', 'cancel', 'cancelled', 'canceled', 'cancellation',
  'batal', 'dibatalkan', 'pembatalan', 'fail', 'failed', 'failure', 'gagal', 'invalid', 'expired', 'kedaluwarsa',
  'kadaluarsa', 'timeout', 'denied', 'deny', 'declined', 'decline', 'error', 'escalated', 'escalate', 'eskalasi',
  'insufficient', 'kurang', 'unavailable', 'missing', 'incomplete', 'overdue', 'terlambat', 'habis', 'returned',
  'return', 'dikembalikan', 'kembalikan', 'revise', 'revision', 'revisi', 'refused', 'terminated', 'aborted',
  'abandoned', 'blocked', 'diblokir', 'rework', 'exceeded', 'melebihi', 'unpaid', 'lost', 'hilang', 'dispute',
  'disputed', 'sengketa'
]);

const NEGATORS = new Set([ 'no', 'not', 'non', 'never', 'false', 'tidak', 'bukan', 'belum', 'tanpa' ]);

const POSITIVE_PHRASES = [ 'in stock', 'ada stok', 'stok tersedia', 'in budget', 'within budget', 'within limit', 'on time', 'tepat waktu' ];

const NEGATIVE_PHRASES = [
  'out of stock', 'not in stock', 'stok habis', 'tidak ada stok', 'no stock', 'over budget', 'over limit',
  'time out', 'timed out', 'di atas', 'above limit', 'not found', 'tidak ditemukan', 'late', 'no response',
  'tidak ada respons', 'tidak ada respon'
];

// camelCase and punctuation to words; "!x" reads as a negation.
function words(text) {
  return String(text ?? '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/!(?!=)/g, ' not ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .toLowerCase()
    .trim();
}

// +1 positive, -1 negative, 0 no signal.
export function polarityOfText(text) {
  const normalized = words(text);

  if (!normalized) {
    return 0;
  }

  const padded = ` ${normalized} `;
  const tokens = normalized.split(' ');

  if (NEGATIVE_PHRASES.some(phrase => padded.includes(` ${phrase} `))) {
    return -1;
  }

  const positive = POSITIVE_PHRASES.some(phrase => padded.includes(` ${phrase} `)) ||
    tokens.some(token => POSITIVE_WORDS.has(token));
  const negative = tokens.some(token => NEGATIVE_WORDS.has(token));
  const negated = tokens.some(token => NEGATORS.has(token));

  if (positive && !negative) {
    return negated ? -1 : 1;
  }

  return negative || negated ? (positive ? 0 : -1) : 0;
}

const NEGATIVE_END_DEFINITIONS = [
  'bpmn:ErrorEventDefinition',
  'bpmn:EscalationEventDefinition',
  'bpmn:CancelEventDefinition',
  'bpmn:CompensateEventDefinition'
];

function endPolarity(end) {
  const negativeDefinition = (end.eventDefinitions || []).some(definition => {
    return NEGATIVE_END_DEFINITIONS.some(type => is(definition, type));
  });

  return negativeDefinition ? -1 : polarityOfText(end.name);
}

// -1: every named end this branch can reach is negative; +1: every one is positive; 0 otherwise.
function outcomeOf(edge, split, outgoingOf) {
  const seen = new Set([ split ]);
  const pending = [ edge.targetRef ];
  let positive = 0;
  let negative = 0;

  while (pending.length) {
    const node = pending.shift();

    if (seen.has(node)) {
      continue;
    }

    seen.add(node);

    if (is(node, 'bpmn:EndEvent')) {
      const polarity = endPolarity(node);

      positive += polarity > 0 ? 1 : 0;
      negative += polarity < 0 ? 1 : 0;
    }

    for (const next of outgoingOf(node)) {
      pending.push(next.targetRef);
    }
  }

  if (negative && !positive) {
    return -1;
  }

  return positive && !negative ? 1 : 0;
}

export function branchScore(edge, split, outgoingOf) {
  const nameScore = polarityOfText(edge.name);

  if (nameScore) {
    return nameScore * 3;
  }

  const conditionScore = polarityOfText(edge.conditionExpression?.body);

  if (conditionScore) {
    return conditionScore * 2;
  }

  return outcomeOf(edge, split, outgoingOf);
}

// Splits that choose one way (not parallel forks).
export function isDecision(node) {
  return is(node, 'bpmn:Gateway') && !is(node, 'bpmn:ParallelGateway');
}

// `edges` in document order. Returns { classified: false } when the branches give no reason to
// prefer one; otherwise the main edge (the default flow among equals) and the others, most
// positive first.
export function classifyBranches(split, edges, outgoingOf) {
  if (!isDecision(split) || edges.length < 2) {
    return { classified: false };
  }

  const scored = edges.map(edge => ({ edge, score: branchScore(edge, split, outgoingOf) }));
  const best = Math.max(...scored.map(item => item.score));

  if (scored.every(item => item.score === best)) {
    return { classified: false };
  }

  const leaders = scored.filter(item => item.score === best);
  const main = (leaders.find(item => item.edge === split.default) || leaders[0]).edge;
  const rest = scored.filter(item => item.edge !== main)
    .sort((a, b) => b.score - a.score)
    .map(item => item.edge);

  return { classified: true, main, ordered: rest };
}
