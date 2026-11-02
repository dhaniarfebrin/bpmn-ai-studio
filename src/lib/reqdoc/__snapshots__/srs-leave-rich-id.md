# Leave request: spesifikasi kebutuhan perangkat lunak

## 1. Informasi dokumen

- **Judul:** Leave request: spesifikasi kebutuhan perangkat lunak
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

- Dokumen ini menjelaskan kebutuhan proses "Leave request".
- An employee files a leave request. The manager approves or rejects it. Leave of more than 5 days also needs HR approval, and then HR deducts the leave balance in the HRIS.
- Tujuan: Employees ask for leave and get a recorded decision.
- [?] Definisi, singkatan, dan rujukan perlu dikonfirmasi.

## 3. Deskripsi umum

- [?] Perspektif produk: posisi proses ini dalam lanskap sistem yang lebih luas perlu dikonfirmasi.
- Kelas pengguna: Employee
- Kelas pengguna: Manager
- Kelas pengguna: HR
- [?] Lingkungan operasi (hosting, browser, perangkat) perlu dikonfirmasi.
- [?] Batasan (kebijakan, regulasi, tenggat) perlu dikonfirmasi.
- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

## 4. Antarmuka eksternal

- **UI-01** Layar "Leave request" untuk langkah "Fill in leave form", dikerjakan oleh Employee.
  - Tentang: Tell us when you will be away.
  - Employee name: Teks singkat, wajib diisi; minimal 2 karakter; maksimal 80 karakter.
  - Leave type: Dropdown, wajib diisi; pilihan: Annual, Sick.
  - Start date: Tanggal, wajib diisi; tidak sebelum besok.
  - Days: Angka, wajib diisi; minimal 1; maksimal 30.
  - Reason: Paragraf, opsional; tampil hanya jika "Leave type" adalah "Annual".
- **UI-02** Layar "Review leave request" untuk langkah "Review request", dikerjakan oleh Manager.
  - Employee name: Ditampilkan dari langkah sebelumnya (dari langkah "Fill in leave form").
  - Days: Ditampilkan dari langkah sebelumnya (dari langkah "Fill in leave form").
  - Decision: Satu pilihan, wajib diisi; pilihan: Approve, Reject.
  - Comment: Paragraf, opsional; maksimal 500 karakter.
- **UI-03** Layar "Approve long leave" untuk langkah "Approve long leave", dikerjakan oleh HR.
  - HR decision: Dropdown, wajib diisi; pilihan: Approve, Reject.
  - Remarks: Paragraf, opsional.
- **INT-01** Langkah "Notify employee: rejected" mengirim pesan melalui Email.
- **INT-02** Langkah "Remind manager" mengirim pesan melalui Email.
- **INT-03** Langkah otomatis "Deduct leave balance in HRIS" memakai sistem HRIS.
- **INT-04** [?] Langkah "Confirm leave to employee" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-05** [?] Langkah "Notify employee: rejected by HR" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-06** [?] Langkah "Alert HR: balance not updated" mengirim pesan: salurannya perlu dikonfirmasi.

## 5. Kebutuhan fungsional

- **FR-01** Sistem harus memungkinkan Employee fill in leave form.
- **FR-02** Sistem harus mengevaluasi keputusan pada langkah "Check leave entitlement" secara otomatis.
- **FR-03** Sistem harus memungkinkan Manager review request.
- **FR-04** Sistem harus mengarahkan permintaan berdasarkan "Approved by manager?".
- **FR-05** Sistem harus mengarahkan permintaan berdasarkan "More than 5 days?".
- **FR-06** Sistem harus mengirim pesan pada langkah "Notify employee: rejected".
- **FR-07** Sistem harus mengirim pesan pada langkah "Remind manager".
- **FR-08** Sistem harus memungkinkan HR approve long leave.
- **FR-09** Sistem harus secara otomatis deduct leave balance in HRIS.
- **FR-10** Sistem harus mengarahkan permintaan berdasarkan "Approved by HR?".
- **FR-11** Sistem harus mengirim pesan pada langkah "Confirm leave to employee".
- **FR-12** Sistem harus mengirim pesan pada langkah "Notify employee: rejected by HR".
- **FR-13** Sistem harus mengirim pesan pada langkah "Alert HR: balance not updated".

## 6. Aturan bisnis

- **BR-01** Keputusan "Approved by manager?": tepat satu dari jalur berikut yang diambil. Yes (managerDecision = approved) menuju "More than 5 days?"; No (bawaan) menuju "Notify employee: rejected".
- **BR-02** Keputusan "More than 5 days?": tepat satu dari jalur berikut yang diambil. Yes (days \> 5) menuju "Approve long leave"; No (bawaan) menuju "Deduct leave balance in HRIS".
- **BR-03** [?] Keputusan "Approved by HR?": tepat satu dari jalur berikut yang diambil. Yes menuju "Deduct leave balance in HRIS"; No (bawaan) menuju "Notify employee: rejected by HR". Kondisi belum ditentukan untuk: Yes.
- Tabel keputusan "Leave approval": tepat satu aturan yang cocok. Masukan: Leave type, Days. Keluaran: Route. Juga membutuhkan: Days. Dipakai oleh: Check leave entitlement.
- **BR-04** Jika Leave type: "annual"; Days: \<= 5, maka Route: "manager".
- **BR-05** Jika Leave type: "annual"; Days: \> 5, maka Route: "hr".
- **BR-06** Jika Leave type: "sick", maka Route: "manager". Catatan: Sick leave needs no HR step..
- Langkah "Check leave entitlement" mengevaluasi keputusan "Leave approval".

## 7. Kebutuhan data

- **DATA-01** Employee name (employeeName): Teks, wajib diisi. Dikumpulkan di: Fill in leave form. Validasi: minimal 2 karakter; maksimal 80 karakter. Ditampilkan di: Review request (nilai dari Fill in leave form).
- **DATA-02** Leave type (leaveType): Satu pilihan dari daftar, wajib diisi. Dikumpulkan di: Fill in leave form. Pilihan: Annual, Sick.
- **DATA-03** Start date (startDate): Tanggal, wajib diisi. Dikumpulkan di: Fill in leave form. Validasi: tidak sebelum besok.
- **DATA-04** Days (days): Angka, wajib diisi. Dikumpulkan di: Fill in leave form. Validasi: minimal 1; maksimal 30. Ditampilkan di: Review request (nilai dari Fill in leave form), Approve long leave (nilai dari Fill in leave form).
- **DATA-05** Reason (reason): Teks, opsional. Dikumpulkan di: Fill in leave form.
- **DATA-06** Decision (managerDecision): Satu pilihan dari daftar, wajib diisi. Dikumpulkan di: Review request. Pilihan: Approve, Reject.
- **DATA-07** Comment (managerComment): Teks, opsional. Dikumpulkan di: Review request. Validasi: maksimal 500 karakter.
- **DATA-08** HR decision (hrDecision): Satu pilihan dari daftar, wajib diisi. Dikumpulkan di: Approve long leave. Pilihan: Approve, Reject.
- **DATA-09** Remarks (hrRemarks): Teks, opsional. Dikumpulkan di: Approve long leave.

## 8. Kejadian, waktu, dan pengecualian

- **EXC-01** Event timer "Manager silent for 2 days" pada langkah "Review request" tidak menghentikan langkah itu. Waktu: P2D. Langkah berikutnya: "Remind manager".
- **EXC-02** Event error "HRIS update failed" pada langkah "Deduct leave balance in HRIS" menghentikan langkah itu. Kode: HRIS\_UPDATE. Langkah berikutnya: "Alert HR: balance not updated".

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

- **AC-01** Diketahui proses dimulai di "Need time off"  
  Ketika jawaban untuk "Approved by manager?" adalah "Yes"  
  Dan jawaban untuk "More than 5 days?" adalah "Yes"  
  Dan jawaban untuk "Approved by HR?" adalah "Yes"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Fill in leave form" → "Check leave entitlement" → "Review request" → "Approve long leave" → "Deduct leave balance in HRIS" → "Confirm leave to employee"  
  Dan proses berakhir di "Leave approved"
- **AC-02** Diketahui proses dimulai di "Need time off"  
  Ketika jawaban untuk "Approved by manager?" adalah "Yes"  
  Dan jawaban untuk "More than 5 days?" adalah "Yes"  
  Dan jawaban untuk "Approved by HR?" adalah "No"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Fill in leave form" → "Check leave entitlement" → "Review request" → "Approve long leave" → "Notify employee: rejected by HR"  
  Dan proses berakhir di "Leave rejected"
- **AC-03** Diketahui proses dimulai di "Need time off"  
  Ketika jawaban untuk "Approved by manager?" adalah "Yes"  
  Dan jawaban untuk "More than 5 days?" adalah "No"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Fill in leave form" → "Check leave entitlement" → "Review request" → "Deduct leave balance in HRIS" → "Confirm leave to employee"  
  Dan proses berakhir di "Leave approved"
- **AC-04** Diketahui proses dimulai di "Need time off"  
  Ketika jawaban untuk "Approved by manager?" adalah "No"  
  Maka langkah berikut dikerjakan dengan urutan ini: "Fill in leave form" → "Check leave entitlement" → "Review request" → "Notify employee: rejected"  
  Dan proses berakhir di "Leave rejected"

## 11. Matriks keterlacakan

- **FR-01** Fill in leave form (Tipe: tugas pengguna; Lane: Employee; ID elemen: t\_form)
- **FR-02** Check leave entitlement (Tipe: tugas aturan bisnis; Lane: HR; ID elemen: t\_rules)
- **FR-03** Review request (Tipe: tugas pengguna; Lane: Manager; ID elemen: t\_review)
- **FR-04** Approved by manager? (Tipe: gateway eksklusif; Lane: Manager; ID elemen: g\_ok)
- **FR-05** More than 5 days? (Tipe: gateway eksklusif; Lane: Manager; ID elemen: g\_long)
- **FR-06** Notify employee: rejected (Tipe: tugas kirim; Lane: Manager; ID elemen: t\_reject\_mgr)
- **FR-07** Remind manager (Tipe: tugas kirim; Lane: Manager; ID elemen: t\_remind)
- **FR-08** Approve long leave (Tipe: tugas pengguna; Lane: HR; ID elemen: t\_hr)
- **FR-09** Deduct leave balance in HRIS (Tipe: tugas layanan; Lane: HR; ID elemen: t\_deduct)
- **FR-10** Approved by HR? (Tipe: gateway eksklusif; Lane: HR; ID elemen: g\_hr)
- **FR-11** Confirm leave to employee (Tipe: tugas kirim; Lane: HR; ID elemen: t\_confirm)
- **FR-12** Notify employee: rejected by HR (Tipe: tugas kirim; Lane: HR; ID elemen: t\_reject\_hr)
- **FR-13** Alert HR: balance not updated (Tipe: tugas kirim; Lane: HR; ID elemen: t\_alert)
- **BR-01** Approved by manager? (Tipe: gateway eksklusif; Lane: Manager; ID elemen: g\_ok)
- **BR-02** More than 5 days? (Tipe: gateway eksklusif; Lane: Manager; ID elemen: g\_long)
- **BR-03** Approved by HR? (Tipe: gateway eksklusif; Lane: HR; ID elemen: g\_hr)
- **UI-01** Fill in leave form (Tipe: tugas pengguna; Lane: Employee; ID elemen: t\_form)
- **UI-02** Review request (Tipe: tugas pengguna; Lane: Manager; ID elemen: t\_review)
- **UI-03** Approve long leave (Tipe: tugas pengguna; Lane: HR; ID elemen: t\_hr)
- **INT-01** Notify employee: rejected (Tipe: tugas kirim; Lane: Manager; ID elemen: t\_reject\_mgr)
- **INT-02** Remind manager (Tipe: tugas kirim; Lane: Manager; ID elemen: t\_remind)
- **INT-03** Deduct leave balance in HRIS (Tipe: tugas layanan; Lane: HR; ID elemen: t\_deduct)
- **INT-04** Confirm leave to employee (Tipe: tugas kirim; Lane: HR; ID elemen: t\_confirm)
- **INT-05** Notify employee: rejected by HR (Tipe: tugas kirim; Lane: HR; ID elemen: t\_reject\_hr)
- **INT-06** Alert HR: balance not updated (Tipe: tugas kirim; Lane: HR; ID elemen: t\_alert)
- **EXC-01** Manager silent for 2 days (Tipe: boundary event; Lane: Manager; ID elemen: b\_wait)
- **EXC-02** HRIS update failed (Tipe: boundary event; Lane: HR; ID elemen: b\_fail)

## 12. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 13. Pertanyaan terbuka

- **Q-01** [?] Lewat saluran apa "Notify employee: rejected by HR" mengirim pesannya, dan ke siapa?
- **Q-02** [?] Lewat saluran apa "Alert HR: balance not updated" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Lewat saluran apa "Confirm leave to employee" mengirim pesannya, dan ke siapa?

## 14. Diagram

- Diagram "Leave request" disertakan sebagai gambar pada ekspor Word dan PDF.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
