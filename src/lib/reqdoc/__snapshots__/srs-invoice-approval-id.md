# Persetujuan tagihan: spesifikasi kebutuhan perangkat lunak

## 1. Informasi dokumen

- **Judul:** Persetujuan tagihan: spesifikasi kebutuhan perangkat lunak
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

- Dokumen ini menjelaskan kebutuhan proses "Persetujuan tagihan".
- Staf keuangan mencocokkan tagihan pemasok dengan pesanan pembelian. Kepala departemen menyetujuinya. Nominal di atas batas juga perlu manajer keuangan, yang bisa menyetujui atau menolak, lalu pembayaran dijadwalkan. Tagihan yang salah atau ditolak dikembalikan ke pemasok.
- [?] Definisi, singkatan, dan rujukan perlu dikonfirmasi.

## 3. Deskripsi umum

- [?] Perspektif produk: posisi proses ini dalam lanskap sistem yang lebih luas perlu dikonfirmasi.
- Kelas pengguna: Staf keuangan
- Kelas pengguna: Kepala departemen
- Kelas pengguna: Manajer keuangan
- [?] Lingkungan operasi (hosting, browser, perangkat) perlu dikonfirmasi.
- [?] Batasan (kebijakan, regulasi, tenggat) perlu dikonfirmasi.
- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

## 4. Alur proses langkah demi langkah

### 1. Tagihan diterima

- **Jenis:** start event
- **Lane:** Staf keuangan

- Berikutnya: 2. Cocokkan tagihan dengan pesanan pembelian

### 2. Cocokkan tagihan dengan pesanan pembelian

- **Jenis:** tugas pengguna
- **Lane:** Staf keuangan
- **Kebutuhan:** FR-01

- **FR-01** Sistem harus memungkinkan Staf keuangan cocokkan tagihan dengan pesanan pembelian.

- Berikutnya: 3. Tagihan sudah benar?

- **Kriteria penerimaan:** AC-01, AC-02, AC-03, AC-04, AC-05
- **Pertanyaan terbuka:** Q-02

### 3. Tagihan sudah benar?

- **Jenis:** gateway eksklusif
- **Lane:** Staf keuangan
- **Kebutuhan:** FR-02, BR-01

- **FR-02** Sistem harus mengarahkan permintaan berdasarkan "Tagihan sudah benar?".
- **BR-01** [?] Keputusan "Tagihan sudah benar?": tepat satu dari jalur berikut yang diambil. Ya menuju "Setujui tagihan"; Tidak (bawaan) menuju "Kembalikan tagihan ke pemasok". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 4. Setujui tagihan
- Jika "Tidak": 11. Kembalikan tagihan ke pemasok

### 4. Setujui tagihan

- **Jenis:** tugas pengguna
- **Lane:** Kepala departemen
- **Dicapai lewat:** Dari 3. Tagihan sudah benar?, jawaban "Ya"
- **Kebutuhan:** FR-03

- **FR-03** Sistem harus memungkinkan Kepala departemen setujui tagihan.

- Berikutnya: 5. Disetujui?

### 5. Disetujui?

- **Jenis:** gateway eksklusif
- **Lane:** Kepala departemen
- **Kebutuhan:** FR-05, BR-02

- **FR-05** Sistem harus mengarahkan permintaan berdasarkan "Disetujui?".
- **BR-02** [?] Keputusan "Disetujui?": tepat satu dari jalur berikut yang diambil. Ya menuju "Nominal melebihi batas?"; Tidak (bawaan) menuju "Kembalikan tagihan ke pemasok". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 6. Nominal melebihi batas?
- Jika "Tidak": 11. Kembalikan tagihan ke pemasok

### 6. Nominal melebihi batas?

- **Jenis:** gateway eksklusif
- **Lane:** Staf keuangan
- **Dicapai lewat:** Dari 5. Disetujui?, jawaban "Ya"
- **Kebutuhan:** FR-06, BR-03

- **FR-06** Sistem harus mengarahkan permintaan berdasarkan "Nominal melebihi batas?".
- **BR-03** [?] Keputusan "Nominal melebihi batas?": tepat satu dari jalur berikut yang diambil. Ya menuju "Tinjau untuk persetujuan akhir"; Tidak (bawaan) menuju "Jadwalkan pembayaran". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 7. Tinjau untuk persetujuan akhir
- Jika "Tidak": 9. Jadwalkan pembayaran

- **Pertanyaan terbuka:** Q-01

### 7. Tinjau untuk persetujuan akhir

- **Jenis:** tugas pengguna
- **Lane:** Manajer keuangan
- **Dicapai lewat:** Dari 6. Nominal melebihi batas?, jawaban "Ya"
- **Kebutuhan:** FR-07

- **FR-07** Sistem harus memungkinkan Manajer keuangan tinjau untuk persetujuan akhir.

- Berikutnya: 8. Disetujui manajer keuangan?

### 8. Disetujui manajer keuangan?

- **Jenis:** gateway eksklusif
- **Lane:** Manajer keuangan
- **Kebutuhan:** FR-09, BR-04

- **FR-09** Sistem harus mengarahkan permintaan berdasarkan "Disetujui manajer keuangan?".
- **BR-04** [?] Keputusan "Disetujui manajer keuangan?": tepat satu dari jalur berikut yang diambil. Ya menuju "Jadwalkan pembayaran"; Tidak (bawaan) menuju "Kembalikan tagihan ke pemasok". Kondisi belum ditentukan untuk: Ya.

- Jika "Ya": 9. Jadwalkan pembayaran
- Jika "Tidak": 11. Kembalikan tagihan ke pemasok

### 9. Jadwalkan pembayaran

- **Jenis:** tugas pengguna
- **Lane:** Staf keuangan
- **Dicapai lewat:** Dari 8. Disetujui manajer keuangan?, jawaban "Ya"
- **Kebutuhan:** FR-08

- **FR-08** Sistem harus memungkinkan Staf keuangan jadwalkan pembayaran.

- Berikutnya: 10. Tagihan dibayar

### 10. Tagihan dibayar

- **Jenis:** end event
- **Lane:** Staf keuangan

### 11. Kembalikan tagihan ke pemasok

- **Jenis:** tugas kirim
- **Lane:** Staf keuangan
- **Dicapai lewat:** Dari 8. Disetujui manajer keuangan?, jawaban "Tidak"
- **Kebutuhan:** FR-04, INT-01

- **FR-04** Sistem harus mengirim pesan pada langkah "Kembalikan tagihan ke pemasok".
- **INT-01** [?] Langkah "Kembalikan tagihan ke pemasok" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 12. Tagihan dikembalikan

- **Pertanyaan terbuka:** Q-03

### 12. Tagihan dikembalikan

- **Jenis:** end event
- **Lane:** Staf keuangan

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

## 9. Matriks keterlacakan

| Kebutuhan | Elemen | Tipe | Lane | ID elemen |
| --- | --- | --- | --- | --- |
| FR-01 | Cocokkan tagihan dengan pesanan pembelian | tugas pengguna | Staf keuangan | `t_check` |
| FR-02 | Tagihan sudah benar? | gateway eksklusif | Staf keuangan | `g_match` |
| FR-03 | Setujui tagihan | tugas pengguna | Kepala departemen | `t_approve` |
| FR-04 | Kembalikan tagihan ke pemasok | tugas kirim | Staf keuangan | `t_return` |
| FR-05 | Disetujui? | gateway eksklusif | Kepala departemen | `g_approved` |
| FR-06 | Nominal melebihi batas? | gateway eksklusif | Staf keuangan | `g_limit` |
| FR-07 | Tinjau untuk persetujuan akhir | tugas pengguna | Manajer keuangan | `t_final` |
| FR-08 | Jadwalkan pembayaran | tugas pengguna | Staf keuangan | `t_pay` |
| FR-09 | Disetujui manajer keuangan? | gateway eksklusif | Manajer keuangan | `g_final` |
| BR-01 | Tagihan sudah benar? | gateway eksklusif | Staf keuangan | `g_match` |
| BR-02 | Disetujui? | gateway eksklusif | Kepala departemen | `g_approved` |
| BR-03 | Nominal melebihi batas? | gateway eksklusif | Staf keuangan | `g_limit` |
| BR-04 | Disetujui manajer keuangan? | gateway eksklusif | Manajer keuangan | `g_final` |
| INT-01 | Kembalikan tagihan ke pemasok | tugas kirim | Staf keuangan | `t_return` |

## 10. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 11. Pertanyaan terbuka

- **Q-01** [?] Belum ada kondisi untuk keputusan berikut: "Nominal melebihi batas?". Aturan apa yang menentukan masing-masing?
- **Q-02** [?] Belum ada formulir untuk User Task berikut: "Cocokkan tagihan dengan pesanan pembelian", "Setujui tagihan", "Tinjau untuk persetujuan akhir", "Jadwalkan pembayaran". Informasi apa yang dikumpulkan masing-masing?
- **Q-03** [?] Lewat saluran apa "Kembalikan tagihan ke pemasok" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 12. Diagram

- Diagram "Persetujuan tagihan" disertakan sebagai gambar pada ekspor Word dan PDF.

## 13. Matriks tanggung jawab (RACI)

| ID | Tugas | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Cocokkan tagihan dengan pesanan pembelian | Staf keuangan |  |  |  |
| `RACI-02` [?] | Setujui tagihan | Kepala departemen |  |  |  |
| `RACI-03` [?] | Kembalikan tagihan ke pemasok | Staf keuangan |  |  |  |
| `RACI-04` [?] | Tinjau untuk persetujuan akhir | Manajer keuangan |  |  |  |
| `RACI-05` [?] | Jadwalkan pembayaran | Staf keuangan |  |  |  |

- [?] "Cocokkan tagihan dengan pesanan pembelian" belum punya Accountable (orang atau peran).
- [?] "Setujui tagihan" belum punya Accountable (orang atau peran).
- [?] "Kembalikan tagihan ke pemasok" belum punya Accountable (orang atau peran).
- [?] "Tinjau untuk persetujuan akhir" belum punya Accountable (orang atau peran).
- [?] "Jadwalkan pembayaran" belum punya Accountable (orang atau peran).

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
