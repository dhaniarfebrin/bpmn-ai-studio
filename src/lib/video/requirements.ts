import { REQ_KINDS, type DocItem, type DocModel, type DocSection } from '../reqdoc/model';
import { textTable } from '../reqdoc/templates/text';
import { EMPTY_BASE } from './storyboard';
import type { Cue, RequirementsView, Scenario, Scene, Tr } from './types';

/**
 * The requirements video: a scenario made from the derived parts of the requirements document (no AI call).
 * An overview of how many requirements of each kind there are, then the top items of a few sections with
 * the ones nobody has decided yet flagged. Pure; section titles come from the document's own text table.
 */

/** Sections shown after the overview, and items shown of each. */
const MAX_SECTIONS = 5;
const MAX_ITEMS = 4;
const ITEM_CHARS = 140;

const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
const cut = (text: string) =>
  text.length > ITEM_CHARS ? `${text.slice(0, ITEM_CHARS - 1)}…` : text;

/** An item that is a requirement, or that is to confirm. */
const worth = (item: DocItem) => !!item.reqId || item.status === 'confirm';

const sectionTitle = (doc: DocModel, section: DocSection): string =>
  (textTable(doc.lang) as Record<string, string>)[section.titleKey] ?? section.id;

const kindOf = (reqId: string) => /^[A-Z]+/.exec(reqId)?.[0] ?? reqId;

export function requirementCounts(doc: DocModel): {
  counts: { kind: string; n: number }[];
  total: number;
  confirm: number;
} {
  const items = doc.sections.filter((s) => s.enabled).flatMap((s) => s.items);
  const byKind = new Map<string, number>();
  for (const i of items)
    if (i.reqId) byKind.set(kindOf(i.reqId), (byKind.get(kindOf(i.reqId)) ?? 0) + 1);
  const counts = REQ_KINDS.filter((k) => byKind.has(k)).map((k) => ({
    kind: k,
    n: byKind.get(k)!,
  }));
  return {
    counts,
    total: counts.reduce((a, c) => a + c.n, 0),
    confirm: items.filter((i) => i.status === 'confirm').length,
  };
}

const CUES: Cue[] = [
  { t: 0.1, kind: 'whoosh' },
  { t: 1.0, kind: 'pop' },
  { t: 1.4, kind: 'pop' },
];

/** The scenario of the requirements video, or null when the document has no requirement and nothing to confirm. */
export function buildRequirementScenario(
  doc: DocModel,
  tr: Tr,
  processName: string
): Scenario | null {
  const overview = requirementCounts(doc);
  // with no requirement at all the sections list the items to confirm instead, and the counts card is left out
  const onlyConfirm = overview.total === 0;
  const sections = doc.sections
    .filter((s) => s.enabled && s.items.some((i) => (onlyConfirm ? worth(i) : worth(i) && i.reqId)))
    .slice(0, MAX_SECTIONS);
  if (overview.total === 0 && (overview.confirm === 0 || sections.length === 0)) return null;

  const id = 'requirements';
  const mk = (
    sid: string,
    kind: Scene['kind'],
    s: Partial<Scene> & Pick<Scene, 'title' | 'kindLabel' | 'dur' | 'caption'>
  ): Scene => ({
    ...EMPTY_BASE,
    walkedEl: [],
    walkedFlow: [],
    altEl: [],
    altFlow: [],
    id: `${id}:${sid}`,
    kind,
    accent: 'primary',
    cues: CUES,
    pos: { i: 0, n: 0 },
    ...s,
  });

  const title = doc.meta.title.trim() || processName;
  const summary = tr('video.req.summary', { n: overview.total, c: overview.confirm });
  const scenes: Scene[] = [
    mk('intro', 'intro', {
      title,
      subtitle: tr('video.scenario.requirements'),
      kindLabel: tr('video.scenario.requirements'),
      description: tr('video.req.intro', { name: processName }),
      outcomeText: summary,
      dur: 3.6,
      caption: tr('video.cap.intro.requirements', { name: processName }),
    }),
    ...(onlyConfirm
      ? []
      : [
          mk('counts', 'requirements', {
            elId: `${id}:counts`,
            title: tr('video.req.countsTitle'),
            subtitle: summary,
            kindLabel: tr('video.kind.requirements'),
            req: { counts: overview.counts, total: overview.total, confirm: overview.confirm },
            dur: 3.4 + overview.counts.length * 0.3,
            caption: tr('video.cap.reqCounts', {
              n: overview.total,
              kinds: overview.counts.length,
              c: overview.confirm,
            }),
          }),
        ]),
  ];
  for (const s of sections) {
    const picked = s.items.filter((i) => worth(i) && i.reqId);
    const flagged = s.items.filter((i) => i.status === 'confirm' && !picked.includes(i));
    const shown = [...picked, ...flagged].slice(0, MAX_ITEMS);
    const heading = sectionTitle(doc, s);
    const req: RequirementsView = {
      ...overview,
      section: {
        title: heading,
        items: shown.map((i) => ({
          id: i.reqId,
          text: cut(clean(i.text)),
          confirm: i.status === 'confirm',
        })),
        more: Math.max(0, picked.length + flagged.length - shown.length),
      },
    };
    const open = shown.filter((i) => i.status === 'confirm').length;
    scenes.push(
      mk(`s:${s.id}`, 'requirements', {
        elId: `${id}:${s.id}`,
        title: heading,
        subtitle: tr('video.req.sectionBody', { n: picked.length }),
        kindLabel: tr('video.kind.requirements'),
        req,
        dur: 3.4 + shown.length * 0.8,
        caption: tr(open > 0 ? 'video.cap.reqSectionOpen' : 'video.cap.reqSection', {
          title: heading,
          n: picked.length,
          c: open,
        }),
      })
    );
  }
  const stepLike = scenes.filter((s) => s.elId);
  scenes.forEach((s) => {
    s.pos = { i: stepLike.indexOf(s) + 1, n: stepLike.length };
  });
  return {
    id,
    group: 'requirements',
    title: tr('video.scenario.requirementsTitle'),
    outcome: 'ok',
    outcomeText: summary,
    accent: 'primary',
    scenes,
    estSeconds: +scenes.reduce((a, x) => a + x.dur, 0).toFixed(1),
  };
}
