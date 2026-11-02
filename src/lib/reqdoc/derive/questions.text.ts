/**
 * Wording of the open questions and the non-functional checklist, both languages. The keys of
 * both tables must match (the type of `id` is derived from `en`). `{name}` marks a value filled in
 * by `fill`. User content (names, labels) is never translated.
 */
const en = {
  'q.blackBox':
    'The steps inside the external party "{pool}" are not modelled. What does it do, and how does the process exchange information with it?',
  'q.gatewayCondition':
    'No condition is defined for these decisions: {gateways}. What rule decides each one?',
  'q.noForm':
    'No form is defined for these User Tasks: {tasks}. Which information does each one collect?',
  'q.noSystem': 'Which system does "{task}" use, and through which interface?',
  'q.noChannel': 'Through which channel does "{task}" send its message, and to whom?',
  'q.noErrorPath':
    'No error path is modelled for these automatic steps: {tasks}. What happens when one of them fails?',
  'q.noTimer': 'No deadline or timer is modelled. What happens when a step is not done in time?',
  'q.semantic': 'Diagram check: {message}',
  'q.placeholder':
    'The engine settings of "{step}" still hold a placeholder ({kinds}). What is the real value?',
  'q.link.unlinked': 'Business rule task "{task}" has no decision linked. Which decision does it run?',
  'q.link.dangling':
    'Business rule task "{task}" points to the decision "{decision}", which does not exist. Which decision does it run?',
  'q.form': 'Form of "{task}": {message}',
  'q.dmn': 'Decision table: {message}',
  'q.engine': 'Engine check on "{element}": {message}',

  // Non-functional checklist (ISO 25010 characteristics). The target of each one is always to confirm.
  'nfr.item': '{name}: to confirm. {ask}',
  'nfr.functionalSuitability.name': 'Functional suitability',
  'nfr.functionalSuitability.ask': 'Which cases must the process cover completely and correctly?',
  'nfr.performance.name': 'Performance efficiency',
  'nfr.performance.ask':
    'How fast must a step respond, and how many requests are expected in a period?',
  'nfr.compatibility.name': 'Compatibility',
  'nfr.compatibility.ask':
    'Which other systems must the process work with or exchange data with?',
  'nfr.interaction.name': 'Usability',
  'nfr.interaction.ask':
    'Who uses the screens, on which devices and in which languages? Which accessibility needs apply?',
  'nfr.reliability.name': 'Reliability and availability',
  'nfr.reliability.ask':
    'When must the process be available, and what may be lost if it stops?',
  'nfr.security.name': 'Security and access',
  'nfr.security.ask':
    'Who may do which step, and which data must be protected or recorded in an audit trail?',
  'nfr.maintainability.name': 'Maintainability',
  'nfr.maintainability.ask': 'Who changes the process later, and how often do its rules change?',
  'nfr.flexibility.name': 'Flexibility and portability',
  'nfr.flexibility.ask': 'In which environments must the process run, and how easily must it adapt?',
  'nfr.safety.name': 'Safety',
  'nfr.safety.ask': 'Can a wrong or late outcome harm people or property? Which limits apply?',
} as const;

export type QuestionTextKey = keyof typeof en;

const id: Record<QuestionTextKey, string> = {
  'q.blackBox':
    'Langkah di dalam pihak eksternal "{pool}" belum dimodelkan. Apa yang dikerjakannya, dan bagaimana proses bertukar informasi dengannya?',
  'q.gatewayCondition':
    'Belum ada kondisi untuk keputusan berikut: {gateways}. Aturan apa yang menentukan masing-masing?',
  'q.noForm':
    'Belum ada formulir untuk User Task berikut: {tasks}. Informasi apa yang dikumpulkan masing-masing?',
  'q.noSystem': 'Sistem apa yang dipakai "{task}", dan lewat antarmuka apa?',
  'q.noChannel': 'Lewat saluran apa "{task}" mengirim pesannya, dan ke siapa?',
  'q.noErrorPath':
    'Belum ada jalur galat untuk langkah otomatis berikut: {tasks}. Apa yang terjadi bila salah satunya gagal?',
  'q.noTimer':
    'Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?',
  'q.semantic': 'Pemeriksaan diagram: {message}',
  'q.placeholder':
    'Pengaturan engine pada "{step}" masih berisi placeholder ({kinds}). Apa nilai sebenarnya?',
  'q.link.unlinked':
    'Business rule task "{task}" belum terhubung ke keputusan. Keputusan mana yang dijalankannya?',
  'q.link.dangling':
    'Business rule task "{task}" menunjuk ke keputusan "{decision}" yang tidak ada. Keputusan mana yang dijalankannya?',
  'q.form': 'Formulir "{task}": {message}',
  'q.dmn': 'Tabel keputusan: {message}',
  'q.engine': 'Pemeriksaan engine pada "{element}": {message}',

  'nfr.item': '{name}: perlu dikonfirmasi. {ask}',
  'nfr.functionalSuitability.name': 'Kesesuaian fungsional',
  'nfr.functionalSuitability.ask': 'Kasus apa saja yang harus ditangani proses secara lengkap dan benar?',
  'nfr.performance.name': 'Efisiensi kinerja',
  'nfr.performance.ask':
    'Seberapa cepat satu langkah harus merespons, dan berapa banyak permintaan yang diharapkan dalam satu periode?',
  'nfr.compatibility.name': 'Kompatibilitas',
  'nfr.compatibility.ask':
    'Sistem lain apa yang harus bekerja sama dengan proses ini atau bertukar data dengannya?',
  'nfr.interaction.name': 'Kemudahan penggunaan',
  'nfr.interaction.ask':
    'Siapa yang memakai layar-layarnya, di perangkat dan bahasa apa? Kebutuhan aksesibilitas apa yang berlaku?',
  'nfr.reliability.name': 'Keandalan dan ketersediaan',
  'nfr.reliability.ask':
    'Kapan proses harus tersedia, dan apa yang boleh hilang bila proses berhenti?',
  'nfr.security.name': 'Keamanan dan akses',
  'nfr.security.ask':
    'Siapa boleh mengerjakan langkah apa, dan data apa yang harus dilindungi atau dicatat dalam jejak audit?',
  'nfr.maintainability.name': 'Kemudahan pemeliharaan',
  'nfr.maintainability.ask': 'Siapa yang mengubah proses nanti, dan seberapa sering aturannya berubah?',
  'nfr.flexibility.name': 'Fleksibilitas dan portabilitas',
  'nfr.flexibility.ask':
    'Di lingkungan apa proses harus berjalan, dan seberapa mudah proses harus beradaptasi?',
  'nfr.safety.name': 'Keselamatan',
  'nfr.safety.ask':
    'Dapatkah hasil yang salah atau terlambat membahayakan orang atau harta benda? Batasan apa yang berlaku?',
};

export const QUESTION_TEXT = { en, id } as const;

/** The ISO 25010 characteristics of the checklist, in print order. */
export const NFR_CHARACTERISTICS = [
  'functionalSuitability',
  'performance',
  'compatibility',
  'interaction',
  'reliability',
  'security',
  'maintainability',
  'flexibility',
  'safety',
] as const;
export type NfrCharacteristic = (typeof NFR_CHARACTERISTICS)[number];
