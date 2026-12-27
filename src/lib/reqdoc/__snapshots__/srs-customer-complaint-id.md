# Keluhan pelanggan: spesifikasi kebutuhan perangkat lunak

## 1. Informasi dokumen

- **Judul:** Keluhan pelanggan: spesifikasi kebutuhan perangkat lunak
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

- Dokumen ini menjelaskan kebutuhan proses "Keluhan pelanggan".
- Layanan pelanggan mencatat keluhan dan mencoba menyelesaikannya langsung. Jika tidak bisa, supervisor menyelidiki, Operasional memperbaiki masalah bila keluhan valid, lalu pelanggan diberi tahu hasilnya.
- [?] Definisi, singkatan, dan rujukan perlu dikonfirmasi.

## 3. Deskripsi umum

- [?] Perspektif produk: posisi proses ini dalam lanskap sistem yang lebih luas perlu dikonfirmasi.
- Kelas pengguna: Layanan pelanggan
- Kelas pengguna: Supervisor
- Kelas pengguna: Operasional
- [?] Lingkungan operasi (hosting, browser, perangkat) perlu dikonfirmasi.
- [?] Batasan (kebijakan, regulasi, tenggat) perlu dikonfirmasi.
- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

## 4. Alur proses langkah demi langkah

### 1. Keluhan masuk

- **Jenis:** start event
- **Lane:** Layanan pelanggan

- Berikutnya: 2. Catat keluhan

### 2. Catat keluhan

- **Jenis:** tugas pengguna
- **Lane:** Layanan pelanggan
- **Kebutuhan:** FR-01

- **FR-01** Sistem harus memungkinkan Layanan pelanggan catat keluhan.

- Berikutnya: 3. Bisa diselesaikan langsung?

- **Kriteria penerimaan:** AC-01, AC-02, AC-03
- **Pertanyaan terbuka:** Q-01

### 3. Bisa diselesaikan langsung?

- **Jenis:** gateway eksklusif
- **Lane:** Layanan pelanggan
- **Kebutuhan:** FR-02, BR-01

- **FR-02** Sistem harus mengarahkan permintaan berdasarkan "Bisa diselesaikan langsung?".
- **BR-01** [?] Keputusan "Bisa diselesaikan langsung?": tepat satu dari jalur berikut yang diambil. Ya menuju "Selesaikan bersama pelanggan"; Tidak (bawaan) menuju "Selidiki keluhan". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 4. Selesaikan bersama pelanggan
- Jika "Tidak": 7. Selidiki keluhan

### 4. Selesaikan bersama pelanggan

- **Jenis:** tugas pengguna
- **Lane:** Layanan pelanggan
- **Dicapai lewat:** Dari 3. Bisa diselesaikan langsung?, jawaban "Ya"
- **Kebutuhan:** FR-03

- **FR-03** Sistem harus memungkinkan Layanan pelanggan selesaikan bersama pelanggan.

- Berikutnya: 5. Tutup tiket

### 5. Tutup tiket

- **Jenis:** tugas pengguna
- **Lane:** Layanan pelanggan
- **Kebutuhan:** FR-05

- **FR-05** Sistem harus memungkinkan Layanan pelanggan tutup tiket.

- Berikutnya: 6. Keluhan selesai

### 6. Keluhan selesai

- **Jenis:** end event
- **Lane:** Layanan pelanggan

### 7. Selidiki keluhan

- **Jenis:** tugas pengguna
- **Lane:** Supervisor
- **Dicapai lewat:** Dari 3. Bisa diselesaikan langsung?, jawaban "Tidak"
- **Kebutuhan:** FR-04

- **FR-04** Sistem harus memungkinkan Supervisor selidiki keluhan.

- Berikutnya: 8. Keluhan valid?

### 8. Keluhan valid?

- **Jenis:** gateway eksklusif
- **Lane:** Supervisor
- **Kebutuhan:** FR-06, BR-02

- **FR-06** Sistem harus mengarahkan permintaan berdasarkan "Keluhan valid?".
- **BR-02** [?] Keputusan "Keluhan valid?": tepat satu dari jalur berikut yang diambil. Ya menuju "Perbaiki masalahnya"; Tidak (bawaan) menuju "Sampaikan hasil ke pelanggan". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 9. Perbaiki masalahnya
- Jika "Tidak": 10. Sampaikan hasil ke pelanggan

### 9. Perbaiki masalahnya

- **Jenis:** tugas pengguna
- **Lane:** Operasional
- **Dicapai lewat:** Dari 8. Keluhan valid?, jawaban "Ya"
- **Kebutuhan:** FR-07

- **FR-07** Sistem harus memungkinkan Operasional perbaiki masalahnya.

- Berikutnya: 10. Sampaikan hasil ke pelanggan

### 10. Sampaikan hasil ke pelanggan

- **Jenis:** tugas kirim
- **Lane:** Layanan pelanggan
- **Kebutuhan:** FR-08, INT-01

- **FR-08** Sistem harus mengirim pesan pada langkah "Sampaikan hasil ke pelanggan".
- **INT-01** [?] Langkah "Sampaikan hasil ke pelanggan" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: bergabung di 5. Tutup tiket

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

- **AC-01** Diketahui proses dimulai di "Keluhan masuk"  
  Ketika jawaban untuk "Bisa diselesaikan langsung?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Catat keluhan" → "Selesaikan bersama pelanggan" → "Tutup tiket"  
  Dan proses berakhir di "Keluhan selesai"
- **AC-02** Diketahui proses dimulai di "Keluhan masuk"  
  Ketika jawaban untuk "Bisa diselesaikan langsung?" adalah "Tidak"  
  Dan jawaban untuk "Keluhan valid?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Catat keluhan" → "Selidiki keluhan" → "Perbaiki masalahnya" → "Sampaikan hasil ke pelanggan" → "Tutup tiket"  
  Dan proses berakhir di "Keluhan selesai"
- **AC-03** Diketahui proses dimulai di "Keluhan masuk"  
  Ketika jawaban untuk "Bisa diselesaikan langsung?" adalah "Tidak"  
  Dan jawaban untuk "Keluhan valid?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Catat keluhan" → "Selidiki keluhan" → "Sampaikan hasil ke pelanggan" → "Tutup tiket"  
  Dan proses berakhir di "Keluhan selesai"

## 9. Matriks keterlacakan

| Kebutuhan | Elemen | Tipe | Lane | ID elemen |
| --- | --- | --- | --- | --- |
| FR-01 | Catat keluhan | tugas pengguna | Layanan pelanggan | `t_log` |
| FR-02 | Bisa diselesaikan langsung? | gateway eksklusif | Layanan pelanggan | `g_quick` |
| FR-03 | Selesaikan bersama pelanggan | tugas pengguna | Layanan pelanggan | `t_solve` |
| FR-04 | Selidiki keluhan | tugas pengguna | Supervisor | `t_investigate` |
| FR-05 | Tutup tiket | tugas pengguna | Layanan pelanggan | `t_close` |
| FR-06 | Keluhan valid? | gateway eksklusif | Supervisor | `g_valid` |
| FR-07 | Perbaiki masalahnya | tugas pengguna | Operasional | `t_fix` |
| FR-08 | Sampaikan hasil ke pelanggan | tugas kirim | Layanan pelanggan | `t_inform` |
| BR-01 | Bisa diselesaikan langsung? | gateway eksklusif | Layanan pelanggan | `g_quick` |
| BR-02 | Keluhan valid? | gateway eksklusif | Supervisor | `g_valid` |
| INT-01 | Sampaikan hasil ke pelanggan | tugas kirim | Layanan pelanggan | `t_inform` |

## 10. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 11. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Catat keluhan", "Selesaikan bersama pelanggan", "Selidiki keluhan", "Perbaiki masalahnya", "Tutup tiket". Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Sampaikan hasil ke pelanggan" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 12. Diagram

- Diagram "Keluhan pelanggan" disertakan sebagai gambar pada ekspor Word dan PDF.

## 13. Matriks tanggung jawab (RACI)

| ID | Tugas | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Catat keluhan | Layanan pelanggan |  |  |  |
| `RACI-02` [?] | Selesaikan bersama pelanggan | Layanan pelanggan |  |  |  |
| `RACI-03` [?] | Selidiki keluhan | Supervisor |  |  |  |
| `RACI-04` [?] | Tutup tiket | Layanan pelanggan |  |  |  |
| `RACI-05` [?] | Perbaiki masalahnya | Operasional |  |  |  |
| `RACI-06` [?] | Sampaikan hasil ke pelanggan | Layanan pelanggan |  |  |  |

- [?] "Catat keluhan" belum punya Accountable (orang atau peran).
- [?] "Selesaikan bersama pelanggan" belum punya Accountable (orang atau peran).
- [?] "Selidiki keluhan" belum punya Accountable (orang atau peran).
- [?] "Tutup tiket" belum punya Accountable (orang atau peran).
- [?] "Perbaiki masalahnya" belum punya Accountable (orang atau peran).
- [?] "Sampaikan hasil ke pelanggan" belum punya Accountable (orang atau peran).

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
