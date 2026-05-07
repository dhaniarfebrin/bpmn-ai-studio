import type BpmnModeler from 'bpmn-js/lib/Modeler';

export type BpmnCommand =
  | { action: 'APPEND_AFTER'; source: string; nodeType: string; name?: string; newId?: string }
  | { action: 'RENAME'; target: string; name: string }
  | { action: 'REMOVE'; target: string }
  | { action: 'CONNECT'; from: string; to: string }
  | { action: 'DISCONNECT'; from: string; to: string }
  | { action: 'REPLACE_TYPE'; target: string; newType: string };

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

  for (const cmd of commands) {
    try {
      switch (cmd.action) {
        case 'APPEND_AFTER': {
          if (!isAllowedNodeType(cmd.nodeType)) {
            throw new Error(`nodeType '${cmd.nodeType}' not in whitelist`);
          }
          const sourceEl = elementRegistry.get(cmd.source);
          if (!sourceEl) throw new Error(`source element '${cmd.source}' not found`);

          const newEl = modeling.appendShape(sourceEl, { type: cmd.nodeType }, undefined, sourceEl.parent);
          if (cmd.name) {
            modeling.updateProperties(newEl, { name: cmd.name });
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
