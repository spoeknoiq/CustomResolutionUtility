import type { DetailedResolution, DisplayProperties, MonitorData, RangeLimits, StandardResolution } from '../types';
import { decodeDetailed, decodeManufacturer, decodeText } from './import';

export const EDID_BLOCK_SIZE = 128;
export const MAX_EDID_BLOCKS = 8;
export const MAX_EDID_EXTENSION_BLOCKS = 7;

export const ESTABLISHED_BITS = [2, 4, 5, 6, 7, 8, 9, 12, 13, 14, 15] as const;

const STD_H_ASPECT = [16, 4, 5, 16];
const STD_V_ASPECT = [10, 3, 4, 9];
const STD_ASPECT_NAMES: Record<number, string> = { 0: '16:10', 1: '4:3', 2: '5:4', 3: '16:9' };

export interface ParsedEdid {
  productId: string;
  serialId: string;
  established: boolean[];
  standards: StandardResolution[];
  detailed: DetailedResolution[];
  properties: DisplayProperties;
  blocks: number[][];
}

export function decodeStandardBytes(b0: number, b1: number): StandardResolution | null {
  const aspect = b1 >> 6;
  const width = b0 * 8 + 248;
  if (width < 256 || width > 2288 || width % 8 !== 0) return null;
  if (aspect < 0 || aspect > 3) return null;
  const rate = 60 + (b1 & 0x3f);
  if (rate < 60 || rate > 123) return null;
  if (width === 256 && (b1 >> 6) === 0 && rate === 61) return null;
  const height = (width * STD_V_ASPECT[aspect]) / STD_H_ASPECT[aspect];
  return { id: '', width, height, aspect: STD_ASPECT_NAMES[aspect], refreshRate: rate };
}

function establishedBit(base: Uint8Array, index: number): boolean {
  return ((base[35 + Math.floor(index / 8)] >> (7 - (index % 8))) & 1) === 1;
}

function encodeEstablishedBits(established: boolean[]): number[] {
  const out = new Uint8Array(3);
  ESTABLISHED_BITS.forEach((index, position) => {
    if (established[position]) {
      out[Math.floor(index / 8)] |= 128 >> (index % 8);
    }
  });
  return Array.from(out);
}

function newProperties(productId: string, serialId: string): DisplayProperties {
  return {
    deviceId: productId,
    idSerial: serialId,
    name: '',
    includeName: false,
    serial: '',
    includeSerial: false,
    rangeLimits: {
      vMin: 48,
      vMax: 60,
      hMin: 30,
      hMax: 85,
      maxPixelClock: 300,
      include: false,
    },
  };
}

export function parseBaseBlock(base: Uint8Array): Pick<ParsedEdid, 'productId' | 'serialId' | 'established' | 'standards' | 'detailed' | 'properties'> {
  const manufacturer = decodeManufacturer(base[8], base[9]);
  const product = (base[10] | (base[11] << 8)) & 0xffff;
  const productId = `${manufacturer}${product.toString(16).toUpperCase().padStart(4, '0')}`;
  const serialId = ((base[12] | (base[13] << 8) | (base[14] << 16) | (base[15] << 24)) >>> 0).toString();

  const established = ESTABLISHED_BITS.map((index) => establishedBit(base, index));

  const properties = newProperties(productId, serialId);
  const detailed: DetailedResolution[] = [];
  const standards: StandardResolution[] = [];

  for (let slot = 0; slot < 8; slot++) {
    const b0 = base[38 + slot * 2];
    const b1 = base[38 + slot * 2 + 1];
    if (b0 === 1 && b1 === 1) continue;
    const standard = decodeStandardBytes(b0, b1);
    if (standard) standards.push(standard);
  }

  for (let slot = 0; slot < 4; slot++) {
    const offset = 54 + slot * 18;
    const decoded = decodeDetailed(base, offset);
    if (decoded) {
      detailed.push(decoded);
      continue;
    }
    if (base[offset] !== 0 || base[offset + 1] !== 0 || base[offset + 2] !== 0) continue;
    const tag = base[offset + 3];
    if (tag === 0xfa) {
      for (let k = 0; k < 6; k++) {
        const so = offset + 5 + k * 2;
        if (so + 1 >= 128) break;
        if (base[so] === 0 && base[so + 1] === 0) break;
        const standard = decodeStandardBytes(base[so], base[so + 1]);
        if (standard) standards.push(standard);
      }
    } else if (tag === 0xfc) {
      const text = decodeText(base, offset);
      if (text) {
        properties.includeName = true;
        properties.name = text;
      }
    } else if (tag === 0xff) {
      const text = decodeText(base, offset);
      if (text) {
        properties.includeSerial = true;
        properties.serial = text;
      }
    } else if (tag === 0xfd) {
      const b4 = base[offset + 4];
      const vMin = base[offset + 5] + ((b4 & 1) ? 255 : 0);
      const vMax = base[offset + 6] + ((b4 & 2) ? 255 : 0);
      const hMin = base[offset + 7] + ((b4 & 4) ? 255 : 0);
      const hMax = base[offset + 8] + ((b4 & 8) ? 255 : 0);
      const maxPixelClock = base[offset + 9] * 10;
      if (vMin >= 1 && vMax >= 1 && hMin >= 1 && hMax >= 1 && maxPixelClock >= 10) {
        properties.rangeLimits = { vMin, vMax, hMin, hMax, maxPixelClock, include: true };
      }
    }
  }

  return { productId, serialId, established, standards, detailed, properties };
}

export function parseEdid(blocks: number[][]): ParsedEdid {
  if (blocks.length === 0 || blocks[0].length < EDID_BLOCK_SIZE) {
    throw new Error('Invalid EDID: the base block must contain 128 bytes.');
  }
  const parsed = parseBaseBlock(new Uint8Array(blocks[0].slice(0, EDID_BLOCK_SIZE)));
  return { ...parsed, blocks };
}

export function establishedBytes(established: boolean[]): number[] {
  return encodeEstablishedBits(established);
}

const ASPECT_CODES: Record<string, number> = { '16:10': 0, '4:3': 1, '5:4': 2, '16:9': 3 };

function encodeManufacturerId(id: string): [number, number] {
  const letters = (id.toUpperCase().match(/[A-Z]/g) ?? ['A', 'A', 'A']).slice(0, 3).join('').padEnd(3, 'A');
  const value =
    ((letters.charCodeAt(0) - 64) << 10) |
    ((letters.charCodeAt(1) - 64) << 5) |
    (letters.charCodeAt(2) - 64);
  return [(value >> 8) & 0xff, value & 0xff];
}

export function encodeStandardAt(out: Uint8Array, offset: number, s: StandardResolution): void {
  const aspectCode = ASPECT_CODES[s.aspect] ?? ASPECT_CODES['16:9'];
  out[offset] = (s.width - 248) / 8;
  out[offset + 1] = (aspectCode << 6) | (s.refreshRate - 60);
}

export function encodeDetailed(out: Uint8Array, offset: number, r: DetailedResolution): void {
  const hActive = r.hActive & 4095;
  const vActive = r.vActive & 4095;
  const hBlank = r.hBlank & 4095;
  const vBlank = r.vBlank & 4095;
  const hFront = r.hFront & 1023;
  const hSync = r.hSync & 1023;
  const vFront = r.vFront & 63;
  const vSync = r.vSync & 63;
  out[offset + 0] = r.pClock & 255;
  out[offset + 1] = (r.pClock >> 8) & 255;
  out[offset + 2] = hActive & 255;
  out[offset + 3] = hBlank & 255;
  out[offset + 4] = ((hActive & 3840) >> 4) | ((hBlank & 3840) >> 8);
  out[offset + 5] = vActive & 255;
  out[offset + 6] = vBlank & 255;
  out[offset + 7] = ((vActive & 3840) >> 4) | ((vBlank & 3840) >> 8);
  out[offset + 8] = hFront & 255;
  out[offset + 9] = hSync & 255;
  out[offset + 10] = ((vFront & 15) << 4) | (vSync & 15);
  out[offset + 11] =
    ((hFront & 768) >> 2) | ((hSync & 768) >> 4) | ((vFront & 48) >> 2) | ((vSync & 48) >> 4);
  out[offset + 12] = Math.floor(hActive / 4) & 255;
  out[offset + 13] = Math.floor(vActive / 4) & 255;
  out[offset + 14] =
    ((Math.floor(hActive / 4) & 3840) >> 4) | ((Math.floor(vActive / 4) & 3840) >> 8);
  out[offset + 15] = 0;
  out[offset + 16] = 0;
  out[offset + 17] =
    (r.hPolarity ? 2 : 0) | (r.vPolarity ? 4 : 0) | 8 | 16 | (r.interlaced ? 128 : 0);
}

export function encodeTextDescriptor(out: Uint8Array, offset: number, tag: number, text: string): void {
  out[offset] = 0;
  out[offset + 1] = 0;
  out[offset + 2] = 0;
  out[offset + 3] = tag;
  out[offset + 4] = 0;
  for (let i = 0; i < 13; i++) out[offset + 5 + i] = 0x20;
  for (let i = 0; i < text.length && i < 13; i++) out[offset + 5 + i] = text.charCodeAt(i) & 0x7f;
  if (text.length < 13) out[offset + 5 + text.length] = 0x0a;
}

function encodeRangeDescriptor(out: Uint8Array, offset: number, r: RangeLimits, extRange: boolean): void {
  out[offset] = 0;
  out[offset + 1] = 0;
  out[offset + 2] = 0;
  out[offset + 3] = 0xfd;
  out[offset + 4] = 0;
  out[offset + 5] = Math.max(1, Math.min(255, Math.round(r.vMin)));
  out[offset + 6] = Math.max(1, Math.min(255, Math.round(r.vMax)));
  out[offset + 7] = Math.max(1, Math.min(255, Math.round(r.hMin)));
  out[offset + 8] = Math.max(1, Math.min(255, Math.round(r.hMax)));
  out[offset + 9] = Math.max(1, Math.min(255, Math.round(r.maxPixelClock / 10)));
  out[offset + 10] = extRange ? 1 : 0;
  out[offset + 11] = 0x0a;
  for (let i = 12; i < 18; i++) out[offset + i] = 0x20;
  if (r.vMin > 255) out[offset + 4] |= 1;
  if (r.vMax > 255) out[offset + 4] |= 2;
  if (r.hMin > 255) out[offset + 4] |= 4;
  if (r.hMax > 255) out[offset + 4] |= 8;
}

function fixBaseBlock(block: Uint8Array): void {
  block[12] = 0;
  block[13] = 0;
  block[14] = 0;
  block[15] = 0;
  if (block[18] !== 1 || block[19] !== 4) {
    block[18] = 1;
    block[19] = 3;
    if (block[20] & 128) block[20] = 128;
  }
  block[24] |= 2;
}

export function calculateBlockChecksums(block: number[]): void {
  let sum = 0;
  for (let i = 0; i < 127; i++) sum = (sum + block[i]) & 0xff;
  block[127] = (256 - sum) & 0xff;
}

export function buildBaseBlock(data: MonitorData, established: boolean[]): Uint8Array {
  const out = new Uint8Array(128);
  out.set([0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x00], 0);
  const [mHi, mLo] = encodeManufacturerId(data.properties.deviceId);
  out[8] = mHi;
  out[9] = mLo;
  const product = parseInt(data.properties.deviceId.replace(/[^0-9a-f]/gi, '').slice(-4) || '0', 16) & 0xffff;
  out[10] = product & 0xff;
  out[11] = (product >> 8) & 255;
  const serial = (parseInt(data.properties.idSerial.replace(/\D/g, '') || '0', 10) % 0xffffffff) >>> 0;
  out[12] = serial & 0xff;
  out[13] = (serial >>> 8) & 255;
  out[14] = (serial >>> 16) & 255;
  out[15] = (serial >>> 24) & 255;
  out[16] = 42;
  out[17] = 36;
  out[18] = 1;
  out[19] = 4;
  out[20] = 0xa5;
  out[21] = 70;
  out[22] = 40;
  out[23] = 120;
  const extRange = true;
  out[24] = 2 | (data.properties.rangeLimits.include ? 1 : 0);
  out.set([0xee, 0x91, 0xa3, 0x54, 0x4c, 0x99, 0x26, 0x0f, 0x50, 0x54], 25);
  out.set(establishedBytes(established), 35);
  for (let i = 0; i < 8; i++) {
    out[38 + i * 2] = 0x01;
    out[38 + i * 2 + 1] = 0x01;
  }
  for (let i = 0; i < Math.min(data.standards.length, 8); i++) {
    encodeStandardAt(out, 38 + i * 2, data.standards[i]);
  }
  for (let slot = 0; slot < 4; slot++) {
    const offset = 54 + slot * 18;
    out[offset] = 0;
    out[offset + 1] = 0;
    out[offset + 2] = 0;
    out[offset + 3] = 0x10;
  }
  const used = [false, false, false, false];
  const d = data.detailed.length;
  for (let i = 0; i < d; i++) {
    encodeDetailed(out, 54 + i * 18, data.detailed[i]);
    used[i] = true;
  }
  let stdIndex = 8;
  for (let slot = 0; slot < 4 && stdIndex < data.standards.length; slot++) {
    if (used[slot]) continue;
    const offset = 54 + slot * 18;
    out[offset] = 0;
    out[offset + 1] = 0;
    out[offset + 2] = 0;
    out[offset + 3] = 0xfa;
    for (let k = 0; k < 6 && stdIndex < data.standards.length; k++) {
      encodeStandardAt(out, offset + 5 + k * 2, data.standards[stdIndex]);
      stdIndex++;
    }
    used[slot] = true;
  }
  if (data.properties.includeName && data.properties.name.trim()) {
    for (let slot = 0; slot < 4; slot++) {
      if (used[slot]) continue;
      encodeTextDescriptor(out, 54 + slot * 18, 0xfc, data.properties.name.trim());
      used[slot] = true;
      break;
    }
  }
  if (data.properties.includeSerial && data.properties.serial.trim()) {
    for (let slot = 0; slot < 4; slot++) {
      if (used[slot]) continue;
      encodeTextDescriptor(out, 54 + slot * 18, 0xff, data.properties.serial.trim());
      used[slot] = true;
      break;
    }
  }
  if (data.properties.rangeLimits.include) {
    for (let slot = 0; slot < 4; slot++) {
      if (used[slot]) continue;
      encodeRangeDescriptor(out, 54 + slot * 18, data.properties.rangeLimits, extRange);
      used[slot] = true;
      break;
    }
  }
  out[126] = data.extensionBlocks.length;
  fixBaseBlock(out);
  return out;
}

function isBlankExtensionBlock(block: number[]): boolean {
  if (block.length < EDID_BLOCK_SIZE) return false;
  if (block[0] !== 0x02 || block[1] !== 0x03) return false;
  for (let i = 2; i < EDID_BLOCK_SIZE; i++) {
    if (block[i] !== 0) return false;
  }
  return true;
}

export function buildEdidBlocks(data: MonitorData, established: boolean[], template?: number[]): number[][] {
  const base = buildBaseBlock(data, established);
  if (template && template.length >= EDID_BLOCK_SIZE) {
    for (let i = 16; i < 35 && i < template.length; i++) {
      base[i] = template[i];
    }
  }
  const blocks: number[][] = [Array.from(base)];
  for (const block of data.extensionBlocks) {
    if (!block.raw || block.raw.length < EDID_BLOCK_SIZE) continue;
    blocks.push(block.raw.slice(0, EDID_BLOCK_SIZE));
  }
  base[126] = blocks.length - 1;
  if (base[126] === 1) {
    const ext = blocks[1];
    if (isBlankExtensionBlock(ext)) {
      blocks.length = 1;
      base[126] = 0;
    }
  }
  for (const block of blocks) calculateBlockChecksums(block);
  return blocks;
}
