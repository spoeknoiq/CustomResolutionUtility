import type { ExtensionBlock, Monitor, MonitorData, StandardResolution, DetailedResolution } from '../types';

export const MAX_EXTENSION_BLOCKS = 7;

export function maxDetailedResolutions(standardsCount: number): number {
  const slots = 4 - Math.floor(Math.max(0, standardsCount - 3) / 6);
  return Math.max(0, Math.min(4, slots));
}

export function maxStandardResolutions(detailedCount: number): number {
  return (4 - Math.max(0, Math.min(4, detailedCount))) * 6 + 8;
}

export function detailedSlotsLeft(m: Pick<Monitor, 'detailed' | 'standards'>): number {
  return Math.max(0, maxDetailedResolutions(m.standards.length) - m.detailed.length);
}

export function standardSlotsLeft(m: Pick<Monitor, 'detailed' | 'standards'>): number {
  return Math.max(0, maxStandardResolutions(m.detailed.length) - m.standards.length);
}

export function extensionSlotsLeft(list: ExtensionBlock[]): number {
  return Math.max(0, MAX_EXTENSION_BLOCKS - list.length);
}

export function canAddDetailed(m: Pick<Monitor, 'detailed' | 'standards'>): { ok: boolean; reason?: string } {
  if (m.detailed.length >= maxDetailedResolutions(m.standards.length)) {
    return {
      ok: false,
      reason:
        'All detailed resolution slots are in use. Delete a detailed resolution or a standard resolution to free one.',
    };
  }
  return { ok: true };
}

export function canAddStandard(m: Pick<Monitor, 'detailed' | 'standards'>): { ok: boolean; reason?: string } {
  const nextCount = m.standards.length + 1;
  if (nextCount > maxStandardResolutions(m.detailed.length)) {
    return { ok: false, reason: 'All standard resolution slots are in use.' };
  }
  if (m.detailed.length > maxDetailedResolutions(nextCount)) {
    return {
      ok: false,
      reason:
        'This standard resolution would reduce the number of detailed resolution slots below the number already in use. Delete a detailed resolution to continue.',
    };
  }
  return { ok: true };
}

export function fitData(
  data: Pick<MonitorData, 'detailed' | 'standards' | 'extensionBlocks'>,
): Pick<MonitorData, 'detailed' | 'standards' | 'extensionBlocks'> {
  let detailed = data.detailed.slice(0, 4);
  let standards = data.standards.slice(0, maxStandardResolutions(detailed.length));
  const allowedDetailed = maxDetailedResolutions(standards.length);
  if (detailed.length > allowedDetailed) {
    detailed = detailed.slice(0, allowedDetailed);
    standards = standards.slice(0, maxStandardResolutions(detailed.length));
  }
  return { detailed, standards, extensionBlocks: data.extensionBlocks.slice(0, MAX_EXTENSION_BLOCKS) };
}

export function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function pickData(source: Pick<Monitor, 'detailed' | 'standards' | 'extensionBlocks' | 'properties' | 'established'>): MonitorData {
  return cloneData({
    detailed: source.detailed,
    standards: source.standards,
    extensionBlocks: source.extensionBlocks,
    properties: source.properties,
    ...(source.established ? { established: source.established } : {}),
  });
}

export function standardLabel(standard: Pick<StandardResolution, 'width' | 'height' | 'aspect' | 'refreshRate'>): string {
  return `${standard.width}x${standard.height} (${standard.aspect}) @ ${standard.refreshRate} Hz`;
}

export function standardKey(width: number, height: number, refreshRate: number): string {
  return `${width}x${height}@${refreshRate}`;
}

export function detailedCount(data: Pick<MonitorData, 'detailed'>): number {
  return data.detailed.length;
}

export type { DetailedResolution };
