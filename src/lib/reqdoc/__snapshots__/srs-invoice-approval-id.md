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

## 4. Antarmuka eksternal

- **INT-01** [?] Langkah "Kembalikan tagihan ke pemasok" mengirim pesan: salurannya perlu dikonfirmasi.

## 5. Kebutuhan fungsional

- **FR-01** Sistem harus memungkinkan Staf keuangan cocokkan tagihan dengan pesanan pembelian.
- **FR-02** Sistem harus mengarahkan permintaan berdasarkan "Tagihan sudah benar?".
- **FR-03** Sistem harus memungkinkan Kepala departemen setujui tagihan.
- **FR-04** Sistem harus mengirim pesan pada langkah "Kembalikan tagihan ke pemasok".
- **FR-05** Sistem harus mengarahkan permintaan berdasarkan "Disetujui?".
- **FR-06** Sistem harus mengarahkan permintaan berdasarkan "Nominal melebihi batas?".
- **FR-07** Sistem harus memungkinkan Manajer keuangan tinjau untuk persetujuan akhir.
- **FR-08** Sistem harus memungkinkan Staf keuangan jadwalkan pembayaran.
- **FR-09** Sistem harus mengarahkan permintaan berdasarkan "Disetujui manajer keuangan?".

## 6. Aturan bisnis

- **BR-01** [?] Keputusan "Tagihan sudah benar?": tepat satu dari jalur berikut yang diambil. Ya menuju "Setujui tagihan"; Tidak (bawaan) menuju "Kembalikan tagihan ke pemasok". Kondisi belum ditentukan untuk: Ya.
- **BR-02** [?] Keputusan "Disetujui?": tepat satu dari jalur berikut yang diambil. Ya menuju "Nominal melebihi batas?"; Tidak (bawaan) menuju "Kembalikan tagihan ke pemasok". Kondisi belum ditentukan untuk: Ya.
- **BR-03** [?] Keputusan "Nominal melebihi batas?": tepat satu dari jalur berikut yang diambil. Ya menuju "Tinjau untuk persetujuan akhir"; Tidak (bawaan) menuju "Jadwalkan pembayaran". Kondisi belum ditentukan untuk: Ya.
- **BR-04** [?] Keputusan "Disetujui manajer keuangan?": tepat satu dari jalur berikut yang diambil. Ya menuju "Jadwalkan pembayaran"; Tidak (bawaan) menuju "Kembalikan tagihan ke pemasok". Kondisi belum ditentukan untuk: Ya.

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

## 11. Matriks keterlacakan

- **FR-01** Cocokkan tagihan dengan pesanan pembelian (Tipe: tugas pengguna; Lane: Staf keuangan; ID elemen: t\_check)
- **FR-02** Tagihan sudah benar? (Tipe: gateway eksklusif; Lane: Staf keuangan; ID elemen: g\_match)
- **FR-03** Setujui tagihan (Tipe: tugas pengguna; Lane: Kepala departemen; ID elemen: t\_approve)
- **FR-04** Kembalikan tagihan ke pemasok (Tipe: tugas kirim; Lane: Staf keuangan; ID elemen: t\_return)
- **FR-05** Disetujui? (Tipe: gateway eksklusif; Lane: Kepala departemen; ID elemen: g\_approved)
- **FR-06** Nominal melebihi batas? (Tipe: gateway eksklusif; Lane: Staf keuangan; ID elemen: g\_limit)
- **FR-07** Tinjau untuk persetujuan akhir (Tipe: tugas pengguna; Lane: Manajer keuangan; ID elemen: t\_final)
- **FR-08** Jadwalkan pembayaran (Tipe: tugas pengguna; Lane: Staf keuangan; ID elemen: t\_pay)
- **FR-09** Disetujui manajer keuangan? (Tipe: gateway eksklusif; Lane: Manajer keuangan; ID elemen: g\_final)
- **BR-01** Tagihan sudah benar? (Tipe: gateway eksklusif; Lane: Staf keuangan; ID elemen: g\_match)
- **BR-02** Disetujui? (Tipe: gateway eksklusif; Lane: Kepala departemen; ID elemen: g\_approved)
- **BR-03** Nominal melebihi batas? (Tipe: gateway eksklusif; Lane: Staf keuangan; ID elemen: g\_limit)
- **BR-04** Disetujui manajer keuangan? (Tipe: gateway eksklusif; Lane: Manajer keuangan; ID elemen: g\_final)
- **INT-01** Kembalikan tagihan ke pemasok (Tipe: tugas kirim; Lane: Staf keuangan; ID elemen: t\_return)

## 12. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 13. Pertanyaan terbuka

- **Q-01** [?] Belum ada kondisi untuk keputusan berikut: "Nominal melebihi batas?". Aturan apa yang menentukan masing-masing?
- **Q-02** [?] Belum ada formulir untuk User Task berikut: "Cocokkan tagihan dengan pesanan pembelian", "Setujui tagihan", "Tinjau untuk persetujuan akhir", "Jadwalkan pembayaran". Informasi apa yang dikumpulkan masing-masing?
- **Q-03** [?] Lewat saluran apa "Kembalikan tagihan ke pemasok" mengirim pesannya, dan ke siapa?
- **Q-04** [?] Belum ada tenggat atau timer. Apa yang terjadi bila suatu langkah tidak selesai tepat waktu?

## 14. Diagram

- Diagram "Persetujuan tagihan" disertakan sebagai gambar pada ekspor Word dan PDF.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
