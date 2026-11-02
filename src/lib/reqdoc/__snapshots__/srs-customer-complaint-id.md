# Keluhan pelanggan: spesifikasi kebutuhan perangkat lunak

## 1. Informasi dokumen

- **Judul:** Keluhan pelanggan: spesifikasi kebutuhan perangkat lunak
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

- Dokumen ini menjelaskan kebutuhan proses "Keluhan pelanggan".
- Layanan pelanggan mencatat keluhan dan mencoba menyelesaikannya langsung. Jika tidak bisa, supervisor menyelidiki, Operasional memperbaiki masalah bila keluhan valid, lalu pelanggan diberi tahu hasilnya.
- [?] Definisi, singkatan, dan rujukan perlu dikonfirmasi.

## 3. Deskripsi umum

- [?] Perspektif produk: posisi proses ini dalam lanskap sistem yang lebih luas perlu dikonfirmasi.
- Kelas pengguna: Layanan pelanggan
- Kelas pengguna: Supervisor
- Kelas pengguna: Operasional
- [?] Lingkungan operasi (hosting, browser, perangkat) perlu dikonfirmasi.
- [?] Batasan (kebijakan, regulasi, tenggat) perlu dikonfirmasi.
- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

## 4. Antarmuka eksternal

- **INT-01** [?] Langkah "Sampaikan hasil ke pelanggan" mengirim pesan: salurannya perlu dikonfirmasi.

## 5. Kebutuhan fungsional

- **FR-01** Sistem harus memungkinkan Layanan pelanggan catat keluhan.
- **FR-02** Sistem harus mengarahkan permintaan berdasarkan "Bisa diselesaikan langsung?".
- **FR-03** Sistem harus memungkinkan Layanan pelanggan selesaikan bersama pelanggan.
- **FR-04** Sistem harus memungkinkan Supervisor selidiki keluhan.
- **FR-05** Sistem harus memungkinkan Layanan pelanggan tutup tiket.
- **FR-06** Sistem harus mengarahkan permintaan berdasarkan "Keluhan valid?".
- **FR-07** Sistem harus memungkinkan Operasional perbaiki masalahnya.
- **FR-08** Sistem harus mengirim pesan pada langkah "Sampaikan hasil ke pelanggan".

## 6. Aturan bisnis

- **BR-01** [?] Keputusan "Bisa diselesaikan langsung?": tepat satu dari jalur berikut yang diambil. Ya menuju "Selesaikan bersama pelanggan"; Tidak (bawaan) menuju "Selidiki keluhan". Kondisi belum ditentukan untuk: Ya.
- **BR-02** [?] Keputusan "Keluhan valid?": tepat satu dari jalur berikut yang diambil. Ya menuju "Perbaiki masalahnya"; Tidak (bawaan) menuju "Sampaikan hasil ke pelanggan". Kondisi belum ditentukan untuk: Ya.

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

- **AC-01** Diketahui proses dimulai di "Keluhan masuk"  
  Ketika jawaban untuk "Bisa diselesaikan langsung?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Catat keluhan" → "Selesaikan bersama pelanggan" → "Tutup tiket"  
  Dan proses berakhir di "Keluhan selesai"
- **AC-02** Diketahui proses dimulai di "Keluhan masuk"  
  Ketika jawaban untuk "Bisa diselesaikan langsung?" adalah "Tidak"  
  Dan jawaban untuk "Keluhan valid?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Catat keluhan" → "Selidiki keluhan" → "Perbaiki masalahnya" → "Sampaikan hasil ke pelanggan" → "Tutup tiket"  
  Dan proses berakhir di "Keluhan selesai"
- **AC-03** Diketahui proses dimulai di "Keluhan masuk"  
  Ketika jawaban untuk "Bisa diselesaikan langsung?" adalah "Tidak"  
  Dan jawaban untuk "Keluhan valid?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Catat keluhan" → "Selidiki keluhan" → "Sampaikan hasil ke pelanggan" → "Tutup tiket"  
  Dan proses berakhir di "Keluhan selesai"

## 11. Matriks keterlacakan

- **FR-01** Catat keluhan (Tipe: tugas pengguna; Lane: Layanan pelanggan; ID elemen: t\_log)
- **FR-02** Bisa diselesaikan langsung? (Tipe: gateway eksklusif; Lane: Layanan pelanggan; ID elemen: g\_quick)
- **FR-03** Selesaikan bersama pelanggan (Tipe: tugas pengguna; Lane: Layanan pelanggan; ID elemen: t\_solve)
- **FR-04** Selidiki keluhan (Tipe: tugas pengguna; Lane: Supervisor; ID elemen: t\_investigate)
- **FR-05** Tutup tiket (Tipe: tugas pengguna; Lane: Layanan pelanggan; ID elemen: t\_close)
- **FR-06** Keluhan valid? (Tipe: gateway eksklusif; Lane: Supervisor; ID elemen: g\_valid)
- **FR-07** Perbaiki masalahnya (Tipe: tugas pengguna; Lane: Operasional; ID elemen: t\_fix)
- **FR-08** Sampaikan hasil ke pelanggan (Tipe: tugas kirim; Lane: Layanan pelanggan; ID elemen: t\_inform)
- **BR-01** Bisa diselesaikan langsung? (Tipe: gateway eksklusif; Lane: Layanan pelanggan; ID elemen: g\_quick)
- **BR-02** Keluhan valid? (Tipe: gateway eksklusif; Lane: Supervisor; ID elemen: g\_valid)
- **INT-01** Sampaikan hasil ke pelanggan (Tipe: tugas kirim; Lane: Layanan pelanggan; ID elemen: t\_inform)

## 12. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 13. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Catat keluhan", "Selesaikan bersama pelanggan", "Selidiki keluhan", "Perbaiki masalahnya", "Tutup tiket". Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Sampaikan hasil ke pelanggan" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 14. Diagram

- Diagram "Keluhan pelanggan" disertakan sebagai gambar pada ekspor Word dan PDF.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
