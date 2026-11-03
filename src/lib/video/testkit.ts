import { en } from '../../i18n/en';
import { createFormSpec, type FormSpec } from '../forms/formSpec';
import { RichGraph } from '../richGraphSchema';
import type { Tr } from './types';

/** Test helpers: the English dictionary as the translator (a missing key fails the test) and a real-world graph. */

export const trEn: Tr = (key, params) => {
  const text = (en as Record<string, string>)[key];
  if (text === undefined) throw new Error(`missing i18n key ${key}`);
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    params && name in params ? String(params[name]) : match
  );
};

/** An employee onboarding process: two pools (one a black box), a parallel group, a loop, a rejoin and a failing end. */
export const onboarding = RichGraph.parse({
  version: 1,
  description: 'Imported canvas.bpmn.',
  meta: {
    createdAt: '',
    updatedAt: '2026-11-02T06:11:01.292Z',
    originalPrompt: '',
    editHistory: [],
  },
  process: {
    id: 'proc_onboarding',
    name: 'Company',
    kind: 'collaboration',
    description: 'End-to-end onboarding from offer acceptance to probation confirmation.',
  },
  pools: [
    {
      id: 'pool_company',
      name: 'Company',
      processId: 'Process_pool_company',
      processExt: {
        props: {
          isExecutable: true,
          'camunda:historyTimeToLive': '180',
        },
        extensions: [
          {
            $type: 'camunda:Properties',
            values: [
              {
                $type: 'camunda:Property',
                name: 'bpmnStudio.placeholder',
                value: 'executable;historyTimeToLive',
              },
            ],
          },
        ],
      },
    },
    {
      id: 'pool_candidate',
      name: 'New Employee',
      blackBox: true,
    },
  ],
  lanes: [
    {
      id: 'lane_hr',
      name: 'HR',
      order: 0,
      poolId: 'pool_company',
      role: 'Human Resources',
    },
    {
      id: 'lane_it',
      name: 'IT',
      order: 1,
      poolId: 'pool_company',
      role: 'IT Support',
    },
    {
      id: 'lane_facility',
      name: 'Facilities',
      order: 2,
      poolId: 'pool_company',
      role: 'General Affairs',
    },
    {
      id: 'lane_manager',
      name: 'Manager',
      order: 3,
      poolId: 'pool_company',
      role: 'Direct Supervisor',
    },
  ],
  elements: [
    {
      id: 'end_fail',
      type: 'bpmn:EndEvent',
      name: 'Not Passed',
      laneId: 'lane_manager',
      eventDefinition: 'terminate',
    },
    {
      id: 'end_pass',
      type: 'bpmn:EndEvent',
      name: 'Onboarding Completed',
      laneId: 'lane_manager',
    },
    {
      id: 'task_extend',
      type: 'bpmn:UserTask',
      name: 'Extend Probation',
      laneId: 'lane_manager',
    },
    {
      id: 'gw_prob',
      type: 'bpmn:ExclusiveGateway',
      name: 'Probation Passed?',
      laneId: 'lane_manager',
    },
    {
      id: 'task_probation',
      type: 'bpmn:UserTask',
      name: 'Probation Evaluation',
      laneId: 'lane_manager',
      attributes: {
        assignee: 'Manager',
        duration: 'P30D',
      },
    },
    {
      id: 'task_buddy',
      type: 'bpmn:UserTask',
      name: 'Buddy Assignment',
      laneId: 'lane_hr',
      attributes: {
        assignee: 'HR Admin',
      },
    },
    {
      id: 'task_orientasi',
      type: 'bpmn:UserTask',
      name: 'Orientation & Training',
      laneId: 'lane_manager',
      attributes: {
        assignee: 'Manager',
        duration: 'P5D',
      },
    },
    {
      id: 'gw_par2',
      type: 'bpmn:ParallelGateway',
      name: 'Join Parallel',
      laneId: 'lane_hr',
    },
    {
      id: 'gw_par1',
      type: 'bpmn:ParallelGateway',
      name: 'Start Parallel',
      laneId: 'lane_hr',
    },
    {
      id: 'task_facility',
      type: 'bpmn:ManualTask',
      name: 'Prepare Desk & Access',
      laneId: 'lane_facility',
    },
    {
      id: 'task_send_akun',
      type: 'bpmn:SendTask',
      name: 'Send Credentials',
      laneId: 'lane_it',
      ref: 'msg_akun',
    },
    {
      id: 'task_it_setup',
      type: 'bpmn:ServiceTask',
      name: 'Set Up Account & Devices',
      laneId: 'lane_it',
      attributes: {
        outputs: ['Active account', 'Devices'],
        system: 'IT Provisioning',
      },
    },
    {
      id: 'gw_path',
      type: 'bpmn:ExclusiveGateway',
      name: 'Onboarding Path?',
      laneId: 'lane_hr',
    },
    {
      id: 'task_decision',
      type: 'bpmn:BusinessRuleTask',
      name: 'Onboarding Path Decision',
      laneId: 'lane_hr',
      description: 'Evaluates rules to determine the onboarding path for the new employee.',
    },
    {
      id: 'task_reqdoc',
      type: 'bpmn:SendTask',
      name: 'Request Missing Documents',
      laneId: 'lane_hr',
      ref: 'msg_documents',
    },
    {
      id: 'gw_docs',
      type: 'bpmn:ExclusiveGateway',
      name: 'Documents Complete?',
      laneId: 'lane_hr',
    },
    {
      id: 'task_verify',
      type: 'bpmn:UserTask',
      name: 'Verify Documents',
      laneId: 'lane_hr',
      attributes: {
        assignee: 'HR Admin',
        duration: 'P1D',
      },
    },
    {
      id: 'task_collect',
      type: 'bpmn:UserTask',
      name: 'Collect Documents',
      laneId: 'lane_hr',
      attributes: {
        assignee: 'HR Admin',
        outputs: ['Complete documents'],
        duration: 'P2D',
      },
    },
    {
      id: 'start_offer',
      type: 'bpmn:StartEvent',
      name: 'Offer Accepted',
      laneId: 'lane_hr',
      eventDefinition: 'message',
      ref: 'msg_offer',
    },
  ],
  flows: [
    {
      id: 'f23',
      from: 'gw_prob',
      to: 'end_fail',
      kind: 'sequence',
      label: 'No',
      default: true,
    },
    {
      id: 'f21',
      from: 'gw_prob',
      to: 'task_extend',
      kind: 'sequence',
      label: 'Extended',
      condition: '${false}',
    },
    {
      id: 'f20',
      from: 'gw_prob',
      to: 'end_pass',
      kind: 'sequence',
      label: 'Yes',
      condition: '${false}',
    },
    {
      id: 'f19',
      from: 'task_probation',
      to: 'gw_prob',
      kind: 'sequence',
    },
    {
      id: 'f22',
      from: 'task_extend',
      to: 'task_probation',
      kind: 'sequence',
    },
    {
      id: 'f18',
      from: 'task_orientasi',
      to: 'task_probation',
      kind: 'sequence',
    },
    {
      id: 'f17',
      from: 'gw_par2',
      to: 'task_orientasi',
      kind: 'sequence',
    },
    {
      id: 'f16',
      from: 'task_buddy',
      to: 'gw_par2',
      kind: 'sequence',
    },
    {
      id: 'f12',
      from: 'gw_par1',
      to: 'task_buddy',
      kind: 'sequence',
    },
    {
      id: 'f15',
      from: 'task_facility',
      to: 'gw_par2',
      kind: 'sequence',
    },
    {
      id: 'f11',
      from: 'gw_par1',
      to: 'task_facility',
      kind: 'sequence',
    },
    {
      id: 'f14',
      from: 'task_send_akun',
      to: 'gw_par2',
      kind: 'sequence',
    },
    {
      id: 'f13',
      from: 'task_it_setup',
      to: 'task_send_akun',
      kind: 'sequence',
    },
    {
      id: 'f10',
      from: 'gw_par1',
      to: 'task_it_setup',
      kind: 'sequence',
    },
    {
      id: 'f9',
      from: 'gw_path',
      to: 'task_orientasi',
      kind: 'sequence',
      label: 'Fast',
      default: true,
    },
    {
      id: 'f8',
      from: 'gw_path',
      to: 'gw_par1',
      kind: 'sequence',
      label: 'Standard',
      condition: '${false}',
    },
    {
      id: 'f7',
      from: 'task_decision',
      to: 'gw_path',
      kind: 'sequence',
    },
    {
      id: 'f6',
      from: 'gw_docs',
      to: 'task_decision',
      kind: 'sequence',
      label: 'Yes',
      default: true,
    },
    {
      id: 'f4',
      from: 'gw_docs',
      to: 'task_reqdoc',
      kind: 'sequence',
      label: 'No',
      condition: '${false}',
    },
    {
      id: 'f3',
      from: 'task_verify',
      to: 'gw_docs',
      kind: 'sequence',
    },
    {
      id: 'f2',
      from: 'task_collect',
      to: 'task_verify',
      kind: 'sequence',
    },
    {
      id: 'f5',
      from: 'task_reqdoc',
      to: 'task_collect',
      kind: 'sequence',
    },
    {
      id: 'f1',
      from: 'start_offer',
      to: 'task_collect',
      kind: 'sequence',
    },
    {
      id: 'mf1',
      from: 'pool_candidate',
      to: 'start_offer',
      kind: 'message',
      label: 'Offer Accepted',
      ref: 'msg_offer',
    },
    {
      id: 'mf2',
      from: 'task_reqdoc',
      to: 'pool_candidate',
      kind: 'message',
      label: 'Onboarding Documents',
      ref: 'msg_documents',
    },
    {
      id: 'mf3',
      from: 'task_send_akun',
      to: 'pool_candidate',
      kind: 'message',
      label: 'Account Credentials',
      ref: 'msg_akun',
    },
  ],
  messages: [
    {
      id: 'msg_offer',
      name: 'Offer Accepted',
    },
    {
      id: 'msg_documents',
      name: 'Onboarding Documents',
    },
    {
      id: 'msg_akun',
      name: 'Account Credentials',
    },
    {
      id: 'msg_evaluasi',
      name: 'Evaluation Result',
    },
  ],
  target: 'c7',
});

export const TODAY = new Date('2026-11-03T09:00:00Z');

/** A small form on the first user task, so form scenes can be checked. */
export const collectForm: FormSpec = createFormSpec('task_collect', {
  fields: [
    {
      id: 'f_name',
      origin: 'user',
      key: 'fullName',
      kind: 'text',
      label: 'Full name',
      required: true,
    },
    {
      id: 'f_date',
      origin: 'user',
      key: 'birthDate',
      kind: 'date',
      label: 'Date of birth',
      required: true,
    },
    { id: 'f_scan', origin: 'user', key: 'idCard', kind: 'file', label: 'ID card scan' },
    { id: 'f_mail', origin: 'user', key: 'email', kind: 'text', label: 'Email', format: 'email' },
    { id: 'f_note', origin: 'user', key: 'note', kind: 'textarea', label: 'Note' },
  ],
});
