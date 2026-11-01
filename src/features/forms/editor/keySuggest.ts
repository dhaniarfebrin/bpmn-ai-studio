import { keyFromLabel } from '@/lib/forms/formSpec';

/**
 * Keys are the variable names an engine sees, so a manual field gets an English camelCase key even when its label is
 * not English. This is a small best-effort dictionary of common Indonesian form words: it suggests a key and spots a
 * key that is Indonesian. It cannot translate arbitrary text, so a key it does not know is trusted as written.
 */
const ID_WORDS: Record<string, string> = {
  nama: 'name',
  lengkap: 'full',
  tanggal: 'date',
  mulai: 'start',
  selesai: 'end',
  akhir: 'end',
  awal: 'start',
  alamat: 'address',
  alasan: 'reason',
  jumlah: 'amount',
  nomor: 'number',
  telepon: 'phone',
  telpon: 'phone',
  catatan: 'note',
  keterangan: 'description',
  deskripsi: 'description',
  setuju: 'approve',
  disetujui: 'approved',
  persetujuan: 'approval',
  pengajuan: 'request',
  permohonan: 'request',
  jenis: 'type',
  cuti: 'leave',
  hari: 'days',
  biaya: 'cost',
  lampiran: 'attachment',
  pengaju: 'applicant',
  pemohon: 'applicant',
  tujuan: 'purpose',
  pegawai: 'employee',
  karyawan: 'employee',
  atasan: 'manager',
  kota: 'city',
  provinsi: 'province',
  kode: 'code',
  pos: 'postal',
  surat: 'letter',
  dokumen: 'document',
  tagihan: 'invoice',
  pemasok: 'supplier',
  pelanggan: 'customer',
  harga: 'price',
  judul: 'title',
  bukti: 'proof',
  foto: 'photo',
  pembayaran: 'payment',
  metode: 'method',
  rekening: 'account',
  tempat: 'place',
  lahir: 'birth',
  kelamin: 'gender',
  pekerjaan: 'occupation',
  perusahaan: 'company',
  jabatan: 'position',
  divisi: 'division',
  usia: 'age',
  umur: 'age',
  keputusan: 'decision',
  ditolak: 'rejected',
  komentar: 'comment',
  sumber: 'source',
  bulan: 'month',
  tahun: 'year',
  waktu: 'time',
  lokasi: 'location',
  produk: 'product',
  barang: 'item',
  kuantitas: 'quantity',
  satuan: 'unit',
  pajak: 'tax',
  diskon: 'discount',
  lainnya: 'other',
  pilihan: 'option',
  pengirim: 'sender',
  penerima: 'recipient',
  ya: 'yes',
  tidak: 'no',
  kantor: 'office',
  gaji: 'salary',
  pendidikan: 'education',
  kewarganegaraan: 'nationality',
  agama: 'religion',
  pasangan: 'spouse',
  anak: 'child',
  ibu: 'mother',
  ayah: 'father',
};
/** Words that carry no meaning in a key. */
const STOP_WORDS = new Set([
  'yang',
  'dan',
  'untuk',
  'dari',
  'ke',
  'di',
  'pada',
  'dengan',
  'atau',
  'apakah',
  'ini',
  'itu',
  'anda',
  'saya',
]);

const words = (text: string): string[] =>
  text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());

/** Words of a camelCase key (`startDate` -> `start`, `date`). */
const keyWords = (key: string): string[] => words(key.replace(/([a-z0-9])([A-Z])/g, '$1 $2'));

/**
 * English camelCase key for a label: `Start date` -> `startDate`, `Tanggal mulai` -> `startDate`,
 * `Nama lengkap` -> `fullName`. Indonesian puts the describing word last, so a label made only of known Indonesian
 * words is turned around.
 */
export function suggestKey(label: string, fallback = 'field'): string {
  const tokens = words(label).filter((w) => !STOP_WORDS.has(w));
  const known = tokens.filter((w) => w in ID_WORDS);
  if (known.length === 0) return keyFromLabel(label, fallback);
  const english = tokens.map((w) => ID_WORDS[w] ?? w);
  const ordered = known.length === tokens.length && tokens.length > 1 ? english.reverse() : english;
  return keyFromLabel(ordered.join(' '), fallback);
}

/** Indonesian words found in a key, to warn that a key should be English. Empty when it looks fine. */
export function nonEnglishWords(key: string): string[] {
  return keyWords(key).filter((w) => w in ID_WORDS);
}
