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
  'section.raci': 'Matriks tanggung jawab (RACI)',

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
  'kind.RACI': 'Baris tanggung jawab',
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

  // Spec pack (README.md, AGENTS.snippet.md, open-questions.md, .feature files)
  'pack.readme.title': 'Paket spesifikasi: {title}',
  'pack.readme.intro':
    'Paket ini menjelaskan satu proses bisnis untuk developer atau coding agent. Isinya dibuat dari diagram proses, form, dan keputusannya. Baca langkahnya berurutan, satu berkas satu kali.',
  'pack.readme.legend':
    'Keterangan: butir bertanda `[?]` belum diputuskan. Jangan diimplementasikan dan jangan ditebak: tanyakan, atau tambahkan pertanyaannya ke `open-questions.md`.',
  'pack.readme.files': 'Berkas',
  'pack.file.steps': 'satu berkas untuk tiap langkah proses, urut dibaca',
  'pack.file.spec': 'seluruh dokumen kebutuhan sebagai data (`schemaVersion` 1)',
  'pack.file.bpmn': 'prosesnya, dengan form dan keputusan yang sudah terhubung',
  'pack.file.forms': 'form untuk user task',
  'pack.file.acceptance': 'kriteria penerimaan sebagai skenario Gherkin',
  'pack.file.questions': 'hal yang masih terbuka',
  'pack.file.agents': 'teks untuk ditempel ke AGENTS.md atau CLAUDE.md',
  'pack.readme.steps': 'Langkah menurut urutan baca',
  'pack.agents.title': 'Spesifikasi proses',
  'pack.agents.read': 'Baca `steps/` lebih dulu, satu berkas satu kali, berurutan. Berkas di `acceptance/` berisi kriteria penerimaan.',
  'pack.agents.confirm': 'Jangan implementasikan butir bertanda `[?]`: belum diputuskan. Tanyakan ke pemilik, atau tambahkan pertanyaannya ke `open-questions.md`.',
  'pack.agents.ids': 'Sebut id kebutuhan (`FR-01`, `AC-02`) di tes dan pesan commit. Setiap id di `steps/` ada di `spec.json`.',
  'pack.questions.none': 'Tidak ada pertanyaan terbuka.',
  'pack.feature.title': 'Fitur: {title}',
  'pack.feature.scenario': 'Skenario: {id}',
  'pack.feature.confirm': '[?] Jalur ini perlu dikonfirmasi: tidak punya event akhir.',
  'pack.general': 'umum',
};
