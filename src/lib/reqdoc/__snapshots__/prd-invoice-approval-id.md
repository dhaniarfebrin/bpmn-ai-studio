# Persetujuan tagihan: kebutuhan produk

## 1. Informasi dokumen

- **Judul:** Persetujuan tagihan: kebutuhan produk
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

- Staf keuangan mencocokkan tagihan pemasok dengan pesanan pembelian. Kepala departemen menyetujuinya. Nominal di atas batas juga perlu manajer keuangan, yang bisa menyetujui atau menolak, lalu pembayaran dijadwalkan. Tagihan yang salah atau ditolak dikembalikan ke pemasok.

## 3. Masalah dan tujuan

- [?] Masalah yang diselesaikan proses ini dan tujuannya perlu dikonfirmasi.

## 4. Pengguna dan peran

- Staf keuangan
- Kepala departemen
- Manajer keuangan

## 5. Ruang lingkup

- Dalam ruang lingkup: 12 langkah yang tercantum di Alur proses.
- [?] Di luar ruang lingkup: hal yang tidak dicakup proses ini perlu dikonfirmasi.

## 6. User story

- **US-01** Sebagai Staf keuangan, saya dapat cocokkan tagihan dengan pesanan pembelian.
- **US-02** Sebagai Kepala departemen, saya dapat setujui tagihan.
- **US-03** Sebagai Manajer keuangan, saya dapat tinjau untuk persetujuan akhir.
- **US-04** Sebagai Staf keuangan, saya dapat jadwalkan pembayaran.

## 7. Alur proses

1. Staf keuangan: Tagihan diterima (start event)
2. Staf keuangan: Cocokkan tagihan dengan pesanan pembelian (tugas pengguna)
3. Staf keuangan: Tagihan sudah benar? (gateway eksklusif)
4. Kepala departemen: Setujui tagihan (tugas pengguna)
5. Staf keuangan: Kembalikan tagihan ke pemasok (tugas kirim)
6. Kepala departemen: Disetujui? (gateway eksklusif)
7. Staf keuangan: Tagihan dikembalikan (end event)
8. Staf keuangan: Nominal melebihi batas? (gateway eksklusif)
9. Manajer keuangan: Tinjau untuk persetujuan akhir (tugas pengguna)
10. Staf keuangan: Jadwalkan pembayaran (tugas pengguna)
11. Manajer keuangan: Disetujui manajer keuangan? (gateway eksklusif)
12. Staf keuangan: Tagihan dibayar (end event)

## 8. Aturan bisnis

- **BR-01** [?] Keputusan "Tagihan sudah benar?": tepat satu dari jalur berikut yang diambil. Ya menuju "Setujui tagihan"; Tidak (bawaan) menuju "Kembalikan tagihan ke pemasok". Kondisi belum ditentukan untuk: Ya.
- **BR-02** [?] Keputusan "Disetujui?": tepat satu dari jalur berikut yang diambil. Ya menuju "Nominal melebihi batas?"; Tidak (bawaan) menuju "Kembalikan tagihan ke pemasok". Kondisi belum ditentukan untuk: Ya.
- **BR-03** [?] Keputusan "Nominal melebihi batas?": tepat satu dari jalur berikut yang diambil. Ya menuju "Tinjau untuk persetujuan akhir"; Tidak (bawaan) menuju "Jadwalkan pembayaran". Kondisi belum ditentukan untuk: Ya.
- **BR-04** [?] Keputusan "Disetujui manajer keuangan?": tepat satu dari jalur berikut yang diambil. Ya menuju "Jadwalkan pembayaran"; Tidak (bawaan) menuju "Kembalikan tagihan ke pemasok". Kondisi belum ditentukan untuk: Ya.

## 9. Notifikasi dan integrasi

- **INT-01** [?] Langkah "Kembalikan tagihan ke pemasok" mengirim pesan: salurannya perlu dikonfirmasi.

## 10. Kriteria penerimaan

- **AC-01** Diketahui proses dimulai di "Tagihan diterima"  
  Ketika jawaban untuk "Tagihan sudah benar?" adalah "Ya"  
  Dan jawaban untuk "Disetujui?" adalah "Ya"  
  Dan jawaban untuk "Nominal melebihi batas?" adalah "Ya"  
  Dan jawaban untuk "Disetujui manajer keuangan?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Cocokkan tagihan dengan pesanan pembelian" → "Setujui tagihan" → "Tinjau untuk persetujuan akhir" → "Jadwalkan pembayaran"  
  Dan proses berakhir di "Tagihan dibayar"
- **AC-02** Diketahui proses dimulai di "Tagihan diterima"  
  Ketika jawaban untuk "Tagihan sudah benar?" adalah "Ya"  
  Dan jawaban untuk "Disetujui?" adalah "Ya"  
  Dan jawaban untuk "Nominal melebihi batas?" adalah "Ya"  
  Dan jawaban untuk "Disetujui manajer keuangan?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Cocokkan tagihan dengan pesanan pembelian" → "Setujui tagihan" → "Tinjau untuk persetujuan akhir" → "Kembalikan tagihan ke pemasok"  
  Dan proses berakhir di "Tagihan dikembalikan"
- **AC-03** Diketahui proses dimulai di "Tagihan diterima"  
  Ketika jawaban untuk "Tagihan sudah benar?" adalah "Ya"  
  Dan jawaban untuk "Disetujui?" adalah "Ya"  
  Dan jawaban untuk "Nominal melebihi batas?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Cocokkan tagihan dengan pesanan pembelian" → "Setujui tagihan" → "Jadwalkan pembayaran"  
  Dan proses berakhir di "Tagihan dibayar"
- **AC-04** Diketahui proses dimulai di "Tagihan diterima"  
  Ketika jawaban untuk "Tagihan sudah benar?" adalah "Ya"  
  Dan jawaban untuk "Disetujui?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Cocokkan tagihan dengan pesanan pembelian" → "Setujui tagihan" → "Kembalikan tagihan ke pemasok"  
  Dan proses berakhir di "Tagihan dikembalikan"
- **AC-05** Diketahui proses dimulai di "Tagihan diterima"  
  Ketika jawaban untuk "Tagihan sudah benar?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Cocokkan tagihan dengan pesanan pembelian" → "Kembalikan tagihan ke pemasok"  
  Dan proses berakhir di "Tagihan dikembalikan"

## 11. Metrik keberhasilan

- [?] Metrik keberhasilan dan targetnya perlu dikonfirmasi.

## 12. Pertanyaan terbuka

- **Q-01** [?] Belum ada kondisi untuk keputusan berikut: "Nominal melebihi batas?". Aturan apa yang menentukan masing-masing?
- **Q-02** [?] Belum ada formulir untuk User Task berikut: "Cocokkan tagihan dengan pesanan pembelian", "Setujui tagihan", "Tinjau untuk persetujuan akhir", "Jadwalkan pembayaran". Informasi apa yang dikumpulkan masing-masing?
- **Q-03** [?] Lewat saluran apa "Kembalikan tagihan ke pemasok" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 13. Asumsi

- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
