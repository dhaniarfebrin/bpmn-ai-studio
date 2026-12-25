# Pembelian barang (PO): spesifikasi kebutuhan perangkat lunak

## 1. Informasi dokumen

- **Judul:** Pembelian barang (PO): spesifikasi kebutuhan perangkat lunak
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

- Dokumen ini menjelaskan kebutuhan proses "Pembelian barang (PO)".
- Pemohon mengajukan pembelian. Keuangan memeriksa anggaran, Pengadaan mengirim pesanan ke pemasok dan menerima barang serta tagihan, lalu Keuangan membayar.
- [?] Definisi, singkatan, dan rujukan perlu dikonfirmasi.

## 3. Deskripsi umum

- [?] Perspektif produk: posisi proses ini dalam lanskap sistem yang lebih luas perlu dikonfirmasi.
- Kelas pengguna: Pemohon (di Perusahaan)
- Kelas pengguna: Pengadaan (di Perusahaan)
- Kelas pengguna: Keuangan (di Perusahaan)
- Kelas pengguna: Penjualan (di Pemasok)
- [?] Lingkungan operasi (hosting, browser, perangkat) perlu dikonfirmasi.
- [?] Batasan (kebijakan, regulasi, tenggat) perlu dikonfirmasi.
- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

## 4. Alur proses langkah demi langkah

### 1. Perlu beli barang

- **Jenis:** start event
- **Lane:** Pemohon

- Berikutnya: 2. Buat permintaan pembelian

### 2. Buat permintaan pembelian

- **Jenis:** tugas pengguna
- **Lane:** Pemohon
- **Kebutuhan:** FR-01

- **FR-01** Sistem harus memungkinkan Pemohon buat permintaan pembelian.

- Berikutnya: 3. Periksa permintaan dan pilih pemasok

- **Pertanyaan terbuka:** Q-01

### 3. Periksa permintaan dan pilih pemasok

- **Jenis:** tugas pengguna
- **Lane:** Pengadaan
- **Kebutuhan:** FR-03

- **FR-03** Sistem harus memungkinkan Pengadaan periksa permintaan dan pilih pemasok.

- Berikutnya: 4. Periksa anggaran

### 4. Periksa anggaran

- **Jenis:** tugas pengguna
- **Lane:** Keuangan
- **Kebutuhan:** FR-04

- **FR-04** Sistem harus memungkinkan Keuangan periksa anggaran.

- Berikutnya: 5. Anggaran tersedia?

- **Kriteria penerimaan:** AC-01, AC-02

### 5. Anggaran tersedia?

- **Jenis:** gateway eksklusif
- **Lane:** Keuangan
- **Kebutuhan:** FR-05, BR-01

- **FR-05** Sistem harus mengarahkan permintaan berdasarkan "Anggaran tersedia?".
- **BR-01** [?] Keputusan "Anggaran tersedia?": tepat satu dari jalur berikut yang diambil. Ya menuju "Kirim pesanan ke pemasok"; Tidak (bawaan) menuju "Beri tahu pemohon: ditolak". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 6. Kirim pesanan ke pemasok
- Jika "Tidak": 10. Beri tahu pemohon: ditolak

### 6. Kirim pesanan ke pemasok

- **Jenis:** tugas kirim
- **Lane:** Pengadaan
- **Dicapai lewat:** Dari 5. Anggaran tersedia?, jawaban "Ya"
- **Kebutuhan:** FR-06, INT-03, INT-06

- **FR-06** Sistem harus mengirim pesan pada langkah "Kirim pesanan ke pemasok".
- **INT-03** [?] Langkah "Kirim pesanan ke pemasok" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-06** "Kirim pesanan ke pemasok" (Perusahaan) mengirim pesan "Pesanan pembelian" ke "Pesanan diterima" (Pemasok).

- Berikutnya: 7. Terima barang dan tagihan

- **Pertanyaan terbuka:** Q-02

### 7. Terima barang dan tagihan

- **Jenis:** tugas terima
- **Lane:** Pengadaan
- **Kebutuhan:** FR-08, INT-05

- **FR-08** Sistem harus menunggu pesan pada langkah "Terima barang dan tagihan".
- **INT-05** [?] Langkah "Terima barang dan tagihan" menunggu pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 8. Bayar pemasok

### 8. Bayar pemasok

- **Jenis:** tugas pengguna
- **Lane:** Keuangan
- **Kebutuhan:** FR-09

- **FR-09** Sistem harus memungkinkan Keuangan bayar pemasok.

- Berikutnya: 9. Pembelian selesai

### 9. Pembelian selesai

- **Jenis:** end event
- **Lane:** Keuangan

### 10. Beri tahu pemohon: ditolak

- **Jenis:** tugas kirim
- **Lane:** Keuangan
- **Dicapai lewat:** Dari 5. Anggaran tersedia?, jawaban "Tidak"
- **Kebutuhan:** FR-07, INT-04

- **FR-07** Sistem harus mengirim pesan pada langkah "Beri tahu pemohon: ditolak".
- **INT-04** [?] Langkah "Beri tahu pemohon: ditolak" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 11. Permintaan ditolak

- **Pertanyaan terbuka:** Q-03

### 11. Permintaan ditolak

- **Jenis:** end event
- **Lane:** Pemohon

### 12. Pesanan diterima

- **Jenis:** start event, pesan
- **Lane:** Penjualan
- **Kebutuhan:** INT-01

- **INT-01** [?] Event pesan "Pesanan diterima" menerima pesan (namanya perlu dikonfirmasi).

- Berikutnya: 13. Kirim barang dan tagihan

- **Kriteria penerimaan:** AC-03

### 13. Kirim barang dan tagihan

- **Jenis:** tugas kirim
- **Lane:** Penjualan
- **Kebutuhan:** FR-02, INT-02, INT-07

- **FR-02** Sistem harus mengirim pesan pada langkah "Kirim barang dan tagihan".
- **INT-02** [?] Langkah "Kirim barang dan tagihan" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-07** "Kirim barang dan tagihan" (Pemasok) mengirim pesan "Barang dan tagihan" ke "Terima barang dan tagihan" (Perusahaan).

- Berikutnya: 14. Pesanan terkirim

- **Pertanyaan terbuka:** Q-04

### 14. Pesanan terkirim

- **Jenis:** end event
- **Lane:** Penjualan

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

- **AC-01** Diketahui proses dimulai di "Perlu beli barang"  
  Ketika jawaban untuk "Anggaran tersedia?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Buat permintaan pembelian" → "Periksa permintaan dan pilih pemasok" → "Periksa anggaran" → "Kirim pesanan ke pemasok" → "Terima barang dan tagihan" → "Bayar pemasok"  
  Dan proses berakhir di "Pembelian selesai"
- **AC-02** Diketahui proses dimulai di "Perlu beli barang"  
  Ketika jawaban untuk "Anggaran tersedia?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Buat permintaan pembelian" → "Periksa permintaan dan pilih pemasok" → "Periksa anggaran" → "Beri tahu pemohon: ditolak"  
  Dan proses berakhir di "Permintaan ditolak"
- **AC-03** Diketahui proses dimulai di "Pesanan diterima"  
  Ketika proses berjalan lurus, tanpa keputusan  
  Maka langkah berikut dikerjakan dengan urutan ini: "Kirim barang dan tagihan"  
  Dan proses berakhir di "Pesanan terkirim"

## 9. Matriks keterlacakan

| Kebutuhan | Elemen | Tipe | Lane | ID elemen |
| --- | --- | --- | --- | --- |
| FR-01 | Buat permintaan pembelian | tugas pengguna | Pemohon | `t_request` |
| FR-02 | Kirim barang dan tagihan | tugas kirim | Penjualan | `s_ship` |
| FR-03 | Periksa permintaan dan pilih pemasok | tugas pengguna | Pengadaan | `t_choose` |
| FR-04 | Periksa anggaran | tugas pengguna | Keuangan | `t_budget` |
| FR-05 | Anggaran tersedia? | gateway eksklusif | Keuangan | `g_budget` |
| FR-06 | Kirim pesanan ke pemasok | tugas kirim | Pengadaan | `t_po` |
| FR-07 | Beri tahu pemohon: ditolak | tugas kirim | Keuangan | `t_reject` |
| FR-08 | Terima barang dan tagihan | tugas terima | Pengadaan | `t_receive` |
| FR-09 | Bayar pemasok | tugas pengguna | Keuangan | `t_pay` |
| BR-01 | Anggaran tersedia? | gateway eksklusif | Keuangan | `g_budget` |
| INT-01 | Pesanan diterima | start event | Penjualan | `s_start` |
| INT-02 | Kirim barang dan tagihan | tugas kirim | Penjualan | `s_ship` |
| INT-03 | Kirim pesanan ke pemasok | tugas kirim | Pengadaan | `t_po` |
| INT-04 | Beri tahu pemohon: ditolak | tugas kirim | Keuangan | `t_reject` |
| INT-05 | Terima barang dan tagihan | tugas terima | Pengadaan | `t_receive` |
| INT-06 | Kirim pesanan ke pemasok | tugas kirim | Pengadaan | `t_po` |
| INT-07 | Kirim barang dan tagihan | tugas kirim | Penjualan | `s_ship` |

## 10. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 11. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Buat permintaan pembelian", "Periksa permintaan dan pilih pemasok", "Periksa anggaran", "Bayar pemasok". Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Kirim pesanan ke pemasok" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Lewat saluran apa "Beri tahu pemohon: ditolak" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Lewat saluran apa "Kirim barang dan tagihan" mengirim pesannya, dan ke siapa?
- **Q-05** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 12. Diagram

- Diagram "Pembelian barang (PO)" disertakan sebagai gambar pada ekspor Word dan PDF.

## 13. Matriks tanggung jawab (RACI)

| ID | Tugas | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Buat permintaan pembelian | Pemohon |  |  |  |
| `RACI-02` [?] | Kirim barang dan tagihan | Penjualan |  |  |  |
| `RACI-03` [?] | Periksa permintaan dan pilih pemasok | Pengadaan |  |  |  |
| `RACI-04` [?] | Periksa anggaran | Keuangan |  |  |  |
| `RACI-05` [?] | Kirim pesanan ke pemasok | Pengadaan |  |  |  |
| `RACI-06` [?] | Beri tahu pemohon: ditolak | Keuangan |  |  |  |
| `RACI-07` [?] | Terima barang dan tagihan | Pengadaan |  |  |  |
| `RACI-08` [?] | Bayar pemasok | Keuangan |  |  |  |

- [?] "Buat permintaan pembelian" belum punya Accountable (orang atau peran).
- [?] "Kirim barang dan tagihan" belum punya Accountable (orang atau peran).
- [?] "Periksa permintaan dan pilih pemasok" belum punya Accountable (orang atau peran).
- [?] "Periksa anggaran" belum punya Accountable (orang atau peran).
- [?] "Kirim pesanan ke pemasok" belum punya Accountable (orang atau peran).
- [?] "Beri tahu pemohon: ditolak" belum punya Accountable (orang atau peran).
- [?] "Terima barang dan tagihan" belum punya Accountable (orang atau peran).
- [?] "Bayar pemasok" belum punya Accountable (orang atau peran).

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
