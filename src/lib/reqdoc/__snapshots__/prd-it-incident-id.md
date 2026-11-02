# Insiden IT: kebutuhan produk

## 1. Informasi dokumen

- **Judul:** Insiden IT: kebutuhan produk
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

- Pengguna melaporkan insiden IT dan helpdesk memeriksanya. Insiden mendesak langsung ke teknisi. Yang lain diselesaikan dengan langkah standar dan dieskalasi ke teknisi bila belum selesai dalam 4 jam.

## 3. Masalah dan tujuan

- [?] Masalah yang diselesaikan proses ini dan tujuannya perlu dikonfirmasi.

## 4. Pengguna dan peran

- Pengguna
- Helpdesk
- Teknisi

## 5. Ruang lingkup

- Dalam ruang lingkup: 10 langkah yang tercantum di Alur proses.
- [?] Di luar ruang lingkup: hal yang tidak dicakup proses ini perlu dikonfirmasi.

## 6. User story

- **US-01** Sebagai Pengguna, saya dapat laporkan masalah.
- **US-02** Sebagai Helpdesk, saya dapat catat dan periksa tiket.
- **US-03** Sebagai Teknisi, saya dapat perbaiki masalahnya.
- **US-04** Sebagai Helpdesk, saya dapat selesaikan dengan langkah standar.
- **US-05** Sebagai Helpdesk, saya dapat tutup tiket.

## 7. Alur proses

1. Pengguna: Masalah ditemukan (start event)
2. Pengguna: Laporkan masalah (tugas pengguna)
3. Helpdesk: Catat dan periksa tiket (tugas pengguna)
4. Helpdesk: Mendesak? (gateway eksklusif)
5. Teknisi: Perbaiki masalahnya (tugas pengguna)
6. Helpdesk: Selesaikan dengan langkah standar (tugas pengguna)
7. Helpdesk: Beri tahu pengguna: sudah teratasi (tugas kirim)
8. Helpdesk: Belum selesai dalam 4 jam (boundary event)
9. Helpdesk: Tutup tiket (tugas pengguna)
10. Pengguna: Masalah teratasi (end event)

## 8. Aturan bisnis

- **BR-01** [?] Keputusan "Mendesak?": tepat satu dari jalur berikut yang diambil. Ya menuju "Perbaiki masalahnya"; Tidak (bawaan) menuju "Selesaikan dengan langkah standar". Kondisi belum ditentukan untuk: Ya.

## 9. Notifikasi dan integrasi

- **INT-01** [?] Langkah "Beri tahu pengguna: sudah teratasi" mengirim pesan: salurannya perlu dikonfirmasi.

## 10. Kriteria penerimaan

- **AC-01** Diketahui proses dimulai di "Masalah ditemukan"  
  Ketika jawaban untuk "Mendesak?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Laporkan masalah" → "Catat dan periksa tiket" → "Perbaiki masalahnya" → "Beri tahu pengguna: sudah teratasi" → "Tutup tiket"  
  Dan proses berakhir di "Masalah teratasi"
- **AC-02** Diketahui proses dimulai di "Masalah ditemukan"  
  Ketika jawaban untuk "Mendesak?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Laporkan masalah" → "Catat dan periksa tiket" → "Selesaikan dengan langkah standar" → "Beri tahu pengguna: sudah teratasi" → "Tutup tiket"  
  Dan proses berakhir di "Masalah teratasi"

## 11. Metrik keberhasilan

- [?] Metrik keberhasilan dan targetnya perlu dikonfirmasi.

## 12. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Laporkan masalah", "Catat dan periksa tiket", "Selesaikan dengan langkah standar", "Perbaiki masalahnya", "Tutup tiket". Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Beri tahu pengguna: sudah teratasi" mengirim pesannya, dan ke siapa?

## 13. Asumsi

- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
