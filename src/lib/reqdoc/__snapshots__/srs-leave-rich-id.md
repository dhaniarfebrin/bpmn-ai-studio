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

## 4. Alur proses langkah demi langkah

### 1. Need time off

- **Jenis:** start event
- **Lane:** Employee

- Berikutnya: 2. Fill in leave form

### 2. Fill in leave form

- **Jenis:** tugas pengguna
- **Lane:** Employee
- **Kebutuhan:** FR-01, UI-01, DATA-01, DATA-02, DATA-03, DATA-04, DATA-05

- **FR-01** Sistem harus memungkinkan Employee fill in leave form.
- **UI-01** Layar "Leave request" untuk langkah "Fill in leave form", dikerjakan oleh Employee.
  - Tentang: Tell us when you will be away.

| Isian | Tipe | Wajib | Validasi | Ditampilkan jika | Catatan |
| --- | --- | --- | --- | --- | --- |
| Employee name | Teks singkat | wajib diisi | minimal 2 karakter; maksimal 80 karakter |  |  |
| Leave type | Dropdown | wajib diisi |  |  | pilihan: Annual, Sick |
| Start date | Tanggal | wajib diisi | tidak sebelum besok |  |  |
| Days | Angka | wajib diisi | minimal 1; maksimal 30 |  |  |
| Reason | Paragraf | opsional |  | tampil hanya jika "Leave type" adalah "Annual" |  |

- Berikutnya: 3. Check leave entitlement

### 3. Check leave entitlement

- **Jenis:** tugas aturan bisnis
- **Lane:** HR
- **Kebutuhan:** FR-02

- **FR-02** Sistem harus mengevaluasi keputusan pada langkah "Check leave entitlement" secara otomatis.
- Tabel keputusan "Leave approval": tepat satu aturan yang cocok. Masukan: Leave type, Days. Keluaran: Route. Juga membutuhkan: Days. Dipakai oleh: Check leave entitlement.

| Aturan | Leave type | Days | Route | Catatan |
| --- | --- | --- | --- | --- |
| BR-04 | "annual" | \<= 5 | "manager" |  |
| BR-05 | "annual" | \> 5 | "hr" |  |
| BR-06 | "sick" |  | "manager" | Sick leave needs no HR step. |

- Langkah "Check leave entitlement" mengevaluasi keputusan "Leave approval".

- Berikutnya: 4. Review request

### 4. Review request

- **Jenis:** tugas pengguna
- **Lane:** Manager
- **Kebutuhan:** FR-03, UI-02, EXC-01, DATA-01, DATA-04, DATA-06, DATA-07

- **FR-03** Sistem harus memungkinkan Manager review request.
- **UI-02** Layar "Review leave request" untuk langkah "Review request", dikerjakan oleh Manager.

| Isian | Tipe | Wajib | Validasi | Ditampilkan jika | Catatan |
| --- | --- | --- | --- | --- | --- |
| Employee name | Ditampilkan dari langkah sebelumnya |  |  |  | dari langkah "Fill in leave form" |
| Days | Ditampilkan dari langkah sebelumnya |  |  |  | dari langkah "Fill in leave form" |
| Decision | Satu pilihan | wajib diisi |  |  | pilihan: Approve, Reject |
| Comment | Paragraf | opsional | maksimal 500 karakter |  |  |

- **EXC-01** Event timer "Manager silent for 2 days" pada langkah "Review request" tidak menghentikan langkah itu. Waktu: P2D. Langkah berikutnya: "Remind manager".

- Berikutnya: 5. Approved by manager?
- Pada "Manager silent for 2 days": 17. Remind manager

- **Kriteria penerimaan:** AC-01, AC-02, AC-03, AC-04

### 5. Approved by manager?

- **Jenis:** gateway eksklusif
- **Lane:** Manager
- **Kebutuhan:** FR-04, BR-01

- **FR-04** Sistem harus mengarahkan permintaan berdasarkan "Approved by manager?".
- **BR-01** Keputusan "Approved by manager?": tepat satu dari jalur berikut yang diambil. Yes (managerDecision = approved) menuju "More than 5 days?"; No (bawaan) menuju "Notify employee: rejected".

- Jika "Yes": 6. More than 5 days?
- Jika "No": 16. Notify employee: rejected

### 6. More than 5 days?

- **Jenis:** gateway eksklusif
- **Lane:** Manager
- **Dicapai lewat:** Dari 5. Approved by manager?, jawaban "Yes"
- **Kebutuhan:** FR-05, BR-02

- **FR-05** Sistem harus mengarahkan permintaan berdasarkan "More than 5 days?".
- **BR-02** Keputusan "More than 5 days?": tepat satu dari jalur berikut yang diambil. Yes (days \> 5) menuju "Approve long leave"; No (bawaan) menuju "Deduct leave balance in HRIS".

- Jika "Yes": 7. Approve long leave
- Jika "No": 9. Deduct leave balance in HRIS

### 7. Approve long leave

- **Jenis:** tugas pengguna
- **Lane:** HR
- **Dicapai lewat:** Dari 6. More than 5 days?, jawaban "Yes"
- **Kebutuhan:** FR-08, UI-03, DATA-04, DATA-08, DATA-09

- **FR-08** Sistem harus memungkinkan HR approve long leave.
- **UI-03** Layar "Approve long leave" untuk langkah "Approve long leave", dikerjakan oleh HR.

| Isian | Tipe | Wajib | Validasi | Ditampilkan jika | Catatan |
| --- | --- | --- | --- | --- | --- |
| Days | Ditampilkan dari langkah sebelumnya |  |  |  | dari langkah "Fill in leave form" |
| HR decision | Dropdown | wajib diisi |  |  | pilihan: Approve, Reject |
| Remarks | Paragraf | opsional |  |  |  |

- Berikutnya: 8. Approved by HR?

### 8. Approved by HR?

- **Jenis:** gateway eksklusif
- **Lane:** HR
- **Kebutuhan:** FR-10, BR-03

- **FR-10** Sistem harus mengarahkan permintaan berdasarkan "Approved by HR?".
- **BR-03** [?] Keputusan "Approved by HR?": tepat satu dari jalur berikut yang diambil. Yes menuju "Deduct leave balance in HRIS"; No (bawaan) menuju "Notify employee: rejected by HR". Kondisi belum ditentukan untuk: Yes.

- Jika "Yes": 9. Deduct leave balance in HRIS
- Jika "No": 14. Notify employee: rejected by HR

### 9. Deduct leave balance in HRIS

- **Jenis:** tugas layanan
- **Lane:** HR
- **Dicapai lewat:** Dari 8. Approved by HR?, jawaban "Yes"
- **Kebutuhan:** FR-09, INT-03, EXC-02

- **FR-09** Sistem harus secara otomatis deduct leave balance in HRIS.
- **INT-03** Langkah otomatis "Deduct leave balance in HRIS" memakai sistem HRIS.
- **EXC-02** Event error "HRIS update failed" pada langkah "Deduct leave balance in HRIS" menghentikan langkah itu. Kode: HRIS\_UPDATE. Langkah berikutnya: "Alert HR: balance not updated".

- Berikutnya: 10. Confirm leave to employee
- Pada "HRIS update failed": 12. Alert HR: balance not updated

### 10. Confirm leave to employee

- **Jenis:** tugas kirim
- **Lane:** HR
- **Kebutuhan:** FR-11, INT-04

- **FR-11** Sistem harus mengirim pesan pada langkah "Confirm leave to employee".
- **INT-04** [?] Langkah "Confirm leave to employee" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 11. Leave approved

- **Pertanyaan terbuka:** Q-03

### 11. Leave approved

- **Jenis:** end event
- **Lane:** Employee

### 12. Alert HR: balance not updated

- **Jenis:** tugas kirim
- **Lane:** HR
- **Dicapai lewat:** Pengecualian "HRIS update failed" pada 9. Deduct leave balance in HRIS
- **Kebutuhan:** FR-13, INT-06

- **FR-13** Sistem harus mengirim pesan pada langkah "Alert HR: balance not updated".
- **INT-06** [?] Langkah "Alert HR: balance not updated" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 13. Balance not updated

- **Pertanyaan terbuka:** Q-02

### 13. Balance not updated

- **Jenis:** end event
- **Lane:** HR

### 14. Notify employee: rejected by HR

- **Jenis:** tugas kirim
- **Lane:** HR
- **Dicapai lewat:** Dari 8. Approved by HR?, jawaban "No"
- **Kebutuhan:** FR-12, INT-05

- **FR-12** Sistem harus mengirim pesan pada langkah "Notify employee: rejected by HR".
- **INT-05** [?] Langkah "Notify employee: rejected by HR" mengirim pesan: salurannya perlu dikonfirmasi.

- Berikutnya: 15. Leave rejected

- **Pertanyaan terbuka:** Q-01

### 15. Leave rejected

- **Jenis:** end event
- **Lane:** Employee

### 16. Notify employee: rejected

- **Jenis:** tugas kirim
- **Lane:** Manager
- **Dicapai lewat:** Dari 5. Approved by manager?, jawaban "No"
- **Kebutuhan:** FR-06, INT-01

- **FR-06** Sistem harus mengirim pesan pada langkah "Notify employee: rejected".
- **INT-01** Langkah "Notify employee: rejected" mengirim pesan melalui Email.

- Berikutnya: bergabung di 15. Leave rejected

### 17. Remind manager

- **Jenis:** tugas kirim
- **Lane:** Manager
- **Dicapai lewat:** Pengecualian "Manager silent for 2 days" pada 4. Review request
- **Kebutuhan:** FR-07, INT-02

- **FR-07** Sistem harus mengirim pesan pada langkah "Remind manager".
- **INT-02** Langkah "Remind manager" mengirim pesan melalui Email.

- Berikutnya: 18. Reminder sent

### 18. Reminder sent

- **Jenis:** end event
- **Lane:** Manager

## 5. Kebutuhan data

- **DATA-01** Employee name (employeeName): Teks, wajib diisi. Dikumpulkan di: Fill in leave form. Validasi: minimal 2 karakter; maksimal 80 karakter. Ditampilkan di: Review request (nilai dari Fill in leave form).
- **DATA-02** Leave type (leaveType): Satu pilihan dari daftar, wajib diisi. Dikumpulkan di: Fill in leave form. Pilihan: Annual, Sick.
- **DATA-03** Start date (startDate): Tanggal, wajib diisi. Dikumpulkan di: Fill in leave form. Validasi: tidak sebelum besok.
- **DATA-04** Days (days): Angka, wajib diisi. Dikumpulkan di: Fill in leave form. Validasi: minimal 1; maksimal 30. Ditampilkan di: Review request (nilai dari Fill in leave form), Approve long leave (nilai dari Fill in leave form).
- **DATA-05** Reason (reason): Teks, opsional. Dikumpulkan di: Fill in leave form.
- **DATA-06** Decision (managerDecision): Satu pilihan dari daftar, wajib diisi. Dikumpulkan di: Review request. Pilihan: Approve, Reject.
- **DATA-07** Comment (managerComment): Teks, opsional. Dikumpulkan di: Review request. Validasi: maksimal 500 karakter.
- **DATA-08** HR decision (hrDecision): Satu pilihan dari daftar, wajib diisi. Dikumpulkan di: Approve long leave. Pilihan: Approve, Reject.
- **DATA-09** Remarks (hrRemarks): Teks, opsional. Dikumpulkan di: Approve long leave.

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

## 9. Matriks keterlacakan

| Kebutuhan | Elemen | Tipe | Lane | ID elemen |
| --- | --- | --- | --- | --- |
| FR-01 | Fill in leave form | tugas pengguna | Employee | `t_form` |
| FR-02 | Check leave entitlement | tugas aturan bisnis | HR | `t_rules` |
| FR-03 | Review request | tugas pengguna | Manager | `t_review` |
| FR-04 | Approved by manager? | gateway eksklusif | Manager | `g_ok` |
| FR-05 | More than 5 days? | gateway eksklusif | Manager | `g_long` |
| FR-06 | Notify employee: rejected | tugas kirim | Manager | `t_reject_mgr` |
| FR-07 | Remind manager | tugas kirim | Manager | `t_remind` |
| FR-08 | Approve long leave | tugas pengguna | HR | `t_hr` |
| FR-09 | Deduct leave balance in HRIS | tugas layanan | HR | `t_deduct` |
| FR-10 | Approved by HR? | gateway eksklusif | HR | `g_hr` |
| FR-11 | Confirm leave to employee | tugas kirim | HR | `t_confirm` |
| FR-12 | Notify employee: rejected by HR | tugas kirim | HR | `t_reject_hr` |
| FR-13 | Alert HR: balance not updated | tugas kirim | HR | `t_alert` |
| BR-01 | Approved by manager? | gateway eksklusif | Manager | `g_ok` |
| BR-02 | More than 5 days? | gateway eksklusif | Manager | `g_long` |
| BR-03 | Approved by HR? | gateway eksklusif | HR | `g_hr` |
| UI-01 | Fill in leave form | tugas pengguna | Employee | `t_form` |
| UI-02 | Review request | tugas pengguna | Manager | `t_review` |
| UI-03 | Approve long leave | tugas pengguna | HR | `t_hr` |
| INT-01 | Notify employee: rejected | tugas kirim | Manager | `t_reject_mgr` |
| INT-02 | Remind manager | tugas kirim | Manager | `t_remind` |
| INT-03 | Deduct leave balance in HRIS | tugas layanan | HR | `t_deduct` |
| INT-04 | Confirm leave to employee | tugas kirim | HR | `t_confirm` |
| INT-05 | Notify employee: rejected by HR | tugas kirim | HR | `t_reject_hr` |
| INT-06 | Alert HR: balance not updated | tugas kirim | HR | `t_alert` |
| EXC-01 | Manager silent for 2 days | boundary event | Manager | `b_wait` |
| EXC-02 | HRIS update failed | boundary event | HR | `b_fail` |

## 10. Catatan engine

- Belum ada engine eksekusi yang dipilih: diagram berupa BPMN biasa, jadi tidak ada detail implementasi yang dicatat.

## 11. Pertanyaan terbuka

- **Q-01** [?] Lewat saluran apa "Notify employee: rejected by HR" mengirim pesannya, dan ke siapa?
- **Q-02** [?] Lewat saluran apa "Alert HR: balance not updated" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Lewat saluran apa "Confirm leave to employee" mengirim pesannya, dan ke siapa?

## 12. Diagram

- Diagram "Leave request" disertakan sebagai gambar pada ekspor Word dan PDF.

## 13. Matriks tanggung jawab (RACI)

| ID | Tugas | Responsible | Accountable | Consulted | Informed |
| --- | --- | --- | --- | --- | --- |
| `RACI-01` [?] | Fill in leave form | Employee |  |  |  |
| `RACI-02` [?] | Check leave entitlement | HR |  |  |  |
| `RACI-03` [?] | Review request | Manager |  |  |  |
| `RACI-04` [?] | Notify employee: rejected | Manager |  |  |  |
| `RACI-05` [?] | Remind manager | Manager |  |  |  |
| `RACI-06` [?] | Approve long leave | HR |  |  |  |
| `RACI-07` [?] | Deduct leave balance in HRIS | HR |  |  |  |
| `RACI-08` [?] | Confirm leave to employee | HR |  |  |  |
| `RACI-09` [?] | Notify employee: rejected by HR | HR |  |  |  |
| `RACI-10` [?] | Alert HR: balance not updated | HR |  |  |  |

- [?] "Fill in leave form" belum punya Accountable (orang atau peran).
- [?] "Check leave entitlement" belum punya Accountable (orang atau peran).
- [?] "Review request" belum punya Accountable (orang atau peran).
- [?] "Notify employee: rejected" belum punya Accountable (orang atau peran).
- [?] "Remind manager" belum punya Accountable (orang atau peran).
- [?] "Approve long leave" belum punya Accountable (orang atau peran).
- [?] "Deduct leave balance in HRIS" belum punya Accountable (orang atau peran).
- [?] "Confirm leave to employee" belum punya Accountable (orang atau peran).
- [?] "Notify employee: rejected by HR" belum punya Accountable (orang atau peran).
- [?] "Alert HR: balance not updated" belum punya Accountable (orang atau peran).

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
