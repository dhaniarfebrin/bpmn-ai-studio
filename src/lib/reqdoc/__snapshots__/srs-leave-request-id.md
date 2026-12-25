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

## 4. Alur proses langkah demi langkah

### 1. Perlu cuti

- **Jenis:** start event
- **Lane:** Karyawan

- Berikutnya: 2. Isi form cuti

### 2. Isi form cuti

- **Jenis:** tugas pengguna
- **Lane:** Karyawan
- **Kebutuhan:** FR-01

- **FR-01** Sistem harus memungkinkan Karyawan isi form cuti.

- Berikutnya: 3. Tinjau pengajuan

- **Pertanyaan terbuka:** Q-02

### 3. Tinjau pengajuan

- **Jenis:** tugas pengguna
- **Lane:** Atasan
- **Kebutuhan:** FR-02

- **FR-02** Sistem harus memungkinkan Atasan tinjau pengajuan.

- Berikutnya: 4. Disetujui atasan?

- **Kriteria penerimaan:** AC-01, AC-02, AC-03, AC-04

### 4. Disetujui atasan?

- **Jenis:** gateway eksklusif
- **Lane:** Atasan
- **Kebutuhan:** FR-03, BR-01

- **FR-03** Sistem harus mengarahkan permintaan berdasarkan "Disetujui atasan?".
- **BR-01** [?] Keputusan "Disetujui atasan?": tepat satu dari jalur berikut yang diambil. Ya menuju "Lebih dari 5 hari?"; Tidak (bawaan) menuju "Beri tahu karyawan: ditolak". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 5. Lebih dari 5 hari?
- Jika "Tidak": 13. Beri tahu karyawan: ditolak

### 5. Lebih dari 5 hari?

- **Jenis:** gateway eksklusif
- **Lane:** Atasan
- **Dicapai lewat:** Dari 4. Disetujui atasan?, jawaban "Ya"
- **Kebutuhan:** FR-04, BR-02

- **FR-04** Sistem harus mengarahkan permintaan berdasarkan "Lebih dari 5 hari?".
- **BR-02** [?] Keputusan "Lebih dari 5 hari?": tepat satu dari jalur berikut yang diambil. Ya menuju "Setujui cuti panjang"; Tidak (bawaan) menuju "Potong saldo cuti di HRIS". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 6. Setujui cuti panjang
- Jika "Tidak": 8. Potong saldo cuti di HRIS

- **Pertanyaan terbuka:** Q-01

### 6. Setujui cuti panjang

- **Jenis:** tugas pengguna
- **Lane:** HR
- **Dicapai lewat:** Dari 5. Lebih dari 5 hari?, jawaban "Ya"
- **Kebutuhan:** FR-06

- **FR-06** Sistem harus memungkinkan HR setujui cuti panjang.

- Berikutnya: 7. Disetujui HR?

### 7. Disetujui HR?

- **Jenis:** gateway eksklusif
- **Lane:** HR
- **Kebutuhan:** FR-08, BR-03

- **FR-08** Sistem harus mengarahkan permintaan berdasarkan "Disetujui HR?".
- **BR-03** [?] Keputusan "Disetujui HR?": tepat satu dari jalur berikut yang diambil. Ya menuju "Potong saldo cuti di HRIS"; Tidak (bawaan) menuju "Beri tahu karyawan: ditolak HR". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 8. Potong saldo cuti di HRIS
- Jika "Tidak": 11. Beri tahu karyawan: ditolak HR

### 8. Potong saldo cuti di HRIS

- **Jenis:** tugas layanan
- **Lane:** HR
- **Dicapai lewat:** Dari 7. Disetujui HR?, jawaban "Ya"
- **Kebutuhan:** FR-07, INT-02

- **FR-07** Sistem harus secara otomatis potong saldo cuti di HRIS.
- **INT-02** [?] Langkah otomatis "Potong saldo cuti di HRIS" memakai sistem eksternal: sistem dan antarmukanya perlu dikonfirmasi.

- Berikutnya: 9. Konfirmasi cuti ke karyawan

- **Pertanyaan terbuka:** Q-05, Q-07

### 9. Konfirmasi cuti ke karyawan

- **Jenis:** tugas kirim
- **Lane:** HR
- **Kebutuhan:** FR-09, INT-03

- **FR-09** Sistem harus mengirim pesan pada langkah "Konfirmasi cuti ke karyawan".
- **INT-03** [?] Langkah "Konfirmasi cuti ke karyawan" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 10. Cuti disetujui

- **Pertanyaan terbuka:** Q-06

### 10. Cuti disetujui

- **Jenis:** end event
- **Lane:** Karyawan

### 11. Beri tahu karyawan: ditolak HR

- **Jenis:** tugas kirim
- **Lane:** HR
- **Dicapai lewat:** Dari 7. Disetujui HR?, jawaban "Tidak"
- **Kebutuhan:** FR-10, INT-04

- **FR-10** Sistem harus mengirim pesan pada langkah "Beri tahu karyawan: ditolak HR".
- **INT-04** [?] Langkah "Beri tahu karyawan: ditolak HR" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 12. Cuti ditolak

- **Pertanyaan terbuka:** Q-04

### 12. Cuti ditolak

- **Jenis:** end event
- **Lane:** Karyawan

### 13. Beri tahu karyawan: ditolak

- **Jenis:** tugas kirim
- **Lane:** Atasan
- **Dicapai lewat:** Dari 4. Disetujui atasan?, jawaban "Tidak"
- **Kebutuhan:** FR-05, INT-01

- **FR-05** Sistem harus mengirim pesan pada langkah "Beri tahu karyawan: ditolak".
- **INT-01** [?] Langkah "Beri tahu karyawan: ditolak" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: bergabung di 12. Cuti ditolak

- **Pertanyaan terbuka:** Q-03

### Kebutuhan tanpa langkah

- **Kebutuhan:** EVT-01, EXC-01

- **EVT-01** [?] Tidak ada timer, durasi, atau tenggat yang dimodelkan: waktu respons dan tenggat (SLA) perlu dikonfirmasi.
- **EXC-01** [?] Tidak ada penanganan error yang dimodelkan: apa yang terjadi saat sebuah langkah gagal perlu dikonfirmasi.

## 5. Kebutuhan data

- Belum ada yang dimodelkan untuk bagian ini.

## 6. Aturan bisnis

- Aturan bisnis tiap langkah ada di kartunya dalam alur proses.

## 7. Kebutuhan non-fungsional

- **NFR-01** [?] Kesesuaian fungsional: perlu dikonfirmasi. Kasus apa saja yang harus ditangani proses secara lengkap dan benar?
- **NFR-02** [?] Efisiensi kinerja: perlu dikonfirmasi. Seberapa cepat satu langkah harus merespons, dan berapa banyak permintaan yang diharapkan dalam satu periode?
- **NFR-03** [?] Kompatibilitas: perlu dikonfirmasi. Sistem lain apa yang harus bekerja sama dengan proses ini atau bertukar data dengannya?
- **NFR-04** [?] Kemudahan penggunaan: perlu dikonfirmasi. Siapa yang memakai layar-layarnya, di perangkat dan bahasa apa? Kebutuhan aksesibilitas apa yang berlaku?
- **NFR-05** [?] Keandalan dan ketersediaan: perlu dikonfirmasi. Kapan proses harus tersedia, dan apa yang boleh hilang bila proses berhenti?
- **NFR-06** [?] Keamanan dan akses: perlu dikonfirmasi. Siapa boleh mengerjakan langkah apa, dan data apa yang harus dilindungi atau dicatat dalam jejak audit?
- **NFR-07** [?] Kemudahan pemeliharaan: perlu dikonfirmasi. Siapa yang mengubah proses nanti, dan seberapa sering aturannya berubah?
- **NFR-08** [?] Fleksibilitas dan portabilitas: perlu dikonfirmasi. Di lingkungan apa proses harus berjalan, dan seberapa mudah proses harus beradaptasi?
- **NFR-09** [?] Keselamatan: perlu dikonfirmasi. Dapatkah hasil yang salah atau terlambat membahayakan orang atau harta benda? Batasan apa yang berlaku?

## 8. Kriteria penerimaan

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

## 9. Matriks keterlacakan

| Kebutuhan | Elemen | Tipe | Lane | ID elemen |
| --- | --- | --- | --- | --- |
| FR-01 | Isi form cuti | tugas pengguna | Karyawan | `t_form` |
| FR-02 | Tinjau pengajuan | tugas pengguna | Atasan | `t_review` |
| FR-03 | Disetujui atasan? | gateway eksklusif | Atasan | `g_ok` |
| FR-04 | Lebih dari 5 hari? | gateway eksklusif | Atasan | `g_long` |
| FR-05 | Beri tahu karyawan: ditolak | tugas kirim | Atasan | `t_reject_mgr` |
| FR-06 | Setujui cuti panjang | tugas pengguna | HR | `t_hr` |
| FR-07 | Potong saldo cuti di HRIS | tugas layanan | HR | `t_deduct` |
| FR-08 | Disetujui HR? | gateway eksklusif | HR | `g_hr` |
| FR-09 | Konfirmasi cuti ke karyawan | tugas kirim | HR | `t_confirm` |
| FR-10 | Beri tahu karyawan: ditolak HR | tugas kirim | HR | `t_reject_hr` |
| BR-01 | Disetujui atasan? | gateway eksklusif | Atasan | `g_ok` |
| BR-02 | Lebih dari 5 hari? | gateway eksklusif | Atasan | `g_long` |
| BR-03 | Disetujui HR? | gateway eksklusif | HR | `g_hr` |
| INT-01 | Beri tahu karyawan: ditolak | tugas kirim | Atasan | `t_reject_mgr` |
| INT-02 | Potong saldo cuti di HRIS | tugas layanan | HR | `t_deduct` |
| INT-03 | Konfirmasi cuti ke karyawan | tugas kirim | HR | `t_confirm` |
| INT-04 | Beri tahu karyawan: ditolak HR | tugas kirim | HR | `t_reject_hr` |

## 10. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 11. Pertanyaan terbuka

- **Q-01** [?] Belum ada kondisi untuk keputusan berikut: "Lebih dari 5 hari?". Aturan apa yang menentukan masing-masing?
- **Q-02** [?] Belum ada formulir untuk User Task berikut: "Isi form cuti", "Tinjau pengajuan", "Setujui cuti panjang". Informasi apa yang dikumpulkan masing-masing?
- **Q-03** [?] Lewat saluran apa "Beri tahu karyawan: ditolak" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Lewat saluran apa "Beri tahu karyawan: ditolak HR" mengirim pesannya, dan ke siapa?
- **Q-05** [?] Sistem apa yang dipakai "Potong saldo cuti di HRIS", dan lewat antarmuka apa?
- **Q-06** [?] Lewat saluran apa "Konfirmasi cuti ke karyawan" mengirim pesannya, dan ke siapa?
- **Q-07** [?] Belum ada jalur galat untuk langkah otomatis berikut: "Potong saldo cuti di HRIS". Apa yang terjadi bila salah satunya gagal?
- **Q-08** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 12. Diagram

- Diagram "Pengajuan cuti" disertakan sebagai gambar pada ekspor Word dan PDF.

## 13. Matriks tanggung jawab (RACI)

| ID | Tugas | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Isi form cuti | Karyawan |  |  |  |
| `RACI-02` [?] | Tinjau pengajuan | Atasan |  |  |  |
| `RACI-03` [?] | Beri tahu karyawan: ditolak | Atasan |  |  |  |
| `RACI-04` [?] | Setujui cuti panjang | HR |  |  |  |
| `RACI-05` [?] | Potong saldo cuti di HRIS | HR |  |  |  |
| `RACI-06` [?] | Konfirmasi cuti ke karyawan | HR |  |  |  |
| `RACI-07` [?] | Beri tahu karyawan: ditolak HR | HR |  |  |  |

- [?] "Isi form cuti" belum punya Accountable (orang atau peran).
- [?] "Tinjau pengajuan" belum punya Accountable (orang atau peran).
- [?] "Beri tahu karyawan: ditolak" belum punya Accountable (orang atau peran).
- [?] "Setujui cuti panjang" belum punya Accountable (orang atau peran).
- [?] "Potong saldo cuti di HRIS" belum punya Accountable (orang atau peran).
- [?] "Konfirmasi cuti ke karyawan" belum punya Accountable (orang atau peran).
- [?] "Beri tahu karyawan: ditolak HR" belum punya Accountable (orang atau peran).

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
