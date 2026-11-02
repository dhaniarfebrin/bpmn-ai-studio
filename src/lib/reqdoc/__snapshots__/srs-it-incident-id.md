# Insiden IT: spesifikasi kebutuhan perangkat lunak

## 1. Informasi dokumen

- **Judul:** Insiden IT: spesifikasi kebutuhan perangkat lunak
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

- Dokumen ini menjelaskan kebutuhan proses "Insiden IT".
- Pengguna melaporkan insiden IT dan helpdesk memeriksanya. Insiden mendesak langsung ke teknisi. Yang lain diselesaikan dengan langkah standar dan dieskalasi ke teknisi bila belum selesai dalam 4 jam.
- [?] Definisi, singkatan, dan rujukan perlu dikonfirmasi.

## 3. Deskripsi umum

- [?] Perspektif produk: posisi proses ini dalam lanskap sistem yang lebih luas perlu dikonfirmasi.
- Kelas pengguna: Pengguna
- Kelas pengguna: Helpdesk
- Kelas pengguna: Teknisi
- [?] Lingkungan operasi (hosting, browser, perangkat) perlu dikonfirmasi.
- [?] Batasan (kebijakan, regulasi, tenggat) perlu dikonfirmasi.
- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

## 4. Antarmuka eksternal

- **INT-01** [?] Langkah "Beri tahu pengguna: sudah teratasi" mengirim pesan: salurannya perlu dikonfirmasi.

## 5. Kebutuhan fungsional

- **FR-01** Sistem harus memungkinkan Pengguna laporkan masalah.
- **FR-02** Sistem harus memungkinkan Helpdesk catat dan periksa tiket.
- **FR-03** Sistem harus mengarahkan permintaan berdasarkan "Mendesak?".
- **FR-04** Sistem harus memungkinkan Teknisi perbaiki masalahnya.
- **FR-05** Sistem harus memungkinkan Helpdesk selesaikan dengan langkah standar.
- **FR-06** Sistem harus mengirim pesan pada langkah "Beri tahu pengguna: sudah teratasi".
- **FR-07** Sistem harus memungkinkan Helpdesk tutup tiket.

## 6. Aturan bisnis

- **BR-01** [?] Keputusan "Mendesak?": tepat satu dari jalur berikut yang diambil. Ya menuju "Perbaiki masalahnya"; Tidak (bawaan) menuju "Selesaikan dengan langkah standar". Kondisi belum ditentukan untuk: Ya.

## 7. Kebutuhan data

- Belum ada yang dimodelkan untuk bagian ini.

## 8. Kejadian, waktu, dan pengecualian

- **EXC-01** Event timer "Belum selesai dalam 4 jam" pada langkah "Selesaikan dengan langkah standar" menghentikan langkah itu. Waktu: PT4H. Langkah berikutnya: "Perbaiki masalahnya".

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

- **AC-01** Diketahui proses dimulai di "Masalah ditemukan"  
  Ketika jawaban untuk "Mendesak?" adalah "Ya"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Laporkan masalah" → "Catat dan periksa tiket" → "Perbaiki masalahnya" → "Beri tahu pengguna: sudah teratasi" → "Tutup tiket"  
  Dan proses berakhir di "Masalah teratasi"
- **AC-02** Diketahui proses dimulai di "Masalah ditemukan"  
  Ketika jawaban untuk "Mendesak?" adalah "Tidak"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Laporkan masalah" → "Catat dan periksa tiket" → "Selesaikan dengan langkah standar" → "Beri tahu pengguna: sudah teratasi" → "Tutup tiket"  
  Dan proses berakhir di "Masalah teratasi"

## 11. Matriks keterlacakan

- **FR-01** Laporkan masalah (Tipe: tugas pengguna; Lane: Pengguna; ID elemen: t\_report)
- **FR-02** Catat dan periksa tiket (Tipe: tugas pengguna; Lane: Helpdesk; ID elemen: t\_triage)
- **FR-03** Mendesak? (Tipe: gateway eksklusif; Lane: Helpdesk; ID elemen: g\_urgent)
- **FR-04** Perbaiki masalahnya (Tipe: tugas pengguna; Lane: Teknisi; ID elemen: t\_fix)
- **FR-05** Selesaikan dengan langkah standar (Tipe: tugas pengguna; Lane: Helpdesk; ID elemen: t\_solve)
- **FR-06** Beri tahu pengguna: sudah teratasi (Tipe: tugas kirim; Lane: Helpdesk; ID elemen: t\_notify)
- **FR-07** Tutup tiket (Tipe: tugas pengguna; Lane: Helpdesk; ID elemen: t\_close)
- **BR-01** Mendesak? (Tipe: gateway eksklusif; Lane: Helpdesk; ID elemen: g\_urgent)
- **INT-01** Beri tahu pengguna: sudah teratasi (Tipe: tugas kirim; Lane: Helpdesk; ID elemen: t\_notify)
- **EXC-01** Belum selesai dalam 4 jam (Tipe: boundary event; Lane: Helpdesk; ID elemen: b\_timer)

## 12. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 13. Pertanyaan terbuka

- **Q-01** [?] Belum ada formulir untuk User Task berikut: "Laporkan masalah", "Catat dan periksa tiket", "Selesaikan dengan langkah standar", "Perbaiki masalahnya", "Tutup tiket". Informasi apa yang dikumpulkan masing-masing?
- **Q-02** [?] Lewat saluran apa "Beri tahu pengguna: sudah teratasi" mengirim pesannya, dan ke siapa?

## 14. Diagram

- Diagram "Insiden IT" disertakan sebagai gambar pada ekspor Word dan PDF.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
