# Pengajuan cuti: spesifikasi kebutuhan perangkat lunak

## 1. Informasi dokumen

- **Judul:** Pengajuan cuti: spesifikasi kebutuhan perangkat lunak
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

- Dokumen ini menjelaskan kebutuhan proses "Pengajuan cuti".
- Karyawan mengajukan cuti. Atasan menyetujui atau menolak. Cuti lebih dari 5 hari juga perlu persetujuan HR, lalu HR memotong saldo cuti di HRIS.
- [?] Definisi, singkatan, dan rujukan perlu dikonfirmasi.

## 3. Deskripsi umum

- [?] Perspektif produk: posisi proses ini dalam lanskap sistem yang lebih luas perlu dikonfirmasi.
- Kelas pengguna: Karyawan
- Kelas pengguna: Atasan
- Kelas pengguna: HR
- [?] Lingkungan operasi (hosting, browser, perangkat) perlu dikonfirmasi.
- [?] Batasan (kebijakan, regulasi, tenggat) perlu dikonfirmasi.
- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

## 4. Antarmuka eksternal

- **INT-01** [?] Langkah "Beri tahu karyawan: ditolak" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-02** [?] Langkah otomatis "Potong saldo cuti di HRIS" memakai sistem eksternal: sistem dan antarmukanya perlu dikonfirmasi.
- **INT-03** [?] Langkah "Konfirmasi cuti ke karyawan" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-04** [?] Langkah "Beri tahu karyawan: ditolak HR" mengirim pesan: salurannya perlu dikonfirmasi.

## 5. Kebutuhan fungsional

- **FR-01** Sistem harus memungkinkan Karyawan isi form cuti.
- **FR-02** Sistem harus memungkinkan Atasan tinjau pengajuan.
- **FR-03** Sistem harus mengarahkan permintaan berdasarkan "Disetujui atasan?".
- **FR-04** Sistem harus mengarahkan permintaan berdasarkan "Lebih dari 5 hari?".
- **FR-05** Sistem harus mengirim pesan pada langkah "Beri tahu karyawan: ditolak".
- **FR-06** Sistem harus memungkinkan HR setujui cuti panjang.
- **FR-07** Sistem harus secara otomatis potong saldo cuti di HRIS.
- **FR-08** Sistem harus mengarahkan permintaan berdasarkan "Disetujui HR?".
- **FR-09** Sistem harus mengirim pesan pada langkah "Konfirmasi cuti ke karyawan".
- **FR-10** Sistem harus mengirim pesan pada langkah "Beri tahu karyawan: ditolak HR".

## 6. Aturan bisnis

- **BR-01** [?] Keputusan "Disetujui atasan?": tepat satu dari jalur berikut yang diambil. Ya menuju "Lebih dari 5 hari?"; Tidak (bawaan) menuju "Beri tahu karyawan: ditolak". Kondisi belum ditentukan untuk: Ya.
- **BR-02** [?] Keputusan "Lebih dari 5 hari?": tepat satu dari jalur berikut yang diambil. Ya menuju "Setujui cuti panjang"; Tidak (bawaan) menuju "Potong saldo cuti di HRIS". Kondisi belum ditentukan untuk: Ya.
- **BR-03** [?] Keputusan "Disetujui HR?": tepat satu dari jalur berikut yang diambil. Ya menuju "Potong saldo cuti di HRIS"; Tidak (bawaan) menuju "Beri tahu karyawan: ditolak HR". Kondisi belum ditentukan untuk: Ya.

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

## 11. Matriks keterlacakan

- **FR-01** Isi form cuti (Tipe: tugas pengguna; Lane: Karyawan; ID elemen: t\_form)
- **FR-02** Tinjau pengajuan (Tipe: tugas pengguna; Lane: Atasan; ID elemen: t\_review)
- **FR-03** Disetujui atasan? (Tipe: gateway eksklusif; Lane: Atasan; ID elemen: g\_ok)
- **FR-04** Lebih dari 5 hari? (Tipe: gateway eksklusif; Lane: Atasan; ID elemen: g\_long)
- **FR-05** Beri tahu karyawan: ditolak (Tipe: tugas kirim; Lane: Atasan; ID elemen: t\_reject\_mgr)
- **FR-06** Setujui cuti panjang (Tipe: tugas pengguna; Lane: HR; ID elemen: t\_hr)
- **FR-07** Potong saldo cuti di HRIS (Tipe: tugas layanan; Lane: HR; ID elemen: t\_deduct)
- **FR-08** Disetujui HR? (Tipe: gateway eksklusif; Lane: HR; ID elemen: g\_hr)
- **FR-09** Konfirmasi cuti ke karyawan (Tipe: tugas kirim; Lane: HR; ID elemen: t\_confirm)
- **FR-10** Beri tahu karyawan: ditolak HR (Tipe: tugas kirim; Lane: HR; ID elemen: t\_reject\_hr)
- **BR-01** Disetujui atasan? (Tipe: gateway eksklusif; Lane: Atasan; ID elemen: g\_ok)
- **BR-02** Lebih dari 5 hari? (Tipe: gateway eksklusif; Lane: Atasan; ID elemen: g\_long)
- **BR-03** Disetujui HR? (Tipe: gateway eksklusif; Lane: HR; ID elemen: g\_hr)
- **INT-01** Beri tahu karyawan: ditolak (Tipe: tugas kirim; Lane: Atasan; ID elemen: t\_reject\_mgr)
- **INT-02** Potong saldo cuti di HRIS (Tipe: tugas layanan; Lane: HR; ID elemen: t\_deduct)
- **INT-03** Konfirmasi cuti ke karyawan (Tipe: tugas kirim; Lane: HR; ID elemen: t\_confirm)
- **INT-04** Beri tahu karyawan: ditolak HR (Tipe: tugas kirim; Lane: HR; ID elemen: t\_reject\_hr)

## 12. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 13. Pertanyaan terbuka

- **Q-01** [?] Belum ada kondisi untuk keputusan berikut: "Lebih dari 5 hari?". Aturan apa yang menentukan masing-masing?
- **Q-02** [?] Belum ada formulir untuk User Task berikut: "Isi form cuti", "Tinjau pengajuan", "Setujui cuti panjang". Informasi apa yang dikumpulkan masing-masing?
- **Q-03** [?] Lewat saluran apa "Beri tahu karyawan: ditolak" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Lewat saluran apa "Beri tahu karyawan: ditolak HR" mengirim pesannya, dan ke siapa?
- **Q-05** [?] Sistem apa yang dipakai "Potong saldo cuti di HRIS", dan lewat antarmuka apa?
- **Q-06** [?] Lewat saluran apa "Konfirmasi cuti ke karyawan" mengirim pesannya, dan ke siapa?
- **Q-07** [?] Belum ada jalur galat untuk langkah otomatis berikut: "Potong saldo cuti di HRIS". Apa yang terjadi bila salah satunya gagal?
- **Q-08** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 14. Diagram

- Diagram "Pengajuan cuti" disertakan sebagai gambar pada ekspor Word dan PDF.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
