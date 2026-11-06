import type { TextKey } from './text.en';

/** Document wording, Indonesian. Same keys as `text.en.ts` (the type enforces it). */
export const TEXT_ID: Record<TextKey, string> = {
  // Section headings (`section.<SectionId>`)
  'section.info': 'Informasi dokumen',
  'section.summary': 'Ringkasan',
  'section.goals': 'Masalah dan tujuan',
  'section.users': 'Pengguna dan peran',
  'section.scope': 'Ruang lingkup',
  'section.stories': 'User story',
  'section.flow': 'Alur proses',
  'section.rules': 'Aturan bisnis',
  'section.integrations': 'Notifikasi dan integrasi',
  'section.acceptance': 'Kriteria penerimaan',
  'section.metrics': 'Metrik keberhasilan',
  'section.questions': 'Pertanyaan terbuka',
  'section.assumptions': 'Asumsi',
  'section.introduction': 'Pendahuluan',
  'section.overall': 'Deskripsi umum',
  'section.interfaces': 'Antarmuka eksternal',
  'section.functional': 'Kebutuhan fungsional',
  'section.journey': 'Alur proses langkah demi langkah',
  'section.data': 'Kebutuhan data',
  'section.events': 'Kejadian, waktu, dan pengecualian',
  'section.nfr': 'Kebutuhan non-fungsional',
  'section.traceability': 'Matriks keterlacakan',
  'section.engine': 'Catatan engine',
  'section.diagram': 'Diagram',

  // Document titles
  'doc.title.prd': '{name}: kebutuhan produk',
  'doc.title.srs': '{name}: spesifikasi kebutuhan perangkat lunak',

  // Document information labels
  'meta.title': 'Judul',
  'meta.version': 'Versi',
  'meta.date': 'Tanggal',
  'meta.author': 'Penulis',
  'meta.client': 'Klien',
  'meta.status': 'Status',
  'meta.statusDraft': 'Draf',
  'meta.approvals': 'Persetujuan',
  'meta.approvalName': 'Nama',
  'meta.approvalRole': 'Peran',
  'meta.approvalDate': 'Tanggal',
  'meta.approvalSignature': 'Tanda tangan',
  'meta.generatedFrom': 'Dibuat dari diagram yang disimpan pada {date}.',

  // Item status
  'status.confirm': 'perlu dikonfirmasi',
  'status.notSet': 'belum diatur',
  'status.none': 'tidak ada',

  // Requirement id kinds
  'kind.US': 'User story',
  'kind.FR': 'Kebutuhan fungsional',
  'kind.BR': 'Aturan bisnis',
  'kind.DATA': 'Data',
  'kind.UI': 'Layar',
  'kind.INT': 'Antarmuka',
  'kind.EVT': 'Kejadian atau waktu',
  'kind.EXC': 'Pengecualian',
  'kind.AC': 'Kriteria penerimaan',
  'kind.NFR': 'Kebutuhan non-fungsional',
  'kind.Q': 'Pertanyaan terbuka',

  // Phrase patterns
  'phrase.story': 'Sebagai {lane}, saya dapat {task}.',
  'phrase.fr.user': 'Sistem harus memungkinkan {lane} {task}.',
  'phrase.fr.auto': 'Sistem harus secara otomatis {task}.',
  'phrase.fr.route': 'Sistem harus mengarahkan permintaan berdasarkan "{gateway}".',
  'phrase.ac.given': 'Diketahui {text}',
  'phrase.ac.when': 'Ketika {text}',
  'phrase.ac.then': 'Maka {text}',
  'phrase.more': '+{count} lagi',
  'phrase.confirmValue': '{what}: perlu dikonfirmasi',

  // Journey cards
  'step.type': 'Jenis',
  'step.lane': 'Lane',
  'step.from': 'Dicapai lewat',
  'step.requirements': 'Kebutuhan',
  'step.scenarios': 'Kriteria penerimaan',
  'step.questions': 'Pertanyaan terbuka',

  // Traceability matrix columns
  'trace.reqId': 'Kebutuhan',
  'trace.element': 'Elemen',
  'trace.type': 'Tipe',
  'trace.lane': 'Lane',
  'trace.elementId': 'ID elemen',
};
