# Reimburse biaya: spesifikasi kebutuhan perangkat lunak

## 1. Informasi dokumen

- **Judul:** Reimburse biaya: spesifikasi kebutuhan perangkat lunak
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

- Dokumen ini menjelaskan kebutuhan proses "Reimburse biaya".
- Karyawan mengajukan penggantian biaya kerja beserta bukti. Tabel keputusan menentukan jalur persetujuan, atasan dan Keuangan memeriksanya, lalu Keuangan membayar karyawan. Contoh saja, bukan persyaratan hukum.
- [?] Definisi, singkatan, dan rujukan perlu dikonfirmasi.

## 3. Deskripsi umum

- [?] Perspektif produk: posisi proses ini dalam lanskap sistem yang lebih luas perlu dikonfirmasi.
- Kelas pengguna: Karyawan
- Kelas pengguna: Atasan
- Kelas pengguna: Keuangan
- [?] Lingkungan operasi (hosting, browser, perangkat) perlu dikonfirmasi.
- [?] Batasan (kebijakan, regulasi, tenggat) perlu dikonfirmasi.
- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

## 4. Alur proses langkah demi langkah

### 1. Mengeluarkan biaya kerja

- **Jenis:** start event
- **Lane:** Karyawan

- Berikutnya: 2. Ajukan reimburse beserta bukti

### 2. Ajukan reimburse beserta bukti

- **Jenis:** tugas pengguna
- **Lane:** Karyawan
- **Kebutuhan:** FR-01

- **FR-01** Sistem harus memungkinkan Karyawan ajukan reimburse beserta bukti.

- Berikutnya: 3. Periksa jalur persetujuan

- **Pertanyaan terbuka:** Q-01

### 3. Periksa jalur persetujuan

- **Jenis:** tugas aturan bisnis
- **Lane:** Keuangan
- **Kebutuhan:** FR-02

- **FR-02** Sistem harus mengevaluasi keputusan pada langkah "Periksa jalur persetujuan" secara otomatis.
- [?] Langkah "Periksa jalur persetujuan" merujuk keputusan "expenseRoute", tetapi tidak ada tabel keputusan.

- Berikutnya: 4. Jalur persetujuan?

- **Kriteria penerimaan:** AC-01, AC-02, AC-03, AC-04, AC-05
- **Pertanyaan terbuka:** Q-05

### 4. Jalur persetujuan?

- **Jenis:** gateway eksklusif
- **Lane:** Keuangan
- **Kebutuhan:** FR-03, BR-01

- **FR-03** Sistem harus mengarahkan permintaan berdasarkan "Jalur persetujuan?".
- **BR-01** [?] Keputusan "Jalur persetujuan?": tepat satu dari jalur berikut yang diambil. Atasan, lalu Keuangan menuju "Periksa pengajuan reimburse"; Keuangan saja (bawaan) menuju "Periksa bukti dan setujui pembayaran". Kondisi belum ditentukan untuk: Atasan, lalu Keuangan.

- Jika "Atasan, lalu Keuangan": 5. Periksa pengajuan reimburse
- Jika "Keuangan saja": 7. Periksa bukti dan setujui pembayaran

### 5. Periksa pengajuan reimburse

- **Jenis:** tugas pengguna
- **Lane:** Atasan
- **Dicapai lewat:** Dari 4. Jalur persetujuan?, jawaban "Atasan, lalu Keuangan"
- **Kebutuhan:** FR-04

- **FR-04** Sistem harus memungkinkan Atasan periksa pengajuan reimburse.

- Berikutnya: 6. Disetujui atasan?

### 6. Disetujui atasan?

- **Jenis:** gateway eksklusif
- **Lane:** Atasan
- **Kebutuhan:** FR-06, BR-02

- **FR-06** Sistem harus mengarahkan permintaan berdasarkan "Disetujui atasan?".
- **BR-02** [?] Keputusan "Disetujui atasan?": tepat satu dari jalur berikut yang diambil. Ya menuju "Periksa bukti dan setujui pembayaran"; Tidak (bawaan) menuju "Beri tahu karyawan: ditolak". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 7. Periksa bukti dan setujui pembayaran
- Jika "Tidak": 13. Beri tahu karyawan: ditolak

### 7. Periksa bukti dan setujui pembayaran

- **Jenis:** tugas pengguna
- **Lane:** Keuangan
- **Dicapai lewat:** Dari 6. Disetujui atasan?, jawaban "Ya"
- **Kebutuhan:** FR-05

- **FR-05** Sistem harus memungkinkan Keuangan periksa bukti dan setujui pembayaran.

- Berikutnya: 8. Pembayaran disetujui?

### 8. Pembayaran disetujui?

- **Jenis:** gateway eksklusif
- **Lane:** Keuangan
- **Kebutuhan:** FR-07, BR-03

- **FR-07** Sistem harus mengarahkan permintaan berdasarkan "Pembayaran disetujui?".
- **BR-03** [?] Keputusan "Pembayaran disetujui?": tepat satu dari jalur berikut yang diambil. Ya menuju "Bayar karyawan"; Tidak (bawaan) menuju "Beri tahu karyawan: ditolak". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 9. Bayar karyawan
- Jika "Tidak": 11. Beri tahu karyawan: ditolak

### 9. Bayar karyawan

- **Jenis:** tugas pengguna
- **Lane:** Keuangan
- **Dicapai lewat:** Dari 8. Pembayaran disetujui?, jawaban "Ya"
- **Kebutuhan:** FR-09

- **FR-09** Sistem harus memungkinkan Keuangan bayar karyawan.

- Berikutnya: 10. Biaya diganti

### 10. Biaya diganti

- **Jenis:** end event
- **Lane:** Keuangan

### 11. Beri tahu karyawan: ditolak

- **Jenis:** tugas kirim
- **Lane:** Keuangan
- **Dicapai lewat:** Dari 8. Pembayaran disetujui?, jawaban "Tidak"
- **Kebutuhan:** FR-10, INT-02

- **FR-10** Sistem harus mengirim pesan pada langkah "Beri tahu karyawan: ditolak".
- **INT-02** [?] Langkah "Beri tahu karyawan: ditolak" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 12. Pengajuan ditolak

- **Pertanyaan terbuka:** Q-03

### 12. Pengajuan ditolak

- **Jenis:** end event
- **Lane:** Karyawan

### 13. Beri tahu karyawan: ditolak

- **Jenis:** tugas kirim
- **Lane:** Atasan
- **Dicapai lewat:** Dari 6. Disetujui atasan?, jawaban "Tidak"
- **Kebutuhan:** FR-08, INT-01

- **FR-08** Sistem harus mengirim pesan pada langkah "Beri tahu karyawan: ditolak".
- **INT-01** [?] Langkah "Beri tahu karyawan: ditolak" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: bergabung di 12. Pengajuan ditolak

- **Pertanyaan terbuka:** Q-02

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

- **AC-01** Diketahui proses dimulai di "Mengeluarkan biaya kerja"  
  Ketika jawaban untuk "Jalur persetujuan?" adalah "Atasan, lalu Keuangan"  
  Dan jawaban untuk "Disetujui atasan?" adalah "Ya"  
  Dan jawaban untuk "Pembayaran disetujui?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Ajukan reimburse beserta bukti" → "Periksa jalur persetujuan" → "Periksa pengajuan reimburse" → "Periksa bukti dan setujui pembayaran" → "Bayar karyawan"  
  Dan proses berakhir di "Biaya diganti"
- **AC-02** Diketahui proses dimulai di "Mengeluarkan biaya kerja"  
  Ketika jawaban untuk "Jalur persetujuan?" adalah "Atasan, lalu Keuangan"  
  Dan jawaban untuk "Disetujui atasan?" adalah "Ya"  
  Dan jawaban untuk "Pembayaran disetujui?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Ajukan reimburse beserta bukti" → "Periksa jalur persetujuan" → "Periksa pengajuan reimburse" → "Periksa bukti dan setujui pembayaran" → "Beri tahu karyawan: ditolak"  
  Dan proses berakhir di "Pengajuan ditolak"
- **AC-03** Diketahui proses dimulai di "Mengeluarkan biaya kerja"  
  Ketika jawaban untuk "Jalur persetujuan?" adalah "Atasan, lalu Keuangan"  
  Dan jawaban untuk "Disetujui atasan?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Ajukan reimburse beserta bukti" → "Periksa jalur persetujuan" → "Periksa pengajuan reimburse" → "Beri tahu karyawan: ditolak"  
  Dan proses berakhir di "Pengajuan ditolak"
- **AC-04** Diketahui proses dimulai di "Mengeluarkan biaya kerja"  
  Ketika jawaban untuk "Jalur persetujuan?" adalah "Keuangan saja"  
  Dan jawaban untuk "Pembayaran disetujui?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Ajukan reimburse beserta bukti" → "Periksa jalur persetujuan" → "Periksa bukti dan setujui pembayaran" → "Bayar karyawan"  
  Dan proses berakhir di "Biaya diganti"
- **AC-05** Diketahui proses dimulai di "Mengeluarkan biaya kerja"  
  Ketika jawaban untuk "Jalur persetujuan?" adalah "Keuangan saja"  
  Dan jawaban untuk "Pembayaran disetujui?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Ajukan reimburse beserta bukti" → "Periksa jalur persetujuan" → "Periksa bukti dan setujui pembayaran" → "Beri tahu karyawan: ditolak"  
  Dan proses berakhir di "Pengajuan ditolak"

## 9. Matriks keterlacakan

| Kebutuhan | Elemen | Tipe | Lane | ID elemen |
| --- | --- | --- | --- | --- |
| FR-01 | Ajukan reimburse beserta bukti | tugas pengguna | Karyawan | `t_claim` |
| FR-02 | Periksa jalur persetujuan | tugas aturan bisnis | Keuangan | `t_route` |
| FR-03 | Jalur persetujuan? | gateway eksklusif | Keuangan | `g_route` |
| FR-04 | Periksa pengajuan reimburse | tugas pengguna | Atasan | `t_mgr` |
| FR-05 | Periksa bukti dan setujui pembayaran | tugas pengguna | Keuangan | `t_fin` |
| FR-06 | Disetujui atasan? | gateway eksklusif | Atasan | `g_mgr` |
| FR-07 | Pembayaran disetujui? | gateway eksklusif | Keuangan | `g_fin` |
| FR-08 | Beri tahu karyawan: ditolak | tugas kirim | Atasan | `t_reject1` |
| FR-09 | Bayar karyawan | tugas pengguna | Keuangan | `t_pay` |
| FR-10 | Beri tahu karyawan: ditolak | tugas kirim | Keuangan | `t_reject2` |
| BR-01 | Jalur persetujuan? | gateway eksklusif | Keuangan | `g_route` |
| BR-02 | Disetujui atasan? | gateway eksklusif | Atasan | `g_mgr` |
| BR-03 | Pembayaran disetujui? | gateway eksklusif | Keuangan | `g_fin` |
| INT-01 | Beri tahu karyawan: ditolak | tugas kirim | Atasan | `t_reject1` |
| INT-02 | Beri tahu karyawan: ditolak | tugas kirim | Keuangan | `t_reject2` |

## 10. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 11. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Ajukan reimburse beserta bukti", "Periksa pengajuan reimburse", "Periksa bukti dan setujui pembayaran", "Bayar karyawan". Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Beri tahu karyawan: ditolak" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Lewat saluran apa "Beri tahu karyawan: ditolak" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?
- **Q-05** [?] Business rule task "Periksa jalur persetujuan" menunjuk ke keputusan "expenseRoute" yang tidak ada. Keputusan mana yang dijalankannya?

## 12. Diagram

- Diagram "Reimburse biaya" disertakan sebagai gambar pada ekspor Word dan PDF.

## 13. Matriks tanggung jawab (RACI)

| ID | Tugas | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Ajukan reimburse beserta bukti | Karyawan |  |  |  |
| `RACI-02` [?] | Periksa jalur persetujuan | Keuangan |  |  |  |
| `RACI-03` [?] | Periksa pengajuan reimburse | Atasan |  |  |  |
| `RACI-04` [?] | Periksa bukti dan setujui pembayaran | Keuangan |  |  |  |
| `RACI-05` [?] | Beri tahu karyawan: ditolak | Atasan |  |  |  |
| `RACI-06` [?] | Bayar karyawan | Keuangan |  |  |  |
| `RACI-07` [?] | Beri tahu karyawan: ditolak | Keuangan |  |  |  |

- [?] "Ajukan reimburse beserta bukti" belum punya Accountable (orang atau peran).
- [?] "Periksa jalur persetujuan" belum punya Accountable (orang atau peran).
- [?] "Periksa pengajuan reimburse" belum punya Accountable (orang atau peran).
- [?] "Periksa bukti dan setujui pembayaran" belum punya Accountable (orang atau peran).
- [?] "Beri tahu karyawan: ditolak" belum punya Accountable (orang atau peran).
- [?] "Bayar karyawan" belum punya Accountable (orang atau peran).

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
