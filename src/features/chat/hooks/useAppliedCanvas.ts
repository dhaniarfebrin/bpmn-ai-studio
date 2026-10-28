import { useState } from 'react';
import type { RichGraph } from '@/lib/richGraphSchema';
import type { AppliedCanvas } from '../submit/types';

function createAppliedCanvas(): AppliedCanvas {
  let graph: RichGraph | null = null;
  let xml: string | null = null;
  return {
    graph: () => graph,
    xml: () => xml,
    commitApplied: (nextGraph, nextXml) => {
      graph = nextGraph;
      xml = nextXml;
    },
    commitGraph: (nextGraph) => {
      graph = nextGraph;
    },
    commitXml: (nextXml) => {
      xml = nextXml;
    },
  };
}

// Single owner of the applied graph/XML. The object is stable for the
// hook's lifetime, so callbacks can depend on it freely.
export function useAppliedCanvas(): AppliedCanvas {
  const [applied] = useState(createAppliedCanvas);
  return applied;
}
