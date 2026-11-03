import type { RichGraphElement } from '../richGraphSchema';

/**
 * The video as data. Everything the renderer draws is in a Scene, so the pure core (trace, storyboard,
 * scenarios) never touches the DOM and the renderer never reads the diagram.
 */

/** Translator for text shown in the video; the core never imports the i18n module. */
export type Tr = (key: string, params?: Record<string, string | number>) => string;

export type Accent = 'primary' | 'warn' | 'fail' | 'teal';
export type Outcome = 'ok' | 'fail' | 'loop' | 'rejoin';
export type ScenarioGroup = 'main' | 'alt' | 'exception' | 'messages' | 'requirements';
export type Detail = 'summary' | 'full';

export type SceneKind =
  | 'intro'
  | 'start'
  | 'form'
  | 'auto'
  | 'decision'
  | 'parallel'
  | 'merge'
  | 'end'
  | 'exception'
  | 'message'
  | 'enter'
  | 'leave'
  | 'jump'
  | 'rule'
  | 'requirements';

export interface Cue {
  t: number;
  kind: 'whoosh' | 'pop' | 'click' | 'tick' | 'ding' | 'chime';
  d?: number;
}

export interface Chip {
  k: string;
  v: string;
}

export interface MessageRef {
  flowId: string;
  name: string;
  /** The other party: the receiver of an outgoing message, the sender of an incoming one. */
  peer: string;
}

export interface FieldView {
  key: string;
  kind: string;
  label: string;
  required: boolean;
  value: string;
}

export interface BranchView {
  flowId: string;
  label: string;
  targetName: string;
}

export interface TrackView {
  laneName: string;
  names: string[];
  at: number;
  dur: number;
}

/** A business rule task checked against sample values: the row that matches and what it gives. */
export interface RuleView {
  decisionName: string;
  hitPolicy: string;
  /** 1-based row that matched, of `total`; the first row when none matched. */
  index: number;
  total: number;
  matched: boolean;
  inputs: { label: string; entry: string; sample: string }[];
  outputs: { label: string; value: string }[];
}

/** One scene of the requirements video: the counts per kind, or the top items of one section. */
export interface RequirementsView {
  counts: { kind: string; n: number }[];
  total: number;
  confirm: number;
  section?: {
    title: string;
    items: { id?: string; text: string; confirm: boolean }[];
    more: number;
  };
}

export interface Scene {
  id: string;
  kind: SceneKind;
  elId?: string;
  /** Diagram elements lit in this scene; the camera frames them. */
  hl: string[];
  laneIds: string[];
  laneId?: string;
  title: string;
  subtitle?: string;
  /** Small pill above the title ("Service task", "Decision"). */
  kindLabel: string;
  flows: { id: string; delay?: number }[];
  chips: Chip[];
  msgIn: MessageRef[];
  msgOut: MessageRef[];
  formFields?: FieldView[];
  moreFields?: number;
  totalFields?: number;
  branches?: BranchView[];
  chosen?: string;
  reasonText?: string;
  tracks?: TrackView[];
  /** Tracks of the group the card has no room for (shown as "+n more"). */
  moreTracks?: number;
  mergeMode?: 'rejoin' | 'loopback';
  targetName?: string;
  outcome?: 'ok' | 'fail';
  terminate?: boolean;
  /** Intro only. */
  description?: string;
  outcomeText?: string;
  accent: Accent;
  dur: number;
  caption: string;
  cues: Cue[];
  /** Elements and flows already walked on the main path, and on this alternative, before this scene. */
  walkedEl: string[];
  walkedFlow: string[];
  altEl: string[];
  altFlow: string[];
  /** The subprocess a scene sits inside (or enters or leaves); the renderer frames it. */
  frameId?: string;
  frameName?: string;
  /** Enter scenes: how many steps the subprocess has, and whether it is an event subprocess that interrupts. */
  innerCount?: number;
  interrupting?: boolean;
  /** Multi-instance task: shown as a badge on the element and as chips. */
  multi?: { mode: 'parallel' | 'sequential' };
  /** Link throw to catch: the renderer draws an arc between the two. */
  jump?: { from: string; to: string; name: string };
  rule?: RuleView;
  req?: RequirementsView;
  /** Exception scenes that undo work (cancel, compensation). */
  undo?: boolean;
  /** "Step i of n" (0 for scenes without an element). */
  pos: { i: number; n: number };
}

export interface Scenario {
  id: string;
  group: ScenarioGroup;
  title: string;
  /** "What if ...?" for alternatives and exceptions. */
  question?: string;
  outcome: Outcome;
  outcomeText: string;
  accent: Accent;
  scenes: Scene[];
  estSeconds: number;
}

export interface DecisionInfo {
  id: string;
  name: string;
  laneName: string;
  branches: BranchView[];
  chosen: string;
}

export interface ScenarioSet {
  scenarios: Scenario[];
  /** Decisions on the main path(s), for "Set main path". */
  decisions: DecisionInfo[];
  /** Flow elements (and message flows) no scenario narrates: never silently dropped. */
  unreached: { id: string; name: string }[];
  /** Scenarios dropped by the cap. */
  omitted: number;
  /** Lanes of the whole diagram, drawn as role chips in the intro. */
  lanes: { id: string; name: string }[];
  processName: string;
}

export type El = RichGraphElement;
