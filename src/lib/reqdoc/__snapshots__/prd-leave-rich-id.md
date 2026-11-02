# Leave request: kebutuhan produk

## 1. Informasi dokumen

- **Judul:** Leave request: kebutuhan produk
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

## 2. Ringkasan

- An employee files a leave request. The manager approves or rejects it. Leave of more than 5 days also needs HR approval, and then HR deducts the leave balance in the HRIS.
- Tujuan: Employees ask for leave and get a recorded decision.

## 3. Masalah dan tujuan

- [?] Masalah yang diselesaikan proses ini dan tujuannya perlu dikonfirmasi.

## 4. Pengguna dan peran

- Employee
- Manager
- HR

## 5. Ruang lingkup

- Dalam ruang lingkup: 20 langkah yang tercantum di Alur proses.
- [?] Di luar ruang lingkup: hal yang tidak dicakup proses ini perlu dikonfirmasi.

## 6. User story

- **US-01** Sebagai Employee, saya dapat fill in leave form.
- **US-02** Sebagai Manager, saya dapat review request.
- **US-03** Sebagai HR, saya dapat approve long leave.

## 7. Alur proses

1. Employee: Need time off (start event)
2. Employee: Fill in leave form (tugas pengguna)
3. HR: Check leave entitlement (tugas aturan bisnis)
4. Manager: Review request (tugas pengguna)
5. Manager: Approved by manager? (gateway eksklusif)
6. Manager: Manager silent for 2 days (boundary event)
7. Manager: More than 5 days? (gateway eksklusif)
8. Manager: Notify employee: rejected (tugas kirim)
9. Manager: Remind manager (tugas kirim)
10. HR: Approve long leave (tugas pengguna)
11. HR: Deduct leave balance in HRIS (tugas layanan)
12. Employee: Leave rejected (end event)
13. Manager: Reminder sent (end event)
14. HR: Approved by HR? (gateway eksklusif)
15. HR: Confirm leave to employee (tugas kirim)
16. HR: HRIS update failed (boundary event)
17. HR: Notify employee: rejected by HR (tugas kirim)
18. Employee: Leave approved (end event)
19. HR: Alert HR: balance not updated (tugas kirim)
20. HR: Balance not updated (end event)

## 8. Aturan bisnis

- **BR-01** Keputusan "Approved by manager?": tepat satu dari jalur berikut yang diambil. Yes (managerDecision = approved) menuju "More than 5 days?"; No (bawaan) menuju "Notify employee: rejected".
- **BR-02** Keputusan "More than 5 days?": tepat satu dari jalur berikut yang diambil. Yes (days \> 5) menuju "Approve long leave"; No (bawaan) menuju "Deduct leave balance in HRIS".
- **BR-03** [?] Keputusan "Approved by HR?": tepat satu dari jalur berikut yang diambil. Yes menuju "Deduct leave balance in HRIS"; No (bawaan) menuju "Notify employee: rejected by HR". Kondisi belum ditentukan untuk: Yes.
- Tabel keputusan "Leave approval": tepat satu aturan yang cocok. Masukan: Leave type, Days. Keluaran: Route. Juga membutuhkan: Days. Dipakai oleh: Check leave entitlement.
- **BR-04** Jika Leave type: "annual"; Days: \<= 5, maka Route: "manager".
- **BR-05** Jika Leave type: "annual"; Days: \> 5, maka Route: "hr".
- **BR-06** Jika Leave type: "sick", maka Route: "manager". Catatan: Sick leave needs no HR step..
- Langkah "Check leave entitlement" mengevaluasi keputusan "Leave approval".

## 9. Notifikasi dan integrasi

- **INT-01** Langkah "Notify employee: rejected" mengirim pesan melalui Email.
- **INT-02** Langkah "Remind manager" mengirim pesan melalui Email.
- **INT-03** Langkah otomatis "Deduct leave balance in HRIS" memakai sistem HRIS.
- **INT-04** [?] Langkah "Confirm leave to employee" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-05** [?] Langkah "Notify employee: rejected by HR" mengirim pesan: salurannya perlu dikonfirmasi.
- **INT-06** [?] Langkah "Alert HR: balance not updated" mengirim pesan: salurannya perlu dikonfirmasi.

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

## 11. Metrik keberhasilan

- [?] Metrik keberhasilan dan targetnya perlu dikonfirmasi.

## 12. Pertanyaan terbuka

- **Q-01** [?] Lewat saluran apa "Notify employee: rejected by HR" mengirim pesannya, dan ke siapa?
- **Q-02** [?] Lewat saluran apa "Alert HR: balance not updated" mengirim pesannya, dan ke siapa?
- **Q-03** [?] Lewat saluran apa "Confirm leave to employee" mengirim pesannya, dan ke siapa?

## 13. Asumsi

- [?] Asumsi dan ketergantungan perlu dikonfirmasi.

---

*Dibuat dari diagram yang disimpan pada 2026-11-02T09:30:00.000Z.*
