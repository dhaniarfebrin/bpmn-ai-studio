interface EventBus {
  fire: (event: string, payload: unknown) => void;
}

class ImportWarnings {
  static $inject = ['eventBus'];

  warnings: string[] = [];

  private readonly eventBus: EventBus;

  constructor(eventBus: EventBus) {
    this.eventBus = eventBus;
  }

  setWarnings(warnings: string[]) {
    this.warnings = warnings;
    this.eventBus.fire('bpmn-import.warnings', { warnings });
  }

  clear() {
    this.setWarnings([]);
  }
}

export const BpmnImporterModule = {
  __init__: ['importWarnings'],
  importWarnings: ['type', ImportWarnings],
};
