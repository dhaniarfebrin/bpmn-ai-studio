/**
 * Wording the assembler adds around the derived items: placeholders for what only a person (or the
 * optional model call) can write, short notes and the Markdown legend. Same keys in both languages;
 * the Indonesian table is typed from the English one. Headings, phrases and labels shared with the
 * renderers live in `templates/text.*.ts`; wording of one deriver lives next to that deriver.
 */
export const BUILD_EN = {
  'doc.untitled': 'Untitled process',
  'legend.confirm': '[?] marks an item that is to confirm: nobody has decided it yet.',
  'summary.empty': 'The diagram has no description: the summary is to confirm.',
  'summary.goal': 'Goal: {goal}',
  'goals.empty': 'The problem this process solves and its goals are to confirm.',
  'metrics.empty': 'Success metrics and their targets are to confirm.',
  'assumptions.empty': 'Assumptions and dependencies are to confirm.',
  'scope.in': 'In scope: the {count} steps listed in Process flow.',
  'scope.out': 'Out of scope: what this process does not cover is to confirm.',
  'intro.purpose': 'This document describes the requirements of the process "{name}".',
  'intro.definitions': 'Definitions, acronyms and references are to confirm.',
  'overall.perspective':
    'Product perspective: how this process fits the wider system landscape is to confirm.',
  'overall.userClass': 'User class: {user}',
  'overall.environment': 'Operating environment (hosting, browsers, devices) is to confirm.',
  'overall.constraints': 'Constraints (policy, regulation, deadlines) are to confirm.',
  'overall.assumptions': 'Assumptions and dependencies are to confirm.',
  'diagram.note': 'The diagram of "{name}" is included as a picture in the Word and PDF export.',
  'empty.section': 'Nothing is modelled for this section yet.',
  'rules.inJourney': 'The business rules of each step are in its card in the process journey.',
  'table.field': 'Field',
  'table.type': 'Type',
  'table.required': 'Required',
  'table.validation': 'Validation',
  'table.showWhen': 'Shown when',
  'table.notes': 'Notes',
  'table.rule': 'Rule',
  'table.note': 'Note',
} as const;

export type BuildTextKey = keyof typeof BUILD_EN;

export const BUILD_ID: Record<BuildTextKey, string> = {
  'doc.untitled': 'Proses tanpa nama',
  'legend.confirm': '[?] menandai butir yang perlu dikonfirmasi: belum ada yang memutuskannya.',
  'summary.empty': 'Diagram belum punya deskripsi: ringkasan perlu dikonfirmasi.',
  'summary.goal': 'Tujuan: {goal}',
  'goals.empty': 'Masalah yang diselesaikan proses ini dan tujuannya perlu dikonfirmasi.',
  'metrics.empty': 'Metrik keberhasilan dan targetnya perlu dikonfirmasi.',
  'assumptions.empty': 'Asumsi dan ketergantungan perlu dikonfirmasi.',
  'scope.in': 'Dalam ruang lingkup: {count} langkah yang tercantum di Alur proses.',
  'scope.out': 'Di luar ruang lingkup: hal yang tidak dicakup proses ini perlu dikonfirmasi.',
  'intro.purpose': 'Dokumen ini menjelaskan kebutuhan proses "{name}".',
  'intro.definitions': 'Definisi, singkatan, dan rujukan perlu dikonfirmasi.',
  'overall.perspective':
    'Perspektif produk: posisi proses ini dalam lanskap sistem yang lebih luas perlu dikonfirmasi.',
  'overall.userClass': 'Kelas pengguna: {user}',
  'overall.environment': 'Lingkungan operasi (hosting, browser, perangkat) perlu dikonfirmasi.',
  'overall.constraints': 'Batasan (kebijakan, regulasi, tenggat) perlu dikonfirmasi.',
  'overall.assumptions': 'Asumsi dan ketergantungan perlu dikonfirmasi.',
  'diagram.note': 'Diagram "{name}" disertakan sebagai gambar pada ekspor Word dan PDF.',
  'empty.section': 'Belum ada yang dimodelkan untuk bagian ini.',
  'rules.inJourney': 'Aturan bisnis tiap langkah ada di kartunya dalam alur proses.',
  'table.field': 'Isian',
  'table.type': 'Tipe',
  'table.required': 'Wajib',
  'table.validation': 'Validasi',
  'table.showWhen': 'Ditampilkan jika',
  'table.notes': 'Catatan',
  'table.rule': 'Aturan',
  'table.note': 'Catatan',
};
