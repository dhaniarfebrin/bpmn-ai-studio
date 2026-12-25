# Klaim BPJS karyawan: spesifikasi kebutuhan perangkat lunak

## 1. Informasi dokumen

- **Judul:** Klaim BPJS karyawan: spesifikasi kebutuhan perangkat lunak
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

- Dokumen ini menjelaskan kebutuhan proses "Klaim BPJS karyawan".
- Karyawan mengajukan klaim kesehatan beserta bukti. HR memeriksa berkas dan mengirim klaim ke penyelenggara jaminan kesehatan, lalu mencatat hasilnya dan membayar sisa biaya bila ada. Contoh saja, bukan persyaratan hukum.
- [?] Definisi, singkatan, dan rujukan perlu dikonfirmasi.

## 3. Deskripsi umum

- [?] Perspektif produk: posisi proses ini dalam lanskap sistem yang lebih luas perlu dikonfirmasi.
- Kelas pengguna: Karyawan (di Perusahaan)
- Kelas pengguna: HR (di Perusahaan)
- Kelas pengguna: Penyelenggara jaminan kesehatan (di Penyelenggara jaminan kesehatan)
- [?] Lingkungan operasi (hosting, browser, perangkat) perlu dikonfirmasi.
- [?] Batasan (kebijakan, regulasi, tenggat) perlu dikonfirmasi.
- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

## 4. Alur proses langkah demi langkah

### 1. Ada biaya kesehatan untuk diklaim

- **Jenis:** start event
- **Lane:** Karyawan

- Berikutnya: 2. Ajukan klaim beserta bukti

### 2. Ajukan klaim beserta bukti

- **Jenis:** tugas pengguna
- **Lane:** Karyawan
- **Kebutuhan:** FR-01

- **FR-01** Sistem harus memungkinkan Karyawan ajukan klaim beserta bukti.

- Berikutnya: 3. Periksa berkas klaim

- **Pertanyaan terbuka:** Q-01

### 3. Periksa berkas klaim

- **Jenis:** tugas pengguna
- **Lane:** HR
- **Kebutuhan:** FR-03

- **FR-03** Sistem harus memungkinkan HR periksa berkas klaim.

- Berikutnya: 4. Berkas lengkap?

- **Kriteria penerimaan:** AC-01, AC-02, AC-03

### 4. Berkas lengkap?

- **Jenis:** gateway eksklusif
- **Lane:** HR
- **Kebutuhan:** FR-04, BR-01

- **FR-04** Sistem harus mengarahkan permintaan berdasarkan "Berkas lengkap?".
- **BR-01** [?] Keputusan "Berkas lengkap?": tepat satu dari jalur berikut yang diambil. Ya menuju "Kirim klaim ke penyelenggara jaminan kesehatan"; Tidak (bawaan) menuju "Minta karyawan melengkapi klaim". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 5. Kirim klaim ke penyelenggara jaminan kesehatan
- Jika "Tidak": 12. Minta karyawan melengkapi klaim

### 5. Kirim klaim ke penyelenggara jaminan kesehatan

- **Jenis:** tugas kirim
- **Lane:** HR
- **Dicapai lewat:** Dari 4. Berkas lengkap?, jawaban "Ya"
- **Kebutuhan:** FR-05, INT-03, INT-07

- **FR-05** Sistem harus mengirim pesan pada langkah "Kirim klaim ke penyelenggara jaminan kesehatan".
- **INT-03** [?] Langkah "Kirim klaim ke penyelenggara jaminan kesehatan" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-07** "Kirim klaim ke penyelenggara jaminan kesehatan" (Perusahaan) mengirim pesan "Klaim" ke "Klaim diterima" (Penyelenggara jaminan kesehatan).

- Berikutnya: 6. Terima hasil dari penyelenggara

- **Pertanyaan terbuka:** Q-03

### 6. Terima hasil dari penyelenggara

- **Jenis:** tugas terima
- **Lane:** HR
- **Kebutuhan:** FR-07, INT-05

- **FR-07** Sistem harus menunggu pesan pada langkah "Terima hasil dari penyelenggara".
- **INT-05** [?] Langkah "Terima hasil dari penyelenggara" menunggu pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 7. Klaim diterima?

### 7. Klaim diterima?

- **Jenis:** gateway eksklusif
- **Lane:** HR
- **Kebutuhan:** FR-08, BR-02

- **FR-08** Sistem harus mengarahkan permintaan berdasarkan "Klaim diterima?".
- **BR-02** [?] Keputusan "Klaim diterima?": tepat satu dari jalur berikut yang diambil. Ya menuju "Catat hasil dan bayar sisa biaya bila ada"; Tidak (bawaan) menuju "Beri tahu karyawan: tidak diterima". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 8. Catat hasil dan bayar sisa biaya bila ada
- Jika "Tidak": 10. Beri tahu karyawan: tidak diterima

### 8. Catat hasil dan bayar sisa biaya bila ada

- **Jenis:** tugas pengguna
- **Lane:** HR
- **Dicapai lewat:** Dari 7. Klaim diterima?, jawaban "Ya"
- **Kebutuhan:** FR-09

- **FR-09** Sistem harus memungkinkan HR catat hasil dan bayar sisa biaya bila ada.

- Berikutnya: 9. Klaim selesai

### 9. Klaim selesai

- **Jenis:** end event
- **Lane:** HR

### 10. Beri tahu karyawan: tidak diterima

- **Jenis:** tugas kirim
- **Lane:** HR
- **Dicapai lewat:** Dari 7. Klaim diterima?, jawaban "Tidak"
- **Kebutuhan:** FR-10, INT-06

- **FR-10** Sistem harus mengirim pesan pada langkah "Beri tahu karyawan: tidak diterima".
- **INT-06** [?] Langkah "Beri tahu karyawan: tidak diterima" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 11. Klaim tidak diterima

- **Pertanyaan terbuka:** Q-04

### 11. Klaim tidak diterima

- **Jenis:** end event
- **Lane:** Karyawan

### 12. Minta karyawan melengkapi klaim

- **Jenis:** tugas kirim
- **Lane:** HR
- **Dicapai lewat:** Dari 4. Berkas lengkap?, jawaban "Tidak"
- **Kebutuhan:** FR-06, INT-04

- **FR-06** Sistem harus mengirim pesan pada langkah "Minta karyawan melengkapi klaim".
- **INT-04** [?] Langkah "Minta karyawan melengkapi klaim" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 13. Klaim dikembalikan

- **Pertanyaan terbuka:** Q-02

### 13. Klaim dikembalikan

- **Jenis:** end event
- **Lane:** Karyawan

### 14. Klaim diterima

- **Jenis:** start event, pesan
- **Lane:** Penyelenggara jaminan kesehatan
- **Kebutuhan:** INT-01

- **INT-01** [?] Event pesan "Klaim diterima" menerima pesan (namanya perlu dikonfirmasi).

- Berikutnya: 15. Nilai klaim dan kirim hasilnya

- **Kriteria penerimaan:** AC-04

### 15. Nilai klaim dan kirim hasilnya

- **Jenis:** tugas kirim
- **Lane:** Penyelenggara jaminan kesehatan
- **Kebutuhan:** FR-02, INT-02, INT-08

- **FR-02** Sistem harus mengirim pesan pada langkah "Nilai klaim dan kirim hasilnya".
- **INT-02** [?] Langkah "Nilai klaim dan kirim hasilnya" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-08** "Nilai klaim dan kirim hasilnya" (Penyelenggara jaminan kesehatan) mengirim pesan "Hasil" ke "Terima hasil dari penyelenggara" (Perusahaan).

- Berikutnya: 16. Hasil terkirim

- **Pertanyaan terbuka:** Q-05

### 16. Hasil terkirim

- **Jenis:** end event
- **Lane:** Penyelenggara jaminan kesehatan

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

## 9. Matriks keterlacakan

| Kebutuhan | Elemen | Tipe | Lane | ID elemen |
| --- | --- | --- | --- | --- |
| FR-01 | Ajukan klaim beserta bukti | tugas pengguna | Karyawan | `t_submit` |
| FR-02 | Nilai klaim dan kirim hasilnya | tugas kirim | Penyelenggara jaminan kesehatan | `s_process` |
| FR-03 | Periksa berkas klaim | tugas pengguna | HR | `t_check` |
| FR-04 | Berkas lengkap? | gateway eksklusif | HR | `g_ok` |
| FR-05 | Kirim klaim ke penyelenggara jaminan kesehatan | tugas kirim | HR | `t_forward` |
| FR-06 | Minta karyawan melengkapi klaim | tugas kirim | HR | `t_return` |
| FR-07 | Terima hasil dari penyelenggara | tugas terima | HR | `t_wait` |
| FR-08 | Klaim diterima? | gateway eksklusif | HR | `g_result` |
| FR-09 | Catat hasil dan bayar sisa biaya bila ada | tugas pengguna | HR | `t_settle` |
| FR-10 | Beri tahu karyawan: tidak diterima | tugas kirim | HR | `t_notify` |
| BR-01 | Berkas lengkap? | gateway eksklusif | HR | `g_ok` |
| BR-02 | Klaim diterima? | gateway eksklusif | HR | `g_result` |
| INT-01 | Klaim diterima | start event | Penyelenggara jaminan kesehatan | `s_start` |
| INT-02 | Nilai klaim dan kirim hasilnya | tugas kirim | Penyelenggara jaminan kesehatan | `s_process` |
| INT-03 | Kirim klaim ke penyelenggara jaminan kesehatan | tugas kirim | HR | `t_forward` |
| INT-04 | Minta karyawan melengkapi klaim | tugas kirim | HR | `t_return` |
| INT-05 | Terima hasil dari penyelenggara | tugas terima | HR | `t_wait` |
| INT-06 | Beri tahu karyawan: tidak diterima | tugas kirim | HR | `t_notify` |
| INT-07 | Kirim klaim ke penyelenggara jaminan kesehatan | tugas kirim | HR | `t_forward` |
| INT-08 | Nilai klaim dan kirim hasilnya | tugas kirim | Penyelenggara jaminan kesehatan | `s_process` |

## 10. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 11. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Ajukan klaim beserta bukti", "Periksa berkas klaim", "Catat hasil dan bayar sisa biaya bila ada". Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Minta karyawan melengkapi klaim" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Lewat saluran apa "Kirim klaim ke penyelenggara jaminan kesehatan" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Lewat saluran apa "Beri tahu karyawan: tidak diterima" mengirim pesannya, dan ke siapa?
- **Q-05** [?] Lewat saluran apa "Nilai klaim dan kirim hasilnya" mengirim pesannya, dan ke siapa?
- **Q-06** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 12. Diagram

- Diagram "Klaim BPJS karyawan" disertakan sebagai gambar pada ekspor Word dan PDF.

## 13. Matriks tanggung jawab (RACI)

| ID | Tugas | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Ajukan klaim beserta bukti | Karyawan |  |  |  |
| `RACI-02` [?] | Nilai klaim dan kirim hasilnya | Penyelenggara jaminan kesehatan |  |  |  |
| `RACI-03` [?] | Periksa berkas klaim | HR |  |  |  |
| `RACI-04` [?] | Kirim klaim ke penyelenggara jaminan kesehatan | HR |  |  |  |
| `RACI-05` [?] | Minta karyawan melengkapi klaim | HR |  |  |  |
| `RACI-06` [?] | Terima hasil dari penyelenggara | HR |  |  |  |
| `RACI-07` [?] | Catat hasil dan bayar sisa biaya bila ada | HR |  |  |  |
| `RACI-08` [?] | Beri tahu karyawan: tidak diterima | HR |  |  |  |

- [?] "Ajukan klaim beserta bukti" belum punya Accountable (orang atau peran).
- [?] "Nilai klaim dan kirim hasilnya" belum punya Accountable (orang atau peran).
- [?] "Periksa berkas klaim" belum punya Accountable (orang atau peran).
- [?] "Kirim klaim ke penyelenggara jaminan kesehatan" belum punya Accountable (orang atau peran).
- [?] "Minta karyawan melengkapi klaim" belum punya Accountable (orang atau peran).
- [?] "Terima hasil dari penyelenggara" belum punya Accountable (orang atau peran).
- [?] "Catat hasil dan bayar sisa biaya bila ada" belum punya Accountable (orang atau peran).
- [?] "Beri tahu karyawan: tidak diterima" belum punya Accountable (orang atau peran).

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
