# Onboarding karyawan baru: spesifikasi kebutuhan perangkat lunak

## 1. Informasi dokumen

- **Judul:** Onboarding karyawan baru: spesifikasi kebutuhan perangkat lunak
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

## 2. Pendahuluan

- Dokumen ini menjelaskan kebutuhan proses "Onboarding karyawan baru".
- Setelah tawaran kerja diterima, HR menyiapkan kontrak. HR, IT, dan atasan lalu bekerja bersamaan untuk meja, laptop, dan rencana kerja. Setelah orientasi hari pertama, atasan mengevaluasi setelah 30 hari.
- [?] Definisi, singkatan, dan rujukan perlu dikonfirmasi.

## 3. Deskripsi umum

- [?] Perspektif produk: posisi proses ini dalam lanskap sistem yang lebih luas perlu dikonfirmasi.
- Kelas pengguna: HR
- Kelas pengguna: IT
- Kelas pengguna: Atasan
- [?] Lingkungan operasi (hosting, browser, perangkat) perlu dikonfirmasi.
- [?] Batasan (kebijakan, regulasi, tenggat) perlu dikonfirmasi.
- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

## 4. Antarmuka eksternal

- Belum ada yang dimodelkan untuk bagian ini.

## 5. Kebutuhan fungsional

- **FR-01** Sistem harus memungkinkan HR siapkan kontrak dan berkas karyawan.
- **FR-02** Sistem harus memungkinkan HR siapkan meja dan kartu akses.
- **FR-03** Sistem harus memungkinkan IT siapkan laptop dan akun.
- **FR-04** Sistem harus memungkinkan Atasan siapkan rencana kerja 30 hari.
- **FR-05** Sistem harus memungkinkan HR adakan orientasi hari pertama.
- **FR-06** Sistem harus memungkinkan Atasan evaluasi setelah 30 hari.
- **FR-07** Sistem harus mengarahkan permintaan berdasarkan "Sudah beradaptasi dengan baik?".
- **FR-08** Sistem harus memungkinkan HR sepakati pendampingan tambahan.

## 6. Aturan bisnis

- **BR-01** [?] Keputusan "Sudah beradaptasi dengan baik?": tepat satu dari jalur berikut yang diambil. Ya menuju "Onboarding selesai"; Tidak (bawaan) menuju "Sepakati pendampingan tambahan". Kondisi belum ditentukan untuk: Ya.

## 7. Kebutuhan data

- Belum ada yang dimodelkan untuk bagian ini.

## 8. Kejadian, waktu, dan pengecualian

- **EVT-01** [?] Tidak ada timer, durasi, atau tenggat yang dimodelkan: waktu respons dan tenggat (SLA) perlu dikonfirmasi.
- **EXC-01** [?] Tidak ada penanganan error yang dimodelkan: apa yang terjadi saat sebuah langkah gagal perlu dikonfirmasi.

## 9. Kebutuhan non-fungsional

- **NFR-01** [?] Kesesuaian fungsional: perlu dikonfirmasi. Kasus apa saja yang harus ditangani proses secara lengkap dan benar?
- **NFR-02** [?] Efisiensi kinerja: perlu dikonfirmasi. Seberapa cepat satu langkah harus merespons, dan berapa banyak permintaan yang diharapkan dalam satu periode?
- **NFR-03** [?] Kompatibilitas: perlu dikonfirmasi. Sistem lain apa yang harus bekerja sama dengan proses ini atau bertukar data dengannya?
- **NFR-04** [?] Kemudahan penggunaan: perlu dikonfirmasi. Siapa yang memakai layar-layarnya, di perangkat dan bahasa apa? Kebutuhan aksesibilitas apa yang berlaku?
- **NFR-05** [?] Keandalan dan ketersediaan: perlu dikonfirmasi. Kapan proses harus tersedia, dan apa yang boleh hilang bila proses berhenti?
- **NFR-06** [?] Keamanan dan akses: perlu dikonfirmasi. Siapa boleh mengerjakan langkah apa, dan data apa yang harus dilindungi atau dicatat dalam jejak audit?
- **NFR-07** [?] Kemudahan pemeliharaan: perlu dikonfirmasi. Siapa yang mengubah proses nanti, dan seberapa sering aturannya berubah?
- **NFR-08** [?] Fleksibilitas dan portabilitas: perlu dikonfirmasi. Di lingkungan apa proses harus berjalan, dan seberapa mudah proses harus beradaptasi?
- **NFR-09** [?] Keselamatan: perlu dikonfirmasi. Dapatkah hasil yang salah atau terlambat membahayakan orang atau harta benda? Batasan apa yang berlaku?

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

## 11. Matriks keterlacakan

- **FR-01** Siapkan kontrak dan berkas karyawan (Tipe: tugas pengguna; Lane: HR; ID elemen: t\_contract)
- **FR-02** Siapkan meja dan kartu akses (Tipe: tugas pengguna; Lane: HR; ID elemen: t\_desk)
- **FR-03** Siapkan laptop dan akun (Tipe: tugas pengguna; Lane: IT; ID elemen: t\_it)
- **FR-04** Siapkan rencana kerja 30 hari (Tipe: tugas pengguna; Lane: Atasan; ID elemen: t\_plan)
- **FR-05** Adakan orientasi hari pertama (Tipe: tugas pengguna; Lane: HR; ID elemen: t\_orient)
- **FR-06** Evaluasi setelah 30 hari (Tipe: tugas pengguna; Lane: Atasan; ID elemen: t\_checkin)
- **FR-07** Sudah beradaptasi dengan baik? (Tipe: gateway eksklusif; Lane: Atasan; ID elemen: g\_ok)
- **FR-08** Sepakati pendampingan tambahan (Tipe: tugas pengguna; Lane: HR; ID elemen: t\_support)
- **BR-01** Sudah beradaptasi dengan baik? (Tipe: gateway eksklusif; Lane: Atasan; ID elemen: g\_ok)

## 12. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 13. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Siapkan kontrak dan berkas karyawan", "Siapkan meja dan kartu akses", "Siapkan laptop dan akun", "Siapkan rencana kerja 30 hari", "Adakan orientasi hari pertama", +2 lagi. Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 14. Diagram

- Diagram "Onboarding karyawan baru" disertakan sebagai gambar pada ekspor Word dan PDF.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
