import type { DisplayProperties, ExtensionBlock, ExtensionKind, Monitor } from '../types';

export const EXTENSION_KIND_LABEL: Record<ExtensionKind, string> = {
  'cea-861': 'CTA-861',
  'vtb-ext': 'VTB-EXT',
  displayid: 'DisplayID',
  default: 'Default block',
};

export const EXTENSION_KIND_DESCRIPTION: Record<ExtensionKind, string> = {
  'cea-861':
    'CTA-861 block: TV resolutions, HDMI support, audio, HDR, FreeSync and colorimetry. The recommended choice.',
  'vtb-ext':
    'VTB-EXT block: adds extra standard resolutions. Only one block is allowed, and it must stay last.',
  displayid:
    'DisplayID block: detailed resolutions beyond 4095 px and pixel clocks above 655.35 MHz.',
  default:
    'Default block: compatibility with existing overrides. Avoid unless you specifically need it.',
};

function extensionHighlights(block: Pick<ExtensionBlock, 'dataBlocks'>): string[] {
  const out: string[] = [];
  for (const db of block.dataBlocks) {
    if (db.type === 'hdmi') out.push('HDMI 2.0');
    else if (db.type === 'freesync') out.push('FreeSync');
    else if (db.type === 'hdr') out.push('HDR10');
  }
  return out;
}

export function extensionSummaryBody(block: Pick<ExtensionBlock, 'kind' | 'dataBlocks' | 'detailedResolutionCount'>): string {
  if (block.kind === 'default') {
    const n = block.dataBlocks.length;
    return `compatibility block (${n} data block${n === 1 ? '' : 's'})`;
  }
  const parts: string[] = [];
  const count = block.detailedResolutionCount ?? 0;
  if ((block.kind === 'cea-861' || block.kind === 'displayid') && count > 0) {
    parts.push(`${count} detailed resolution${count === 1 ? '' : 's'}`);
  }
  const n = block.dataBlocks.filter((db) => db.type !== 'dtd').length;
  parts.push(`${n} data block${n === 1 ? '' : 's'}`);
  const highlights = extensionHighlights(block);
  const suffix = highlights.length > 0 ? ` (${highlights.join(', ')})` : '';
  return `${parts.join(', ')}${suffix}`;
}

export function extensionSummary(block: ExtensionBlock): string {
  return `${EXTENSION_KIND_LABEL[block.kind]}: ${extensionSummaryBody(block)}`;
}

export interface PropertyDescriptor {
  key: 'desc:name' | 'desc:serial' | 'desc:range';
  text: string;
}

export function propertyDescriptors(props: DisplayProperties): PropertyDescriptor[] {
  const rows: PropertyDescriptor[] = [];
  if (props.includeName && props.name.trim().length > 0) {
    rows.push({ key: 'desc:name', text: `Name: ${props.name.trim()}` });
  }
  if (props.includeSerial && props.serial.trim().length > 0) {
    rows.push({ key: 'desc:serial', text: `Serial number: ${props.serial.trim()}` });
  }
  if (props.rangeLimits.include) {
    const r = props.rangeLimits;
    rows.push({
      key: 'desc:range',
      text: `Ranges: ${r.vMin}–${r.vMax} Hz · ${r.hMin}–${r.hMax} kHz · ${r.maxPixelClock} MHz`,
    });
  }
  return rows;
}

export function monitorHeadline(m: Monitor): string {
  const first = m.detailed[0];
  if (first) {
    const lines = first.interlaced ? first.vActive * 2 : first.vActive;
    return `${first.hActive} × ${lines}${first.interlaced ? 'i' : ''} @ ${Math.round(first.actualVRate / 100) / 10} Hz`;
  }
  return 'No custom resolutions';
}

export function monitorCounts(m: Monitor): { detailed: number; standards: number; extensions: number } {
  return {
    detailed: m.detailed.length,
    standards: m.standards.length,
    extensions: m.extensionBlocks.length,
  };
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
