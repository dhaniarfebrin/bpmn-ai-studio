declare module 'bpmn-moddle' {
  export interface ModdleElement {
    $type: string;
    id?: string;
    name?: string;
    [key: string]: unknown;
  }

  export class BpmnModdle {
    constructor(options?: unknown);
    fromXML(
      xml: string,
      callback?: (err: Error | null, definitions?: ModdleElement) => void,
    ): Promise<{ rootElement: ModdleElement; warnings?: unknown[] }>;
  }
}
