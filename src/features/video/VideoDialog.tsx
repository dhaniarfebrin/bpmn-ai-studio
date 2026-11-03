import { useEffect, useMemo, useRef, useState } from 'react';
import { Clapperboard, Download, Loader2, Play } from 'lucide-react';
import { useBpmnModeler } from '@/features/bpmn/BpmnModelerContext';
import { useModelSelection } from '@/features/chat/hooks/useModelSelection';
import { useFormsStore } from '@/features/forms/formsStore';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useT } from '@/i18n';
import { downloadBlob } from '@/lib/download';
import { formatCost } from '@/lib/modelPricing';
import { diagramFileName } from '@/lib/workspace';
import { estimateCostLine, estimateNarration } from '@/lib/video/estimate';
import { NARRATION_SYSTEM_PROMPT } from '@/lib/video/narration';
import { buildScenarios } from '@/lib/video/scenarios';
import type { Scenario, ScenarioGroup } from '@/lib/video/types';
import { useAppStore } from '@/store/useAppStore';
import type { GeometrySource } from './geometry';
import { cancelRender, runVideos } from './queue';
import { appTr } from './tr';
import { useVideoExtras } from './useVideoExtras';
import { useVideoStore } from './videoStore';
import { zipJobs } from './zipJobs';

const SELECT =
  'h-9 rounded-md border border-slate-300 bg-white px-2 text-[13.5px] text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500';
const GROUPS: ScenarioGroup[] = ['main', 'messages', 'alt', 'exception', 'requirements'];
const SHOWN_UNREACHED = 8;
const PRESETS = [
  { key: 'quick', height: 720, fps: 30 },
  { key: 'sharp', height: 1080, fps: 30 },
  { key: 'smooth', height: 1080, fps: 60 },
] as const;
/** Alternative and exception ids are counters (`alt1`, `exc2`): they point elsewhere once a choice changes. */
const isCounterId = (id: string) => /^(alt|exc)\d+$/.test(id);

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'video';

/** The form of the video export: pick scenarios and options, see the cost, render, download. */
export default function VideoDialog() {
  const t = useT();
  const { getModeler } = useBpmnModeler();
  const graph = useAppStore((s) => s.richGraph);
  const locale = useAppStore((s) => s.locale);
  const provider = useAppStore((s) => s.provider);
  const composerModel = useAppStore((s) => s.composerModel);
  const isConfigured = useAppStore((s) => s.isConfigured);
  const assistantBusy = useAppStore((s) => s.assistantBusy);
  const forms = useFormsStore((s) => s.forms);
  const engine = useAppStore((s) => s.engineReadiness.issues);
  // The player's blob URL is made when it opens and revoked when it closes or the dialog goes.
  const [preview, setPreview] = useState<{ id: string; url: string } | null>(null);
  const previewUrl = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    },
    []
  );
  const clearPreview = () => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
    setPreview(null);
  };
  const togglePreview = (id: string, blob: Blob) => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    const open = preview?.id !== id;
    previewUrl.current = open ? URL.createObjectURL(blob) : null;
    setPreview(open && previewUrl.current ? { id, url: previewUrl.current } : null);
  };
  const { defaultModel } = useModelSelection(provider, '');
  const model = composerModel || defaultModel;
  const [today] = useState(() => new Date());

  const v = useVideoStore();

  const extras = useVideoExtras(graph, forms, locale, engine, v.withRequirements);
  const set = useMemo(
    () =>
      graph
        ? buildScenarios(graph, forms, v.choices, appTr, {
            detail: v.detail,
            today,
            locale,
            decisions: extras.decisions,
            requirements: v.withRequirements ? extras.doc : null,
          })
        : null,
    // `appTr` follows the locale, so a language change rebuilds the captions.
    [graph, forms, v.choices, v.detail, today, locale, extras, v.withRequirements]
  );
  const scenarios = useMemo(() => set?.scenarios ?? [], [set]);
  const selectedIds = useMemo(() => {
    const wanted = v.selected ?? scenarios.slice(0, 1).map((s) => s.id);
    return wanted.filter((id) => scenarios.some((s) => s.id === id));
  }, [v.selected, scenarios]);
  const picked = useMemo(
    () => scenarios.filter((s) => selectedIds.includes(s.id)),
    [scenarios, selectedIds]
  );
  const totalSeconds = picked.reduce((a, s) => a + s.estSeconds, 0);

  const aiPossible = isConfigured && !assistantBusy;
  const ai = v.ai && aiPossible;
  const estimate = useMemo(
    () =>
      estimateNarration(
        picked,
        NARRATION_SYSTEM_PROMPT,
        t('video.langName'),
        (id) => set?.lanes.find((l) => l.id === id)?.name ?? ''
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [picked, set, locale]
  );
  const costLine = estimateCostLine({ ai, estimate, provider, model }, appTr);

  const toggle = (id: string) =>
    v.setOptions({
      selected: selectedIds.includes(id)
        ? selectedIds.filter((x) => x !== id)
        : [...selectedIds, id],
    });

  const setGroup = (ids: string[], on: boolean) =>
    v.setOptions({
      selected: on
        ? [...selectedIds, ...ids.filter((id) => !selectedIds.includes(id))]
        : selectedIds.filter((id) => !ids.includes(id)),
    });

  const setChoice = (decisionId: string, flowId: string) =>
    v.setOptions({
      choices: { ...v.choices, [decisionId]: flowId },
      selected: selectedIds.filter((id) => !isCounterId(id)),
    });

  const setRequirements = (on: boolean) => {
    const rest = selectedIds.filter((id) => id !== 'requirements');
    v.setOptions({ withRequirements: on, selected: on ? [...rest, 'requirements'] : rest });
  };

  const doneJobs = v.jobs.filter((j) => j.status === 'done' && j.blob);
  const finished = v.jobs.filter((j) => j.status === 'done' || j.status === 'error').length;
  const downloadAll = async () => {
    const blob = await zipJobs(doneJobs, (j) => {
      const scenario = scenarios.find((s) => s.id === j.id);
      return scenario
        ? fileName(scenario, j.container ?? 'mp4')
        : `${slug(j.id)}.${j.container ?? 'mp4'}`;
    });
    downloadBlob(blob, diagramFileName('zip').replace(/\.[^.]+$/, '-videos.zip'));
  };

  const close = () => {
    cancelRender();
    clearPreview();
    // The finished videos are Blobs: free them when the dialog goes.
    useVideoStore.getState().setRun({ jobs: [] });
    useVideoStore.getState().closeDialog();
  };

  const render = () => {
    const modeler = getModeler();
    if (!modeler || !set || picked.length === 0) return;
    clearPreview();
    void runVideos({
      modeler: modeler as unknown as GeometrySource,
      scenarios: picked,
      lanes: set.lanes,
      processName: set.processName,
      height: v.height,
      fps: v.fps,
      sfx: v.sfx,
      ai,
      model: composerModel || '',
      lang: t('video.langName'),
      tr: appTr,
    });
  };

  const fileName = (s: Scenario, ext: string) =>
    diagramFileName(ext).replace(/\.[^.]+$/, `-${slug(s.id)}.${ext}`);

  const hasJobs = v.jobs.length > 0;
  const preset = PRESETS.find((p) => p.height === v.height && p.fps === v.fps)?.key;
  const totalText =
    picked.length === 1
      ? t('video.total.one', { time: clock(totalSeconds) })
      : t('video.total', { n: picked.length, time: clock(totalSeconds) });
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
        data-testid="video-dialog"
      >
        <DialogHeader className="mb-4 shrink-0 border-b border-slate-200 px-6 pb-3 pt-6">
          <DialogTitle className="flex items-center gap-2">
            <Clapperboard className="h-5 w-5" />
            {t('video.title')}
          </DialogTitle>
          <DialogDescription>{t('video.intro')}</DialogDescription>
        </DialogHeader>

        <div
          className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-4 overflow-y-auto px-6 pb-4"
          data-testid="video-dialog-body"
        >
          {set && scenarios.length === 0 && (
            <p className="text-[13.5px] text-slate-600">{t('video.empty')}</p>
          )}

          {set && set.decisions.length > 0 && (
            <fieldset className="grid gap-x-6 gap-y-2 sm:grid-cols-2" disabled={v.running}>
              <legend className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-slate-500">
                {t('video.mainPath')}
              </legend>
              {set.decisions.map((d) => (
                <label key={d.id} className="flex items-center gap-2 text-[13.5px]">
                  <span className="min-w-0 flex-1 truncate">{d.name}</span>
                  <select
                    className={`${SELECT} max-w-[55%]`}
                    value={d.chosen}
                    aria-label={d.name}
                    onChange={(e) => setChoice(d.id, e.target.value)}
                  >
                    {d.branches.map((b) => (
                      <option key={b.flowId} value={b.flowId}>
                        {b.label || b.targetName}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </fieldset>
          )}

          {GROUPS.map((group) => {
            const rows = scenarios.filter((s) => s.group === group);
            // Before the requirements video exists, its row is the switch that makes it.
            const pendingRequirements = group === 'requirements' && rows.length === 0;
            if (rows.length === 0 && !pendingRequirements) return null;
            const ids = rows.map((s) => s.id);
            return (
              <fieldset key={group} className="grid gap-1" disabled={v.running}>
                <legend className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-slate-500">
                  {t(`video.group.${group}` as 'video.group.main')}
                </legend>
                {rows.length > 1 && (
                  <div className="flex gap-2 px-2 text-[12px]">
                    <button
                      type="button"
                      className="text-indigo-600 hover:underline"
                      data-testid={`video-select-all-${group}`}
                      onClick={() => setGroup(ids, true)}
                    >
                      {t('video.selectAll')}
                    </button>
                    <button
                      type="button"
                      className="text-indigo-600 hover:underline"
                      data-testid={`video-select-none-${group}`}
                      onClick={() => setGroup(ids, false)}
                    >
                      {t('video.selectNone')}
                    </button>
                  </div>
                )}
                {pendingRequirements && (
                  <div className="grid gap-0.5 px-2 py-1.5 text-[13.5px]">
                    <label
                      className="flex items-center gap-2"
                      data-testid="video-requirements-toggle"
                    >
                      <input
                        type="checkbox"
                        checked={v.withRequirements}
                        onChange={(e) => setRequirements(e.target.checked)}
                      />
                      {t('video.requirements')}
                    </label>
                    <p className="pl-6 text-[12px] text-slate-500">
                      {v.withRequirements
                        ? t('video.requirements.loading')
                        : t('video.requirements.hint')}
                    </p>
                  </div>
                )}
                {rows.map((s) => (
                  <label
                    key={s.id}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 text-[13.5px] hover:bg-slate-50"
                    data-testid={`video-scenario-${s.id}`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(s.id)}
                      onChange={() =>
                        s.group === 'requirements' ? setRequirements(false) : toggle(s.id)
                      }
                      aria-label={s.title}
                    />
                    <span className="min-w-0 flex-1 truncate">{s.title}</span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11.5px] ${
                        s.outcome === 'fail'
                          ? 'bg-red-50 text-red-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {t(`video.outcomeChip.${s.outcome}` as 'video.outcomeChip.ok')}
                    </span>
                    <span className="w-10 shrink-0 text-right text-[12px] tabular-nums text-slate-500">
                      {clock(s.estSeconds)}
                    </span>
                  </label>
                ))}
              </fieldset>
            );
          })}

          {set && set.omitted > 0 && (
            <p className="text-[12.5px] text-slate-500">{t('video.omitted', { n: set.omitted })}</p>
          )}

          <fieldset className="grid gap-2 text-[13.5px]" disabled={v.running}>
            <legend className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-slate-500">
              {t('video.quality')}
            </legend>
            <div
              role="radiogroup"
              aria-label={t('video.quality')}
              className="grid gap-1 sm:grid-cols-3"
            >
              {PRESETS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  role="radio"
                  aria-checked={preset === p.key}
                  data-testid={`video-preset-${p.key}`}
                  className={`rounded-md border px-2 py-1.5 text-[13px] ${
                    preset === p.key
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-900'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                  onClick={() => v.setOptions({ height: p.height, fps: p.fps })}
                >
                  {t(`video.preset.${p.key}` as 'video.preset.quick')}
                </button>
              ))}
            </div>
            <p className="text-[12px] text-slate-500">{t('video.keepOpen')}</p>

            <div className="grid gap-1">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={ai}
                  disabled={!aiPossible}
                  onChange={(e) => v.setOptions({ ai: e.target.checked })}
                />
                {t('video.ai')}
              </label>
              <p className="text-[12px] text-slate-500">
                {!isConfigured
                  ? t('video.ai.needsKey')
                  : assistantBusy
                    ? t('video.ai.busy')
                    : t('video.ai.privacy')}
              </p>
            </div>

            <details>
              <summary className="cursor-pointer text-[13px] text-slate-600">
                {t('video.advanced')}
              </summary>
              <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2">
                <label className="grid gap-1">
                  {t('video.detail')}
                  <select
                    className={SELECT}
                    value={v.detail}
                    onChange={(e) => v.setOptions({ detail: e.target.value as 'summary' | 'full' })}
                  >
                    <option value="summary">{t('video.detail.summary')}</option>
                    <option value="full">{t('video.detail.full')}</option>
                  </select>
                </label>
                <label className="flex items-end gap-2 pb-2">
                  <input
                    type="checkbox"
                    checked={v.sfx}
                    onChange={(e) => v.setOptions({ sfx: e.target.checked })}
                  />
                  {t('video.sfx')}
                </label>
              </div>
            </details>
          </fieldset>

          {set && set.unreached.length > 0 && (
            <p className="text-[12.5px] text-slate-500" data-testid="video-unreached">
              {t('video.unreached', {
                names: set.unreached
                  .slice(0, SHOWN_UNREACHED)
                  .map((u) => u.name)
                  .join(', '),
                more:
                  set.unreached.length > SHOWN_UNREACHED
                    ? ` (+${set.unreached.length - SHOWN_UNREACHED})`
                    : '',
              })}
            </p>
          )}

          {hasJobs && (
            <ul className="grid gap-1" data-testid="video-jobs">
              {v.jobs.map((j) => (
                <li key={j.id} className="grid gap-1 text-[13.5px]">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{j.title}</span>
                    {j.status === 'rendering' && (
                      <span className="flex items-center gap-1 text-slate-500" role="status">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        {Math.round(j.progress * 100)}%
                      </span>
                    )}
                    {j.status === 'pending' && (
                      <span className="text-slate-400">{t('video.job.pending')}</span>
                    )}
                    {j.status === 'error' && <span className="text-red-600">{j.error}</span>}
                    {j.status === 'done' && j.blob && (
                      <Button
                        size="sm"
                        variant="outline"
                        data-testid={`video-download-${j.id}`}
                        onClick={() => {
                          const scenario = scenarios.find((s) => s.id === j.id);
                          if (j.blob && scenario)
                            downloadBlob(j.blob, fileName(scenario, j.container ?? 'mp4'));
                        }}
                      >
                        <Download className="mr-1 h-3.5 w-3.5" />
                        {(j.container ?? 'mp4').toUpperCase()} {(j.blob.size / 1048576).toFixed(1)}{' '}
                        MB
                      </Button>
                    )}
                    {j.status === 'done' && j.blob && (
                      <Button
                        size="sm"
                        variant="ghost"
                        data-testid={`video-preview-${j.id}`}
                        aria-pressed={preview?.id === j.id}
                        onClick={() => j.blob && togglePreview(j.id, j.blob)}
                      >
                        <Play className="mr-1 h-3.5 w-3.5" />
                        {preview?.id === j.id ? t('video.preview.close') : t('video.preview')}
                      </Button>
                    )}
                    {j.status === 'done' && j.noAudio && (
                      <span className="text-[12px] text-amber-600">{t('video.job.noAudio')}</span>
                    )}
                  </div>
                  {preview?.id === j.id && j.status === 'done' && (
                    <video
                      src={preview.url}
                      controls
                      className="w-full rounded-md bg-black"
                      data-testid="video-preview"
                    />
                  )}
                </li>
              ))}
            </ul>
          )}

          {doneJobs.length > 1 && (
            <div>
              <Button
                size="sm"
                variant="outline"
                data-testid="video-download-all"
                onClick={() => void downloadAll()}
              >
                <Download className="mr-1 h-3.5 w-3.5" />
                {t('video.downloadAll')}
              </Button>
            </div>
          )}
        </div>

        <div
          className="grid shrink-0 gap-2 border-t border-slate-200 bg-white px-6 py-3"
          data-testid="video-footer"
        >
          <div
            className="text-[13px] text-slate-700"
            data-testid="video-cost"
            aria-live="polite"
            title={t('video.cost')}
          >
            {totalText}. {costLine}
            {v.running && (
              <span className="ml-2 text-slate-500">
                {t('video.progress', {
                  done: Math.min(finished + 1, v.jobs.length),
                  n: v.jobs.length,
                })}
              </span>
            )}
          </div>
          {v.usage && (
            <div className="text-[12.5px] text-slate-700" data-testid="video-usage">
              {t('video.cost.actual', {
                input: v.usage.input.toLocaleString('en-US'),
                output: v.usage.output.toLocaleString('en-US'),
                cost: v.usage.cost === null ? t('video.cost.unpriced') : formatCost(v.usage.cost),
              })}
            </div>
          )}
          {v.notice && (
            <p className="text-[13px] text-red-600" role="alert">
              {v.notice}
            </p>
          )}
          <div className="flex justify-end gap-2">
            {v.running ? (
              <Button variant="outline" onClick={cancelRender}>
                {t('common.cancel')}
              </Button>
            ) : (
              <Button variant="outline" onClick={close}>
                {t('common.close')}
              </Button>
            )}
            <Button
              onClick={render}
              disabled={v.running || picked.length === 0}
              data-testid="video-render"
            >
              {picked.length === 1
                ? t('video.render.one')
                : t('video.render', { n: picked.length })}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
