# Perizinan: spesifikasi kebutuhan perangkat lunak

## 1. Informasi dokumen

- **Judul:** Perizinan: spesifikasi kebutuhan perangkat lunak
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

- Dokumen ini menjelaskan kebutuhan proses "Perizinan".
- Pemohon mengajukan izin. Loket layanan memeriksa berkas, pemeriksa menilai permohonan, tabel keputusan menentukan apakah pemeriksa atau pimpinan yang memutuskan, lalu pemohon diberi tahu jawabannya. Contoh saja, bukan persyaratan hukum.
- [?] Definisi, singkatan, dan rujukan perlu dikonfirmasi.

## 3. Deskripsi umum

- [?] Perspektif produk: posisi proses ini dalam lanskap sistem yang lebih luas perlu dikonfirmasi.
- Kelas pengguna: Pemohon
- Kelas pengguna: Loket layanan
- Kelas pengguna: Pemeriksa
- Kelas pengguna: Pimpinan
- [?] Lingkungan operasi (hosting, browser, perangkat) perlu dikonfirmasi.
- [?] Batasan (kebijakan, regulasi, tenggat) perlu dikonfirmasi.
- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

## 4. Alur proses langkah demi langkah

### 1. Perlu izin

- **Jenis:** start event
- **Lane:** Pemohon

- Berikutnya: 2. Isi permohonan

### 2. Isi permohonan

- **Jenis:** tugas pengguna
- **Lane:** Pemohon
- **Kebutuhan:** FR-01

- **FR-01** Sistem harus memungkinkan Pemohon isi permohonan.

- Berikutnya: 3. Periksa kelengkapan berkas

- **Pertanyaan terbuka:** Q-01

### 3. Periksa kelengkapan berkas

- **Jenis:** tugas pengguna
- **Lane:** Loket layanan
- **Kebutuhan:** FR-02

- **FR-02** Sistem harus memungkinkan Loket layanan periksa kelengkapan berkas.

- Berikutnya: 4. Berkas lengkap?

- **Kriteria penerimaan:** AC-01, AC-02, AC-03, AC-04, AC-05

### 4. Berkas lengkap?

- **Jenis:** gateway eksklusif
- **Lane:** Loket layanan
- **Kebutuhan:** FR-03, BR-01

- **FR-03** Sistem harus mengarahkan permintaan berdasarkan "Berkas lengkap?".
- **BR-01** [?] Keputusan "Berkas lengkap?": tepat satu dari jalur berikut yang diambil. Ya menuju "Nilai permohonan"; Tidak (bawaan) menuju "Minta pemohon melengkapi berkas". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 5. Nilai permohonan
- Jika "Tidak": 15. Minta pemohon melengkapi berkas

### 5. Nilai permohonan

- **Jenis:** tugas pengguna
- **Lane:** Pemeriksa
- **Dicapai lewat:** Dari 4. Berkas lengkap?, jawaban "Ya"
- **Kebutuhan:** FR-04

- **FR-04** Sistem harus memungkinkan Pemeriksa nilai permohonan.

- Berikutnya: 6. Rekomendasi?

### 6. Rekomendasi?

- **Jenis:** gateway eksklusif
- **Lane:** Pemeriksa
- **Kebutuhan:** FR-06, BR-02

- **FR-06** Sistem harus mengarahkan permintaan berdasarkan "Rekomendasi?".
- **BR-02** [?] Keputusan "Rekomendasi?": tepat satu dari jalur berikut yang diambil. Setujui menuju "Periksa siapa yang memutuskan"; Tolak (bawaan) menuju "Beri tahu pemohon: ditolak". Kondisi belum ditentukan untuk: Setujui.

- Jika "Setujui": 7. Periksa siapa yang memutuskan
- Jika "Tolak": 13. Beri tahu pemohon: ditolak

### 7. Periksa siapa yang memutuskan

- **Jenis:** tugas aturan bisnis
- **Lane:** Pemeriksa
- **Dicapai lewat:** Dari 6. Rekomendasi?, jawaban "Setujui"
- **Kebutuhan:** FR-07

- **FR-07** Sistem harus mengevaluasi keputusan pada langkah "Periksa siapa yang memutuskan" secara otomatis.
- [?] Langkah "Periksa siapa yang memutuskan" merujuk keputusan "reviewRoute", tetapi tidak ada tabel keputusan.

- Berikutnya: 8. Siapa yang memutuskan?

- **Pertanyaan terbuka:** Q-06

### 8. Siapa yang memutuskan?

- **Jenis:** gateway eksklusif
- **Lane:** Pemeriksa
- **Kebutuhan:** FR-09, BR-03

- **FR-09** Sistem harus mengarahkan permintaan berdasarkan "Siapa yang memutuskan?".
- **BR-03** [?] Keputusan "Siapa yang memutuskan?": tepat satu dari jalur berikut yang diambil. Pimpinan memutuskan menuju "Putuskan permohonan"; Pemeriksa dapat memutuskan (bawaan) menuju "Terbitkan izin dan beri tahu pemohon". Kondisi belum ditentukan untuk: Pimpinan memutuskan.

- Jika "Pimpinan memutuskan": 9. Putuskan permohonan
- Jika "Pemeriksa dapat memutuskan": 11. Terbitkan izin dan beri tahu pemohon

### 9. Putuskan permohonan

- **Jenis:** tugas pengguna
- **Lane:** Pimpinan
- **Dicapai lewat:** Dari 8. Siapa yang memutuskan?, jawaban "Pimpinan memutuskan"
- **Kebutuhan:** FR-10

- **FR-10** Sistem harus memungkinkan Pimpinan putuskan permohonan.

- Berikutnya: 10. Disetujui pimpinan?

### 10. Disetujui pimpinan?

- **Jenis:** gateway eksklusif
- **Lane:** Pimpinan
- **Kebutuhan:** FR-12, BR-04

- **FR-12** Sistem harus mengarahkan permintaan berdasarkan "Disetujui pimpinan?".
- **BR-04** [?] Keputusan "Disetujui pimpinan?": tepat satu dari jalur berikut yang diambil. Ya menuju "Terbitkan izin dan beri tahu pemohon"; Tidak (bawaan) menuju "Beri tahu pemohon: ditolak". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 11. Terbitkan izin dan beri tahu pemohon
- Jika "Tidak": 13. Beri tahu pemohon: ditolak

### 11. Terbitkan izin dan beri tahu pemohon

- **Jenis:** tugas kirim
- **Lane:** Loket layanan
- **Dicapai lewat:** Dari 10. Disetujui pimpinan?, jawaban "Ya"
- **Kebutuhan:** FR-11, INT-03

- **FR-11** Sistem harus mengirim pesan pada langkah "Terbitkan izin dan beri tahu pemohon".
- **INT-03** [?] Langkah "Terbitkan izin dan beri tahu pemohon" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 12. Izin terbit

- **Pertanyaan terbuka:** Q-03

### 12. Izin terbit

- **Jenis:** end event
- **Lane:** Loket layanan

### 13. Beri tahu pemohon: ditolak

- **Jenis:** tugas kirim
- **Lane:** Loket layanan
- **Dicapai lewat:** Dari 10. Disetujui pimpinan?, jawaban "Tidak"
- **Kebutuhan:** FR-08, INT-02

- **FR-08** Sistem harus mengirim pesan pada langkah "Beri tahu pemohon: ditolak".
- **INT-02** [?] Langkah "Beri tahu pemohon: ditolak" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 14. Permohonan ditolak

- **Pertanyaan terbuka:** Q-04

### 14. Permohonan ditolak

- **Jenis:** end event
- **Lane:** Pemohon

### 15. Minta pemohon melengkapi berkas

- **Jenis:** tugas kirim
- **Lane:** Loket layanan
- **Dicapai lewat:** Dari 4. Berkas lengkap?, jawaban "Tidak"
- **Kebutuhan:** FR-05, INT-01

- **FR-05** Sistem harus mengirim pesan pada langkah "Minta pemohon melengkapi berkas".
- **INT-01** [?] Langkah "Minta pemohon melengkapi berkas" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 16. Permohonan dikembalikan

- **Pertanyaan terbuka:** Q-02

### 16. Permohonan dikembalikan

- **Jenis:** end event
- **Lane:** Pemohon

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

## 9. Matriks keterlacakan

| Kebutuhan | Elemen | Tipe | Lane | ID elemen |
| --- | --- | --- | --- | --- |
| FR-01 | Isi permohonan | tugas pengguna | Pemohon | `t_apply` |
| FR-02 | Periksa kelengkapan berkas | tugas pengguna | Loket layanan | `t_check` |
| FR-03 | Berkas lengkap? | gateway eksklusif | Loket layanan | `g_complete` |
| FR-04 | Nilai permohonan | tugas pengguna | Pemeriksa | `t_review` |
| FR-05 | Minta pemohon melengkapi berkas | tugas kirim | Loket layanan | `t_incomplete` |
| FR-06 | Rekomendasi? | gateway eksklusif | Pemeriksa | `g_rec` |
| FR-07 | Periksa siapa yang memutuskan | tugas aturan bisnis | Pemeriksa | `t_route` |
| FR-08 | Beri tahu pemohon: ditolak | tugas kirim | Loket layanan | `t_refuse` |
| FR-09 | Siapa yang memutuskan? | gateway eksklusif | Pemeriksa | `g_route` |
| FR-10 | Putuskan permohonan | tugas pengguna | Pimpinan | `t_head` |
| FR-11 | Terbitkan izin dan beri tahu pemohon | tugas kirim | Loket layanan | `t_issue` |
| FR-12 | Disetujui pimpinan? | gateway eksklusif | Pimpinan | `g_head` |
| BR-01 | Berkas lengkap? | gateway eksklusif | Loket layanan | `g_complete` |
| BR-02 | Rekomendasi? | gateway eksklusif | Pemeriksa | `g_rec` |
| BR-03 | Siapa yang memutuskan? | gateway eksklusif | Pemeriksa | `g_route` |
| BR-04 | Disetujui pimpinan? | gateway eksklusif | Pimpinan | `g_head` |
| INT-01 | Minta pemohon melengkapi berkas | tugas kirim | Loket layanan | `t_incomplete` |
| INT-02 | Beri tahu pemohon: ditolak | tugas kirim | Loket layanan | `t_refuse` |
| INT-03 | Terbitkan izin dan beri tahu pemohon | tugas kirim | Loket layanan | `t_issue` |

## 10. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 11. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Isi permohonan", "Periksa kelengkapan berkas", "Nilai permohonan", "Putuskan permohonan". Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Minta pemohon melengkapi berkas" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Lewat saluran apa "Terbitkan izin dan beri tahu pemohon" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Lewat saluran apa "Beri tahu pemohon: ditolak" mengirim pesannya, dan ke siapa?
- **Q-05** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?
- **Q-06** [?] Business rule task "Periksa siapa yang memutuskan" menunjuk ke keputusan "reviewRoute" yang tidak ada. Keputusan mana yang dijalankannya?

## 12. Diagram

- Diagram "Perizinan" disertakan sebagai gambar pada ekspor Word dan PDF.

## 13. Matriks tanggung jawab (RACI)

| ID | Tugas | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Isi permohonan | Pemohon |  |  |  |
| `RACI-02` [?] | Periksa kelengkapan berkas | Loket layanan |  |  |  |
| `RACI-03` [?] | Nilai permohonan | Pemeriksa |  |  |  |
| `RACI-04` [?] | Minta pemohon melengkapi berkas | Loket layanan |  |  |  |
| `RACI-05` [?] | Periksa siapa yang memutuskan | Pemeriksa |  |  |  |
| `RACI-06` [?] | Beri tahu pemohon: ditolak | Loket layanan |  |  |  |
| `RACI-07` [?] | Putuskan permohonan | Pimpinan |  |  |  |
| `RACI-08` [?] | Terbitkan izin dan beri tahu pemohon | Loket layanan |  |  |  |

- [?] "Isi permohonan" belum punya Accountable (orang atau peran).
- [?] "Periksa kelengkapan berkas" belum punya Accountable (orang atau peran).
- [?] "Nilai permohonan" belum punya Accountable (orang atau peran).
- [?] "Minta pemohon melengkapi berkas" belum punya Accountable (orang atau peran).
- [?] "Periksa siapa yang memutuskan" belum punya Accountable (orang atau peran).
- [?] "Beri tahu pemohon: ditolak" belum punya Accountable (orang atau peran).
- [?] "Putuskan permohonan" belum punya Accountable (orang atau peran).
- [?] "Terbitkan izin dan beri tahu pemohon" belum punya Accountable (orang atau peran).

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
