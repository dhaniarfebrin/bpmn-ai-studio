# Insiden IT: spesifikasi kebutuhan perangkat lunak

## 1. Informasi dokumen

- **Judul:** Insiden IT: spesifikasi kebutuhan perangkat lunak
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

- Dokumen ini menjelaskan kebutuhan proses "Insiden IT".
- Pengguna melaporkan insiden IT dan helpdesk memeriksanya. Insiden mendesak langsung ke teknisi. Yang lain diselesaikan dengan langkah standar dan dieskalasi ke teknisi bila belum selesai dalam 4 jam.
- [?] Definisi, singkatan, dan rujukan perlu dikonfirmasi.

## 3. Deskripsi umum

- [?] Perspektif produk: posisi proses ini dalam lanskap sistem yang lebih luas perlu dikonfirmasi.
- Kelas pengguna: Pengguna
- Kelas pengguna: Helpdesk
- Kelas pengguna: Teknisi
- [?] Lingkungan operasi (hosting, browser, perangkat) perlu dikonfirmasi.
- [?] Batasan (kebijakan, regulasi, tenggat) perlu dikonfirmasi.
- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

## 4. Alur proses langkah demi langkah

### 1. Masalah ditemukan

- **Jenis:** start event
- **Lane:** Pengguna

- Berikutnya: 2. Laporkan masalah

### 2. Laporkan masalah

- **Jenis:** tugas pengguna
- **Lane:** Pengguna
- **Kebutuhan:** FR-01

- **FR-01** Sistem harus memungkinkan Pengguna laporkan masalah.

- Berikutnya: 3. Catat dan periksa tiket

- **Pertanyaan terbuka:** Q-01

### 3. Catat dan periksa tiket

- **Jenis:** tugas pengguna
- **Lane:** Helpdesk
- **Kebutuhan:** FR-02

- **FR-02** Sistem harus memungkinkan Helpdesk catat dan periksa tiket.

- Berikutnya: 4. Mendesak?

- **Kriteria penerimaan:** AC-01, AC-02

### 4. Mendesak?

- **Jenis:** gateway eksklusif
- **Lane:** Helpdesk
- **Kebutuhan:** FR-03, BR-01

- **FR-03** Sistem harus mengarahkan permintaan berdasarkan "Mendesak?".
- **BR-01** [?] Keputusan "Mendesak?": tepat satu dari jalur berikut yang diambil. Ya menuju "Perbaiki masalahnya"; Tidak (bawaan) menuju "Selesaikan dengan langkah standar". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 5. Perbaiki masalahnya
- Jika "Tidak": 9. Selesaikan dengan langkah standar

### 5. Perbaiki masalahnya

- **Jenis:** tugas pengguna
- **Lane:** Teknisi
- **Dicapai lewat:** Dari 4. Mendesak?, jawaban "Ya"
- **Kebutuhan:** FR-04

- **FR-04** Sistem harus memungkinkan Teknisi perbaiki masalahnya.

- Berikutnya: 6. Beri tahu pengguna: sudah teratasi

### 6. Beri tahu pengguna: sudah teratasi

- **Jenis:** tugas kirim
- **Lane:** Helpdesk
- **Kebutuhan:** FR-06, INT-01

- **FR-06** Sistem harus mengirim pesan pada langkah "Beri tahu pengguna: sudah teratasi".
- **INT-01** [?] Langkah "Beri tahu pengguna: sudah teratasi" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 7. Tutup tiket

- **Pertanyaan terbuka:** Q-02

### 7. Tutup tiket

- **Jenis:** tugas pengguna
- **Lane:** Helpdesk
- **Kebutuhan:** FR-07

- **FR-07** Sistem harus memungkinkan Helpdesk tutup tiket.

- Berikutnya: 8. Masalah teratasi

### 8. Masalah teratasi

- **Jenis:** end event
- **Lane:** Pengguna

### 9. Selesaikan dengan langkah standar

- **Jenis:** tugas pengguna
- **Lane:** Helpdesk
- **Dicapai lewat:** Dari 4. Mendesak?, jawaban "Tidak"
- **Kebutuhan:** FR-05, EXC-01

- **FR-05** Sistem harus memungkinkan Helpdesk selesaikan dengan langkah standar.
- **EXC-01** Event timer "Belum selesai dalam 4 jam" pada langkah "Selesaikan dengan langkah standar" menghentikan langkah itu. Waktu: PT4H. Langkah berikutnya: "Perbaiki masalahnya".

- Berikutnya: bergabung di 6. Beri tahu pengguna: sudah teratasi
- Pada "Belum selesai dalam 4 jam": bergabung di 5. Perbaiki masalahnya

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

- **AC-01** Diketahui proses dimulai di "Masalah ditemukan"  
  Ketika jawaban untuk "Mendesak?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Laporkan masalah" → "Catat dan periksa tiket" → "Perbaiki masalahnya" → "Beri tahu pengguna: sudah teratasi" → "Tutup tiket"  
  Dan proses berakhir di "Masalah teratasi"
- **AC-02** Diketahui proses dimulai di "Masalah ditemukan"  
  Ketika jawaban untuk "Mendesak?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Laporkan masalah" → "Catat dan periksa tiket" → "Selesaikan dengan langkah standar" → "Beri tahu pengguna: sudah teratasi" → "Tutup tiket"  
  Dan proses berakhir di "Masalah teratasi"

## 9. Matriks keterlacakan

| Kebutuhan | Elemen | Tipe | Lane | ID elemen |
| --- | --- | --- | --- | --- |
| FR-01 | Laporkan masalah | tugas pengguna | Pengguna | `t_report` |
| FR-02 | Catat dan periksa tiket | tugas pengguna | Helpdesk | `t_triage` |
| FR-03 | Mendesak? | gateway eksklusif | Helpdesk | `g_urgent` |
| FR-04 | Perbaiki masalahnya | tugas pengguna | Teknisi | `t_fix` |
| FR-05 | Selesaikan dengan langkah standar | tugas pengguna | Helpdesk | `t_solve` |
| FR-06 | Beri tahu pengguna: sudah teratasi | tugas kirim | Helpdesk | `t_notify` |
| FR-07 | Tutup tiket | tugas pengguna | Helpdesk | `t_close` |
| BR-01 | Mendesak? | gateway eksklusif | Helpdesk | `g_urgent` |
| INT-01 | Beri tahu pengguna: sudah teratasi | tugas kirim | Helpdesk | `t_notify` |
| EXC-01 | Belum selesai dalam 4 jam | boundary event | Helpdesk | `b_timer` |

## 10. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 11. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Laporkan masalah", "Catat dan periksa tiket", "Selesaikan dengan langkah standar", "Perbaiki masalahnya", "Tutup tiket". Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Beri tahu pengguna: sudah teratasi" mengirim pesannya, dan ke siapa?

## 12. Diagram

- Diagram "Insiden IT" disertakan sebagai gambar pada ekspor Word dan PDF.

## 13. Matriks tanggung jawab (RACI)

| ID | Tugas | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Laporkan masalah | Pengguna |  |  |  |
| `RACI-02` [?] | Catat dan periksa tiket | Helpdesk |  |  |  |
| `RACI-03` [?] | Perbaiki masalahnya | Teknisi |  |  |  |
| `RACI-04` [?] | Selesaikan dengan langkah standar | Helpdesk |  |  |  |
| `RACI-05` [?] | Beri tahu pengguna: sudah teratasi | Helpdesk |  |  |  |
| `RACI-06` [?] | Tutup tiket | Helpdesk |  |  |  |

- [?] "Laporkan masalah" belum punya Accountable (orang atau peran).
- [?] "Catat dan periksa tiket" belum punya Accountable (orang atau peran).
- [?] "Perbaiki masalahnya" belum punya Accountable (orang atau peran).
- [?] "Selesaikan dengan langkah standar" belum punya Accountable (orang atau peran).
- [?] "Beri tahu pengguna: sudah teratasi" belum punya Accountable (orang atau peran).
- [?] "Tutup tiket" belum punya Accountable (orang atau peran).

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
