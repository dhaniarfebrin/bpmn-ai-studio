// Types for the vendored engine (upstream ships JavaScript without declarations). Only what the
// app imports.

export declare class LayoutWarning extends Error {
  code: string;
  elementId: string;
  relatedElementIds: string[];
}

export declare class LayoutError extends Error {
  code: string;
  elementId: string;
  relatedElementIds: string[];
}

export declare function layoutProcess(xml: string): Promise<{ xml: string; warnings: LayoutWarning[] }>;
