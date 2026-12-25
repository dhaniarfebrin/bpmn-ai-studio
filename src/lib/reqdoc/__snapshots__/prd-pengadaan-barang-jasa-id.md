# Pengadaan barang/jasa: kebutuhan produk

## 1. Informasi dokumen

- **Judul:** Pengadaan barang/jasa: kebutuhan produk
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

- Pemohon mengajukan pembelian barang atau jasa. Atasan unit memeriksa kebutuhan, Pengadaan mengumpulkan penawaran, tabel keputusan menentukan tingkat persetujuan, Keuangan menyetujui pembelian yang lebih besar, Pengadaan memesan dan memeriksa kiriman, lalu Keuangan membayar. Contoh saja, bukan persyaratan hukum.

## 3. Masalah dan tujuan

- [?] Masalah yang diselesaikan proses ini dan tujuannya perlu dikonfirmasi.

## 4. Pengguna dan peran

- Pemohon
- Atasan unit
- Pengadaan
- Keuangan

## 5. Ruang lingkup

- Dalam ruang lingkup: 19 langkah yang tercantum di Alur proses.
- [?] Di luar ruang lingkup: hal yang tidak dicakup proses ini perlu dikonfirmasi.

## 6. User story

- **US-01** Sebagai Pemohon, saya dapat ajukan permintaan pembelian.
- **US-02** Sebagai Atasan unit, saya dapat periksa kebutuhan.
- **US-03** Sebagai Pengadaan, saya dapat kumpulkan dan bandingkan penawaran.
- **US-04** Sebagai Keuangan, saya dapat setujui harga dan anggaran.
- **US-05** Sebagai Pengadaan, saya dapat terima dan periksa kiriman.
- **US-06** Sebagai Keuangan, saya dapat bayar pemasok.

## 7. Alur proses

1. Pemohon: Perlu barang atau jasa (start event)
2. Pemohon: Ajukan permintaan pembelian (tugas pengguna)
3. Atasan unit: Periksa kebutuhan (tugas pengguna)
4. Atasan unit: Kebutuhan disetujui? (gateway eksklusif)
5. Pengadaan: Kumpulkan dan bandingkan penawaran (tugas pengguna)
6. Atasan unit: Beri tahu pemohon: ditolak (tugas kirim)
7. Pengadaan: Periksa tingkat persetujuan (tugas aturan bisnis)
8. Pemohon: Permintaan ditolak (end event)
9. Pengadaan: Tingkat persetujuan? (gateway eksklusif)
10. Keuangan: Setujui harga dan anggaran (tugas pengguna)
11. Pengadaan: Pesan ke pemasok (tugas kirim)
12. Keuangan: Keuangan menyetujui? (gateway eksklusif)
13. Pengadaan: Terima dan periksa kiriman (tugas pengguna)
14. Keuangan: Beri tahu pemohon: ditolak (tugas kirim)
15. Pengadaan: Kiriman sesuai pesanan? (gateway eksklusif)
16. Keuangan: Bayar pemasok (tugas pengguna)
17. Pengadaan: Minta pemasok memperbaiki (tugas kirim)
18. Keuangan: Pembelian selesai (end event)
19. Pengadaan: Kiriman dikembalikan (end event)

## 8. Aturan bisnis

- **BR-01** [?] Keputusan "Kebutuhan disetujui?": tepat satu dari jalur berikut yang diambil. Ya menuju "Kumpulkan dan bandingkan penawaran"; Tidak (bawaan) menuju "Beri tahu pemohon: ditolak". Kondisi belum ditentukan untuk: Ya.
- **BR-02** [?] Keputusan "Tingkat persetujuan?": tepat satu dari jalur berikut yang diambil. Atasan unit dan Keuangan menuju "Setujui harga dan anggaran"; Atasan unit saja (bawaan) menuju "Pesan ke pemasok". Kondisi belum ditentukan untuk: Atasan unit dan Keuangan.
- **BR-03** [?] Keputusan "Keuangan menyetujui?": tepat satu dari jalur berikut yang diambil. Ya menuju "Pesan ke pemasok"; Tidak (bawaan) menuju "Beri tahu pemohon: ditolak". Kondisi belum ditentukan untuk: Ya.
- **BR-04** [?] Keputusan "Kiriman sesuai pesanan?": tepat satu dari jalur berikut yang diambil. Ya menuju "Bayar pemasok"; Tidak (bawaan) menuju "Minta pemasok memperbaiki". Kondisi belum ditentukan untuk: Ya.
- [?] Langkah "Periksa tingkat persetujuan" merujuk keputusan "approvalLevel", tetapi tidak ada tabel keputusan.

## 9. Notifikasi dan integrasi

- **INT-01** [?] Langkah "Beri tahu pemohon: ditolak" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-02** [?] Langkah "Pesan ke pemasok" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-03** [?] Langkah "Beri tahu pemohon: ditolak" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-04** [?] Langkah "Minta pemasok memperbaiki" mengirim pesan: salurannya perlu dikonfirmasi.

## 10. Kriteria penerimaan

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

## 11. Metrik keberhasilan

- [?] Metrik keberhasilan dan targetnya perlu dikonfirmasi.

## 12. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Ajukan permintaan pembelian", "Periksa kebutuhan", "Kumpulkan dan bandingkan penawaran", "Setujui harga dan anggaran", "Terima dan periksa kiriman", +1 lagi. Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Beri tahu pemohon: ditolak" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Lewat saluran apa "Beri tahu pemohon: ditolak" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Lewat saluran apa "Pesan ke pemasok" mengirim pesannya, dan ke siapa?
- **Q-05** [?] Lewat saluran apa "Minta pemasok memperbaiki" mengirim pesannya, dan ke siapa?
- **Q-06** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?
- **Q-07** [?] Business rule task "Periksa tingkat persetujuan" menunjuk ke keputusan "approvalLevel" yang tidak ada. Keputusan mana yang dijalankannya?

## 13. Asumsi

- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
