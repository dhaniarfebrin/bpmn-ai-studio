// dmn-js, dmn-moddle and dmn-migrate ship no types. Declare only what the app imports.
declare module 'dmn-js/lib/Modeler' {
  export interface DmnView {
    type: string;
    element: { id?: string; $type: string; name?: string };
  }

  export default class DmnModeler {
    constructor(options?: Record<string, unknown>);
    importXML(xml: string): Promise<{ warnings: unknown[] }>;
    saveXML(options?: { format?: boolean }): Promise<{ xml: string }>;
    getViews(): DmnView[];
    getActiveView(): DmnView | undefined;
    getActiveViewer(): { get(name: string): unknown } | undefined;
    open(view: DmnView, options?: Record<string, unknown>): Promise<{ warnings: unknown[] }>;
    on(event: string, callback: (event: unknown) => void): void;
    off(event: string, callback?: (event: unknown) => void): void;
    destroy(): void;
  }
}

declare module 'dmn-moddle' {
  export interface DmnModdleElement {
    $type: string;
    $parent?: DmnModdleElement;
    id?: string;
    name?: string;
    [key: string]: unknown;
  }

  export class DmnModdle {
    constructor(additionalPackages?: Record<string, unknown>, options?: unknown);
    fromXML(
      xml: string,
      typeName?: string,
      options?: Record<string, unknown>,
    ): Promise<{ rootElement: DmnModdleElement; references: unknown[]; warnings: unknown[]; elementsById: Record<string, DmnModdleElement> }>;
    toXML(element: DmnModdleElement, options?: { format?: boolean }): Promise<{ xml: string }>;
    create(type: string, attrs?: Record<string, unknown>): DmnModdleElement;
  }
}

declare module '@bpmn-io/dmn-migrate' {
  export const TARGET_DMN_VERSION: string;
  export function migrateDiagram(xml: string): Promise<string>;
}
