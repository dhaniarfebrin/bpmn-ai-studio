# Perizinan: kebutuhan produk

## 1. Informasi dokumen

- **Judul:** Perizinan: kebutuhan produk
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

- Pemohon mengajukan izin. Loket layanan memeriksa berkas, pemeriksa menilai permohonan, tabel keputusan menentukan apakah pemeriksa atau pimpinan yang memutuskan, lalu pemohon diberi tahu jawabannya. Contoh saja, bukan persyaratan hukum.

## 3. Masalah dan tujuan

- [?] Masalah yang diselesaikan proses ini dan tujuannya perlu dikonfirmasi.

## 4. Pengguna dan peran

- Pemohon
- Loket layanan
- Pemeriksa
- Pimpinan

## 5. Ruang lingkup

- Dalam ruang lingkup: 16 langkah yang tercantum di Alur proses.
- [?] Di luar ruang lingkup: hal yang tidak dicakup proses ini perlu dikonfirmasi.

## 6. User story

- **US-01** Sebagai Pemohon, saya dapat isi permohonan.
- **US-02** Sebagai Loket layanan, saya dapat periksa kelengkapan berkas.
- **US-03** Sebagai Pemeriksa, saya dapat nilai permohonan.
- **US-04** Sebagai Pimpinan, saya dapat putuskan permohonan.

## 7. Alur proses

1. Pemohon: Perlu izin (start event)
2. Pemohon: Isi permohonan (tugas pengguna)
3. Loket layanan: Periksa kelengkapan berkas (tugas pengguna)
4. Loket layanan: Berkas lengkap? (gateway eksklusif)
5. Pemeriksa: Nilai permohonan (tugas pengguna)
6. Loket layanan: Minta pemohon melengkapi berkas (tugas kirim)
7. Pemeriksa: Rekomendasi? (gateway eksklusif)
8. Pemohon: Permohonan dikembalikan (end event)
9. Pemeriksa: Periksa siapa yang memutuskan (tugas aturan bisnis)
10. Loket layanan: Beri tahu pemohon: ditolak (tugas kirim)
11. Pemeriksa: Siapa yang memutuskan? (gateway eksklusif)
12. Pemohon: Permohonan ditolak (end event)
13. Pimpinan: Putuskan permohonan (tugas pengguna)
14. Loket layanan: Terbitkan izin dan beri tahu pemohon (tugas kirim)
15. Pimpinan: Disetujui pimpinan? (gateway eksklusif)
16. Loket layanan: Izin terbit (end event)

## 8. Aturan bisnis

- **BR-01** [?] Keputusan "Berkas lengkap?": tepat satu dari jalur berikut yang diambil. Ya menuju "Nilai permohonan"; Tidak (bawaan) menuju "Minta pemohon melengkapi berkas". Kondisi belum ditentukan untuk: Ya.
- **BR-02** [?] Keputusan "Rekomendasi?": tepat satu dari jalur berikut yang diambil. Setujui menuju "Periksa siapa yang memutuskan"; Tolak (bawaan) menuju "Beri tahu pemohon: ditolak". Kondisi belum ditentukan untuk: Setujui.
- **BR-03** [?] Keputusan "Siapa yang memutuskan?": tepat satu dari jalur berikut yang diambil. Pimpinan memutuskan menuju "Putuskan permohonan"; Pemeriksa dapat memutuskan (bawaan) menuju "Terbitkan izin dan beri tahu pemohon". Kondisi belum ditentukan untuk: Pimpinan memutuskan.
- **BR-04** [?] Keputusan "Disetujui pimpinan?": tepat satu dari jalur berikut yang diambil. Ya menuju "Terbitkan izin dan beri tahu pemohon"; Tidak (bawaan) menuju "Beri tahu pemohon: ditolak". Kondisi belum ditentukan untuk: Ya.
- [?] Langkah "Periksa siapa yang memutuskan" merujuk keputusan "reviewRoute", tetapi tidak ada tabel keputusan.

## 9. Notifikasi dan integrasi

- **INT-01** [?] Langkah "Minta pemohon melengkapi berkas" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-02** [?] Langkah "Beri tahu pemohon: ditolak" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-03** [?] Langkah "Terbitkan izin dan beri tahu pemohon" mengirim pesan: salurannya perlu dikonfirmasi.

## 10. Kriteria penerimaan

- **AC-01** Diketahui proses dimulai di "Perlu izin"  
  Ketika jawaban untuk "Berkas lengkap?" adalah "Ya"  
  Dan jawaban untuk "Rekomendasi?" adalah "Setujui"  
  Dan jawaban untuk "Siapa yang memutuskan?" adalah "Pimpinan memutuskan"  
  Dan jawaban untuk "Disetujui pimpinan?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Isi permohonan" → "Periksa kelengkapan berkas" → "Nilai permohonan" → "Periksa siapa yang memutuskan" → "Putuskan permohonan" → "Terbitkan izin dan beri tahu pemohon"  
  Dan proses berakhir di "Izin terbit"
- **AC-02** Diketahui proses dimulai di "Perlu izin"  
  Ketika jawaban untuk "Berkas lengkap?" adalah "Ya"  
  Dan jawaban untuk "Rekomendasi?" adalah "Setujui"  
  Dan jawaban untuk "Siapa yang memutuskan?" adalah "Pimpinan memutuskan"  
  Dan jawaban untuk "Disetujui pimpinan?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Isi permohonan" → "Periksa kelengkapan berkas" → "Nilai permohonan" → "Periksa siapa yang memutuskan" → "Putuskan permohonan" → "Beri tahu pemohon: ditolak"  
  Dan proses berakhir di "Permohonan ditolak"
- **AC-03** Diketahui proses dimulai di "Perlu izin"  
  Ketika jawaban untuk "Berkas lengkap?" adalah "Ya"  
  Dan jawaban untuk "Rekomendasi?" adalah "Setujui"  
  Dan jawaban untuk "Siapa yang memutuskan?" adalah "Pemeriksa dapat memutuskan"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Isi permohonan" → "Periksa kelengkapan berkas" → "Nilai permohonan" → "Periksa siapa yang memutuskan" → "Terbitkan izin dan beri tahu pemohon"  
  Dan proses berakhir di "Izin terbit"
- **AC-04** Diketahui proses dimulai di "Perlu izin"  
  Ketika jawaban untuk "Berkas lengkap?" adalah "Ya"  
  Dan jawaban untuk "Rekomendasi?" adalah "Tolak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Isi permohonan" → "Periksa kelengkapan berkas" → "Nilai permohonan" → "Beri tahu pemohon: ditolak"  
  Dan proses berakhir di "Permohonan ditolak"
- **AC-05** Diketahui proses dimulai di "Perlu izin"  
  Ketika jawaban untuk "Berkas lengkap?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Isi permohonan" → "Periksa kelengkapan berkas" → "Minta pemohon melengkapi berkas"  
  Dan proses berakhir di "Permohonan dikembalikan"

## 11. Metrik keberhasilan

- [?] Metrik keberhasilan dan targetnya perlu dikonfirmasi.

## 12. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Isi permohonan", "Periksa kelengkapan berkas", "Nilai permohonan", "Putuskan permohonan". Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Minta pemohon melengkapi berkas" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Lewat saluran apa "Terbitkan izin dan beri tahu pemohon" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Lewat saluran apa "Beri tahu pemohon: ditolak" mengirim pesannya, dan ke siapa?
- **Q-05** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?
- **Q-06** [?] Business rule task "Periksa siapa yang memutuskan" menunjuk ke keputusan "reviewRoute" yang tidak ada. Keputusan mana yang dijalankannya?

## 13. Asumsi

- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
