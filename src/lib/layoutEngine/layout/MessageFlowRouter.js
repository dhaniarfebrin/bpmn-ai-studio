// Fork addition (F3, not upstream): message flows in channels. Upstream drew a message flow
// straight through the pools between its ends, and on top of (or right beside) other flows. Each
// upstream route is checked by the app's message-flow router (polishLayout/messageFlows.ts): a
// route through a pool in between, along a pool or lane border, or within 13 px of another flow is
// replaced by the cheapest orthogonal one out of its pool, along the gap between pools (or round
// the side of the pools in between) and in, 20 px from every other flow, so each flow keeps its
// own x. The pools must already share one left edge and one width.
// ponytail: imports the app's TypeScript router instead of an engine copy; port it if the engine
// is ever used without the app.
import { is } from '../di/DiUtil.js';
import { messageFlowRoute } from '../../polishLayout/messageFlows.ts';
import { isArtifact } from './BpmnUtil.js';
import { getExpandedChildEdges } from './LayoutUtil.js';
import { resolveMessageFlowEndpoint, routeMessageFlows } from './CollaborationLayouter.js';

export function routeMessageFlowsInChannels(
    collaboration,
    layout,
    collaborationShapes,
    obstacles,
    channelOffsets) {
  const routes = routeMessageFlows(
    collaboration,
    layout.shapes,
    collaborationShapes,
    obstacles,
    channelOffsets
  );
  const parents = new Set([ ...collaborationShapes.keys() ].map(element => element.$parent));
  const shapes = new Map([ ...collaborationShapes ].map(([ element, rect ]) => [ element, {
    el: element,
    box: rect,
    container: is(element, 'bpmn:Participant') || is(element, 'bpmn:Lane'),
    expanded: is(element, 'bpmn:SubProcess') && parents.has(element)
  } ]));
  // Annotations and data objects are not in the way, as upstream: the app moves them off flows.
  const plane = { shapes: [ ...shapes.values() ].filter(shape => !isArtifact(shape.el)) };
  const pools = (collaboration.participants || []).map(participant => shapes.get(participant));
  const others = getExpandedChildEdges(layout).map(([ , pts ]) => ({ pts }));

  for (const [ messageFlow, points ] of routes) {
    const edge = {
      pts: points,
      source: shapes.get(resolveMessageFlowEndpoint(messageFlow.sourceRef, collaborationShapes)),
      target: shapes.get(resolveMessageFlowEndpoint(messageFlow.targetRef, collaborationShapes))
    };
    const next = messageFlowRoute(plane, edge, pools, others);

    if (next) {
      routes.set(messageFlow, next);
      edge.pts = next;
    }
    others.push(edge);
  }

  return routes;
}
