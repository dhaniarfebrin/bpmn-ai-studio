import type { ModdleElement } from 'bpmn-moddle';

export type { ModdleElement };

export function list(element: ModdleElement, key: string): ModdleElement[] {
  const value = element[key];
  return Array.isArray(value) ? (value as ModdleElement[]) : [];
}

export function ref(element: ModdleElement, key: string): ModdleElement | undefined {
  const value = element[key];
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as ModdleElement)
    : undefined;
}

export function refs(element: ModdleElement, key: string): ModdleElement[] {
  const value = element[key];
  if (Array.isArray(value)) return value as ModdleElement[];
  return value && typeof value === 'object' ? [value as ModdleElement] : [];
}

export function text(element: ModdleElement, key: string): string | undefined {
  const value = element[key];
  return typeof value === 'string' ? value : undefined;
}

export function refId(element: ModdleElement, key: string): string | undefined {
  return ref(element, key)?.id;
}

export function bodyText(element: ModdleElement | undefined): string | undefined {
  const body = element?.body;
  return typeof body === 'string' ? body : undefined;
}

export function firstLine(value: string | undefined, fallback: string): string {
  const line = (value ?? '').split('\n')[0].trim();
  return line || fallback;
}

export function basename(fileName: string): string {
  return fileName.replace(/^.*[\\/]/, '');
}
