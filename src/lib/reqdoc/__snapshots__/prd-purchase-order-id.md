# Pembelian barang (PO): kebutuhan produk

## 1. Informasi dokumen

- **Judul:** Pembelian barang (PO): kebutuhan produk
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

- Pemohon mengajukan pembelian. Keuangan memeriksa anggaran, Pengadaan mengirim pesanan ke pemasok dan menerima barang serta tagihan, lalu Keuangan membayar.

## 3. Masalah dan tujuan

- [?] Masalah yang diselesaikan proses ini dan tujuannya perlu dikonfirmasi.

## 4. Pengguna dan peran

- Pemohon (di Perusahaan)
- Pengadaan (di Perusahaan)
- Keuangan (di Perusahaan)
- Penjualan (di Pemasok)

## 5. Ruang lingkup

- Dalam ruang lingkup: 14 langkah yang tercantum di Alur proses.
- [?] Di luar ruang lingkup: hal yang tidak dicakup proses ini perlu dikonfirmasi.

## 6. User story

- **US-01** Sebagai Pemohon, saya dapat buat permintaan pembelian.
- **US-02** Sebagai Pengadaan, saya dapat periksa permintaan dan pilih pemasok.
- **US-03** Sebagai Keuangan, saya dapat periksa anggaran.
- **US-04** Sebagai Keuangan, saya dapat bayar pemasok.

## 7. Alur proses

1. Pemohon: Perlu beli barang (start event)
2. Penjualan: Pesanan diterima (start event, pesan)
3. Pemohon: Buat permintaan pembelian (tugas pengguna)
4. Penjualan: Kirim barang dan tagihan (tugas kirim)
5. Pengadaan: Periksa permintaan dan pilih pemasok (tugas pengguna)
6. Penjualan: Pesanan terkirim (end event)
7. Keuangan: Periksa anggaran (tugas pengguna)
8. Keuangan: Anggaran tersedia? (gateway eksklusif)
9. Pengadaan: Kirim pesanan ke pemasok (tugas kirim)
10. Keuangan: Beri tahu pemohon: ditolak (tugas kirim)
11. Pengadaan: Terima barang dan tagihan (tugas terima)
12. Pemohon: Permintaan ditolak (end event)
13. Keuangan: Bayar pemasok (tugas pengguna)
14. Keuangan: Pembelian selesai (end event)

## 8. Aturan bisnis

- **BR-01** [?] Keputusan "Anggaran tersedia?": tepat satu dari jalur berikut yang diambil. Ya menuju "Kirim pesanan ke pemasok"; Tidak (bawaan) menuju "Beri tahu pemohon: ditolak". Kondisi belum ditentukan untuk: Ya.

## 9. Notifikasi dan integrasi

- **INT-01** [?] Event pesan "Pesanan diterima" menerima pesan (namanya perlu dikonfirmasi).
- **INT-02** [?] Langkah "Kirim barang dan tagihan" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-03** [?] Langkah "Kirim pesanan ke pemasok" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-04** [?] Langkah "Beri tahu pemohon: ditolak" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-05** [?] Langkah "Terima barang dan tagihan" menunggu pesan: salurannya perlu dikonfirmasi.
- **INT-06** "Kirim pesanan ke pemasok" (Perusahaan) mengirim pesan "Pesanan pembelian" ke "Pesanan diterima" (Pemasok).
- **INT-07** "Kirim barang dan tagihan" (Pemasok) mengirim pesan "Barang dan tagihan" ke "Terima barang dan tagihan" (Perusahaan).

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

## 11. Metrik keberhasilan

- [?] Metrik keberhasilan dan targetnya perlu dikonfirmasi.

## 12. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Buat permintaan pembelian", "Periksa permintaan dan pilih pemasok", "Periksa anggaran", "Bayar pemasok". Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Kirim pesanan ke pemasok" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Lewat saluran apa "Beri tahu pemohon: ditolak" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Lewat saluran apa "Kirim barang dan tagihan" mengirim pesannya, dan ke siapa?
- **Q-05** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 13. Asumsi

- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
