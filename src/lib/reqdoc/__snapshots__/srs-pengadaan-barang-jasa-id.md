# Pengadaan barang/jasa: spesifikasi kebutuhan perangkat lunak

## 1. Informasi dokumen

- **Judul:** Pengadaan barang/jasa: spesifikasi kebutuhan perangkat lunak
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

- Dokumen ini menjelaskan kebutuhan proses "Pengadaan barang/jasa".
- Pemohon mengajukan pembelian barang atau jasa. Atasan unit memeriksa kebutuhan, Pengadaan mengumpulkan penawaran, tabel keputusan menentukan tingkat persetujuan, Keuangan menyetujui pembelian yang lebih besar, Pengadaan memesan dan memeriksa kiriman, lalu Keuangan membayar. Contoh saja, bukan persyaratan hukum.
- [?] Definisi, singkatan, dan rujukan perlu dikonfirmasi.

## 3. Deskripsi umum

- [?] Perspektif produk: posisi proses ini dalam lanskap sistem yang lebih luas perlu dikonfirmasi.
- Kelas pengguna: Pemohon
- Kelas pengguna: Atasan unit
- Kelas pengguna: Pengadaan
- Kelas pengguna: Keuangan
- [?] Lingkungan operasi (hosting, browser, perangkat) perlu dikonfirmasi.
- [?] Batasan (kebijakan, regulasi, tenggat) perlu dikonfirmasi.
- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

## 4. Alur proses langkah demi langkah

### 1. Perlu barang atau jasa

- **Jenis:** start event
- **Lane:** Pemohon

- Berikutnya: 2. Ajukan permintaan pembelian

### 2. Ajukan permintaan pembelian

- **Jenis:** tugas pengguna
- **Lane:** Pemohon
- **Kebutuhan:** FR-01

- **FR-01** Sistem harus memungkinkan Pemohon ajukan permintaan pembelian.

- Berikutnya: 3. Periksa kebutuhan

- **Pertanyaan terbuka:** Q-01

### 3. Periksa kebutuhan

- **Jenis:** tugas pengguna
- **Lane:** Atasan unit
- **Kebutuhan:** FR-02

- **FR-02** Sistem harus memungkinkan Atasan unit periksa kebutuhan.

- Berikutnya: 4. Kebutuhan disetujui?

- **Kriteria penerimaan:** AC-01, AC-02, AC-03, AC-04, AC-05, AC-06

### 4. Kebutuhan disetujui?

- **Jenis:** gateway eksklusif
- **Lane:** Atasan unit
- **Kebutuhan:** FR-03, BR-01

- **FR-03** Sistem harus mengarahkan permintaan berdasarkan "Kebutuhan disetujui?".
- **BR-01** [?] Keputusan "Kebutuhan disetujui?": tepat satu dari jalur berikut yang diambil. Ya menuju "Kumpulkan dan bandingkan penawaran"; Tidak (bawaan) menuju "Beri tahu pemohon: ditolak". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 5. Kumpulkan dan bandingkan penawaran
- Jika "Tidak": 19. Beri tahu pemohon: ditolak

### 5. Kumpulkan dan bandingkan penawaran

- **Jenis:** tugas pengguna
- **Lane:** Pengadaan
- **Dicapai lewat:** Dari 4. Kebutuhan disetujui?, jawaban "Ya"
- **Kebutuhan:** FR-04

- **FR-04** Sistem harus memungkinkan Pengadaan kumpulkan dan bandingkan penawaran.

- Berikutnya: 6. Periksa tingkat persetujuan

### 6. Periksa tingkat persetujuan

- **Jenis:** tugas aturan bisnis
- **Lane:** Pengadaan
- **Kebutuhan:** FR-06

- **FR-06** Sistem harus mengevaluasi keputusan pada langkah "Periksa tingkat persetujuan" secara otomatis.
- [?] Langkah "Periksa tingkat persetujuan" merujuk keputusan "approvalLevel", tetapi tidak ada tabel keputusan.

- Berikutnya: 7. Tingkat persetujuan?

- **Pertanyaan terbuka:** Q-07

### 7. Tingkat persetujuan?

- **Jenis:** gateway eksklusif
- **Lane:** Pengadaan
- **Kebutuhan:** FR-07, BR-02

- **FR-07** Sistem harus mengarahkan permintaan berdasarkan "Tingkat persetujuan?".
- **BR-02** [?] Keputusan "Tingkat persetujuan?": tepat satu dari jalur berikut yang diambil. Atasan unit dan Keuangan menuju "Setujui harga dan anggaran"; Atasan unit saja (bawaan) menuju "Pesan ke pemasok". Kondisi belum ditentukan untuk: Atasan unit dan Keuangan.

- Jika "Atasan unit dan Keuangan": 8. Setujui harga dan anggaran
- Jika "Atasan unit saja": 10. Pesan ke pemasok

### 8. Setujui harga dan anggaran

- **Jenis:** tugas pengguna
- **Lane:** Keuangan
- **Dicapai lewat:** Dari 7. Tingkat persetujuan?, jawaban "Atasan unit dan Keuangan"
- **Kebutuhan:** FR-08

- **FR-08** Sistem harus memungkinkan Keuangan setujui harga dan anggaran.

- Berikutnya: 9. Keuangan menyetujui?

### 9. Keuangan menyetujui?

- **Jenis:** gateway eksklusif
- **Lane:** Keuangan
- **Kebutuhan:** FR-10, BR-03

- **FR-10** Sistem harus mengarahkan permintaan berdasarkan "Keuangan menyetujui?".
- **BR-03** [?] Keputusan "Keuangan menyetujui?": tepat satu dari jalur berikut yang diambil. Ya menuju "Pesan ke pemasok"; Tidak (bawaan) menuju "Beri tahu pemohon: ditolak". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 10. Pesan ke pemasok
- Jika "Tidak": 17. Beri tahu pemohon: ditolak

### 10. Pesan ke pemasok

- **Jenis:** tugas kirim
- **Lane:** Pengadaan
- **Dicapai lewat:** Dari 9. Keuangan menyetujui?, jawaban "Ya"
- **Kebutuhan:** FR-09, INT-02

- **FR-09** Sistem harus mengirim pesan pada langkah "Pesan ke pemasok".
- **INT-02** [?] Langkah "Pesan ke pemasok" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 11. Terima dan periksa kiriman

- **Pertanyaan terbuka:** Q-04

### 11. Terima dan periksa kiriman

- **Jenis:** tugas pengguna
- **Lane:** Pengadaan
- **Kebutuhan:** FR-11

- **FR-11** Sistem harus memungkinkan Pengadaan terima dan periksa kiriman.

- Berikutnya: 12. Kiriman sesuai pesanan?

### 12. Kiriman sesuai pesanan?

- **Jenis:** gateway eksklusif
- **Lane:** Pengadaan
- **Kebutuhan:** FR-13, BR-04

- **FR-13** Sistem harus mengarahkan permintaan berdasarkan "Kiriman sesuai pesanan?".
- **BR-04** [?] Keputusan "Kiriman sesuai pesanan?": tepat satu dari jalur berikut yang diambil. Ya menuju "Bayar pemasok"; Tidak (bawaan) menuju "Minta pemasok memperbaiki". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 13. Bayar pemasok
- Jika "Tidak": 15. Minta pemasok memperbaiki

### 13. Bayar pemasok

- **Jenis:** tugas pengguna
- **Lane:** Keuangan
- **Dicapai lewat:** Dari 12. Kiriman sesuai pesanan?, jawaban "Ya"
- **Kebutuhan:** FR-14

- **FR-14** Sistem harus memungkinkan Keuangan bayar pemasok.

- Berikutnya: 14. Pembelian selesai

### 14. Pembelian selesai

- **Jenis:** end event
- **Lane:** Keuangan

### 15. Minta pemasok memperbaiki

- **Jenis:** tugas kirim
- **Lane:** Pengadaan
- **Dicapai lewat:** Dari 12. Kiriman sesuai pesanan?, jawaban "Tidak"
- **Kebutuhan:** FR-15, INT-04

- **FR-15** Sistem harus mengirim pesan pada langkah "Minta pemasok memperbaiki".
- **INT-04** [?] Langkah "Minta pemasok memperbaiki" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 16. Kiriman dikembalikan

- **Pertanyaan terbuka:** Q-05

### 16. Kiriman dikembalikan

- **Jenis:** end event
- **Lane:** Pengadaan

### 17. Beri tahu pemohon: ditolak

- **Jenis:** tugas kirim
- **Lane:** Keuangan
- **Dicapai lewat:** Dari 9. Keuangan menyetujui?, jawaban "Tidak"
- **Kebutuhan:** FR-12, INT-03

- **FR-12** Sistem harus mengirim pesan pada langkah "Beri tahu pemohon: ditolak".
- **INT-03** [?] Langkah "Beri tahu pemohon: ditolak" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 18. Permintaan ditolak

- **Pertanyaan terbuka:** Q-03

### 18. Permintaan ditolak

- **Jenis:** end event
- **Lane:** Pemohon

### 19. Beri tahu pemohon: ditolak

- **Jenis:** tugas kirim
- **Lane:** Atasan unit
- **Dicapai lewat:** Dari 4. Kebutuhan disetujui?, jawaban "Tidak"
- **Kebutuhan:** FR-05, INT-01

- **FR-05** Sistem harus mengirim pesan pada langkah "Beri tahu pemohon: ditolak".
- **INT-01** [?] Langkah "Beri tahu pemohon: ditolak" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: bergabung di 18. Permintaan ditolak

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

- **AC-01** Diketahui proses dimulai di "Perlu barang atau jasa"  
  Ketika jawaban untuk "Kebutuhan disetujui?" adalah "Ya"  
  Dan jawaban untuk "Tingkat persetujuan?" adalah "Atasan unit dan Keuangan"  
  Dan jawaban untuk "Keuangan menyetujui?" adalah "Ya"  
  Dan jawaban untuk "Kiriman sesuai pesanan?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Ajukan permintaan pembelian" → "Periksa kebutuhan" → "Kumpulkan dan bandingkan penawaran" → "Periksa tingkat persetujuan" → "Setujui harga dan anggaran" → "Pesan ke pemasok" → "Terima dan periksa kiriman" → "Bayar pemasok"  
  Dan proses berakhir di "Pembelian selesai"
- **AC-02** Diketahui proses dimulai di "Perlu barang atau jasa"  
  Ketika jawaban untuk "Kebutuhan disetujui?" adalah "Ya"  
  Dan jawaban untuk "Tingkat persetujuan?" adalah "Atasan unit dan Keuangan"  
  Dan jawaban untuk "Keuangan menyetujui?" adalah "Ya"  
  Dan jawaban untuk "Kiriman sesuai pesanan?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Ajukan permintaan pembelian" → "Periksa kebutuhan" → "Kumpulkan dan bandingkan penawaran" → "Periksa tingkat persetujuan" → "Setujui harga dan anggaran" → "Pesan ke pemasok" → "Terima dan periksa kiriman" → "Minta pemasok memperbaiki"  
  Dan proses berakhir di "Kiriman dikembalikan"
- **AC-03** Diketahui proses dimulai di "Perlu barang atau jasa"  
  Ketika jawaban untuk "Kebutuhan disetujui?" adalah "Ya"  
  Dan jawaban untuk "Tingkat persetujuan?" adalah "Atasan unit dan Keuangan"  
  Dan jawaban untuk "Keuangan menyetujui?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Ajukan permintaan pembelian" → "Periksa kebutuhan" → "Kumpulkan dan bandingkan penawaran" → "Periksa tingkat persetujuan" → "Setujui harga dan anggaran" → "Beri tahu pemohon: ditolak"  
  Dan proses berakhir di "Permintaan ditolak"
- **AC-04** Diketahui proses dimulai di "Perlu barang atau jasa"  
  Ketika jawaban untuk "Kebutuhan disetujui?" adalah "Ya"  
  Dan jawaban untuk "Tingkat persetujuan?" adalah "Atasan unit saja"  
  Dan jawaban untuk "Kiriman sesuai pesanan?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Ajukan permintaan pembelian" → "Periksa kebutuhan" → "Kumpulkan dan bandingkan penawaran" → "Periksa tingkat persetujuan" → "Pesan ke pemasok" → "Terima dan periksa kiriman" → "Bayar pemasok"  
  Dan proses berakhir di "Pembelian selesai"
- **AC-05** Diketahui proses dimulai di "Perlu barang atau jasa"  
  Ketika jawaban untuk "Kebutuhan disetujui?" adalah "Ya"  
  Dan jawaban untuk "Tingkat persetujuan?" adalah "Atasan unit saja"  
  Dan jawaban untuk "Kiriman sesuai pesanan?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Ajukan permintaan pembelian" → "Periksa kebutuhan" → "Kumpulkan dan bandingkan penawaran" → "Periksa tingkat persetujuan" → "Pesan ke pemasok" → "Terima dan periksa kiriman" → "Minta pemasok memperbaiki"  
  Dan proses berakhir di "Kiriman dikembalikan"
- **AC-06** Diketahui proses dimulai di "Perlu barang atau jasa"  
  Ketika jawaban untuk "Kebutuhan disetujui?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Ajukan permintaan pembelian" → "Periksa kebutuhan" → "Beri tahu pemohon: ditolak"  
  Dan proses berakhir di "Permintaan ditolak"

## 9. Matriks keterlacakan

| Kebutuhan | Elemen | Tipe | Lane | ID elemen |
| --- | --- | --- | --- | --- |
| FR-01 | Ajukan permintaan pembelian | tugas pengguna | Pemohon | `t_request` |
| FR-02 | Periksa kebutuhan | tugas pengguna | Atasan unit | `t_head` |
| FR-03 | Kebutuhan disetujui? | gateway eksklusif | Atasan unit | `g_need` |
| FR-04 | Kumpulkan dan bandingkan penawaran | tugas pengguna | Pengadaan | `t_quotes` |
| FR-05 | Beri tahu pemohon: ditolak | tugas kirim | Atasan unit | `t_reject1` |
| FR-06 | Periksa tingkat persetujuan | tugas aturan bisnis | Pengadaan | `t_level` |
| FR-07 | Tingkat persetujuan? | gateway eksklusif | Pengadaan | `g_level` |
| FR-08 | Setujui harga dan anggaran | tugas pengguna | Keuangan | `t_fin` |
| FR-09 | Pesan ke pemasok | tugas kirim | Pengadaan | `t_order` |
| FR-10 | Keuangan menyetujui? | gateway eksklusif | Keuangan | `g_fin` |
| FR-11 | Terima dan periksa kiriman | tugas pengguna | Pengadaan | `t_receive` |
| FR-12 | Beri tahu pemohon: ditolak | tugas kirim | Keuangan | `t_reject2` |
| FR-13 | Kiriman sesuai pesanan? | gateway eksklusif | Pengadaan | `g_ok` |
| FR-14 | Bayar pemasok | tugas pengguna | Keuangan | `t_pay` |
| FR-15 | Minta pemasok memperbaiki | tugas kirim | Pengadaan | `t_return` |
| BR-01 | Kebutuhan disetujui? | gateway eksklusif | Atasan unit | `g_need` |
| BR-02 | Tingkat persetujuan? | gateway eksklusif | Pengadaan | `g_level` |
| BR-03 | Keuangan menyetujui? | gateway eksklusif | Keuangan | `g_fin` |
| BR-04 | Kiriman sesuai pesanan? | gateway eksklusif | Pengadaan | `g_ok` |
| INT-01 | Beri tahu pemohon: ditolak | tugas kirim | Atasan unit | `t_reject1` |
| INT-02 | Pesan ke pemasok | tugas kirim | Pengadaan | `t_order` |
| INT-03 | Beri tahu pemohon: ditolak | tugas kirim | Keuangan | `t_reject2` |
| INT-04 | Minta pemasok memperbaiki | tugas kirim | Pengadaan | `t_return` |

## 10. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 11. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Ajukan permintaan pembelian", "Periksa kebutuhan", "Kumpulkan dan bandingkan penawaran", "Setujui harga dan anggaran", "Terima dan periksa kiriman", +1 lagi. Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Beri tahu pemohon: ditolak" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Lewat saluran apa "Beri tahu pemohon: ditolak" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Lewat saluran apa "Pesan ke pemasok" mengirim pesannya, dan ke siapa?
- **Q-05** [?] Lewat saluran apa "Minta pemasok memperbaiki" mengirim pesannya, dan ke siapa?
- **Q-06** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?
- **Q-07** [?] Business rule task "Periksa tingkat persetujuan" menunjuk ke keputusan "approvalLevel" yang tidak ada. Keputusan mana yang dijalankannya?

## 12. Diagram

- Diagram "Pengadaan barang/jasa" disertakan sebagai gambar pada ekspor Word dan PDF.

## 13. Matriks tanggung jawab (RACI)

| ID | Tugas | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Ajukan permintaan pembelian | Pemohon |  |  |  |
| `RACI-02` [?] | Periksa kebutuhan | Atasan unit |  |  |  |
| `RACI-03` [?] | Kumpulkan dan bandingkan penawaran | Pengadaan |  |  |  |
| `RACI-04` [?] | Beri tahu pemohon: ditolak | Atasan unit |  |  |  |
| `RACI-05` [?] | Periksa tingkat persetujuan | Pengadaan |  |  |  |
| `RACI-06` [?] | Setujui harga dan anggaran | Keuangan |  |  |  |
| `RACI-07` [?] | Pesan ke pemasok | Pengadaan |  |  |  |
| `RACI-08` [?] | Terima dan periksa kiriman | Pengadaan |  |  |  |
| `RACI-09` [?] | Beri tahu pemohon: ditolak | Keuangan |  |  |  |
| `RACI-10` [?] | Bayar pemasok | Keuangan |  |  |  |
| `RACI-11` [?] | Minta pemasok memperbaiki | Pengadaan |  |  |  |

- [?] "Ajukan permintaan pembelian" belum punya Accountable (orang atau peran).
- [?] "Periksa kebutuhan" belum punya Accountable (orang atau peran).
- [?] "Kumpulkan dan bandingkan penawaran" belum punya Accountable (orang atau peran).
- [?] "Beri tahu pemohon: ditolak" belum punya Accountable (orang atau peran).
- [?] "Periksa tingkat persetujuan" belum punya Accountable (orang atau peran).
- [?] "Setujui harga dan anggaran" belum punya Accountable (orang atau peran).
- [?] "Pesan ke pemasok" belum punya Accountable (orang atau peran).
- [?] "Terima dan periksa kiriman" belum punya Accountable (orang atau peran).
- [?] "Bayar pemasok" belum punya Accountable (orang atau peran).
- [?] "Minta pemasok memperbaiki" belum punya Accountable (orang atau peran).

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
