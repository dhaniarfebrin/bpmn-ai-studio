import type { FullGraph, PatchOp, Node } from './graphSchema';

type Side = 'top' | 'right' | 'bottom' | 'left';

function mapNode(nodes: Node[], id: string, fn: (n: Node) => Node): Node[] {
  return nodes.map(n => n.id === id ? fn(n) : n);
}

export function applyPatch(graph: FullGraph, ops: PatchOp[]): FullGraph {
  let { nodes, lanes = [], pools = [] } = graph;

  for (const op of ops) {
    switch (op.op) {
      case 'add_node':
        if (!nodes.find(n => n.id === op.node.id)) {
          nodes = [...nodes, op.node];
        }
        break;

      case 'remove_node': {
        nodes = nodes.filter(n => n.id !== op.id);
        // Remove dangling connections pointing to removed node
        nodes = nodes.map(n => {
          const connections = { ...n.connections };
          for (const side of ['top', 'right', 'bottom', 'left'] as Side[]) {
            if (connections[side]?.toId === op.id) delete connections[side];
          }
          const extraEdges = n.extraEdges?.filter(e => e.toId !== op.id);
          return { ...n, connections, ...(extraEdges?.length ? { extraEdges } : { extraEdges: undefined }) };
        });
        break;
      }

      case 'rename':
        nodes = mapNode(nodes, op.id, n => ({ ...n, name: op.name }));
        break;

      case 'move':
        nodes = mapNode(nodes, op.id, n => ({ ...n, center: { x: Math.round(op.center.x), y: Math.round(op.center.y) } }));
        break;

      case 'set_lane':
        nodes = mapNode(nodes, op.id, n => ({ ...n, laneId: op.laneId }));
        break;

      case 'connect':
        nodes = mapNode(nodes, op.fromId, n => ({
          ...n,
          connections: {
            ...n.connections,
            [op.fromSide]: { toId: op.toId, kind: op.kind ?? 'sequence', ...(op.label && { label: op.label }) },
          },
        }));
        break;

      case 'disconnect':
        nodes = nodes.map(n => {
          if (n.id !== op.fromId) return n;
          const connections = { ...n.connections };
          for (const side of ['top', 'right', 'bottom', 'left'] as Side[]) {
            if (connections[side]?.toId === op.toId) delete connections[side];
          }
          const extraEdges = n.extraEdges?.filter(e => e.toId !== op.toId);
          return { ...n, connections, ...(extraEdges?.length ? { extraEdges } : { extraEdges: undefined }) };
        });
        break;

      case 'add_lane':
        if (!lanes.find(l => l.id === op.lane.id)) {
          lanes = [...lanes, op.lane];
        }
        break;

      case 'remove_lane': {
        lanes = lanes.filter(l => l.id !== op.id);
        pools = pools.map(p => ({ ...p, laneIds: p.laneIds.filter(lid => lid !== op.id) }));
        nodes = nodes.map(n => n.laneId === op.id ? { ...n, laneId: undefined } : n);
        break;
      }
    }
  }

  return {
    ...graph,
    nodes,
    ...(lanes.length ? { lanes } : {}),
    ...(pools.length ? { pools } : {}),
  };
}
