import type { en } from './en';

// Everyday Indonesian, as an office worker would say it. BPMN terms without a
// common Indonesian word (BPMN, API key, pool, lane) stay in English.
export const id: Record<keyof typeof en, string> = {
  // common
  'common.cancel': 'Batal',
  'common.close': 'Tutup',
  'common.continue': 'Lanjutkan',
  'common.reload': 'Muat ulang',
  'common.retry': 'Coba lagi',
  'common.dismiss': 'Tutup',
  'common.save': 'Simpan',
  'common.open': 'Buka',
  'common.rename': 'Ubah nama',
  'common.delete': 'Hapus',
  'common.keepCurrentDiagram': 'Pertahankan diagram saat ini',

  // app shell
  'app.openSettings': 'Buka pengaturan',
  'app.openDiagrams': 'Buka daftar diagram',
  'app.loadingCanvas': 'Memuat kanvas',
  'app.staleTab.title': 'Diagram ini berubah di tab lain',
  'app.staleTab.body': 'Muat ulang tab ini supaya pekerjaan di tab lain tidak tertimpa.',
  'app.somethingWrong': 'Terjadi kesalahan',
  'app.resetSavedDiagram': 'Hapus diagram tersimpan',

  // onboarding gate
  'onboarding.title': 'Sebelum mulai',
  'onboarding.intro':
    'Aplikasi ini berjalan sepenuhnya di browser Anda. Tidak ada server di baliknya, dan tidak ada data yang dikirim ke pembuat aplikasi ini.',
  'onboarding.providerData':
    'Perintah dan isi diagram dikirim ke penyedia AI yang Anda pilih (DeepSeek, OpenAI, Anthropic, Google, atau router yang Anda atur sendiri).',
  'onboarding.apiKey':
    'API key Anda disimpan di browser ini dan hanya dikirim ke penyedia tersebut.',
  'onboarding.noRevoke':
    'Karena tidak ada backend, aplikasi ini tidak bisa mencabut atau menghapus key Anda. Gunakan key dengan batas pengeluaran.',
  'onboarding.exports':
    'Hasil ekspor tetap lokal: file dibuat di perangkat Anda dan tidak pernah diunggah.',
  'onboarding.accept': 'Saya mengerti',

  // settings
  'settings.title': 'Pengaturan Penyedia AI',
  'settings.descRouter': 'Atur proxy Anda yang kompatibel dengan OpenAI.',
  'settings.descProvider':
    'Pilih penyedia AI dan masukkan API key Anda. Daftar model akan diambil otomatis.',
  'settings.descKeyStays': 'Key tetap di browser ini dan hanya dikirim ke penyedia tersebut.',
  'settings.warning': 'Perhatian',
  'settings.keyNotSaved': 'Key belum tersimpan. Periksa key atau coba Tes koneksi.',
  'settings.language': 'Language / Bahasa',
  'settings.provider': 'Penyedia AI',
  'settings.recommended':
    'Disarankan untuk kebanyakan pengguna: DeepSeek — murah dan sudah diuji dengan aplikasi ini.',
  'settings.providerDesc.openai': 'Pakai API key OpenAI Anda (diawali sk-)',
  'settings.providerDesc.anthropic': 'Pakai API key Anthropic Anda (diawali sk-ant-)',
  'settings.providerDesc.gemini': 'Pakai API key Google AI Anda dari Google Cloud Console',
  'settings.providerDesc.deepseek': 'DeepSeek. Masukkan API key; daftar model sudah tersedia.',
  'settings.providerDesc.router':
    'Proxy yang kompatibel dengan OpenAI. Isi Base URL, API key, dan daftar model.',
  'settings.getKey': 'Dapatkan key',
  'settings.howToKey': 'Cara mendapatkan key',
  'settings.howToKeyDeepseek':
    '1. Daftar di platform.deepseek.com. 2. Isi saldo prabayar kecil. 3. Buat API key lalu tempel di sini.',
  'settings.howToKeyOther':
    '1. Masuk ke {provider}. 2. Atur penagihan. 3. Buat API key lalu tempel di sini.',
  'settings.baseUrl': 'Base URL',
  'settings.apiKeyLabel': 'API Key',
  'settings.apiKeyPlaceholder': 'Masukkan API key {provider} Anda',
  'settings.apiKeyPlaceholderRouter': 'Masukkan API key proxy Anda',
  'settings.testing': 'Menguji...',
  'settings.testConnection': 'Tes koneksi',
  'settings.connectionOk': 'Koneksi berhasil',
  'settings.keyPrivacy':
    'Disimpan di browser ini. Permintaan langsung ke penyedia AI Anda; tidak ada server aplikasi yang melihat key. Perintah dan isi diagram dikirim ke penyedia tersebut. Gunakan key dengan batas pengeluaran: menghapusnya di sini tidak mencabutnya di penyedia.',
  'settings.modelList': 'Daftar Model',
  'settings.modelIdPlaceholder': 'ID model (mis. openai/gpt-4o)',
  'settings.modelLabelPlaceholder': 'Nama tampilan (opsional)',
  'settings.removeModel': 'Hapus model',
  'settings.addModel': 'Tambah model',
  'settings.sampleFailed': 'Diagram contoh tidak bisa dimuat',
  'settings.fetchFailed': 'Gagal mengambil daftar model',
  'settings.importSupported': 'Yang bisa diimpor dari BPMN',
  'settings.importSupportedBody':
    'Bisa mengimpor task, event, gateway, subprocess, transaction, call activity, boundary event, pool (kotak besar untuk satu pihak atau organisasi), lane bersarang (jalur per peran di dalam pool), data object, artifact, serta alur urutan, pesan, dan asosiasi. Elemen yang tidak didukung dilewati dan ditampilkan setelah impor.',
  'settings.modelTip':
    'Tips: alur semantik butuh model dengan keluaran JSON yang kuat (misalnya model DeepSeek, GPT, Claude, atau Gemini terbaru).',
  'settings.clearKey': 'Hapus key tersimpan',
  'settings.exploreSample': 'Coba contoh',
  'settings.fetching': 'Mengambil model...',
  'settings.save': 'Simpan Pengaturan',

  // reset dialog
  'dialog.reset.title': 'Kosongkan Diagram',
  'dialog.reset.body':
    'Yakin ingin mengosongkan kanvas? Semua pekerjaan yang belum disimpan akan hilang permanen, dan diagram kembali kosong.',
  'dialog.reset.confirm': 'Kosongkan Diagram',

  // workspace (diagrams) modal
  'workspace.title': 'Diagram',
  'workspace.description':
    'Setiap diagram menyimpan isi diagram, obrolan, dan salinan sebelumnya sendiri di browser ini.',
  'workspace.nameLabel': 'Nama diagram',
  'workspace.active': 'Sedang dibuka',
  'workspace.updated': 'Diperbarui {date}',
  'workspace.openNamed': 'Buka {name}',
  'workspace.renameNamed': 'Ubah nama {name}',
  'workspace.deleteNamed': 'Hapus {name}',
  'workspace.confirmDelete': 'Ya, hapus',
  'workspace.confirmDeleteNamed': 'Ya, hapus {name}',
  'workspace.newNamePlaceholder': 'Nama diagram baru',
  'workspace.newDiagram': 'Diagram baru',
  'workspace.downloadBackup': 'Unduh cadangan',
  'workspace.restoreBackup': 'Pulihkan dari cadangan',
  'workspace.backupFile': 'File cadangan',
  'workspace.nothingImported': 'Tidak ada diagram yang bisa diimpor dari file ini.',
  'workspace.importedOne': '{n} diagram diimpor',
  'workspace.importedMany': '{n} diagram diimpor',
  'workspace.skippedSuffix': ', {n} dilewati',
  'workspace.restoreFailed': 'Gagal memulihkan.',
  'workspace.defaultName': 'Diagram tanpa judul',
  'workspace.cannotDeleteLast': 'Diagram terakhir tidak bisa dihapus.',
  'workspace.notBackup': 'Ini bukan file cadangan BPMN AI Studio.',
  'workspace.storageFullImport':
    'Penyimpanan browser penuh. {n} diagram berhasil diimpor sebelum ruang habis.',

  // canvas
  'canvas.importFileLabel': 'Impor file BPMN',
  'canvas.dismissWarnings': 'Tutup peringatan impor',
  'canvas.moreWarnings': '+{n} lagi',
  'issues.title': 'Masalah ({n})',
  'issues.collapse': 'Ciutkan masalah',
  'issues.expand': 'Bentangkan masalah',
  'issues.import': 'Peringatan impor',
  'canvas.zoomIn': 'Perbesar',
  'canvas.zoomOut': 'Perkecil',
  'canvas.fit': 'Sesuaikan ke Layar',
  'canvas.import': 'Impor BPMN',
  'canvas.exportBpmn': 'Ekspor BPMN',
  'canvas.exportSvg': 'Ekspor SVG',
  'canvas.exportPng': 'Ekspor PNG',
  'canvas.reset': 'Kosongkan Diagram',
  'canvas.showProperties': 'Tampilkan Properti',
  'canvas.hideProperties': 'Sembunyikan Properti',
  'canvas.showPropertiesPanel': 'Tampilkan Panel Properti',
  'canvas.hidePropertiesPanel': 'Sembunyikan Panel Properti',
  'canvas.closeProperties': 'Tutup properti',
  'canvas.renderFailed': 'Diagram tidak bisa ditampilkan: {message}',
  'canvas.importNeedsBpmn': 'Impor gagal: pilih file .bpmn',
  'canvas.importNotReady': 'Impor gagal: kanvas belum siap',
  'canvas.viewControls': 'Kontrol tampilan',
  'canvas.emptyTitle': 'Diagram Anda akan muncul di sini',
  'canvas.emptyBefore': 'Jelaskan prosesnya di Asisten, pilih contoh, atau ',
  'canvas.emptyImport': 'impor file .bpmn',
  'canvas.building': 'Sedang membuat diagram…',
  'topbar.import': 'Impor',
  'topbar.export': 'Ekspor',
  'topbar.properties': 'Properti',
  'workspace.resetHint': 'Kosongkan kanvas diagram yang sedang dibuka dan mulai dari awal.',

  // empty state
  'empty.heading': 'Proses apa yang ingin Anda petakan?',
  'empty.hint': 'Jelaskan dengan kata-kata Anda sendiri. Saya menggambar diagram BPMN-nya, dan Anda menyempurnakannya di sini.',
  'empty.try': 'Coba sebuah contoh',
  'empty.example1Label': 'Pelanggan memesan online, gudang mengirim, keuangan menagih',
  'empty.example2Label': 'Pengajuan cuti: atasan menyetujui, HR untuk lebih dari 5 hari',
  'empty.example3Label': 'Insiden IT diteruskan ke engineer setelah 4 jam',
  'empty.example1':
    'Pelanggan memesan barang secara online. Gudang mengemas dan mengirimnya. Keuangan mengirim faktur. Jika barang habis, beri tahu pelanggan dan batalkan pesanan.',
  'empty.example2':
    'Proses pengajuan cuti: karyawan mengisi form, atasan menyetujui atau menolak, cuti lebih dari 5 hari perlu persetujuan HR, lalu sistem HRIS memotong saldo cuti.',
  'empty.example3':
    'Insiden IT: pengguna melaporkan masalah, helpdesk memeriksanya, dan jika belum selesai dalam 4 jam, masalah diteruskan ke engineer.',

  // chat panel and prompt card
  'chat.ai': 'AI',
  'chat.you': 'Anda',
  'chat.greeting':
    'Halo! Saya asisten AI BPMN Anda. Ceritakan proses bisnis yang ingin Anda gambar, dan saya akan membuatkan diagram BPMN-nya.',
  'chat.generating': 'Sedang menyusun jawaban...',
  'chat.working': 'Sedang dikerjakan…',
  'chat.changesOne': '1 perubahan',
  'chat.changesMany': '{n} perubahan',
  'chat.showAllChanges': 'Tampilkan semua {n}',
  'chat.showFewerChanges': 'Ringkas',
  'chat.cancelled': 'Dibatalkan.',
  'chat.assistant': 'Asisten',
  'chat.collapsePanel': 'Ciutkan panel',
  'chat.expandPanel': 'Buka panel asisten',
  'chat.rail': 'Pintasan asisten',
  'chat.askAi': 'Tanya AI',
  'chat.askAiTitle': 'Tanya AI ({key})',
  'chat.unread': 'Balasan baru',
  'chat.apiError': 'Kesalahan API',
  'chat.renderWarning': 'Peringatan Tampilan Diagram',
  'chat.cantSend': 'Tidak bisa dikirim',
  'chat.diagnosticsCopied': 'Diagnostik tersalin',
  'chat.copyDiagnostics': 'Salin diagnostik',
  'chat.model': 'Model',
  'chat.defaultModel': 'Bawaan: {model}',
  'chat.usageTitle': 'Token yang dipakai permintaan terakhir',
  'chat.undoTitle': 'Batalkan perubahan AI terakhir ({n} tersimpan)',
  'chat.undoAria': 'Batalkan perubahan AI terakhir, {n} tersimpan',
  'chat.undoLabel': 'Batalkan perubahan AI',
  'chat.redo': 'Ulangi perubahan AI',
  'chat.modelListFallback':
    'Daftar model tidak tersedia — memakai bawaan aplikasi. Periksa ID model di Pengaturan.',
  'chat.removeImage': 'Hapus gambar',
  'chat.attachTitle': 'Lampirkan gambar proses',
  'chat.attachDisabledModel': 'Model ini tidak menerima gambar. Pilih model lain.',
  'chat.attachUnknown': 'Belum pasti model ini menerima gambar. Coba saja; jika gagal, pilih model lain.',
  'chat.modelImages': 'gambar',
  'chat.modelDeprecated': 'usang',
  'chat.attachAria': 'Lampirkan gambar',
  'chat.placeholder': 'Jelaskan proses Anda dengan kata-kata sendiri…',
  'chat.newlineHint': 'Enter untuk kirim, Shift+Enter untuk baris baru',
  'chat.placeholderUnconfigured': 'Atur API key di pengaturan dulu',
  'chat.send': 'Kirim perintah',
  'chat.toastView': 'Lihat di Asisten',
  'chat.toastDismiss': 'Tutup pemberitahuan selesai',
  'chat.imageTag': '[gambar: {name}]',
  'chat.progressElements': '{time} · {n} elemen',
  'chat.progressRepair': 'memperbaiki kesalahan alur...',

  // chat results and notices
  'chat.generated': 'Diagram BPMN sudah dibuat',
  'chat.updated': 'Diagram BPMN sudah diperbarui',
  'chat.answerReady': 'Jawaban siap',
  'chat.importedTitle': 'BPMN berhasil diimpor',
  'chat.importedSkippedTitle': 'BPMN diimpor, sebagian item dilewati',
  'chat.importedSummary': '{file} diimpor: {elements} elemen, {flows} alur.',
  'chat.skippedSummary': 'Dilewati {n}: {items}',
  'chat.skippedEntry': 'Dilewati: {entry}',
  'chat.manualItemsSkipped':
    'Item hasil edit manual di kanvas yang belum didukung tidak ikut dibaca AI: {items}',
  'chat.restoredTitle': 'Diagram sebelumnya dipulihkan',
  'chat.restoredDetail': 'Dipulihkan ke kondisi sebelum: {label}',
  'chat.restoreUndoneTitle': 'Pemulihan dibatalkan',
  'chat.restoredFrom': 'Diagram dipulihkan ke kondisi sebelum: {label}',
  'chat.restoredPrevious': 'Diagram sebelumnya dipulihkan.',
  'chat.reapplied': 'Diagram dikembalikan ke kondisi sebelum pemulihan.',
  'chat.imageDiscarded': 'Gambar dibuang. Diagram tidak diubah.',
  'chat.structuralDiscarded': 'Perubahan struktur dibatalkan. Diagram tidak diubah.',
  'snapshot.beforeImport': 'Sebelum mengimpor {file}',
  'snapshot.beforeImage': 'Sebelum membuat dari {file}',

  // chat errors
  'errors.importFailed': 'Impor gagal: {details}',
  'errors.importFileFailed': 'Gagal mengimpor {file}: {message}',
  'errors.importCancelled': 'Impor dibatalkan. Edit manual di kanvas tetap dipertahankan.',
  'errors.canvasNotReady': 'Kanvas belum siap',
  'errors.canvasNotReadyDot': 'Kanvas belum siap.',
  'errors.canvasNotReadyReload': 'Kanvas belum siap. Muat ulang halaman lalu coba lagi.',
  'errors.noImagesModel':
    'Model terpilih ({model}) tidak menerima gambar. Hapus gambar atau pilih model lain.',
  'errors.imageRejected':
    '{provider} tidak menerima gambar dengan model ini. Hapus gambar atau pilih model yang menerima gambar.',
  'errors.selectModel': 'Pilih model di daftar atau tambahkan satu di Pengaturan.',
  'errors.renderFailed': 'Gagal menampilkan diagram: {message}',
  'errors.renderFailedGeneric': 'Diagram tidak bisa ditampilkan. Salin diagnostik untuk detailnya.',
  'errors.tidyFailed': 'Rapikan tata letak gagal menata diagram ini, jadi susunan Anda tidak diubah.',
  'errors.manualKept':
    'Edit manual di kanvas dipertahankan. Kirim ulang perintah untuk menimpanya.',
  'errors.noPrevious': 'Tidak ada diagram sebelumnya untuk dipulihkan.',
  'errors.restoreFailed': 'Gagal memulihkan diagram sebelumnya: {message}',
  'errors.redoFailed': 'Gagal mengulangi: {message}',
  'errors.keyRequired': 'API key wajib diisi. Atur dulu di Pengaturan.',
  'errors.idle': 'Penyedia AI tidak merespons selama 60 detik. Silakan coba lagi.',
  'errors.maxTime':
    'Permintaan memakan waktu lebih dari 5 menit. Buat alur utamanya dulu, lalu tambahkan detail lewat perintah berikutnya.',
  'errors.tooLarge':
    'Proses ini terlalu besar untuk dibuat sekaligus. Buat alur utamanya dulu, lalu tambahkan detail lewat perintah berikutnya.',
  'errors.storageFull':
    'Penyimpanan browser penuh. Diagram masih terbuka; ekspor dulu lalu kosongkan ruang.',
  'errors.imageType': 'Gunakan gambar PNG, JPEG, atau WebP.',
  'errors.imageSize': 'Ukuran gambar lebih dari 20 MB.',
  'errors.imageRead': 'Gambar tidak bisa dibaca.',
  'errors.keyRejected': '{provider} menolak API key. Periksa di Pengaturan.',
  'errors.insufficientBalance':
    'Saldo di {provider} tidak cukup. Isi saldo akun Anda, lalu coba lagi.',
  'errors.rateLimited':
    '{provider} sedang membatasi permintaan. Tunggu semenit, lalu coba lagi.',
  'errors.modelUnavailable': 'Model yang dipilih tidak tersedia untuk key ini. Pilih model lain.',
  'errors.providerDown': '{provider} sedang bermasalah. Coba lagi beberapa menit lagi.',
  'errors.unreachable':
    'Tidak bisa terhubung ke {provider}. Periksa koneksi internet atau URL router.',

  // confirmation dialogs
  'dialog.discardEdits.title': 'Buang edit manual di kanvas?',
  'dialog.discardEdits.importBody':
    'Mengimpor {file} akan mengganti diagram saat ini beserta semua edit manualnya.',
  'dialog.discardEdits.importDetail':
    'File aslinya tidak diubah. Hanya kanvas dan grafik tersimpan yang diganti.',
  'dialog.discardEdits.importConfirm': 'Buang lalu impor',
  'dialog.image.title': 'Ganti diagram saat ini dengan gambar?',
  'dialog.image.body':
    'Diagram yang dibuat dari gambar akan menggantikan diagram saat ini beserta semua edit manualnya.',
  'dialog.image.detail':
    'Salinan diagram saat ini disimpan dulu, jadi Anda bisa memulihkannya.',
  'dialog.image.confirm': 'Ganti diagram',
  'dialog.structural.title': 'Terapkan perubahan struktur?',
  'dialog.structural.body':
    'Perubahan ini menambah, menghapus, atau menyambung ulang elemen diagram ({summary}).',
  'dialog.structural.confirm': 'Terapkan perubahan',
  'dialog.preserve.title': 'Pertahankan posisi manual?',
  'dialog.preserve.body':
    'Kanvas berisi edit manual. Penyusunan ulang akan mempertahankan posisi elemen, tetapi bisa mengganti perubahan manual lainnya.',
  'dialog.preserve.detail':
    'Posisi elemen yang sudah ada dipertahankan. Elemen yang Anda tambah sendiri atau properti yang Anda ubah bisa tergantikan.',
  'dialog.preserve.confirm': 'Terapkan dan pertahankan posisi',
  'dialog.discard.body':
    'Kanvas berisi edit yang tidak dibuat oleh asisten. Menyusun ulang dari jawaban AI akan menimpanya.',
  'dialog.discard.detail': 'Edit manual tidak bisa dikembalikan setelah ini.',
  'dialog.discard.confirm': 'Buang lalu terapkan',
  'dialog.keepManual': 'Pertahankan edit manual',
  'dialog.restore.title': 'Pulihkan diagram sebelumnya?',
  'dialog.restore.body':
    'Diagram saat ini diganti dengan versi sebelum perubahan terakhir diterapkan.',
  'dialog.restore.previousEdit': 'Perubahan sebelumnya: {label}',
  'dialog.restore.previousSnapshot': 'Salinan diagram sebelumnya',
  'dialog.restore.saved': 'Disimpan: {date}',
  'dialog.restore.replaced': 'Diagram saat ini akan diganti.',
  'dialog.restore.confirm': 'Pulihkan diagram',

  // change summaries
  'ops.added': '{n} elemen ditambah',
  'ops.removed': '{n} elemen dihapus',
  'ops.updated': '{n} elemen diubah',
  'ops.flowChanges': '{n} perubahan alur',
  'ops.metadataOnly': 'hanya perubahan metadata',
  'ops.element': 'elemen',
  'ops.connection': 'alur dari {from} ke {to}',
  'ops.connectionBare': 'alur',
  'ops.addedPool': 'Menambah pool "{name}"',
  'ops.removedPool': 'Menghapus pool "{name}"',
  'ops.addedLane': 'Menambah lane "{name}"',
  'ops.renamedLane': 'Mengubah nama lane "{from}" menjadi "{to}"',
  'ops.removedLane': 'Menghapus lane "{name}"',
  'ops.processKind': 'Mengubah jenis proses menjadi {kind}',
  'ops.addedItem': 'Menambah {what}',
  'ops.removedItem': 'Menghapus {what}',
  'ops.updatedItem': 'Mengubah {what}',
  'ops.more': '+{n} perubahan lagi',

  // plain words for element kinds
  'kind.start': 'titik awal',
  'kind.end': 'titik akhir',
  'kind.event': 'kejadian',
  'kind.step': 'langkah',
  'kind.decision': 'keputusan',
  'kind.subprocess': 'sub-proses',
  'kind.note': 'catatan',
  'kind.data': 'data',
  'kind.group': 'grup',
  'kind.element': 'elemen',

  // semantic checks, shown at display time (the model keeps the English text)
  'semantic.scopePool': 'Pool {name}',
  'semantic.scopeProcess': 'Diagram',
  'semantic.noStart': '{scope} belum punya start event',
  'semantic.multipleStart': '{scope} punya {n} start event',
  'semantic.noEnd': '{scope} belum punya end event',
  'semantic.timerNoDetail': 'Timer {id} belum punya durasi, tanggal, atau siklus',
  'semantic.conditionalNoCondition': 'Conditional event {id} belum punya kondisi',
  'semantic.boundaryNoTrigger': 'Boundary event {id} belum punya pemicu',
  'semantic.degenerateGateway': 'Gateway {id} hanya punya satu alur keluar',
  'semantic.linkCrossPool': 'Link {name} menghubungkan event di pool yang berbeda ({from} -> {to})',
  'semantic.gatewayNoIn': 'Gateway {id} belum punya alur masuk',
  'semantic.gatewayNoOut': 'Gateway {id} belum punya alur keluar',
  'semantic.unlabeledBranch': 'Gateway {id} punya {n} alur keluar tanpa label',
  'semantic.eventGatewayTarget':
    'Event-based gateway {id} mengarah ke {target}; harus mengarah ke catch event atau receive task',
  'semantic.eventGatewayInstantiate': 'Event-based gateway {id} memulai proses tetapi punya alur masuk',
  'semantic.cancelBoundary': 'Cancel boundary event {id} harus menempel pada transaction',
  'semantic.cancelEnd': 'Cancel end event {id} harus berada di dalam transaction',
  'semantic.refNotAllowed': '{id} tidak bisa merujuk ke message, signal, error, atau escalation',
  'semantic.refWrongKind': '{id} harus merujuk ke {expected}, tetapi rujukannya adalah {found}',
  'semantic.refMissing': '{id} merujuk ke {kind} yang tidak ada: {ref}',

  // plain-language repair messages
  'friendly.autoFixed': 'Ada bagian diagram yang diperbaiki otomatis: {message}',
  'friendly.anElement': 'Sebuah elemen',
  'friendly.danglingFlow': 'Sebuah alur dihapus karena salah satu ujungnya tidak ada.',
  'friendly.flowCrossSubprocess': 'Sebuah alur dihapus karena melintasi batas sub-proses.',
  'friendly.subprocessUnknown':
    '{subject} dipindahkan keluar dari sesuatu yang bukan sub-proses.',
  'friendly.subprocessCycle':
    '{subject} dipindahkan keluar dari sub-proses yang memuat dirinya sendiri.',
  'friendly.boundaryEvent': 'Boundary event {name}',
  'friendly.aBoundaryEvent': 'Sebuah boundary event',
  'friendly.boundaryUnknownHost':
    '{subject} dilepas karena tempat menempelnya tidak bisa memuat boundary event.',
  'friendly.boundaryInSubprocess':
    '{subject} dipindahkan keluar dari sub-proses yang tidak bisa memuatnya.',
  'friendly.groupMissing': '{subject} merujuk ke bingkai grup yang tidak ada.',
  'friendly.lane': 'Lane {name}',
  'friendly.aLane': 'Sebuah lane',
  'friendly.laneParentCycle':
    '{subject} bersarang di dalam dirinya sendiri, jadi sarangnya dihapus.',
  'friendly.linkNoName': 'Link antar-halaman {name} belum punya nama link.',
  'friendly.linkUnpaired': 'Link antar-halaman "{name}" tidak punya pasangan.',
  'friendly.refInvalid':
    '{subject} merujuk ke message, signal, error, atau escalation yang tidak cocok, jadi rujukannya dihapus.',
  'friendly.scriptMisplaced': '{subject} bukan script task, jadi skripnya dihapus.',
  'friendly.interruptingMisplaced':
    '{subject} bukan awal sub-proses event, jadi pengaturan "non-interrupting" dihapus.',
  'friendly.interruptingForced':
    '{subject} selalu menginterupsi (start error dan compensation tidak bisa non-interrupting), jadi pengaturannya dihapus.',
  'friendly.gatewayFlagMisplaced':
    '{subject} bukan event-based gateway, jadi pengaturan "memulai proses" dan tipenya dihapus.',
  'friendly.gatewayParallelNeedsInstantiate':
    '{subject} menunggu semua event, yang hanya bisa jika ia memulai proses, jadi tipenya dikembalikan.',

  // perbaikan pool setelah generate atau impor
  'friendly.messageDemoted':
    'Pesan antar dua pihak berubah menjadi panah biasa karena model tidak menyebut tiap lane masuk pool mana. Minta pool-nya lagi kalau butuh message flow.',
  'friendly.poolEmptied':
    'Pool "{name}" kosong karena model tidak menyebut lane-nya masuk pool mana. Minta lagi dengan lane yang sudah ditempatkan di pool-nya.',

  // feedback dan layar kecil
  'feedback.open': 'Kirim masukan',
  'feedback.title': 'Kirim masukan',
  'feedback.body': 'Ceritakan apa yang terjadi atau apa yang membingungkan. Teks di bawah akan disalin, lalu formulir masukan terbuka di tab baru: tempel teksnya di sana.',
  'feedback.messageLabel': 'Apa yang terjadi?',
  'feedback.messagePlaceholder': 'Contoh: saya minta tambah langkah persetujuan tapi diagram tidak berubah.',
  'feedback.includeDiagram': 'Sertakan diagram saya (nama dan langkah-langkahnya)',
  'feedback.previewLabel': 'Yang akan dikirim (API key Anda tidak pernah ikut)',
  'feedback.submit': 'Salin dan buka formulir',
  'feedback.copied': 'Tersalin. Tempel di formulir yang baru terbuka.',
  'feedback.copyFailed': 'Gagal menyalin. Pilih teks di atas, salin, lalu tempel di formulir.',
  'smallScreen.title': 'Paling nyaman di laptop atau komputer',
  'smallScreen.body': 'Diagram butuh layar lebar. Di ponsel, kanvas dan chat saling menutupi sehingga sulit diedit.',
  'smallScreen.continue': 'Tetap lanjut',

  // tester polish: lock canvas buttons while the assistant works
  'canvas.lockedWhileBusy': 'Tunggu asisten selesai, atau batalkan dulu',

  // container edits: review summary when only pools, lanes or the process change
  'ops.containersOnly': 'perubahan pool atau lane',

  // D2 templates: start from a ready-made process, no API key needed
  'templates.heading': 'Atau mulai dari template',
  'settings.startFromTemplate': 'Pakai template',
  'snapshot.beforeTemplate': 'Sebelum memuat template {title}',
  'dialog.template.title': 'Ganti kanvas dengan template?',
  'dialog.template.body':
    'Template "{title}" akan menggantikan isi kanvas, termasuk hasil edit manual.',
  'dialog.template.confirm': 'Ganti dengan template',
  'chat.templateTitle': 'Template dimuat',
  'chat.templateLoaded':
    'Template "{title}" dimuat. Edit di kanvas, atau tulis perubahan di kotak prompt.',
  // trust and precision A-state: honest no-change outcome
  'chat.noChange': 'Saya tidak menemukan apa pun yang perlu diubah untuk permintaan itu. Coba sebutkan langkah, lane, atau pool yang Anda maksud.',
  // Task B: freeze guard note after a full-graph edit
  'chat.frozenNote': '{count} item lain tetap tidak diubah.',
  // Task D1: clarifying question options
  'chat.clarifyOptions': 'Pilih salah satu untuk lanjut',
  // Task C1: one-line summary of what the assistant changed
  'chat.changed': 'Yang berubah: {items}',
  'chat.changedMore': 'Yang berubah: {items} (+{n} lagi)',
  // Final review M3: plainer "Changed:" items
  'ops.renamedPool': 'Mengubah nama pool "{from}" menjadi "{to}"',
  'ops.renamedProcess': 'Mengubah nama proses "{from}" menjadi "{to}"',
  'ops.renamedItem': 'Mengubah nama {kind} "{from}" menjadi "{to}"',
  'ops.containersLayout': 'Susunan pool atau lane',
  'ops.engineChanged': 'Mengubah pengaturan mesin dari {what}',
  'ops.executionReview': 'Tinjau sebelum deploy: AI mengisi atau mengubah kode atau ekspresi pada {what}',
  'ops.engineContainers': 'Mengubah pengaturan mesin dari proses, pool, atau lane',
  // engine data that could not be kept (lossy), shown in the canvas banner and before export
  'lossy.summary': 'Beberapa pengaturan {engine} tidak bisa dipertahankan: {items}',
  'lossy.engineC7': 'mesin Camunda 7',
  'lossy.engineC8': 'mesin Camunda 8',
  'lossy.engineNone': 'mesin',
  'lossy.more': '{items} dan {n} lainnya',
  'dialog.exportLossy.title': 'Ekspor dengan pengaturan yang hilang?',
  'dialog.exportLossy.body':
    'File hasil ekspor tidak memuat semua yang ada di diagram, jadi mungkin tidak berjalan sama di mesin. {summary}',
  'dialog.exportLossy.confirm': 'Tetap ekspor',
  // S4: approximate session cost
  'chat.cost': '{cost} sesi ini',
  'chat.costTitle': 'Perkiraan saja. Angka sebenarnya ada di halaman tagihan penyedia AI Anda.',

  // S2: remember key on this browser
  'settings.rememberKey': 'Ingat key di browser ini',
  'settings.rememberKeyHelp':
    'Memakai komputer bersama? Matikan pilihan ini, lalu hapus key setelah selesai.',
  'errors.imageNotShrunk': 'Gambar ini tidak bisa diperkecil dan ukurannya lebih dari 4 MB. Coba screenshot atau foto yang lebih kecil.',
  // S1: data safety, backup reminder
  'backup.title': 'Cadangan disarankan',
  'backup.reminder': 'Diagram Anda hanya tersimpan di browser ini. Unduh cadangan.',
  'backup.open': 'Cadangkan sekarang',
  // C2: session cost across models
  'chat.costPartial': '{cost} sesi ini, model tanpa harga tidak dihitung',
  // L2: model output that does not fit the diagram format
  'errors.badFormat':
    'Jawaban AI tidak sesuai format diagram. Coba minta satu perubahan dalam satu waktu.',
  'chat.formatError': 'Jawaban AI tidak bisa dipakai',
  // L1: layout policy and Tidy layout
  'chat.layoutTidied': 'Tata letak dirapikan karena perubahan ini tidak muat di susunan yang sekarang.',
  'canvas.tidy': 'Rapikan tata letak',
  'snapshot.beforeTidy': 'Sebelum tata letak dirapikan',
  'chat.tidied': 'Tata letak sudah dirapikan. Isi prosesnya tidak berubah.',
  'chat.tidiedTitle': 'Tata letak dirapikan',
  // L5: review fixes
  'errors.noDiagram': 'AI tidak menjawab dengan diagram. Coba lagi, ubah kalimat permintaan, atau pilih model lain.',
  'semantic.blackBoxLane': 'Pool {pool} adalah pool kosong (black box), jadi tidak bisa punya lane {lane}',
  'semantic.blackBoxElement': 'Langkah {id} ada di dalam pool kosong (black box), yang tidak bisa berisi langkah',
  // Tidy with unreadable canvas edits
  'dialog.tidyDiscard.body':
    'Edit terakhir di kanvas tidak bisa dibaca, jadi merapikan akan menata ulang diagram tersimpan tanpa edit itu.',
  'dialog.tidyDiscard.confirm': 'Buang lalu rapikan',
  // B0: unnamed gateway in a warning
  'semantic.unnamed': 'tanpa nama',
  // X0.5: storage schema v2
  'storage.newerVersion':
    'Diagram ini dibuat oleh versi app yang lebih baru. Diagram tidak ditampilkan dan tidak diubah; buka di versi yang lebih baru, atau mulai diagram baru.',
  'workspace.backupNewer':
    'Cadangan ini dibuat oleh versi app yang lebih baru. Perbarui app, lalu impor lagi.',
  // X1: engine (execution target) selector and placeholders
  'target.label': 'Mesin',
  'target.none': 'Tidak ada',
  'target.c7': 'Camunda 7',
  'target.c8': 'Camunda 8',
  'target.help':
    'Mesin yang akan menjalankan diagram ini. Pilih satu untuk mendapat pengaturannya di panel properti dan diagram yang bisa di-deploy.',
  'target.hint.none': 'Hanya gambar: tidak dijalankan, tanpa pengaturan mesin.',
  'target.hint.c7': 'Camunda 7, versi 7.20 atau lebih baru.',
  'target.hint.c8': 'Camunda 8, versi 8.6 atau lebih baru.',
  'target.blocked.engineToEngine':
    'Pengaturan Camunda 7 dan Camunda 8 tidak bisa diubah satu ke yang lain, jadi mesin tidak bisa ditukar. Buat diagram baru untuk mesin yang lain.',
  'target.blocked.hasEngineData':
    'Diagram ini punya pengaturan {engine} (misalnya penerima tugas atau tipe tugas). Kembali ke "Tidak ada" akan menghapusnya. Hapus dulu, atau tetap pakai mesin ini.',
  'target.blocked.busy': 'Tunggu asisten selesai sebelum mengganti mesin.',
  'target.blocked.failed': 'Mesin tidak bisa diganti. Coba lagi.',
  'target.blocked.title': 'Mesin tidak diganti',
  'target.idChanged':
    'Id proses adalah kunci tempat mesin men-deploy proses ini. Jika diubah, mesin menganggapnya proses baru, bukan versi baru dari yang lama.',
  'snapshot.beforeTarget': 'Sebelum mengganti mesin ke {engine}',
  'chat.targetChanged': 'Mesin diatur ke {engine}.',
  'placeholder.summary':
    '{n} langkah memakai placeholder agar bisa di-deploy; ganti sebelum dipakai sungguhan.',
  'placeholder.summaryOne':
    '1 langkah memakai placeholder agar bisa di-deploy; ganti sebelum dipakai sungguhan.',
  'placeholder.chip': '{n} placeholder',
  'placeholder.chipOne': '1 placeholder',
  'placeholder.field': 'placeholder',
  'placeholder.show': 'Lihat yang mana',
  'placeholder.hide': 'Sembunyikan daftar',
  'placeholder.kind.implementation': 'yang dijalankan',
  'placeholder.kind.script': 'kode skrip',
  'placeholder.kind.timer': 'waktu timer',
  'placeholder.kind.message': 'nama pesan',
  'placeholder.kind.error': 'kode error',
  'placeholder.kind.escalation': 'kode eskalasi',
  'placeholder.kind.signal': 'nama sinyal',
  'placeholder.kind.condition': 'kondisi cabang',
  'placeholder.kind.default': 'cabang default',
  'placeholder.kind.loop': 'koleksi yang diulang',
  // fix/ux-settings
  'settings.keyUnverified':
    'Key tersimpan, tetapi {provider} belum bisa memeriksanya sekarang, jadi model bawaan dipakai. Coba Tes koneksi nanti.',
  // fix/ux-import-i18n
  'placeholder.kind.scriptFormat': 'bahasa skrip',
  'canvas.layoutFallback':
    'Diagram tidak bisa ditata otomatis, jadi ditampilkan dengan tata letak sederhana. Geser bentuknya bila perlu.',
  'errors.importBlocked':
    '{file} tidak diimpor: {issues}. Perbaiki di aplikasi tempat file ini dibuat, lalu impor lagi. Diagram di kanvas tidak diubah.',
  'friendly.repeated': '{text} (×{n})',
  'semantic.linkNoName': 'Link antar-halaman {id} belum punya nama link',
  'semantic.linkPairing':
    'Link antar-halaman "{name}" harus punya tepat satu event throw dan satu event catch, ditemukan {throws} throw dan {catches} catch',
  'semantic.eventSubprocessType': 'Elemen {id} bukan sub-proses, jadi tidak bisa menjadi sub-proses event',
  'semantic.eventSubprocessStart': 'Sub-proses event {id} harus punya tepat satu start event, ditemukan {n}',
  'semantic.eventSubprocessTrigger':
    'Sub-proses event {id} butuh pemicu pada start event-nya, misalnya pesan atau timer',
  'semantic.eventSubprocessFlow': 'Sub-proses event {id} tidak boleh punya alur yang terhubung ke dalamnya',
  'skipped.unsupported': '{kind} {id} belum didukung dan dilewati',
  'skipped.noProcess': '{kind} {id} dilewati: diagram yang hanya berisi pool kosong tidak punya proses untuk menyimpannya',
  'skipped.laneSet': 'Pengaturan lane dari {id} tidak bisa dipertahankan',
  'skipped.foreign': 'Isi tambahan {tag} di dalam {id} tidak bisa dipertahankan',
  'skipped.connection': 'Alur {id} dilewati karena terhubung ke elemen yang dilewati',
  'skipped.multipleEvent':
    'Event {id} punya {n} pemicu sekaligus (multiple event) yang belum didukung, jadi dilewati',
  'skipped.eventDefinition': 'Event {id} memakai pemicu "{name}" yang belum didukung, jadi dilewati',
  'skipped.attribute':
    'Sebuah pengaturan pada elemen {tag} diabaikan karena file tidak mendeklarasikan namespace "{prefix}". Elemennya sendiri tetap dipakai',
  'skipped.unknownContent': 'Isi tak dikenal {tag} di dalam sebuah elemen diabaikan',
  'skipped.laneAdded': 'Pool {pool} belum punya lane, jadi satu lane ditambahkan',
  'skipped.categoryNoGroup': '{subject} merujuk ke kategori yang tidak punya bingkai grup, jadi rujukannya diabaikan',
  'skipped.definitions': 'Informasi tingkat file ({what}) tidak bisa dipertahankan',
  'skipped.defs.imports': 'tautan ke file lain',
  'skipped.defs.relationships': 'hubungan antar diagram',
  'skipped.defs.extensions': 'pengaturan tambahan',
  // fix/ux-layout
  'target.blocked.dismiss': 'Tutup pesan mesin',
};
