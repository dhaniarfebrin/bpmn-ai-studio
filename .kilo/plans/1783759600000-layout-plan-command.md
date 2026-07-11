# Plan: LAYOUT_PLAN command untuk lane assignment yang eksplisit

## Goal
LLM sering menaruh node di lane yang salah (mis. task karyawan tergenerate di lane
perusahaan). Root cause = tidak ada satu tempat di mana model memaksa dirinya untuk
menyatakan "node ini masuk lane mana". Solusi: satu command tunggal `LAYOUT_PLAN`
yang berisi peta lane → nodes final. FE apply-nya sebagai final pass — memindahkan
node yang salah lane ke lane yang benar dan menegakkan urutan lane top→bottom.

Ini **bukan** perubahan visual autolayout. `autoLayoutCanvas` yang ada tetap
jalan; LAYOUT_PLAN hanya menetapkan **assignment semantik** yang jadi input untuk
autolayout.

## Root cause (verified)
- `[STATE]` sudah memuat `l` (lane id) per node (`src/lib/bpmnSemantic.ts:99`),
  jadi model tahu current placement.
- Tetapi saat model generate command (`CREATE_NODE`, `APPEND_AFTER`, dst.),
  field `laneId` sering di-skip atau salah. Contoh: `APPEND_AFTER` mewarisi
  parent dari `source.parent` tanpa opsi override lane (`bpmnCommands.ts:275`).
- Efeknya: node muncul di lane default/pertama, bukan yang dimaksud user.
- Tidak ada mekanisme "koreksi" satu paket. `MOVE_TO_LANE` bisa dipakai
  per-node tapi model jarang emit kalau tidak diminta eksplisit.

## Approach: single LAYOUT_PLAN command (per user's pick)

### Schema
```json
{
  "action": "LAYOUT_PLAN",
  "lanes": [
    { "id": "Lane_Karyawan", "name": "Karyawan", "nodes": ["StartEvent_1", "Task_Ajukan"] },
    { "id": "Lane_HR",       "name": "HR",       "nodes": ["Task_Review", "EndEvent_1"] }
  ]
}
```
- `lanes[].id` (required): existing atau baru. Kalau baru & belum dibuat, FE
  auto-`CREATE_LANE` menggunakan `name`.
- `lanes[].name` (optional): dipakai jika create fallback.
- `lanes[].nodes` (required, array of node id strings): daftar node yang **harus**
  ada di lane ini. Node tidak terdaftar di plan → tak disentuh.
- Array order = urutan lane top→bottom.

### Execution semantics (jalan setelah semua command lain di batch)
1. Untuk tiap entri `lanes[i]`:
   - Kalau `id` tidak ada di canvas & `name` diisi → jalankan CREATE_LANE.
   - Untuk tiap `nodeId` di `lanes[i].nodes`:
     - Kalau node tak ada → skip + record failed reason.
     - Kalau node sudah di lane target → no-op.
     - Kalau tidak → panggil path yang sama dengan `MOVE_TO_LANE`
       (`bpmnCommands.ts:418`), termasuk deduplikasi `flowNodeRef`.
2. Reorder lane children dalam parent pool sesuai array order plan (top→bottom),
   supaya visual final match dengan intent. Implementasi: manipulasi
   `pool.children`-nya lanes-only slice + rerun autoLayoutCanvas (yang iterate
   `lanes` dalam creation-order → jadi urutan diperbaiki via reorder).
3. Setelah LAYOUT_PLAN dieksekusi, `autoLayoutCanvas` tetap dipanggil oleh
   `useChatLogic` (sudah begitu sekarang) — tidak ada perubahan di sana.

### Prioritas & interaksi dengan command lain
- LAYOUT_PLAN **selalu terakhir** dalam batch. Jika model menaruhnya di tengah
  array, FE akan re-order eksekusi ke akhir. Alasan: assignment akhir yang
  benar > order eksekusi.
- Jika ada `MOVE_TO_LANE` biasa **dan** LAYOUT_PLAN yang bertentangan, LAYOUT_PLAN
  menang (dieksekusi terakhir).
- LAYOUT_PLAN tidak mengganggu proses tanpa lane/pool — kalau tidak ada
  participant/lane, FE skip + record warning ("no lanes to assign to").

## Design notes / gaps
1. **Reorder lanes dalam pool.** bpmn-js tidak punya API sekelas
   `reorderChildren`. Cara aman: manipulasi `businessObject.laneSet[0].lanes[]`
   array + rerun `importXML` — mahal. Alternatif: gunakan `modeling.moveShape`
   dengan target y untuk memaksa lane pindah baris; lalu autoLayoutCanvas
   ambil urutan hasilnya. **Rencana:** patch `pool.children` order in-place
   (bpmn-js membacanya sekali dalam autoLayoutCanvas), tidak menyentuh
   businessObject XML level. Ini in-memory only; kalau user save XML, urutan
   XML bisa berbeda dari visual — trade-off yang bisa diterima untuk v1.
2. **CREATE_LANE fallback.** Aman: reuse jalur `CREATE_LANE` di `applyCommands`.
3. **State ekstensi.** Tidak perlu — `l` field per node sudah cukup untuk
   putaran continuation berikutnya melihat hasil plan.
4. **Truncation.** LAYOUT_PLAN adalah satu object; tolerant parser
   (`extractCompleteCommands`) drop kalau object cut mid-way. Kalau hilang,
   continuation prompt (`CONTINUATION_HINT`) akan trigger model untuk emit
   ulang — tapi seluruh plan bisa hilang. **Mitigasi:** system prompt
   mewajibkan LAYOUT_PLAN diletakkan **paling depan** dalam array (bukan
   paling belakang) supaya kemungkinan lolos truncation tinggi. Eksekusi
   tetap terakhir.

## Task list (ordered)

1. **Extend BpmnCommand union + validator.**
   - `src/lib/bpmnCommands.ts`: tambah variant
     `{ action: 'LAYOUT_PLAN'; lanes: Array<{ id: string; name?: string; nodes: string[] }> }`.
   - `src/lib/bpmnParser.ts` `isValidCommand`: tambah cabang `LAYOUT_PLAN` yang
     validate `Array.isArray(cmd.lanes)` + tiap lane punya `id: string` &
     `Array.isArray(nodes)` & tiap node id string.

2. **Executor.**
   - `src/lib/bpmnCommands.ts` `applyCommands`:
     - Sebelum switch loop: pisahkan `commands` jadi `regular` + `layoutPlan`
       (paling akhir dieksekusi meski model taruh di depan).
     - Tambah `case 'LAYOUT_PLAN'` implementasi:
       a. Untuk tiap lane entry: cek exist; kalau tidak & `name` ada, jalankan
          logic CREATE_LANE (extract ke helper kecil untuk reuse).
       b. Untuk tiap `nodeId`: cek node ada + cek current lane; jika beda,
          jalankan logic MOVE_TO_LANE (extract ke helper).
       c. In-memory reorder `pool.children`: cari pool induk dari lane-lane
          plan, sort `.children` slot lane-lane match array order plan.
     - Perbarui `result.ok` dan `result.failed` per operasi.

3. **useChatLogic hookup.**
   - Tidak perlu perubahan besar. Loop yang ada sudah batch commands via
     `COMMAND_BATCH_SIZE`. **Tambahkan:** kalau ada `LAYOUT_PLAN` dalam
     `commands`, split-nya digabungkan ke batch terakhir (jangan sampai
     LAYOUT_PLAN dieksekusi sebelum node-nya dibuat karena bisa jatuh ke
     batch lebih awal). Alternatif simpler: `applyCommands` internal sort
     LAYOUT_PLAN ke belakang (sudah dilakukan di Task 2).

4. **System prompt update.**
   - `src/lib/skill.ts`:
     - Section baru "Lane Assignment (WAJIB kalau ada lane/pool)":
       "Setiap kali diagram punya atau akan memiliki lane, **kamu WAJIB emit
        satu `LAYOUT_PLAN` command di awal array** yang memetakan setiap node
        ke lane target. FE akan mengeksekusinya terakhir untuk memastikan
        assignment sesuai intent user."
     - Tambah example baru (Example 4) input: proses cuti dengan 2 lane
       (Karyawan, HR), output: array commands dengan `LAYOUT_PLAN` di depan +
       CREATE_LANE + CREATE_NODE seperti biasa.
     - Update CRITICAL RULES: tambahkan poin "LAYOUT_PLAN wajib bila ada lane".

5. **State (opsional).** `bpmnSemantic.ts` sudah cukup — tidak perlu edit.

6. **Self-check.**
   - Update `src/lib/bpmnParser.selfcheck.ts`:
     - assert LAYOUT_PLAN object valid diterima oleh `extractCompleteCommands`.
     - assert LAYOUT_PLAN dengan `lanes` bukan array ditolak.

## Edge cases
- LAYOUT_PLAN referensi nodeId yang tidak ada → record failed, jangan gagalkan
  seluruh plan.
- LAYOUT_PLAN referensi laneId yang tidak ada & `name` kosong → record failed.
- LAYOUT_PLAN & MOVE_TO_LANE contradict → LAYOUT_PLAN menang (dieksekusi
  terakhir).
- Diagram tanpa pool/lane sama sekali (`participants.length === 0`) tapi
  LAYOUT_PLAN muncul → skip eksekusi, tambah warning ke `renderError`.
- Multiple LAYOUT_PLAN dalam satu batch → merge; entri lane terakhir menang
  untuk `nodes` yang duplikat; order dari LAYOUT_PLAN terakhir.
- Truncation mid-LAYOUT_PLAN → drop; continuation round akan menerima STATE
  lengkap (dengan `l` field) dan model bisa emit ulang.

## Validation
- Build (`bun run build`) hijau.
- Self-check (`bun run src/lib/bpmnParser.selfcheck.ts`) hijau.
- Manual smoke test: prompt "buat proses cuti 2 lane: Karyawan (Ajukan) dan HR
  (Review, Approve)". Verifikasi Ajukan berakhir di lane Karyawan, Review dan
  Approve di lane HR. Verifikasi lane order top→bottom sesuai plan.
- Regresi: prompt tanpa lane (single-pool) tidak boleh regresi — LAYOUT_PLAN
  seharusnya tidak diemit oleh model per prompt update.

## Out of scope
- Koordinat absolut x/y per node.
- Kontrol column alignment antar lane (di luar apa yang autoLayoutCanvas
  hasilkan berbasis topological levels).
- Perubahan `autoLayoutCanvas` algoritma dasar.
- Extraksi LAYOUT_PLAN dari BPMN XML saat user importXML dari file.

## Implementation note
Butuh source edits — switch ke agent implementasi untuk eksekusi.
