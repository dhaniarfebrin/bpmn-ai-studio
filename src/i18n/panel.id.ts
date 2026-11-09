import type { panelEn } from './panel.en';

export const panelId: Record<keyof typeof panelEn, string> = {
  'panel.help.documentation': 'Tampil sebagai tujuan langkah ini di dokumen kebutuhan.',
  'panel.help.taskDefinitionType': 'Nama job worker yang menjalankan langkah ini. Pakai teks yang sama dengan job type di worker.',
  'panel.help.assignmentDefinitionAssignee': 'Siapa yang mengerjakan tugas: nama pengguna, atau ekspresi FEEL seperti =manager.',
  'panel.help.assignmentDefinitionCandidateGroups': 'Grup yang boleh mengambil tugas: daftar dipisah koma, atau ekspresi FEEL.',
  'panel.help.messageSubscriptionCorrelationKey': 'Ekspresi FEEL yang mencocokkan pesan masuk dengan instance proses ini, misalnya =orderId.',
  'panel.help.targetProcessId': 'Id proses yang dipanggil, misalnya shipping-process. Harus sama dengan id proses yang dipanggil.',
  'panel.help.decisionId': 'Id keputusan yang dijalankan, sesuai penulisan di berkas DMN.',
  'panel.help.conditionExpression.c8': 'Ekspresi FEEL yang menghasilkan true atau false, misalnya =amount > 1000. Alur dijalankan bila hasilnya true.',
  'panel.help.multiInstance-inputCollection': 'Ekspresi FEEL yang menghasilkan daftar untuk diulang. Satu instance jalan untuk setiap item.',
  'panel.help.formId': 'Id formulir yang tampil untuk tugas ini. Harus sama dengan id formulir yang sudah di-deploy.',
  'panel.help.externalTopic': 'Topik yang ditunggu external worker. Pakai teks yang sama di worker.',
  'panel.help.assignee': 'Id pengguna yang mengerjakan tugas. Bisa berupa ekspresi seperti ${initiator}.',
  'panel.help.candidateGroups': 'Grup yang boleh mengambil tugas: daftar dipisah koma, atau ekspresi.',
  'panel.help.candidateUsers': 'Pengguna yang boleh mengambil tugas: daftar dipisah koma, atau ekspresi.',
  'panel.help.formKey': 'Formulir yang tampil untuk tugas ini, misalnya embedded:app:forms/review.html.',
  'panel.help.asynchronousContinuationBefore': 'Menjalankan langkah ini sebagai job sendiri. Pekerjaan sebelumnya disimpan dulu, jadi kegagalan di sini tidak membatalkannya.',
  'panel.help.historyTimeToLive': 'Jumlah hari riwayat instance yang selesai disimpan. Kosongkan untuk memakai bawaan mesin.',
  'panel.help.calledElement': 'Process definition key dari proses yang dipanggil. Harus sama dengan id proses yang dipanggil.',
  'panel.help.conditionExpression.c7': 'Ekspresi yang menghasilkan true atau false, misalnya ${amount > 1000}. Alur dijalankan bila hasilnya true.',
};
