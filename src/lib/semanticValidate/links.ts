import { issue, type RuleContext } from './context';

export function checkLinks(ctx: RuleContext): void {
  const { issues, elements, lanes } = ctx;

  // 6. Link throw/catch pairs are named and unique. The layout stage relies on
  // exactly one of each; an unpaired link is an error, not a cosmetic warning.
  const linkNames = new Map<string, { throws: number; catches: number }>();
  for (const element of elements) {
    if (element.eventDefinition !== 'link') continue;
    if (element.linkName === undefined || element.linkName.trim() === '') {
      issues.push(
        issue('link-unpaired', 'error', `${element.id} is a link event without linkName`, {
          elementId: element.id,
        }),
      );
      continue;
    }
    const entry = linkNames.get(element.linkName) ?? { throws: 0, catches: 0 };
    if (element.type === 'bpmn:IntermediateThrowEvent') entry.throws += 1;
    else if (element.type === 'bpmn:IntermediateCatchEvent') entry.catches += 1;
    linkNames.set(element.linkName, entry);
  }
  const linkLanePool = new Map(
    lanes.filter((lane) => lane.poolId !== undefined).map((lane) => [lane.id, lane.poolId] as const),
  );
  const poolOfElement = (element: (typeof elements)[number]): string | undefined =>
    element.laneId === undefined ? undefined : linkLanePool.get(element.laneId);
  for (const [name, entry] of linkNames) {
    if (entry.throws !== 1 || entry.catches !== 1) {
      issues.push(
        issue(
          'link-unpaired',
          'error',
          `link ${name} needs exactly one throw and one catch, found ${entry.throws} throw / ${entry.catches} catch`,
        ),
      );
      continue;
    }
    const members = elements.filter(
      (element) => element.eventDefinition === 'link' && element.linkName === name,
    );
    const throwEvent = members.find((element) => element.type === 'bpmn:IntermediateThrowEvent');
    const catchEvent = members.find((element) => element.type === 'bpmn:IntermediateCatchEvent');
    const throwPool = throwEvent ? poolOfElement(throwEvent) : undefined;
    const catchPool = catchEvent ? poolOfElement(catchEvent) : undefined;
    if (throwPool !== undefined && catchPool !== undefined && throwPool !== catchPool) {
      issues.push(
        issue(
          'link-cross-pool',
          'warning',
          `link ${name} pairs events in different pools (${throwPool} -> ${catchPool})`,
          { elementId: throwEvent?.id },
        ),
      );
    }
  }
}
