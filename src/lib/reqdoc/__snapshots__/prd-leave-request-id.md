# Pengajuan cuti: kebutuhan produk

## 1. Informasi dokumen

- **Judul:** Pengajuan cuti: kebutuhan produk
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

- Karyawan mengajukan cuti. Atasan menyetujui atau menolak. Cuti lebih dari 5 hari juga perlu persetujuan HR, lalu HR memotong saldo cuti di HRIS.

## 3. Masalah dan tujuan

- [?] Masalah yang diselesaikan proses ini dan tujuannya perlu dikonfirmasi.

## 4. Pengguna dan peran

- Karyawan
- Atasan
- HR

## 5. Ruang lingkup

- Dalam ruang lingkup: 13 langkah yang tercantum di Alur proses.
- [?] Di luar ruang lingkup: hal yang tidak dicakup proses ini perlu dikonfirmasi.

## 6. User story

- **US-01** Sebagai Karyawan, saya dapat isi form cuti.
- **US-02** Sebagai Atasan, saya dapat tinjau pengajuan.
- **US-03** Sebagai HR, saya dapat setujui cuti panjang.

## 7. Alur proses

1. Karyawan: Perlu cuti (start event)
2. Karyawan: Isi form cuti (tugas pengguna)
3. Atasan: Tinjau pengajuan (tugas pengguna)
4. Atasan: Disetujui atasan? (gateway eksklusif)
5. Atasan: Lebih dari 5 hari? (gateway eksklusif)
6. Atasan: Beri tahu karyawan: ditolak (tugas kirim)
7. HR: Setujui cuti panjang (tugas pengguna)
8. HR: Potong saldo cuti di HRIS (tugas layanan)
9. Karyawan: Cuti ditolak (end event)
10. HR: Disetujui HR? (gateway eksklusif)
11. HR: Konfirmasi cuti ke karyawan (tugas kirim)
12. HR: Beri tahu karyawan: ditolak HR (tugas kirim)
13. Karyawan: Cuti disetujui (end event)

## 8. Aturan bisnis

- **BR-01** [?] Keputusan "Disetujui atasan?": tepat satu dari jalur berikut yang diambil. Ya menuju "Lebih dari 5 hari?"; Tidak (bawaan) menuju "Beri tahu karyawan: ditolak". Kondisi belum ditentukan untuk: Ya.
- **BR-02** [?] Keputusan "Lebih dari 5 hari?": tepat satu dari jalur berikut yang diambil. Ya menuju "Setujui cuti panjang"; Tidak (bawaan) menuju "Potong saldo cuti di HRIS". Kondisi belum ditentukan untuk: Ya.
- **BR-03** [?] Keputusan "Disetujui HR?": tepat satu dari jalur berikut yang diambil. Ya menuju "Potong saldo cuti di HRIS"; Tidak (bawaan) menuju "Beri tahu karyawan: ditolak HR". Kondisi belum ditentukan untuk: Ya.

## 9. Notifikasi dan integrasi

- **INT-01** [?] Langkah "Beri tahu karyawan: ditolak" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-02** [?] Langkah otomatis "Potong saldo cuti di HRIS" memakai sistem eksternal: sistem dan antarmukanya perlu dikonfirmasi.
- **INT-03** [?] Langkah "Konfirmasi cuti ke karyawan" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-04** [?] Langkah "Beri tahu karyawan: ditolak HR" mengirim pesan: salurannya perlu dikonfirmasi.

## 10. Kriteria penerimaan

- **AC-01** Diketahui proses dimulai di "Perlu cuti"  
  Ketika jawaban untuk "Disetujui atasan?" adalah "Ya"  
  Dan jawaban untuk "Lebih dari 5 hari?" adalah "Ya"  
  Dan jawaban untuk "Disetujui HR?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Isi form cuti" → "Tinjau pengajuan" → "Setujui cuti panjang" → "Potong saldo cuti di HRIS" → "Konfirmasi cuti ke karyawan"  
  Dan proses berakhir di "Cuti disetujui"
- **AC-02** Diketahui proses dimulai di "Perlu cuti"  
  Ketika jawaban untuk "Disetujui atasan?" adalah "Ya"  
  Dan jawaban untuk "Lebih dari 5 hari?" adalah "Ya"  
  Dan jawaban untuk "Disetujui HR?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Isi form cuti" → "Tinjau pengajuan" → "Setujui cuti panjang" → "Beri tahu karyawan: ditolak HR"  
  Dan proses berakhir di "Cuti ditolak"
- **AC-03** Diketahui proses dimulai di "Perlu cuti"  
  Ketika jawaban untuk "Disetujui atasan?" adalah "Ya"  
  Dan jawaban untuk "Lebih dari 5 hari?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Isi form cuti" → "Tinjau pengajuan" → "Potong saldo cuti di HRIS" → "Konfirmasi cuti ke karyawan"  
  Dan proses berakhir di "Cuti disetujui"
- **AC-04** Diketahui proses dimulai di "Perlu cuti"  
  Ketika jawaban untuk "Disetujui atasan?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Isi form cuti" → "Tinjau pengajuan" → "Beri tahu karyawan: ditolak"  
  Dan proses berakhir di "Cuti ditolak"

## 11. Metrik keberhasilan

- [?] Metrik keberhasilan dan targetnya perlu dikonfirmasi.

## 12. Pertanyaan terbuka

- **Q-01** [?] Belum ada kondisi untuk keputusan berikut: "Lebih dari 5 hari?". Aturan apa yang menentukan masing-masing?
- **Q-02** [?] Belum ada formulir untuk User Task berikut: "Isi form cuti", "Tinjau pengajuan", "Setujui cuti panjang". Informasi apa yang dikumpulkan masing-masing?
- **Q-03** [?] Lewat saluran apa "Beri tahu karyawan: ditolak" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Lewat saluran apa "Beri tahu karyawan: ditolak HR" mengirim pesannya, dan ke siapa?
- **Q-05** [?] Sistem apa yang dipakai "Potong saldo cuti di HRIS", dan lewat antarmuka apa?
- **Q-06** [?] Lewat saluran apa "Konfirmasi cuti ke karyawan" mengirim pesannya, dan ke siapa?
- **Q-07** [?] Belum ada jalur galat untuk langkah otomatis berikut: "Potong saldo cuti di HRIS". Apa yang terjadi bila salah satunya gagal?
- **Q-08** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 13. Asumsi

- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
