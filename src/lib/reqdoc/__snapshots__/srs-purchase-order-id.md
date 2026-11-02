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

## 4. Antarmuka eksternal

- **INT-01** [?] Event pesan "Pesanan diterima" menerima pesan (namanya perlu dikonfirmasi).
- **INT-02** [?] Langkah "Kirim barang dan tagihan" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-03** [?] Langkah "Kirim pesanan ke pemasok" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-04** [?] Langkah "Beri tahu pemohon: ditolak" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-05** [?] Langkah "Terima barang dan tagihan" menunggu pesan: salurannya perlu dikonfirmasi.
- **INT-06** "Kirim pesanan ke pemasok" (Perusahaan) mengirim pesan "Pesanan pembelian" ke "Pesanan diterima" (Pemasok).
- **INT-07** "Kirim barang dan tagihan" (Pemasok) mengirim pesan "Barang dan tagihan" ke "Terima barang dan tagihan" (Perusahaan).

## 5. Kebutuhan fungsional

- **FR-01** Sistem harus memungkinkan Pemohon buat permintaan pembelian.
- **FR-02** Sistem harus mengirim pesan pada langkah "Kirim barang dan tagihan".
- **FR-03** Sistem harus memungkinkan Pengadaan periksa permintaan dan pilih pemasok.
- **FR-04** Sistem harus memungkinkan Keuangan periksa anggaran.
- **FR-05** Sistem harus mengarahkan permintaan berdasarkan "Anggaran tersedia?".
- **FR-06** Sistem harus mengirim pesan pada langkah "Kirim pesanan ke pemasok".
- **FR-07** Sistem harus mengirim pesan pada langkah "Beri tahu pemohon: ditolak".
- **FR-08** Sistem harus menunggu pesan pada langkah "Terima barang dan tagihan".
- **FR-09** Sistem harus memungkinkan Keuangan bayar pemasok.

## 6. Aturan bisnis

- **BR-01** [?] Keputusan "Anggaran tersedia?": tepat satu dari jalur berikut yang diambil. Ya menuju "Kirim pesanan ke pemasok"; Tidak (bawaan) menuju "Beri tahu pemohon: ditolak". Kondisi belum ditentukan untuk: Ya.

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

## 11. Matriks keterlacakan

- **FR-01** Buat permintaan pembelian (Tipe: tugas pengguna; Lane: Pemohon; ID elemen: t\_request)
- **FR-02** Kirim barang dan tagihan (Tipe: tugas kirim; Lane: Penjualan; ID elemen: s\_ship)
- **FR-03** Periksa permintaan dan pilih pemasok (Tipe: tugas pengguna; Lane: Pengadaan; ID elemen: t\_choose)
- **FR-04** Periksa anggaran (Tipe: tugas pengguna; Lane: Keuangan; ID elemen: t\_budget)
- **FR-05** Anggaran tersedia? (Tipe: gateway eksklusif; Lane: Keuangan; ID elemen: g\_budget)
- **FR-06** Kirim pesanan ke pemasok (Tipe: tugas kirim; Lane: Pengadaan; ID elemen: t\_po)
- **FR-07** Beri tahu pemohon: ditolak (Tipe: tugas kirim; Lane: Keuangan; ID elemen: t\_reject)
- **FR-08** Terima barang dan tagihan (Tipe: tugas terima; Lane: Pengadaan; ID elemen: t\_receive)
- **FR-09** Bayar pemasok (Tipe: tugas pengguna; Lane: Keuangan; ID elemen: t\_pay)
- **BR-01** Anggaran tersedia? (Tipe: gateway eksklusif; Lane: Keuangan; ID elemen: g\_budget)
- **INT-01** Pesanan diterima (Tipe: start event; Lane: Penjualan; ID elemen: s\_start)
- **INT-02** Kirim barang dan tagihan (Tipe: tugas kirim; Lane: Penjualan; ID elemen: s\_ship)
- **INT-03** Kirim pesanan ke pemasok (Tipe: tugas kirim; Lane: Pengadaan; ID elemen: t\_po)
- **INT-04** Beri tahu pemohon: ditolak (Tipe: tugas kirim; Lane: Keuangan; ID elemen: t\_reject)
- **INT-05** Terima barang dan tagihan (Tipe: tugas terima; Lane: Pengadaan; ID elemen: t\_receive)
- **INT-06** Kirim pesanan ke pemasok (Tipe: tugas kirim; Lane: Pengadaan; ID elemen: t\_po)
- **INT-07** Kirim barang dan tagihan (Tipe: tugas kirim; Lane: Penjualan; ID elemen: s\_ship)

## 12. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 13. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Buat permintaan pembelian", "Periksa permintaan dan pilih pemasok", "Periksa anggaran", "Bayar pemasok". Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Kirim pesanan ke pemasok" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Lewat saluran apa "Beri tahu pemohon: ditolak" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Lewat saluran apa "Kirim barang dan tagihan" mengirim pesannya, dan ke siapa?
- **Q-05** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 14. Diagram

- Diagram "Pembelian barang (PO)" disertakan sebagai gambar pada ekspor Word dan PDF.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
