import type BpmnModeler from 'bpmn-js/lib/Modeler';

export type BpmnCommand =
  | { action: 'APPEND_AFTER'; source: string; nodeType: string; name?: string; newId?: string }
  | { action: 'RENAME'; target: string; name: string }
  | { action: 'REMOVE'; target: string }
  | { action: 'CONNECT'; from: string; to: string }
  | { action: 'DISCONNECT'; from: string; to: string }
  | { action: 'REPLACE_TYPE'; target: string; newType: string }
  | { action: 'CREATE_NODE'; id: string; nodeType: string; name?: string; laneId?: string; poolId?: string }
  // --- New Lane/Pool commands ---
  | { action: 'CREATE_LANE'; name: string; laneId?: string }
  | { action: 'DELETE_LANE'; laneId: string }
  | { action: 'RENAME_LANE'; laneId: string; name: string }
  | { action: 'MOVE_TO_LANE'; nodeId: string; laneId: string }
  | { action: 'CREATE_POOL'; name: string; poolId?: string }
  | { action: 'LAYOUT_PLAN'; lanes: Array<{ id: string; name?: string; nodes: string[] }> };

export const ALLOWED_NODE_TYPES = [
  'bpmn:Task',
  'bpmn:UserTask',
  'bpmn:ServiceTask',
  'bpmn:ScriptTask',
  'bpmn:StartEvent',
  'bpmn:EndEvent',
  'bpmn:ExclusiveGateway',
  'bpmn:ParallelGateway',
] as const;

export type AllowedNodeType = (typeof ALLOWED_NODE_TYPES)[number];

function isAllowedNodeType(type: string): type is AllowedNodeType {
  return ALLOWED_NODE_TYPES.includes(type as AllowedNodeType);
}

export function autoLayoutCanvas(modeler: BpmnModeler) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const m = modeler as any;
  const elementRegistry = m.get('elementRegistry');
  const modeling = m.get('modeling');

  if (!elementRegistry || !modeling) return;

  const participants = elementRegistry.filter((e: any) => e.type === 'bpmn:Participant');
  if (participants.length === 0) return; // For non-pool diagrams, rely on default layouting

  // Layout Constants
  const POOL_X = 100;
  let currentPoolY = 100;
  const LANE_LABEL_WIDTH = 30;
  const TASK_WIDTH = 120;
  const TASK_HEIGHT = 80;
  const TASK_GAP_X = 80;
  const TASK_GAP_Y = 60;
  const PADDING = 50;

  // Find all FlowNodes and SequenceFlows
  const allNodes = elementRegistry.filter((e: any) => 
    e.type.includes('Task') || e.type.includes('Event') || e.type.includes('Gateway')
  );
  const allEdges = elementRegistry.filter((e: any) => e.type === 'bpmn:SequenceFlow' || e.type === 'bpmn:MessageFlow');

  // Topological sorting helper
  function getTopologicalLevels(nodes: any[], edges: any[]) {
    const incoming: Record<string, number> = {};
    const outgoing: Record<string, string[]> = {};
    const levels: Record<string, number> = {};

    nodes.forEach(n => {
      incoming[n.id] = 0;
      outgoing[n.id] = [];
      levels[n.id] = 0;
    });

    edges.forEach(e => {
      const srcId = e.source?.id;
      const tgtId = e.target?.id;
      if (srcId && tgtId && incoming[tgtId] !== undefined) {
        incoming[tgtId]++;
        outgoing[srcId].push(tgtId);
      }
    });

    let queue = nodes.filter(n => incoming[n.id] === 0).map(n => n.id);
    if (queue.length === 0 && nodes.length > 0) queue = [nodes[0].id];

    while (queue.length > 0) {
      const curr = queue.shift()!;
      const currLvl = levels[curr];
      const targets = outgoing[curr] || [];
      targets.forEach(tgt => {
        if (levels[tgt] <= currLvl) {
          levels[tgt] = currLvl + 1;
          queue.push(tgt);
        }
      });
    }
    return levels;
  }

  const globalLevels = getTopologicalLevels(allNodes, allEdges);
  
  let maxGlobalLevel = 0;
  Object.values(globalLevels).forEach(l => { maxGlobalLevel = Math.max(maxGlobalLevel, l || 0); });
  const poolWidth = Math.max(600, (maxGlobalLevel + 1) * (TASK_WIDTH + TASK_GAP_X) + PADDING * 2 + LANE_LABEL_WIDTH);

  // Position Nodes and reshape Lanes/Pools
  participants.forEach((pool: any) => {
    // Collect lanes properly (they can be direct children or under process)
    let lanes = pool.children?.filter((c: any) => c.type === 'bpmn:Lane') || [];
    if (lanes.length === 0 && pool.children?.length > 0) {
       const process = pool.children.find((c: any) => c.type === 'bpmn:Process');
       if (process) {
          lanes = process.children?.filter((c: any) => c.type === 'bpmn:Lane') || [];
       }
    }

    if (lanes.length > 0) {
      let currentLaneY = currentPoolY;
      let totalPoolHeight = 0;

      lanes.forEach((lane: any) => {
        const children = lane.children?.filter((c: any) => 
          c.type.includes('Task') || c.type.includes('Event') || c.type.includes('Gateway')
        ) || [];

        const levelCounts: Record<number, number> = {};
        let maxOverlap = 1;
        children.forEach((c: any) => {
          const lvl = globalLevels[c.id] || 0;
          levelCounts[lvl] = (levelCounts[lvl] || 0) + 1;
          maxOverlap = Math.max(maxOverlap, levelCounts[lvl]);
        });

        const laneHeight = Math.max(160, maxOverlap * TASK_HEIGHT + (maxOverlap - 1) * TASK_GAP_Y + PADDING * 2);
        
        // Move and resize lane securely
        const laneNewX = POOL_X + LANE_LABEL_WIDTH;
        const laneNewY = currentLaneY;
        
        modeling.resizeShape(lane, { 
          x: laneNewX, y: laneNewY, 
          width: poolWidth - LANE_LABEL_WIDTH, height: laneHeight 
        });

        const placedCounts: Record<number, number> = {};
        children.forEach((node: any) => {
          const lvl = globalLevels[node.id] || 0;
          placedCounts[lvl] = (placedCounts[lvl] || 0);
          const row = placedCounts[lvl];
          placedCounts[lvl]++;

          const targetX = laneNewX + PADDING + (lvl * (TASK_WIDTH + TASK_GAP_X));
          const nodeH = node.height || TASK_HEIGHT;
          const targetY = laneNewY + PADDING + (row * (TASK_HEIGHT + TASK_GAP_Y)) + ((TASK_HEIGHT - nodeH) / 2);

          const ndx = targetX - (node.x || 0);
          const ndy = targetY - (node.y || 0);
          if (!Number.isNaN(ndx) && !Number.isNaN(ndy) && (ndx !== 0 || ndy !== 0)) {
             modeling.moveElements([node], { x: ndx, y: ndy }, lane);
          }
        });

        currentLaneY += laneHeight;
        totalPoolHeight += laneHeight;
      });

      // Update pool bounding box
      modeling.resizeShape(pool, { 
        x: POOL_X, y: currentPoolY, 
        width: poolWidth, height: totalPoolHeight 
      });
      currentPoolY += totalPoolHeight + 50;

    } else {
      // Pool without lanes
      const children = pool.children?.filter((c: any) => 
        c.type.includes('Task') || c.type.includes('Event') || c.type.includes('Gateway')
      ) || [];

      // Check if children are wrapped inside Process
      const actualChildren = children.length === 0 && pool.children?.find((c: any) => c.type === 'bpmn:Process') 
        ? pool.children.find((c: any) => c.type === 'bpmn:Process').children?.filter((c: any) => 
            c.type.includes('Task') || c.type.includes('Event') || c.type.includes('Gateway')) || []
        : children;

      const levelCounts: Record<number, number> = {};
      let maxOverlap = 1;
      actualChildren.forEach((c: any) => {
        const lvl = globalLevels[c.id] || 0;
        levelCounts[lvl] = (levelCounts[lvl] || 0) + 1;
        maxOverlap = Math.max(maxOverlap, levelCounts[lvl]);
      });
      const poolHeight = Math.max(160, maxOverlap * TASK_HEIGHT + (maxOverlap - 1) * TASK_GAP_Y + PADDING * 2);
      
      modeling.resizeShape(pool, { 
        x: POOL_X, y: currentPoolY, 
        width: poolWidth, height: poolHeight 
      });

      const placedCounts: Record<number, number> = {};
      actualChildren.forEach((node: any) => {
        const lvl = globalLevels[node.id] || 0;
        placedCounts[lvl] = (placedCounts[lvl] || 0);
        const row = placedCounts[lvl];
        placedCounts[lvl]++;

        const targetX = POOL_X + LANE_LABEL_WIDTH + PADDING + (lvl * (TASK_WIDTH + TASK_GAP_X));
        const nodeH = node.height || TASK_HEIGHT;
        const targetY = currentPoolY + PADDING + (row * (TASK_HEIGHT + TASK_GAP_Y)) + ((TASK_HEIGHT - nodeH) / 2);

        const ndx = targetX - (node.x || 0);
        const ndy = targetY - (node.y || 0);
        if (!Number.isNaN(ndx) && !Number.isNaN(ndy) && (ndx !== 0 || ndy !== 0)) {
           modeling.moveElements([node], { x: ndx, y: ndy }, pool);
        }
      });
      
      currentPoolY += poolHeight + 50;
    }
  });

  // Re-layout all connections (make lines straight and orthogonal)
  // Must be done after all shape positions are updated to avoid NaN coords
  allEdges.forEach((edge: any) => {
    try {
      if (edge.source && edge.target && edge.source.x != null && edge.target.x != null) {
        modeling.layoutConnection(edge);
      }
    } catch (err) {
      console.warn('Could not layout edge', edge.id, err);
    }
  });
}

export interface CommandResult {
  ok: number;
  failed: Array<{ cmd: BpmnCommand; reason: string }>;
}

export function applyCommands(modeler: BpmnModeler, commands: BpmnCommand[]): CommandResult {
  const result: CommandResult = { ok: 0, failed: [] };

  if (!modeler) {
    result.failed = commands.map((cmd) => ({
      cmd,
      reason: 'modeler not available',
    }));
    return result;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const m = modeler as any;
  const elementRegistry = m.get('elementRegistry');
  const modeling = m.get('modeling');
  const bpmnReplace = m.get('bpmnReplace');

  if (!elementRegistry || !modeling) {
    result.failed = commands.map((cmd) => ({
      cmd,
      reason: 'modeling services not available',
    }));
    return result;
  }

  // Execute LAYOUT_PLAN last so node-creation commands run first.
  const sorted = [
    ...commands.filter((c) => c.action !== 'LAYOUT_PLAN'),
    ...commands.filter((c) => c.action === 'LAYOUT_PLAN'),
  ];

  for (const cmd of sorted) {
    try {
      switch (cmd.action) {
        case 'APPEND_AFTER': {
          if (!isAllowedNodeType(cmd.nodeType)) {
            throw new Error(`nodeType '${cmd.nodeType}' not in whitelist`);
          }
          const sourceEl = elementRegistry.get(cmd.source);
          if (!sourceEl) throw new Error(`source element '${cmd.source}' not found`);

          const newEl = modeling.appendShape(sourceEl, { type: cmd.nodeType }, undefined, sourceEl.parent);
          
          const propsToUpdate: Record<string, string> = {};
          if (cmd.name) propsToUpdate.name = cmd.name;
          if (cmd.newId) propsToUpdate.id = cmd.newId;
          
          if (Object.keys(propsToUpdate).length > 0) {
            modeling.updateProperties(newEl, propsToUpdate);
          }
          result.ok++;
          break;
        }

        case 'RENAME': {
          const el = elementRegistry.get(cmd.target);
          if (!el) throw new Error(`target element '${cmd.target}' not found`);
          modeling.updateProperties(el, { name: cmd.name });
          result.ok++;
          break;
        }

        case 'REMOVE': {
          const el = elementRegistry.get(cmd.target);
          if (!el) throw new Error(`target element '${cmd.target}' not found`);
          modeling.removeElements([el]);
          result.ok++;
          break;
        }

        case 'CONNECT': {
          const srcEl = elementRegistry.get(cmd.from);
          const tgtEl = elementRegistry.get(cmd.to);
          if (!srcEl) throw new Error(`source '${cmd.from}' not found`);
          if (!tgtEl) throw new Error(`target '${cmd.to}' not found`);
          modeling.connect(srcEl, tgtEl);
          result.ok++;
          break;
        }

        case 'DISCONNECT': {
          const srcEl = elementRegistry.get(cmd.from);
          if (!srcEl) throw new Error(`source '${cmd.from}' not found`);
          const outgoing = srcEl.outgoing || [];
          const flow = outgoing.find(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (conn: any) => conn.businessObject?.targetRef?.id === cmd.to
          );
          if (!flow) throw new Error(`no connection from '${cmd.from}' to '${cmd.to}'`);
          modeling.removeElements([flow]);
          result.ok++;
          break;
        }

        case 'REPLACE_TYPE': {
          if (!isAllowedNodeType(cmd.newType)) {
            throw new Error(`newType '${cmd.newType}' not in whitelist`);
          }
          const el = elementRegistry.get(cmd.target);
          if (!el) throw new Error(`target element '${cmd.target}' not found`);
          if (!bpmnReplace) throw new Error('bpmnReplace service not available');
          bpmnReplace.replaceElement(el, { type: cmd.newType });
          result.ok++;
          break;
        }

        case 'CREATE_NODE': {
          if (!isAllowedNodeType(cmd.nodeType)) {
            throw new Error(`nodeType '${cmd.nodeType}' not in whitelist`);
          }
          
          let parent = m.get('canvas').getRootElement();
          
          if (cmd.poolId) {
            parent = elementRegistry.get(cmd.poolId);
            if (!parent) throw new Error(`poolId '${cmd.poolId}' not found`);
          } else if (cmd.laneId) {
            const lane = elementRegistry.get(cmd.laneId);
            if (!lane) throw new Error(`laneId '${cmd.laneId}' not found`);
            parent = lane;
          }

          const isEvent = cmd.nodeType.includes('Event');
          const isGateway = cmd.nodeType.includes('Gateway');
          const width = isEvent ? 36 : isGateway ? 50 : 100;
          const height = isEvent ? 36 : isGateway ? 50 : 80;

          // Letakkan node secara acak namun teratur untuk mencegah tumpukan awal
          const offsetX = Math.floor(Math.random() * 200) + 50;
          const offsetY = Math.floor(Math.random() * 50) + 30;

          const newEl = modeling.createShape(
            { type: cmd.nodeType, id: cmd.id },
            { x: (parent.x || 100) + offsetX, y: (parent.y || 100) + offsetY, width, height },
            parent
          );
          
          if (cmd.name) {
            modeling.updateProperties(newEl, { name: cmd.name });
          }
          result.ok++;
          break;
        }

        case 'CREATE_LANE': {
          const canvas = m.get('canvas');
          let parent = canvas.getRootElement();
          
          const participants = elementRegistry.filter((e: any) => e.type === 'bpmn:Participant');
          if (participants.length > 0) {
            parent = participants[participants.length - 1];
          }

          const newLane = modeling.createShape(
            { type: 'bpmn:Lane', name: cmd.name },
            { x: (parent.x || 100) + 30, y: parent.y || 100, width: (parent.width || 600) - 30, height: 150 },
            parent
          );
          
          modeling.updateProperties(newLane, { 
            name: cmd.name, 
            id: cmd.laneId || newLane.id 
          });
          
          result.ok++;
          break;
        }

        case 'DELETE_LANE': {
          const laneEl = elementRegistry.get(cmd.laneId);
          if (!laneEl) throw new Error(`lane '${cmd.laneId}' not found`);
          modeling.removeElements([laneEl]);
          result.ok++;
          break;
        }

        case 'RENAME_LANE': {
          const laneEl = elementRegistry.get(cmd.laneId);
          if (!laneEl) throw new Error(`lane '${cmd.laneId}' not found`);
          modeling.updateProperties(laneEl, { name: cmd.name });
          result.ok++;
          break;
        }

        case 'MOVE_TO_LANE': {
          const nodeEl = elementRegistry.get(cmd.nodeId);
          const laneEl = elementRegistry.get(cmd.laneId);
          if (!nodeEl) throw new Error(`node '${cmd.nodeId}' not found`);
          if (!laneEl) throw new Error(`lane '${cmd.laneId}' not found`);
          
          // Use modeling.moveElements to let bpmn-js recalculate
          const deltaX = laneEl.x - nodeEl.x + 50;
          const deltaY = laneEl.y - nodeEl.y + 50;
          modeling.moveElements([nodeEl], { x: deltaX, y: deltaY }, laneEl);
          
          // FORCE deduplication of flowNodeRef (bpmn-js sometimes leaves old refs)
          const allLanes = elementRegistry.filter((e: any) => e.type === 'bpmn:Lane');
          allLanes.forEach((l: any) => {
            if (l.id !== cmd.laneId && l.businessObject && l.businessObject.flowNodeRef) {
              const refs = l.businessObject.flowNodeRef;
              const idx = refs.findIndex((r: any) => r.id === cmd.nodeId);
              if (idx !== -1) {
                refs.splice(idx, 1);
              }
            }
          });

          // Ensure it is added to the new lane
          if (laneEl.businessObject) {
            const refs = laneEl.businessObject.flowNodeRef || [];
            if (!laneEl.businessObject.flowNodeRef) laneEl.businessObject.flowNodeRef = refs;
            if (!refs.find((r: any) => r.id === cmd.nodeId)) {
              refs.push(nodeEl.businessObject);
            }
          }

          result.ok++;
          break;
        }

        case 'CREATE_POOL': {
          const canvas = m.get('canvas');
          const rootElement = canvas.getRootElement();
          
          // Hitung pool yang sudah ada untuk meletakkan pool baru di bawahnya
          const existingPools = elementRegistry.filter((e: any) => e.type === 'bpmn:Participant');
          let yPos = 100;
          if (existingPools.length > 0) {
            const lastPool = existingPools[existingPools.length - 1];
            yPos = lastPool.y + lastPool.height + 50;
          }

          const newPool = modeling.createShape(
            { type: 'bpmn:Participant', name: cmd.name },
            { x: 100, y: yPos, width: 600, height: 300 },
            rootElement
          );
          
          modeling.updateProperties(newPool, { 
            name: cmd.name, 
            id: cmd.poolId || newPool.id 
          });

          result.ok++;
          break;
        }

        case 'LAYOUT_PLAN': {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const participants = elementRegistry.filter((e: any) => e.type === 'bpmn:Participant');
          if (participants.length === 0) {
            throw new Error('No pools/lanes found; LAYOUT_PLAN requires an existing pool');
          }

          for (const laneEntry of cmd.lanes) {
            // --- Ensure lane exists ---
            let laneEl = elementRegistry.get(laneEntry.id);
            if (!laneEl) {
              if (!laneEntry.name) {
                result.failed.push({ cmd, reason: `lane '${laneEntry.id}' not found and no name to create it` });
                continue;
              }
              // Create lane (reuse CREATE_LANE path)
              const pool = participants[participants.length - 1];
              const newLane = modeling.createShape(
                { type: 'bpmn:Lane', name: laneEntry.name },
                { x: (pool.x || 100) + 30, y: pool.y || 100, width: (pool.width || 600) - 30, height: 150 },
                pool
              );
              modeling.updateProperties(newLane, { name: laneEntry.name, id: laneEntry.id });
              laneEl = elementRegistry.get(laneEntry.id) || newLane;
              result.ok++;
            }

            // --- Move each node to this lane ---
            for (const nodeId of laneEntry.nodes) {
              const nodeEl = elementRegistry.get(nodeId);
              if (!nodeEl) {
                result.failed.push({ cmd, reason: `node '${nodeId}' not found for LAYOUT_PLAN` });
                continue;
              }

              // Check current lane membership via flowNodeRef
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const allLanes = elementRegistry.filter((e: any) => e.type === 'bpmn:Lane');
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const currentLane = allLanes.find((l: any) =>
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                l.businessObject?.flowNodeRef?.some((ref: any) => ref.id === nodeId)
              );

              if (currentLane && currentLane.id === laneEntry.id) {
                result.ok++; // already in right lane
                continue;
              }

              // Move node to target lane (MOVE_TO_LANE logic)
              const deltaX = laneEl.x - nodeEl.x + 50;
              const deltaY = laneEl.y - nodeEl.y + 50;
              modeling.moveElements([nodeEl], { x: deltaX, y: deltaY }, laneEl);

              // Fix flowNodeRef deduplication
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              allLanes.forEach((l: any) => {
                if (l.id !== laneEntry.id && l.businessObject?.flowNodeRef) {
                  const refs = l.businessObject.flowNodeRef;
                  const idx = refs.findIndex((r: any) => r.id === nodeId);
                  if (idx !== -1) refs.splice(idx, 1);
                }
              });
              if (laneEl.businessObject) {
                const refs = laneEl.businessObject.flowNodeRef || [];
                if (!laneEl.businessObject.flowNodeRef) laneEl.businessObject.flowNodeRef = refs;
                if (!refs.find((r: any) => r.id === nodeId)) refs.push(nodeEl.businessObject);
              }
              result.ok++;
            }
          }

          // Reorder pool children lanes to match plan order (in-memory; affects autoLayoutCanvas iteration)
          const planLaneIds = cmd.lanes.map((l) => l.id);
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          participants.forEach((pool: any) => {
            if (!pool.children) return;
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const laneChildren = pool.children.filter((c: any) => c.type === 'bpmn:Lane');
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const nonLaneChildren = pool.children.filter((c: any) => c.type !== 'bpmn:Lane');
            laneChildren.sort((a: any, b: any) => {
              const ai = planLaneIds.indexOf(a.id);
              const bi = planLaneIds.indexOf(b.id);
              if (ai === -1 && bi === -1) return 0;
              if (ai === -1) return 1;
              if (bi === -1) return -1;
              return ai - bi;
            });
            pool.children = [...nonLaneChildren, ...laneChildren];
          });

          break;
        }

        default:
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          throw new Error(`unknown action: ${(cmd as any).action}`);
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      result.failed.push({ cmd, reason });
    }
  }

  return result;
}
