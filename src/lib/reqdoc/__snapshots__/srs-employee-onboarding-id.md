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

## 4. Alur proses langkah demi langkah

### 1. Tawaran kerja diterima

- **Jenis:** start event
- **Lane:** HR

- Berikutnya: 2. Siapkan kontrak dan berkas karyawan

### 2. Siapkan kontrak dan berkas karyawan

- **Jenis:** tugas pengguna
- **Lane:** HR
- **Kebutuhan:** FR-01

- **FR-01** Sistem harus memungkinkan HR siapkan kontrak dan berkas karyawan.

- Berikutnya: 3. (tanpa nama)

- **Pertanyaan terbuka:** Q-01

### 3. (tanpa nama)

- **Jenis:** gateway paralel
- **Lane:** HR

- Bersamaan: 4. Siapkan meja dan kartu akses
- Bersamaan: 10. Siapkan laptop dan akun
- Bersamaan: 11. Siapkan rencana kerja 30 hari

### 4. Siapkan meja dan kartu akses

- **Jenis:** tugas pengguna
- **Lane:** HR
- **Dicapai lewat:** Paralel, dari 3. (tanpa nama)
- **Kebutuhan:** FR-02

- **FR-02** Sistem harus memungkinkan HR siapkan meja dan kartu akses.

- Berikutnya: 5. Adakan orientasi hari pertama

### 5. Adakan orientasi hari pertama

- **Jenis:** tugas pengguna
- **Lane:** HR
- **Kebutuhan:** FR-05

- **FR-05** Sistem harus memungkinkan HR adakan orientasi hari pertama.

- Berikutnya: 6. Evaluasi setelah 30 hari

### 6. Evaluasi setelah 30 hari

- **Jenis:** tugas pengguna
- **Lane:** Atasan
- **Kebutuhan:** FR-06

- **FR-06** Sistem harus memungkinkan Atasan evaluasi setelah 30 hari.

- Berikutnya: 7. Sudah beradaptasi dengan baik?

- **Kriteria penerimaan:** AC-01, AC-02

### 7. Sudah beradaptasi dengan baik?

- **Jenis:** gateway eksklusif
- **Lane:** Atasan
- **Kebutuhan:** FR-07, BR-01

- **FR-07** Sistem harus mengarahkan permintaan berdasarkan "Sudah beradaptasi dengan baik?".
- **BR-01** [?] Keputusan "Sudah beradaptasi dengan baik?": tepat satu dari jalur berikut yang diambil. Ya menuju "Onboarding selesai"; Tidak (bawaan) menuju "Sepakati pendampingan tambahan". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 8. Onboarding selesai
- Jika "Tidak": 9. Sepakati pendampingan tambahan

### 8. Onboarding selesai

- **Jenis:** end event
- **Lane:** Atasan
- **Dicapai lewat:** Dari 7. Sudah beradaptasi dengan baik?, jawaban "Ya"

### 9. Sepakati pendampingan tambahan

- **Jenis:** tugas pengguna
- **Lane:** HR
- **Dicapai lewat:** Dari 7. Sudah beradaptasi dengan baik?, jawaban "Tidak"
- **Kebutuhan:** FR-08

- **FR-08** Sistem harus memungkinkan HR sepakati pendampingan tambahan.

- Berikutnya: bergabung di 8. Onboarding selesai

### 10. Siapkan laptop dan akun

- **Jenis:** tugas pengguna
- **Lane:** IT
- **Dicapai lewat:** Paralel, dari 3. (tanpa nama)
- **Kebutuhan:** FR-03

- **FR-03** Sistem harus memungkinkan IT siapkan laptop dan akun.

- Berikutnya: bergabung di 5. Adakan orientasi hari pertama

### 11. Siapkan rencana kerja 30 hari

- **Jenis:** tugas pengguna
- **Lane:** Atasan
- **Dicapai lewat:** Paralel, dari 3. (tanpa nama)
- **Kebutuhan:** FR-04

- **FR-04** Sistem harus memungkinkan Atasan siapkan rencana kerja 30 hari.

- Berikutnya: bergabung di 5. Adakan orientasi hari pertama

### Kebutuhan tanpa langkah

- **Kebutuhan:** EVT-01, EXC-01

- **EVT-01** [?] Tidak ada timer, durasi, atau tenggat yang dimodelkan: waktu respons dan tenggat (SLA) perlu dikonfirmasi.
- **EXC-01** [?] Tidak ada penanganan error yang dimodelkan: apa yang terjadi saat sebuah langkah gagal perlu dikonfirmasi.

## 5. Kebutuhan data

- Belum ada yang dimodelkan untuk bagian ini.

## 6. Aturan bisnis

- Aturan bisnis tiap langkah ada di kartunya dalam alur proses.

## 7. Kebutuhan non-fungsional

- **NFR-01** [?] Kesesuaian fungsional: perlu dikonfirmasi. Kasus apa saja yang harus ditangani proses secara lengkap dan benar?
- **NFR-02** [?] Efisiensi kinerja: perlu dikonfirmasi. Seberapa cepat satu langkah harus merespons, dan berapa banyak permintaan yang diharapkan dalam satu periode?
- **NFR-03** [?] Kompatibilitas: perlu dikonfirmasi. Sistem lain apa yang harus bekerja sama dengan proses ini atau bertukar data dengannya?
- **NFR-04** [?] Kemudahan penggunaan: perlu dikonfirmasi. Siapa yang memakai layar-layarnya, di perangkat dan bahasa apa? Kebutuhan aksesibilitas apa yang berlaku?
- **NFR-05** [?] Keandalan dan ketersediaan: perlu dikonfirmasi. Kapan proses harus tersedia, dan apa yang boleh hilang bila proses berhenti?
- **NFR-06** [?] Keamanan dan akses: perlu dikonfirmasi. Siapa boleh mengerjakan langkah apa, dan data apa yang harus dilindungi atau dicatat dalam jejak audit?
- **NFR-07** [?] Kemudahan pemeliharaan: perlu dikonfirmasi. Siapa yang mengubah proses nanti, dan seberapa sering aturannya berubah?
- **NFR-08** [?] Fleksibilitas dan portabilitas: perlu dikonfirmasi. Di lingkungan apa proses harus berjalan, dan seberapa mudah proses harus beradaptasi?
- **NFR-09** [?] Keselamatan: perlu dikonfirmasi. Dapatkah hasil yang salah atau terlambat membahayakan orang atau harta benda? Batasan apa yang berlaku?

## 8. Kriteria penerimaan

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

## 9. Matriks keterlacakan

| Kebutuhan | Elemen | Tipe | Lane | ID elemen |
| --- | --- | --- | --- | --- |
| FR-01 | Siapkan kontrak dan berkas karyawan | tugas pengguna | HR | `t_contract` |
| FR-02 | Siapkan meja dan kartu akses | tugas pengguna | HR | `t_desk` |
| FR-03 | Siapkan laptop dan akun | tugas pengguna | IT | `t_it` |
| FR-04 | Siapkan rencana kerja 30 hari | tugas pengguna | Atasan | `t_plan` |
| FR-05 | Adakan orientasi hari pertama | tugas pengguna | HR | `t_orient` |
| FR-06 | Evaluasi setelah 30 hari | tugas pengguna | Atasan | `t_checkin` |
| FR-07 | Sudah beradaptasi dengan baik? | gateway eksklusif | Atasan | `g_ok` |
| FR-08 | Sepakati pendampingan tambahan | tugas pengguna | HR | `t_support` |
| BR-01 | Sudah beradaptasi dengan baik? | gateway eksklusif | Atasan | `g_ok` |

## 10. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 11. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Siapkan kontrak dan berkas karyawan", "Siapkan meja dan kartu akses", "Siapkan laptop dan akun", "Siapkan rencana kerja 30 hari", "Adakan orientasi hari pertama", +2 lagi. Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 12. Diagram

- Diagram "Onboarding karyawan baru" disertakan sebagai gambar pada ekspor Word dan PDF.

## 13. Matriks tanggung jawab (RACI)

| ID | Tugas | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Siapkan kontrak dan berkas karyawan | HR |  |  |  |
| `RACI-02` [?] | Siapkan meja dan kartu akses | HR |  |  |  |
| `RACI-03` [?] | Siapkan laptop dan akun | IT |  |  |  |
| `RACI-04` [?] | Siapkan rencana kerja 30 hari | Atasan |  |  |  |
| `RACI-05` [?] | Adakan orientasi hari pertama | HR |  |  |  |
| `RACI-06` [?] | Evaluasi setelah 30 hari | Atasan |  |  |  |
| `RACI-07` [?] | Sepakati pendampingan tambahan | HR |  |  |  |

- [?] "Siapkan kontrak dan berkas karyawan" belum punya Accountable (orang atau peran).
- [?] "Siapkan meja dan kartu akses" belum punya Accountable (orang atau peran).
- [?] "Siapkan laptop dan akun" belum punya Accountable (orang atau peran).
- [?] "Siapkan rencana kerja 30 hari" belum punya Accountable (orang atau peran).
- [?] "Adakan orientasi hari pertama" belum punya Accountable (orang atau peran).
- [?] "Evaluasi setelah 30 hari" belum punya Accountable (orang atau peran).
- [?] "Sepakati pendampingan tambahan" belum punya Accountable (orang atau peran).

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
