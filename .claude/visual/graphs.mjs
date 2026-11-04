const el = (id, type, name, laneId) => ({ id, type, name, laneId });
const f = (id, from, to, label) => ({ id, from, to, kind: 'sequence', ...(label ? { label } : {}) });
const base = (elements, flows, extraPools = []) => ({
  version: 1, description: 'Pengajuan cuti',
  meta: { createdAt: '2026-10-29T00:00:00Z', updatedAt: '2026-10-29T00:00:00Z', originalPrompt: 'cuti', editHistory: [] },
  process: { id: 'Process_cuti', name: 'Pengajuan Cuti Karyawan', kind: extraPools.length ? 'collaboration' : 'process' },
  pools: [{ id: 'pool_main', name: 'Pengajuan Cuti Karyawan' }, ...extraPools],
  lanes: [
    { id: 'lane_k', name: 'Karyawan', order: 0, poolId: 'pool_main' },
    { id: 'lane_a', name: 'Atasan', order: 1, poolId: 'pool_main' },
    { id: 'lane_h', name: 'HR', order: 2, poolId: 'pool_main' },
  ],
  elements, flows,
});
const common = [
  el('start', 'bpmn:StartEvent', 'Mulai', 'lane_k'),
  el('form', 'bpmn:UserTask', 'Mengisi Form Cuti', 'lane_k'),
  el('quota', 'bpmn:UserTask', 'Cek Sisa Kuota Cuti', 'lane_h'),
  el('review', 'bpmn:UserTask', 'Meninjau Pengajuan', 'lane_a'),
  el('gw', 'bpmn:ExclusiveGateway', 'Disetujui?', 'lane_a'),
  el('reject', 'bpmn:SendTask', 'Kirim Notifikasi Penolakan', 'lane_a'),
  el('end_rej', 'bpmn:EndEvent', 'Cuti Ditolak', 'lane_k'),
  el('record', 'bpmn:ServiceTask', 'Mencatat Cuti', 'lane_h'),
  el('notify', 'bpmn:SendTask', 'Kirim Notifikasi Persetujuan', 'lane_h'),
  el('end_ok', 'bpmn:EndEvent', 'Cuti Disetujui', 'lane_k'),
];
const tail = [
  f('f3', 'review', 'gw'), f('f4', 'gw', 'reject', 'Tidak'), f('f5', 'reject', 'end_rej'),
  f('f6', 'gw', 'record', 'Ya'), f('f7', 'record', 'notify'), f('f8', 'notify', 'end_ok'),
];
export const step2 = base(common, [f('f1', 'start', 'form'), f('f2', 'form', 'quota'), f('f2b', 'quota', 'review'), ...tail]);
export const step3 = base(
  [...common, el('gq', 'bpmn:ExclusiveGateway', 'Kuota Cukup?', 'lane_h'), el('nq', 'bpmn:SendTask', 'Kirim Notifikasi Kuota Tidak Cukup', 'lane_h'), el('end_q', 'bpmn:EndEvent', 'Kuota Tidak Cukup', 'lane_k')],
  [f('f1', 'start', 'form'), f('f2', 'form', 'quota'), f('fq', 'quota', 'gq'), f('fq1', 'gq', 'review', 'Ya'), f('fq2', 'gq', 'nq', 'Tidak'), f('fq3', 'nq', 'end_q'), ...tail],
);
export const step5 = { ...step3, pools: [...step3.pools, { id: 'pool_client', name: 'Client', blackBox: true }], process: { ...step3.process, kind: 'collaboration' } };
