> Versi web dari panduan ini ada di /docs/ (public/docs/index.html). File ini tetap menjadi sumber teks.

# Panduan Tester: BPMN AI Studio

Terima kasih sudah mau mencoba. Panduan ini satu halaman; waktu yang dibutuhkan sekitar 20–30 menit.

## Apa ini?
Aplikasi web untuk membuat diagram proses bisnis (BPMN) dengan cara **menulis proses dalam bahasa biasa**. Asisten AI menggambar diagramnya. Anda bisa membacanya, mengubahnya lewat chat, lalu mengekspornya. Anda tidak perlu tahu BPMN.

Buka: **https://bpmn-ai-studio.pages.dev** (paling nyaman di laptop atau desktop, Chrome atau Firefox).

## 1. Siapkan API key DeepSeek (sekali saja)
Aplikasi memakai API key milik Anda sendiri. Tidak ada biaya ke kami.
1. Daftar di **platform.deepseek.com**.
2. Isi saldo prabayar yang kecil. Satu diagram biasanya hanya sepersekian sen, jadi saldo kecil cukup untuk seluruh sesi ini.
3. Buka menu **API keys**, buat key, lalu salin.
4. Di aplikasi: **Pengaturan**, pilih penyedia **DeepSeek**, tempel key di kolom **API Key**.

Belum punya key? Di jendela pengaturan pertama, pilih **Pakai template** atau **Coba contoh** untuk melihat contoh dulu. Jendela itu baru bisa ditutup setelah key tersimpan atau Anda memilih salah satunya.

## 2. Tugas yang dicoba
Kerjakan berurutan. Catat bila Anda bingung, macet, atau butuh bantuan. Tidak apa-apa bila ada tugas yang gagal; itu justru informasi yang kami cari.

1. **Buat proses.** Di Asisten, tulis: *"Buat proses pengajuan cuti karyawan"* (atau pilih salah satu contoh).
2. **Tambah langkah.** Tulis: *"Tambahkan langkah verifikasi dokumen oleh HR sebelum persetujuan"*.
3. **Tanya.** Tulis: *"Siapa yang menyetujui cuti lebih dari 5 hari?"*
4. **Batalkan dan ulangi.** Klik **Batalkan perubahan AI**, lalu **Ulangi perubahan AI**.
5. **Ekspor.** Klik **Ekspor PNG**, lalu tempel gambarnya ke dokumen atau chat.
6. **Cari yang tidak cocok.** Buat diagram baru (**Diagram baru**), lalu di Asisten pilih template **Pengajuan cuti** (bagian "Atau mulai dari template"). Baca diagramnya, lalu bandingkan dengan aturan perusahaan berikut:
   > *"Atasan boleh menyetujui cuti sampai 3 hari. Cuti **lebih dari 3 hari** juga harus disetujui HR. Setelah disetujui, HR memotong saldo cuti dan memberi tahu karyawan."*

   Temukan bagian diagram yang **tidak sesuai** dengan aturan itu, lalu perbaiki **lewat chat** (jangan edit manual). Tugas selesai bila diagram sudah sesuai aturan.

Opsional: unggah foto alur yang digambar tangan (butuh model yang mendukung gambar; tombolnya nonaktif bila modelnya tidak mendukung).

## 3. Kirim masukan
Klik **Kirim masukan** di aplikasi. Pratinjau laporan akan muncul dan bisa Anda baca dulu; API key Anda tidak pernah ikut. Isi juga:
- Tugas mana yang berhasil sendiri, dan mana yang perlu bantuan.
- Waktu kira-kira sampai diagram pertama muncul.
- Apakah biaya key Anda wajar.
- Bagian yang membingungkan, hasil AI yang salah, atau fitur yang Anda cari tapi tidak ada.

Bila tombolnya tidak muncul, kirim langsung ke: **[LINK FORM: isi sebelum dibagikan]**

## 4. Privasi
- Diagram, chat, dan pengaturan **tersimpan di browser Anda**. Hanya bila Anda masuk, diagram (bukan chat, pengaturan, atau API key) juga disimpan di server kami agar bisa dibuka di perangkat lain.
- Teks yang Anda tulis dan isi diagram **dikirim langsung dari browser Anda ke DeepSeek**, tidak lewat kami. Jangan menulis data yang tidak boleh dibagikan ke pihak ketiga (data pribadi, rahasia perusahaan). Contoh proses fiktif sudah cukup.
- API key hanya disimpan di browser ini, dan aplikasi tidak bisa mencabutnya untuk Anda. Pakai saldo kecil. Setelah selesai, hapus lewat **Pengaturan**, **Hapus key tersimpan**, lalu cabut key di platform.deepseek.com bila tidak dipakai lagi. Bila memakai komputer bersama, matikan opsi simpan key dan hapus key setelah selesai.
- Diagram ikut dalam laporan masukan hanya bila Anda mencentang kotaknya.
