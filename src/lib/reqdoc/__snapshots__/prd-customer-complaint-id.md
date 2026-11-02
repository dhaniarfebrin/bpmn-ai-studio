# Keluhan pelanggan: kebutuhan produk

## 1. Informasi dokumen

- **Judul:** Keluhan pelanggan: kebutuhan produk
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

- Layanan pelanggan mencatat keluhan dan mencoba menyelesaikannya langsung. Jika tidak bisa, supervisor menyelidiki, Operasional memperbaiki masalah bila keluhan valid, lalu pelanggan diberi tahu hasilnya.

## 3. Masalah dan tujuan

- [?] Masalah yang diselesaikan proses ini dan tujuannya perlu dikonfirmasi.

## 4. Pengguna dan peran

- Layanan pelanggan
- Supervisor
- Operasional

## 5. Ruang lingkup

- Dalam ruang lingkup: 10 langkah yang tercantum di Alur proses.
- [?] Di luar ruang lingkup: hal yang tidak dicakup proses ini perlu dikonfirmasi.

## 6. User story

- **US-01** Sebagai Layanan pelanggan, saya dapat catat keluhan.
- **US-02** Sebagai Layanan pelanggan, saya dapat selesaikan bersama pelanggan.
- **US-03** Sebagai Supervisor, saya dapat selidiki keluhan.
- **US-04** Sebagai Layanan pelanggan, saya dapat tutup tiket.
- **US-05** Sebagai Operasional, saya dapat perbaiki masalahnya.

## 7. Alur proses

1. Layanan pelanggan: Keluhan masuk (start event)
2. Layanan pelanggan: Catat keluhan (tugas pengguna)
3. Layanan pelanggan: Bisa diselesaikan langsung? (gateway eksklusif)
4. Layanan pelanggan: Selesaikan bersama pelanggan (tugas pengguna)
5. Supervisor: Selidiki keluhan (tugas pengguna)
6. Layanan pelanggan: Tutup tiket (tugas pengguna)
7. Supervisor: Keluhan valid? (gateway eksklusif)
8. Layanan pelanggan: Keluhan selesai (end event)
9. Operasional: Perbaiki masalahnya (tugas pengguna)
10. Layanan pelanggan: Sampaikan hasil ke pelanggan (tugas kirim)

## 8. Aturan bisnis

- **BR-01** [?] Keputusan "Bisa diselesaikan langsung?": tepat satu dari jalur berikut yang diambil. Ya menuju "Selesaikan bersama pelanggan"; Tidak (bawaan) menuju "Selidiki keluhan". Kondisi belum ditentukan untuk: Ya.
- **BR-02** [?] Keputusan "Keluhan valid?": tepat satu dari jalur berikut yang diambil. Ya menuju "Perbaiki masalahnya"; Tidak (bawaan) menuju "Sampaikan hasil ke pelanggan". Kondisi belum ditentukan untuk: Ya.

## 9. Notifikasi dan integrasi

- **INT-01** [?] Langkah "Sampaikan hasil ke pelanggan" mengirim pesan: salurannya perlu dikonfirmasi.

## 10. Kriteria penerimaan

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

## 11. Metrik keberhasilan

- [?] Metrik keberhasilan dan targetnya perlu dikonfirmasi.

## 12. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Catat keluhan", "Selesaikan bersama pelanggan", "Selidiki keluhan", "Perbaiki masalahnya", "Tutup tiket". Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Sampaikan hasil ke pelanggan" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 13. Asumsi

- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
