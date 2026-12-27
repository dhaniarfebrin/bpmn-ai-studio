# Klaim BPJS karyawan: kebutuhan produk

## 1. Informasi dokumen

- **Judul:** Klaim BPJS karyawan: kebutuhan produk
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

- Karyawan mengajukan klaim kesehatan beserta bukti. HR memeriksa berkas dan mengirim klaim ke penyelenggara jaminan kesehatan, lalu mencatat hasilnya dan membayar sisa biaya bila ada. Contoh saja, bukan persyaratan hukum.

## 3. Masalah dan tujuan

- [?] Masalah yang diselesaikan proses ini dan tujuannya perlu dikonfirmasi.

## 4. Pengguna dan peran

- Karyawan (di Perusahaan)
- HR (di Perusahaan)
- Penyelenggara jaminan kesehatan (di Penyelenggara jaminan kesehatan)

## 5. Ruang lingkup

- Dalam ruang lingkup: 16 langkah yang tercantum di Alur proses.
- [?] Di luar ruang lingkup: hal yang tidak dicakup proses ini perlu dikonfirmasi.

## 6. User story

- **US-01** Sebagai Karyawan, saya dapat ajukan klaim beserta bukti.
- **US-02** Sebagai HR, saya dapat periksa berkas klaim.
- **US-03** Sebagai HR, saya dapat catat hasil dan bayar sisa biaya bila ada.

## 7. Alur proses

1. Karyawan: Ada biaya kesehatan untuk diklaim (start event)
2. Penyelenggara jaminan kesehatan: Klaim diterima (start event, pesan)
3. Karyawan: Ajukan klaim beserta bukti (tugas pengguna)
4. Penyelenggara jaminan kesehatan: Nilai klaim dan kirim hasilnya (tugas kirim)
5. HR: Periksa berkas klaim (tugas pengguna)
6. Penyelenggara jaminan kesehatan: Hasil terkirim (end event)
7. HR: Berkas lengkap? (gateway eksklusif)
8. HR: Kirim klaim ke penyelenggara jaminan kesehatan (tugas kirim)
9. HR: Minta karyawan melengkapi klaim (tugas kirim)
10. HR: Terima hasil dari penyelenggara (tugas terima)
11. Karyawan: Klaim dikembalikan (end event)
12. HR: Klaim diterima? (gateway eksklusif)
13. HR: Catat hasil dan bayar sisa biaya bila ada (tugas pengguna)
14. HR: Beri tahu karyawan: tidak diterima (tugas kirim)
15. HR: Klaim selesai (end event)
16. Karyawan: Klaim tidak diterima (end event)

## 8. Aturan bisnis

- **BR-01** [?] Keputusan "Berkas lengkap?": tepat satu dari jalur berikut yang diambil. Ya menuju "Kirim klaim ke penyelenggara jaminan kesehatan"; Tidak (bawaan) menuju "Minta karyawan melengkapi klaim". Kondisi belum ditentukan untuk: Ya.
- **BR-02** [?] Keputusan "Klaim diterima?": tepat satu dari jalur berikut yang diambil. Ya menuju "Catat hasil dan bayar sisa biaya bila ada"; Tidak (bawaan) menuju "Beri tahu karyawan: tidak diterima". Kondisi belum ditentukan untuk: Ya.

## 9. Notifikasi dan integrasi

- **INT-01** [?] Event pesan "Klaim diterima" menerima pesan (namanya perlu dikonfirmasi).
- **INT-02** [?] Langkah "Nilai klaim dan kirim hasilnya" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-03** [?] Langkah "Kirim klaim ke penyelenggara jaminan kesehatan" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-04** [?] Langkah "Minta karyawan melengkapi klaim" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-05** [?] Langkah "Terima hasil dari penyelenggara" menunggu pesan: salurannya perlu dikonfirmasi.
- **INT-06** [?] Langkah "Beri tahu karyawan: tidak diterima" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-07** "Kirim klaim ke penyelenggara jaminan kesehatan" (Perusahaan) mengirim pesan "Klaim" ke "Klaim diterima" (Penyelenggara jaminan kesehatan).
- **INT-08** "Nilai klaim dan kirim hasilnya" (Penyelenggara jaminan kesehatan) mengirim pesan "Hasil" ke "Terima hasil dari penyelenggara" (Perusahaan).

## 10. Kriteria penerimaan

- **AC-01** Diketahui proses dimulai di "Ada biaya kesehatan untuk diklaim"  
  Ketika jawaban untuk "Berkas lengkap?" adalah "Ya"  
  Dan jawaban untuk "Klaim diterima?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Ajukan klaim beserta bukti" → "Periksa berkas klaim" → "Kirim klaim ke penyelenggara jaminan kesehatan" → "Terima hasil dari penyelenggara" → "Catat hasil dan bayar sisa biaya bila ada"  
  Dan proses berakhir di "Klaim selesai"
- **AC-02** Diketahui proses dimulai di "Ada biaya kesehatan untuk diklaim"  
  Ketika jawaban untuk "Berkas lengkap?" adalah "Ya"  
  Dan jawaban untuk "Klaim diterima?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Ajukan klaim beserta bukti" → "Periksa berkas klaim" → "Kirim klaim ke penyelenggara jaminan kesehatan" → "Terima hasil dari penyelenggara" → "Beri tahu karyawan: tidak diterima"  
  Dan proses berakhir di "Klaim tidak diterima"
- **AC-03** Diketahui proses dimulai di "Ada biaya kesehatan untuk diklaim"  
  Ketika jawaban untuk "Berkas lengkap?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Ajukan klaim beserta bukti" → "Periksa berkas klaim" → "Minta karyawan melengkapi klaim"  
  Dan proses berakhir di "Klaim dikembalikan"
- **AC-04** Diketahui proses dimulai di "Klaim diterima"  
  Ketika proses berjalan lurus, tanpa keputusan  
  Maka langkah berikut dikerjakan dengan urutan ini: "Nilai klaim dan kirim hasilnya"  
  Dan proses berakhir di "Hasil terkirim"

## 11. Metrik keberhasilan

- [?] Metrik keberhasilan dan targetnya perlu dikonfirmasi.

## 12. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Ajukan klaim beserta bukti", "Periksa berkas klaim", "Catat hasil dan bayar sisa biaya bila ada". Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Minta karyawan melengkapi klaim" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Lewat saluran apa "Kirim klaim ke penyelenggara jaminan kesehatan" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Lewat saluran apa "Beri tahu karyawan: tidak diterima" mengirim pesannya, dan ke siapa?
- **Q-05** [?] Lewat saluran apa "Nilai klaim dan kirim hasilnya" mengirim pesannya, dan ke siapa?
- **Q-06** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 13. Asumsi

- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
