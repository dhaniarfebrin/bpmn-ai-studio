import { useCallback, useMemo, useState } from 'react';
import type { FormValues } from '@/lib/forms/formConditions';
import { useAppStore } from '@/store/useAppStore';
import { useFormsStore } from './formsStore';
import { computeWalk, editsFrom, type WalkResult, type WalkStep } from './walkPath';

const NO_WALK: WalkResult = { steps: [], values: {}, samples: {}, unwalked: [] };

export interface Walkthrough {
  walk: WalkResult;
  steps: WalkStep[];
  index: number;
  step: WalkStep | undefined;
  /** Moves by `delta` steps, stopping at the first and the last. */
  go: (delta: number) => void;
  goTo: (index: number) => void;
  /** The presenter typed in the form of `taskId`: keep what differs from the sample. */
  edit: (taskId: string, values: FormValues) => void;
  /** Back to the sample data for one form. */
  resetSample: (taskId: string) => void;
  hasEdits: (taskId: string) => boolean;
  /** The presenter picked a branch of a gateway. */
  choose: (gatewayId: string, flowId: string) => void;
  /** The presenter took a boundary event of a step, or `null` to go back to the normal way on. */
  takeBoundary: (hostId: string, boundaryId: string | null) => void;
}

/**
 * State of one walkthrough: where the presenter is, what they typed and which branches they picked. The path itself is
 * never stored: it is computed again from those and the stored forms, so it always agrees with them.
 */
export function useWalkthrough(): Walkthrough {
  const graph = useAppStore((s) => s.richGraph);
  const forms = useFormsStore((s) => s.forms);
  const [today] = useState(() => new Date());
  const [edits, setEdits] = useState<Record<string, FormValues>>({});
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [exceptions, setExceptions] = useState<Record<string, string>>({});
  const [cursor, setCursor] = useState(0);

  const walk = useMemo(
    () => (graph ? computeWalk({ graph, forms, edits, choices, exceptions, today }) : NO_WALK),
    [graph, forms, edits, choices, exceptions, today]
  );
  const last = Math.max(0, walk.steps.length - 1);
  const index = Math.min(cursor, last);

  const goTo = useCallback((to: number) => setCursor(Math.max(0, Math.min(to, last))), [last]);
  const go = useCallback((delta: number) => goTo(index + delta), [goTo, index]);

  const edit = useCallback(
    (taskId: string, values: FormValues) => {
      const form = forms[taskId];
      const sample = walk.samples[taskId];
      if (!form || !sample) return;
      setEdits((prev) => {
        const next = editsFrom(form, values, sample);
        if (Object.keys(next).length === 0) {
          const { [taskId]: _gone, ...rest } = prev;
          void _gone;
          return rest;
        }
        return { ...prev, [taskId]: next };
      });
    },
    [forms, walk.samples]
  );
  const resetSample = useCallback(
    (taskId: string) =>
      setEdits((prev) => {
        const { [taskId]: _gone, ...rest } = prev;
        void _gone;
        return rest;
      }),
    []
  );
  const choose = useCallback(
    (gatewayId: string, flowId: string) => setChoices((prev) => ({ ...prev, [gatewayId]: flowId })),
    []
  );
  const takeBoundary = useCallback(
    (hostId: string, boundaryId: string | null) =>
      setExceptions((prev) => {
        const { [hostId]: _gone, ...rest } = prev;
        void _gone;
        return boundaryId ? { ...rest, [hostId]: boundaryId } : rest;
      }),
    []
  );

  return {
    walk,
    steps: walk.steps,
    index,
    step: walk.steps[index],
    go,
    goTo,
    edit,
    resetSample,
    hasEdits: (taskId) => taskId in edits,
    choose,
    takeBoundary,
  };
}
