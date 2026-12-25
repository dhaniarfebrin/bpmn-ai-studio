# Reimburse biaya: kebutuhan produk

## 1. Informasi dokumen

- **Judul:** Reimburse biaya: kebutuhan produk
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

- Karyawan mengajukan penggantian biaya kerja beserta bukti. Tabel keputusan menentukan jalur persetujuan, atasan dan Keuangan memeriksanya, lalu Keuangan membayar karyawan. Contoh saja, bukan persyaratan hukum.

## 3. Masalah dan tujuan

- [?] Masalah yang diselesaikan proses ini dan tujuannya perlu dikonfirmasi.

## 4. Pengguna dan peran

- Karyawan
- Atasan
- Keuangan

## 5. Ruang lingkup

- Dalam ruang lingkup: 13 langkah yang tercantum di Alur proses.
- [?] Di luar ruang lingkup: hal yang tidak dicakup proses ini perlu dikonfirmasi.

## 6. User story

- **US-01** Sebagai Karyawan, saya dapat ajukan reimburse beserta bukti.
- **US-02** Sebagai Atasan, saya dapat periksa pengajuan reimburse.
- **US-03** Sebagai Keuangan, saya dapat periksa bukti dan setujui pembayaran.
- **US-04** Sebagai Keuangan, saya dapat bayar karyawan.

## 7. Alur proses

1. Karyawan: Mengeluarkan biaya kerja (start event)
2. Karyawan: Ajukan reimburse beserta bukti (tugas pengguna)
3. Keuangan: Periksa jalur persetujuan (tugas aturan bisnis)
4. Keuangan: Jalur persetujuan? (gateway eksklusif)
5. Atasan: Periksa pengajuan reimburse (tugas pengguna)
6. Keuangan: Periksa bukti dan setujui pembayaran (tugas pengguna)
7. Atasan: Disetujui atasan? (gateway eksklusif)
8. Keuangan: Pembayaran disetujui? (gateway eksklusif)
9. Atasan: Beri tahu karyawan: ditolak (tugas kirim)
10. Keuangan: Bayar karyawan (tugas pengguna)
11. Keuangan: Beri tahu karyawan: ditolak (tugas kirim)
12. Karyawan: Pengajuan ditolak (end event)
13. Keuangan: Biaya diganti (end event)

## 8. Aturan bisnis

- **BR-01** [?] Keputusan "Jalur persetujuan?": tepat satu dari jalur berikut yang diambil. Atasan, lalu Keuangan menuju "Periksa pengajuan reimburse"; Keuangan saja (bawaan) menuju "Periksa bukti dan setujui pembayaran". Kondisi belum ditentukan untuk: Atasan, lalu Keuangan.
- **BR-02** [?] Keputusan "Disetujui atasan?": tepat satu dari jalur berikut yang diambil. Ya menuju "Periksa bukti dan setujui pembayaran"; Tidak (bawaan) menuju "Beri tahu karyawan: ditolak". Kondisi belum ditentukan untuk: Ya.
- **BR-03** [?] Keputusan "Pembayaran disetujui?": tepat satu dari jalur berikut yang diambil. Ya menuju "Bayar karyawan"; Tidak (bawaan) menuju "Beri tahu karyawan: ditolak". Kondisi belum ditentukan untuk: Ya.
- [?] Langkah "Periksa jalur persetujuan" merujuk keputusan "expenseRoute", tetapi tidak ada tabel keputusan.

## 9. Notifikasi dan integrasi

- **INT-01** [?] Langkah "Beri tahu karyawan: ditolak" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-02** [?] Langkah "Beri tahu karyawan: ditolak" mengirim pesan: salurannya perlu dikonfirmasi.

## 10. Kriteria penerimaan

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

## 11. Metrik keberhasilan

- [?] Metrik keberhasilan dan targetnya perlu dikonfirmasi.

## 12. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Ajukan reimburse beserta bukti", "Periksa pengajuan reimburse", "Periksa bukti dan setujui pembayaran", "Bayar karyawan". Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Beri tahu karyawan: ditolak" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Lewat saluran apa "Beri tahu karyawan: ditolak" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?
- **Q-05** [?] Business rule task "Periksa jalur persetujuan" menunjuk ke keputusan "expenseRoute" yang tidak ada. Keputusan mana yang dijalankannya?

## 13. Asumsi

- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
