# Onboarding karyawan baru: kebutuhan produk

## 1. Informasi dokumen

- **Judul:** Onboarding karyawan baru: kebutuhan produk
- **Versi:** 0.1
- **Tanggal:** 2026-11-02
- **Penulis:** belum diatur
- **Klien:** belum diatur
- **Status:** Draf

*[?] menandai butir yang perlu dikonfirmasi: belum ada yang memutuskannya.*

### Persetujuan

| Nama | Peran | Tanggal | Tanda tangan |
| --- | --- | --- | --- |
|   |   |   |   |
|   |   |   |   |
|   |   |   |   |

## 2. Ringkasan

- Setelah tawaran kerja diterima, HR menyiapkan kontrak. HR, IT, dan atasan lalu bekerja bersamaan untuk meja, laptop, dan rencana kerja. Setelah orientasi hari pertama, atasan mengevaluasi setelah 30 hari.

## 3. Masalah dan tujuan

- [?] Masalah yang diselesaikan proses ini dan tujuannya perlu dikonfirmasi.

## 4. Pengguna dan peran

- HR
- IT
- Atasan

## 5. Ruang lingkup

- Dalam ruang lingkup: 12 langkah yang tercantum di Alur proses.
- [?] Di luar ruang lingkup: hal yang tidak dicakup proses ini perlu dikonfirmasi.

## 6. User story

- **US-01** Sebagai HR, saya dapat siapkan kontrak dan berkas karyawan.
- **US-02** Sebagai HR, saya dapat siapkan meja dan kartu akses.
- **US-03** Sebagai IT, saya dapat siapkan laptop dan akun.
- **US-04** Sebagai Atasan, saya dapat siapkan rencana kerja 30 hari.
- **US-05** Sebagai HR, saya dapat adakan orientasi hari pertama.
- **US-06** Sebagai Atasan, saya dapat evaluasi setelah 30 hari.
- **US-07** Sebagai HR, saya dapat sepakati pendampingan tambahan.

## 7. Alur proses

1. HR: Tawaran kerja diterima (start event)
2. HR: Siapkan kontrak dan berkas karyawan (tugas pengguna)
3. HR: (tanpa nama) (gateway paralel)
4. HR: Siapkan meja dan kartu akses (tugas pengguna)
5. IT: Siapkan laptop dan akun (tugas pengguna)
6. Atasan: Siapkan rencana kerja 30 hari (tugas pengguna)
7. HR: Adakan orientasi hari pertama (tugas pengguna)
8. Atasan: Evaluasi setelah 30 hari (tugas pengguna)
9. Atasan: Sudah beradaptasi dengan baik? (gateway eksklusif)
10. Atasan: Onboarding selesai (end event)
11. HR: Sepakati pendampingan tambahan (tugas pengguna)

## 8. Aturan bisnis

- **BR-01** [?] Keputusan "Sudah beradaptasi dengan baik?": tepat satu dari jalur berikut yang diambil. Ya menuju "Onboarding selesai"; Tidak (bawaan) menuju "Sepakati pendampingan tambahan". Kondisi belum ditentukan untuk: Ya.

## 9. Notifikasi dan integrasi

- Belum ada yang dimodelkan untuk bagian ini.

## 10. Kriteria penerimaan

- **AC-01** Diketahui proses dimulai di "Tawaran kerja diterima"  
  Ketika jawaban untuk "Sudah beradaptasi dengan baik?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Siapkan kontrak dan berkas karyawan" → "Siapkan meja dan kartu akses" → "Siapkan laptop dan akun" → "Siapkan rencana kerja 30 hari" → "Adakan orientasi hari pertama" → "Evaluasi setelah 30 hari"  
  Dan sebagian langkah ini dapat berjalan bersamaan  
  Dan proses berakhir di "Onboarding selesai"
- **AC-02** Diketahui proses dimulai di "Tawaran kerja diterima"  
  Ketika jawaban untuk "Sudah beradaptasi dengan baik?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Siapkan kontrak dan berkas karyawan" → "Siapkan meja dan kartu akses" → "Siapkan laptop dan akun" → "Siapkan rencana kerja 30 hari" → "Adakan orientasi hari pertama" → "Evaluasi setelah 30 hari" → "Sepakati pendampingan tambahan"  
  Dan sebagian langkah ini dapat berjalan bersamaan  
  Dan proses berakhir di "Onboarding selesai"

## 11. Metrik keberhasilan

- [?] Metrik keberhasilan dan targetnya perlu dikonfirmasi.

## 12. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Siapkan kontrak dan berkas karyawan", "Siapkan meja dan kartu akses", "Siapkan laptop dan akun", "Siapkan rencana kerja 30 hari", "Adakan orientasi hari pertama", +2 lagi. Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 13. Asumsi

- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
