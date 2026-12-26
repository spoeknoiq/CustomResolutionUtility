import type {
  DetailedResolution,
  DisplayProperties,
  ExtensionBlock,
  ExtensionKind,
  MonitorData,
  RangeLimits,
  StandardResolution,
  StandardModeGroup,
} from '../types';
import {
  ESTABLISHED_BITS,
  MAX_EDID_BLOCKS,
  MAX_EDID_EXTENSION_BLOCKS,
  calculateBlockChecksums,
  decodeStandardBytes,
  encodeDetailed,
  encodeStandardAt,
} from './edid';
import { decodeDetailed, decodeManufacturer } from './import';
import { formatPixelClock, formatVRate } from './timing';

export const EDID_BLOCK = 128;
export const MAX_BLOCKS = MAX_EDID_BLOCKS;
export const MAX_EXT_BLOCKS = MAX_EDID_EXTENSION_BLOCKS;
export const EDID_DATA_SIZE = MAX_BLOCKS * EDID_BLOCK;

const NAME_SIZE = 13;
const SERIAL_SIZE = 13;
const BLANK = -1;

const STD_H_ASPECT = [16, 4, 5, 16];
const STD_V_ASPECT = [10, 3, 4, 9];
const STD_ASPECT_NAMES = ['16:10', '4:3', '5:4', '16:9'];

export const STD_MODES: ReadonlyArray<readonly [number, number]> = [
  [640, 1], [720, 2], [800, 1], [1024, 1], [1152, 1], [1280, 3], [1280, 0], [1280, 1],
  [1280, 2], [1440, 0], [1600, 3], [1600, 1], [1680, 0], [1792, 1], [1800, 2], [1856, 1],
  [1920, 3], [1920, 0], [1920, 1], [2048, 1],
];

export const ESTABLISHED_LABELS = [
  '640x480 @ 60 Hz',
  '640x480 @ 72 Hz',
  '640x480 @ 75 Hz',
  '800x600 @ 56 Hz',
  '800x600 @ 60 Hz',
  '800x600 @ 72 Hz',
  '800x600 @ 75 Hz',
  '1024x768 @ 60 Hz',
  '1024x768 @ 70 Hz',
  '1024x768 @ 75 Hz',
  '1280x1024 @ 75 Hz',
] as const;

const DEFAULT_EDID_PREFIX = [
  0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x00, 0x41, 0xd0, 0xff, 0x09, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x01, 0x03, 0x08, 0x00, 0x00, 0x78, 0xea, 0xee, 0x95, 0xa3, 0x54, 0x4c, 0x99, 0x26,
  0x0f, 0x50, 0x54,
];

export function standardCatalog(): StandardModeGroup[] {
  const groups = new Map<string, StandardModeGroup>();
  const rates = [60, 70, 72, 75, 85, 100, 120];
  for (const [width, aspect] of STD_MODES) {
    const height = (width * STD_V_ASPECT[aspect]) / STD_H_ASPECT[aspect];
    const aspectName = STD_ASPECT_NAMES[aspect];
    for (const rate of rates) {
      if (rate < 60 || rate > 123) continue;
      const key = `${width}x${height}:${aspectName}`;
      let group = groups.get(key);
      if (!group) {
        group = { width, height, aspect: aspectName, timings: [] };
        groups.set(key, group);
      }
      if (!group.timings.includes(rate)) group.timings.push(rate);
    }
  }
  return Array.from(groups.values());
}

export function blankData(): number[] {
  return new Array<number>(EDID_DATA_SIZE).fill(0);
}

export function cloneData(data: number[]): number[] {
  return data.slice(0, EDID_DATA_SIZE);
}

export function isValidData(data: ArrayLike<number>): boolean {
  const header = [0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x00];
  for (let i = 0; i < 8; i++) if (data[i] !== header[i]) return false;
  return true;
}

export function fixData(data: number[], override: boolean): boolean {
  if (!isValidData(data)) return false;
  for (let i = 12; i < 16; i++) data[i] = 0;

  if (data[18] !== 1 || data[19] !== 4) {
    data[18] = 1;
    data[19] = 3;
    if (data[20] & 0x80) data[20] = 0x80;
  }

  data[24] |= 2;

  if (override) {
    if (data[126] === 1) {
      let same = true;
      for (let i = 0; i < 127; i++) {
        const want = i === 0 ? 0x02 : i === 1 ? 0x03 : 0x00;
        if (data[128 + i] !== want) {
          same = false;
          break;
        }
      }
      if (same) data[126] = 0;
    }
  } else if (data[126] === 1) {
    let same = true;
    for (let i = 0; i < 127; i++) {
      if (data[128 + i] !== 0xff) {
        same = false;
        break;
      }
    }
    if (same) data[126] = 0;
  }

  return true;
}

export function clearChecksums(data: number[]): void {
  for (let block = 0; block < MAX_BLOCKS; block++) data[block * EDID_BLOCK + 127] = 0;
}

export function calculateChecksums(data: number[]): void {
  for (let block = 0; block < MAX_BLOCKS; block++) {
    const temp = data.slice(block * EDID_BLOCK, block * EDID_BLOCK + EDID_BLOCK);
    calculateBlockChecksums(temp);
    data[block * EDID_BLOCK + 127] = temp[127];
  }
}

export function sameData(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export interface PropertiesState extends DisplayProperties {
  resetId: string;
  includedName: boolean;
  includedSerial: boolean;
  includedRange: boolean;
  extRange: boolean;
  extensions: number;
}

export interface PropertiesBackup {
  oldName?: string;
  name?: { include: boolean; value: string };
  serial?: { include: boolean; value: string };
  range?: {
    include: boolean;
    vMin: number;
    vMax: number;
    hMin: number;
    hMax: number;
    maxPixelClock: number;
  };
  extensions?: number;
}

export function newPropertiesState(productId = '', resetId = ''): PropertiesState {
  return {
    deviceId: productId,
    resetId,
    idSerial: '0',
    name: '',
    includeName: false,
    includedName: false,
    serial: '',
    includeSerial: false,
    includedSerial: false,
    rangeLimits: { vMin: BLANK, vMax: BLANK, hMin: BLANK, hMax: BLANK, maxPixelClock: BLANK, include: false },
    includedRange: false,
    extRange: false,
    extensions: BLANK,
  };
}

function isValidProductId(id: string): boolean {
  if (id.length !== 7) return false;
  const c = (i: number) => id.charCodeAt(i);
  for (let i = 0; i < 3; i++) if (c(i) < 0x40 || c(i) > 0x5f) return false;
  for (let i = 3; i < 7; i++) {
    const ch = c(i);
    const digit = ch >= 0x30 && ch <= 0x39;
    const letter = ch >= 0x41 && ch <= 0x46;
    if (!digit && !letter) return false;
  }
  return true;
}

function isValidSerialId(value: string): boolean {
  if (!/^\d+$/.test(value)) return false;
  const n = Number(value);
  if (!Number.isFinite(n)) return false;
  const v = Math.trunc(n);
  return v >= 0 && v <= 4294967295 && String(v) === value;
}

function isValidName(name: string): boolean {
  return name.length <= NAME_SIZE;
}

function isValidSerial(name: string): boolean {
  return name.length <= SERIAL_SIZE;
}

function isBlankRange(r: RangeLimits): boolean {
  return r.vMin === BLANK && r.vMax === BLANK && r.hMin === BLANK && r.hMax === BLANK && r.maxPixelClock === BLANK;
}

export function isValidRangeLimits(r: RangeLimits, extRange = 0): boolean {
  if (isBlankRange(r)) return true;
  const limit = 255 + extRange;
  const checkPair = (min: number, max: number) => {
    if (min < 1 || min > limit) return false;
    if (max < 1 || max > limit) return false;
    if (min > max) return false;
    return true;
  };
  if (!checkPair(r.vMin, r.vMax)) return false;
  if (!checkPair(r.hMin, r.hMax)) return false;
  if (r.maxPixelClock < 10 || r.maxPixelClock > 2550 || r.maxPixelClock % 10 !== 0) return false;
  return true;
}

export function readPropertiesInto(p: PropertiesState, data: number[], include: boolean): void {
  const manufacturer = decodeManufacturer(data[8], data[9]);
  const product = ((data[11] << 8) | data[10]) & 0xffff;
  p.deviceId = `${manufacturer}${product.toString(16).toUpperCase().padStart(4, '0')}`;

  const serial = data[12] + data[13] * 0x100 + data[14] * 0x10000 + data[15] * 0x1000000;
  p.idSerial = String(serial);

  p.includedName = false;
  for (let slot = 0; slot < 4; slot++) {
    const off = 54 + slot * 18;
    if (data[off] === 0 && data[off + 1] === 0 && data[off + 2] === 0 && data[off + 3] === 0xfc) {
      let name = '';
      for (let i = 0; i < NAME_SIZE; i++) {
        const c = data[off + 5 + i];
        if (c === 0 || c === 0x0a) break;
        name += String.fromCharCode(c);
      }
      p.name = name;
      if (include) p.includeName = true;
      p.includedName = true;
      break;
    }
  }

  p.includedSerial = false;
  for (let slot = 0; slot < 4; slot++) {
    const off = 54 + slot * 18;
    if (data[off] === 0 && data[off + 1] === 0 && data[off + 2] === 0 && data[off + 3] === 0xff) {
      let text = '';
      for (let i = 0; i < SERIAL_SIZE; i++) {
        const c = data[off + 5 + i];
        if (c === 0 || c === 0x0a) break;
        text += String.fromCharCode(c);
      }
      p.serial = text;
      if (include) p.includeSerial = true;
      p.includedSerial = true;
      break;
    }
  }

  p.extRange = data[18] === 1 && data[19] >= 4;
  let foundRange = false;
  for (let slot = 0; slot < 4; slot++) {
    const off = 54 + slot * 18;
    if (data[off] === 0 && data[off + 1] === 0 && data[off + 2] === 0 && data[off + 3] === 0xfd) {
      const flags = data[off + 4];
      const r: RangeLimits = {
        vMin: data[off + 5] + (flags & 1 ? 255 : 0),
        vMax: data[off + 6] + (flags & 2 ? 255 : 0),
        hMin: data[off + 7] + (flags & 4 ? 255 : 0),
        hMax: data[off + 8] + (flags & 8 ? 255 : 0),
        maxPixelClock: data[off + 9] * 10,
        include: false,
      };
      if (!isValidRangeLimits(r, p.extRange ? 255 : 0)) break;
      foundRange = true;
      r.include = p.rangeLimits.include;
      p.rangeLimits = r;
      if (include || (p.extRange && (data[24] & 1) !== 0 && r.hMin === r.hMax && data[off + 10] === 1)) {
        p.rangeLimits.include = true;
      }
      p.includedRange = true;
      break;
    }
  }
  if (!foundRange) {
    if (!isValidRangeLimits(p.rangeLimits, p.extRange ? 255 : 0)) {
      p.rangeLimits = { vMin: BLANK, vMax: BLANK, hMin: BLANK, hMax: BLANK, maxPixelClock: BLANK, include: p.rangeLimits.include };
    }
    p.includedRange = false;
  }

  if (p.extensions === BLANK) p.extensions = data[126];
}

export function readProperties(data: number[], include: boolean, resetId = ''): PropertiesState {
  const p = newPropertiesState();
  p.resetId = resetId;
  readPropertiesInto(p, data, include);
  return p;
}

export function applyPropertiesBackup(p: PropertiesState, backup: PropertiesBackup | null | undefined): void {
  if (!backup) return;
  if (backup.oldName !== undefined) {
    p.name = backup.oldName.slice(0, NAME_SIZE);
  }
  if (backup.name) {
    p.includeName = backup.name.include;
    if (backup.name.value) p.name = backup.name.value.slice(0, NAME_SIZE);
  }
  if (backup.serial) {
    p.includeSerial = backup.serial.include;
    if (backup.serial.value) p.serial = backup.serial.value.slice(0, SERIAL_SIZE);
  }
  if (backup.range) {
    const r: RangeLimits = {
      vMin: backup.range.vMin,
      vMax: backup.range.vMax,
      hMin: backup.range.hMin,
      hMax: backup.range.hMax,
      maxPixelClock: backup.range.maxPixelClock,
      include: backup.range.include,
    };
    if (isValidRangeLimits(r, p.extRange ? 255 : 0) && !isBlankRange(r)) p.rangeLimits = r;
    else p.rangeLimits = { ...p.rangeLimits, include: backup.range.include };
  }
  if (backup.extensions !== undefined) p.extensions = backup.extensions;
}

function resetIncludes(p: PropertiesState): void {
  p.includeName = p.includedName;
  p.includeSerial = p.includedSerial;
  p.rangeLimits.include = p.includedRange;
}

export function fixIncludes(p: PropertiesState, slotsLeft: number): void {
  if (slotsLeft <= 0) {
    p.includeName = false;
    p.includeSerial = false;
    p.rangeLimits.include = false;
    return;
  }

  // Empty or invalid values cannot be encoded as descriptors: never claim they are included.
  if (p.rangeLimits.include && !(isValidRangeLimits(p.rangeLimits, p.extRange ? 255 : 0) && !isBlankRange(p.rangeLimits))) {
    p.rangeLimits.include = false;
  }
  if (p.includeName && !(isValidName(p.name) && p.name.trim().length > 0)) p.includeName = false;
  if (p.includeSerial && !(isValidSerial(p.serial) && p.serial.trim().length > 0)) p.includeSerial = false;

  let count = 0;
  if (p.rangeLimits.include) {
    if (!p.includedRange) {
      resetIncludes(p);
      return;
    }
    count++;
    if (count >= slotsLeft) {
      p.includeName = false;
      p.includeSerial = false;
      return;
    }
  }

  if (p.includeName) {
    if (!p.includedName) {
      resetIncludes(p);
      return;
    }
    count++;
    if (count >= slotsLeft) {
      p.includeSerial = false;
      return;
    }
  }

  if (p.includeSerial) {
    if (!p.includedSerial) {
      resetIncludes(p);
      return;
    }
    count++;
  }
}

function slotOccupied(data: number[], off: number): boolean {
  if (data[off] !== 0) return true;
  if (data[off + 1] !== 0) return true;
  if (data[off + 2] !== 0) return true;
  if (data[off + 3] !== 0x10) return true;
  if (data[off + 4] !== 0) return true;
  return false;
}

export function writeProperties(data: number[], p: PropertiesState): void {
  const id = p.deviceId.toUpperCase();
  if (isValidProductId(id)) {
    const c = (i: number) => id.charCodeAt(i);
    data[8] = ((c(0) & 31) << 2) | ((c(1) & 24) >> 3);
    data[9] = ((c(1) & 7) << 5) | (c(2) & 31);
    const nibble = (ch: number) => {
      if (ch >= 0x30 && ch <= 0x39) return ch - 0x30;
      if (ch >= 0x41 && ch <= 0x46) return ch - 0x41 + 10;
      return 0;
    };
    data[10] = (nibble(c(5)) << 4) | nibble(c(6));
    data[11] = (nibble(c(3)) << 4) | nibble(c(4));
  }

  if (isValidSerialId(p.idSerial)) {
    const n = Number(p.idSerial) >>> 0;
    data[12] = n & 255;
    data[13] = (n >>> 8) & 255;
    data[14] = (n >>> 16) & 255;
    data[15] = (n >>> 24) & 255;
  }

  const r = p.rangeLimits;
  if (r.include && isValidRangeLimits(r, p.extRange ? 255 : 0) && !isBlankRange(r)) {
    for (let slot = 0; slot < 4; slot++) {
      const off = 54 + slot * 18;
      if (!slotOccupied(data, off)) {
        data[off] = 0;
        data[off + 1] = 0;
        data[off + 2] = 0;
        data[off + 3] = 0xfd;
        let flags = 0;
        let vMin = r.vMin;
        let vMax = r.vMax;
        let hMin = r.hMin;
        let hMax = r.hMax;
        if (vMin > 255) { vMin -= 255; flags |= 1; }
        if (vMax > 255) { vMax -= 255; flags |= 2; }
        if (hMin > 255) { hMin -= 255; flags |= 4; }
        if (hMax > 255) { hMax -= 255; flags |= 8; }
        data[off + 4] = flags;
        data[off + 5] = vMin & 255;
        data[off + 6] = vMax & 255;
        data[off + 7] = hMin & 255;
        data[off + 8] = hMax & 255;
        data[off + 9] = Math.floor(r.maxPixelClock / 10) & 255;
        data[off + 10] = p.extRange ? 1 : 0;
        data[off + 11] = 0x0a;
        data[off + 12] = 0x20;
        data[off + 13] = 0x20;
        data[off + 14] = 0x20;
        data[off + 15] = 0x20;
        data[off + 16] = 0x20;
        data[off + 17] = 0x20;
        data[24] &= 0xfe;
        if (p.extRange) data[24] |= 1;
        break;
      }
    }
  }

  if (p.includeName && isValidName(p.name) && p.name.length > 0) {
    for (let slot = 0; slot < 4; slot++) {
      const off = 54 + slot * 18;
      if (!slotOccupied(data, off)) {
        data[off + 3] = 0xfc;
        data[off + 4] = 0;
        let i = 0;
        for (; i < NAME_SIZE && i < p.name.length; i++) {
          const ch = p.name.charCodeAt(i);
          if (ch === 0 || ch === 0x0a) break;
          data[off + 5 + i] = ch;
        }
        if (i < NAME_SIZE) data[off + 5 + i] = 0x0a;
        i++;
        for (; i < NAME_SIZE; i++) data[off + 5 + i] = 0x20;
        break;
      }
    }
  }

  if (p.includeSerial && isValidSerial(p.serial) && p.serial.length > 0) {
    for (let slot = 0; slot < 4; slot++) {
      const off = 54 + slot * 18;
      if (!slotOccupied(data, off)) {
        data[off + 3] = 0xff;
        data[off + 4] = 0;
        let i = 0;
        for (; i < SERIAL_SIZE && i < p.serial.length; i++) {
          const ch = p.serial.charCodeAt(i);
          if (ch === 0 || ch === 0x0a) break;
          data[off + 5 + i] = ch;
        }
        if (i < SERIAL_SIZE) data[off + 5 + i] = 0x0a;
        i++;
        for (; i < SERIAL_SIZE; i++) data[off + 5 + i] = 0x20;
        break;
      }
    }
  }
}

export function mergeProperties(target: PropertiesState, src: PropertiesState): void {
  target.includeName = src.includeName;
  target.includeSerial = src.includeSerial;
  if (isValidRangeLimits(src.rangeLimits, src.extRange ? 255 : 0)) {
    if (src.rangeLimits.include) {
      target.rangeLimits = { ...src.rangeLimits, include: true };
    } else {
      target.rangeLimits.include = false;
    }
  } else {
    target.rangeLimits.include = false;
  }
}

function propertiesEqual(a: PropertiesState, b: PropertiesState): boolean {
  return (
    a.deviceId === b.deviceId &&
    a.idSerial === b.idSerial &&
    a.name === b.name &&
    a.includeName === b.includeName &&
    a.serial === b.serial &&
    a.includeSerial === b.includeSerial &&
    a.rangeLimits.include === b.rangeLimits.include &&
    a.rangeLimits.vMin === b.rangeLimits.vMin &&
    a.rangeLimits.vMax === b.rangeLimits.vMax &&
    a.rangeLimits.hMin === b.rangeLimits.hMin &&
    a.rangeLimits.hMax === b.rangeLimits.hMax &&
    a.rangeLimits.maxPixelClock === b.rangeLimits.maxPixelClock
  );
}

export function clonePropertiesState(p: PropertiesState): PropertiesState {
  return { ...p, rangeLimits: { ...p.rangeLimits } };
}

export interface ListsState {
  detailed: DetailedResolution[];
  standards: StandardResolution[];
  established: boolean[];
  extensions: number[][];
}

function contentId(prefix: string, bytes: ArrayLike<number>, start = 0, length = bytes.length - start): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < length; i++) {
    hash ^= bytes[start + i] & 0xff;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${prefix}-${hash.toString(16).padStart(8, '0')}`;
}

export function readLists(data: number[]): ListsState {
  const bytes = new Uint8Array(data);
  const detailed: DetailedResolution[] = [];
  for (let slot = 0; slot < 4 && detailed.length < 4; slot++) {
    const off = 54 + slot * 18;
    if (bytes[off] === 0 && bytes[off + 1] === 0) continue;
    const r = decodeDetailed(bytes, off);
    if (!r) continue;
    if (r.hActive < 1 || r.vActive < 1 || r.hBlank < 1 || r.vBlank < 1) continue;
    if (r.hTotal < 1 || r.vTotal < 1) continue;
    detailed.push({ ...r, id: contentId('d', bytes, off, 18) });
  }

  const standards: StandardResolution[] = [];
  for (let slot = 0; slot < 8 && standards.length < 32; slot++) {
    const s = decodeStandardBytes(bytes[38 + slot * 2], bytes[38 + slot * 2 + 1]);
    if (s) standards.push({ ...s, id: contentId('s', bytes, 38 + slot * 2, 2) });
  }
  for (let block = 0; block < 4 && standards.length < 32; block++) {
    const off = 54 + block * 18;
    if (
      bytes[off] === 0 && bytes[off + 1] === 0 && bytes[off + 2] === 0 && bytes[off + 3] === 0xfa && bytes[off + 4] === 0
    ) {
      for (let slot = 0; slot < 6 && standards.length < 32; slot++) {
        const s = decodeStandardBytes(bytes[off + 5 + slot * 2], bytes[off + 6 + slot * 2]);
        if (s) standards.push({ ...s, id: contentId('s', bytes, off + 5 + slot * 2, 2) });
      }
    }
  }

  const established = ESTABLISHED_BITS.map((index) => {
    const byte = 35 + Math.floor(index / 8);
    return (data[byte] & (128 >> index % 8)) !== 0;
  });

  const extensions: number[][] = [];
  const count = Math.min(data[126], MAX_EXT_BLOCKS);
  for (let block = 0; block < count; block++) {
    extensions.push(data.slice(128 + block * 128, 128 + block * 128 + 128));
  }

  return { detailed, standards, established, extensions };
}

export function establishedBitIndices(): readonly number[] {
  return ESTABLISHED_BITS;
}

export function encodeEstablished(established: boolean[], base: ArrayLike<number> = [0, 0, 0]): [number, number, number] {
  const out: [number, number, number] = [base[0] ?? 0, base[1] ?? 0, base[2] ?? 0];
  ESTABLISHED_BITS.forEach((index, position) => {
    const byte = Math.floor(index / 8);
    const mask = 128 >> (index % 8);
    out[byte] = established[position] ? out[byte] | mask : out[byte] & ~mask & 0xff;
  });
  return out;
}

function detailBytes(r: DetailedResolution): number[] {
  const buf = new Uint8Array(18);
  encodeDetailed(buf, 0, r);
  return Array.from(buf);
}

export function displayWrite(base: number[], lists: ListsState): number[] {
  const out = cloneData(base);

  for (let slot = 0; slot < 4; slot++) {
    for (let i = 0; i < 18; i++) out[54 + slot * 18 + i] = 0;
    out[54 + slot * 18 + 3] = 0x10;
  }
  const dtds = lists.detailed.slice(0, 4);
  for (let i = 0; i < dtds.length; i++) {
    const bytes = detailBytes(dtds[i]);
    for (let k = 0; k < 18; k++) out[54 + i * 18 + k] = bytes[k];
  }

  for (let i = 0; i < 16; i++) out[38 + i] = 0x01;
  const all = lists.standards.slice(0, 32);
  const first = Math.min(8, all.length);
  {
    const temp = new Uint8Array(16).fill(0x01);
    for (let i = 0; i < first; i++) encodeStandardAt(temp, i * 2, all[i]);
    for (let i = 0; i < 16; i++) out[38 + i] = temp[i];
  }

  let next = first;
  if (next < all.length) {
    for (let block = 0; block < 4 && next < all.length; block++) {
      const off = 54 + block * 18;
      const empty = out[off] === 0 && out[off + 1] === 0 && out[off + 2] === 0 && out[off + 3] === 0x10;
      if (!empty) continue;
      out[off + 3] = 0xfa;
      for (let i = 0; i < 12; i++) out[off + 5 + i] = 0x01;
      out[off + 17] = 0x0a;
      const temp = new Uint8Array(12).fill(0x01);
      for (let slot = 0; slot < 6 && next < all.length; slot++) {
        encodeStandardAt(temp, slot * 2, all[next]);
        next++;
      }
      for (let i = 0; i < 12; i++) out[off + 5 + i] = temp[i];
    }
  }

  const est = encodeEstablished(lists.established, [out[35], out[36], out[37]]);
  out[35] = est[0];
  out[36] = est[1];
  out[37] = est[2];

  for (let i = 127; i < EDID_DATA_SIZE; i++) out[i] = 0;
  const exts = lists.extensions.slice(0, MAX_EXT_BLOCKS);
  for (let b = 0; b < exts.length; b++) {
    const raw = exts[b];
    if (raw.length !== 128) continue;
    for (let i = 0; i < 128; i++) out[128 + b * 128 + i] = raw[i];
  }
  out[126] = exts.length;

  clearChecksums(out);
  return out;
}

export function extensionKindOfTag(tag: number): ExtensionKind {
  if (tag === 0x02) return 'cea-861';
  if (tag === 0x10) return 'vtb-ext';
  if (tag === 0x70) return 'displayid';
  return 'default';
}

export function extensionNameOfKind(kind: ExtensionKind): string {
  switch (kind) {
    case 'cea-861': return 'CTA-861';
    case 'vtb-ext': return 'VTB-EXT';
    case 'displayid': return 'DisplayID';
    default: return 'Default block';
  }
}

const CEA_TAG_LABELS: Record<number, string> = {
  1: 'Audio data block',
  2: 'Video data block',
  3: 'Vendor-specific data block',
  4: 'Speaker allocation data block',
  5: 'VESA display transfer data block',
  7: 'Extended tag block',
};

const CEA_EXT_TAG_LABELS: Record<number, string> = {
  0x00: 'Video capability data block',
  0x01: 'Vendor-specific video data block',
  0x02: 'VESA display device data block',
  0x05: 'Colorimetry data block',
  0x06: 'HDR static metadata data block',
  0x0e: 'YCbCr 4:2:0 video data block',
  0x0f: 'YCbCr 4:2:0 capability map data block',
};

const CEA_VENDOR_LABELS: Record<number, string> = {
  0x000c03: 'HDMI',
  0xc45dd8: 'HDMI Forum',
};

function describeCeaDataBlock(tag: number, payload: number[]): { type: string; label: string; detail: string } {
  if (tag === 3 && payload.length >= 3) {
    const oui = payload[0] | (payload[1] << 8) | (payload[2] << 16);
    const vendor = CEA_VENDOR_LABELS[oui];
    return {
      type: vendor === 'HDMI' ? 'hdmi-vendor' : vendor === 'HDMI Forum' ? 'hdmi-forum' : 'tag-3',
      label: vendor ? `Vendor-specific data block (${vendor})` : 'Vendor-specific data block',
      detail: vendor ? `OUI 0x${oui.toString(16).toUpperCase().padStart(6, '0')}` : `OUI 0x${oui.toString(16).toUpperCase().padStart(6, '0')}`,
    };
  }
  if (tag === 2) {
    const vics = payload.map((b) => `${b & 0x7f}${b & 0x80 ? '*' : ''}`);
    return {
      type: 'video',
      label: 'Video data block',
      detail: vics.length > 0 ? `VIC ${vics.join(', ')}${vics.some((v) => v.endsWith('*')) ? ' (* native)' : ''}` : '',
    };
  }
  if (tag === 7 && payload.length > 0) {
    const ext = payload[0];
    const label = CEA_EXT_TAG_LABELS[ext] ?? `Extended tag block (0x${ext.toString(16).toUpperCase().padStart(2, '0')})`;
    return { type: `ext-tag-${ext}`, label, detail: '' };
  }
  if (tag === 1) {
    const count = Math.floor(payload.length / 3);
    return { type: 'audio', label: 'Audio data block', detail: count > 0 ? `${count} short audio descriptor${count === 1 ? '' : 's'}` : '' };
  }
  if (tag === 4) {
    const mask = payload[0] ?? 0;
    return { type: 'speaker', label: 'Speaker allocation data block', detail: `mask 0x${mask.toString(16).toUpperCase().padStart(2, '0')}` };
  }
  if (tag === 5) {
    return { type: 'vesa-dtd', label: 'VESA display transfer data block', detail: '' };
  }
  return { type: `tag-${tag}`, label: CEA_TAG_LABELS[tag] ?? `Data block ${tag}`, detail: '' };
}

export function describeExtensionBlock(raw: number[], id?: string): ExtensionBlock {
  const bytes = raw.slice(0, 128);
  while (bytes.length < 128) bytes.push(0);
  const byteArray = Uint8Array.from(bytes);
  const kind = extensionKindOfTag(bytes[0]);
  const name = extensionNameOfKind(kind);
  const blockId = id ?? contentId('ext', bytes);
  const dataBlocks: ExtensionBlock['dataBlocks'] = [];
  let detailedResolutionCount: number | undefined;

  if (kind === 'cea-861') {
    const end = Math.min(bytes[2], 127);
    let i = 4;
    while (i < end) {
      const tag = bytes[i] >> 5;
      const len = bytes[i] & 31;
      if (len === 0 && tag === 0) break;
      const start = i;
      const payload = bytes.slice(i + 1, Math.min(128, i + 1 + len));
      const info = describeCeaDataBlock(tag, payload);
      let preview = '';
      for (let k = 0; k < payload.length; k++) preview += `${k > 0 ? ' ' : ''}${payload[k].toString(16).toUpperCase().padStart(2, '0')}`;
      const detail = [info.detail, preview].filter(Boolean).join(' · ');
      dataBlocks.push({
        id: `${blockId}-t${i}`,
        type: info.type,
        label: info.label,
        summary: `${len} byte${len === 1 ? '' : 's'}${detail ? ` · ${detail}` : ''}`,
      });
      i = start + 1 + len;
    }
    let dtds = 0;
    if (i < 127) {
      dtds = Math.floor((127 - i) / 18);
      for (let k = 0; k < dtds; k++) {
        const off = i + k * 18;
        if (bytes[off] === 0 && bytes[off + 1] === 0) {
          dtds = k;
          break;
        }
        const decoded = decodeDetailed(byteArray, off);
        dataBlocks.push({
          id: `${blockId}-d${k}`,
          type: 'dtd',
          label: 'Detailed resolution (DTD)',
          summary: decoded
            ? `${decoded.hActive}x${decoded.interlaced ? decoded.vActive * 2 : decoded.vActive}${decoded.interlaced ? 'i' : ''} @ ${formatVRate(decoded.actualVRate)} (${formatPixelClock(decoded.pClock)}) · offset ${off}`
            : `18 bytes at offset ${off}`,
        });
      }
    }
    detailedResolutionCount = dtds;
  } else if (kind === 'displayid') {
    detailedResolutionCount = 0;
  }

  return {
    id: blockId,
    kind,
    name,
    dataBlocks,
    ...(detailedResolutionCount !== undefined ? { detailedResolutionCount } : {}),
    raw: bytes,
  };
}

export interface DisplayState {
  displayId: string;
  deviceId: string;
  active: boolean;
  override: boolean;
  activeData: number[];
  overrideData: number[];
  resetData: number[];
  overrideProps: PropertiesState;
  resetProps: PropertiesState;
  restart: boolean;
  hasActiveEdid: boolean;
}

export interface LoadDisplayInput {
  displayId: string;
  deviceId: string;
  active: boolean;
  edid?: number[] | null;
  overrideBlocks?: number[][] | null;
  backup?: PropertiesBackup | null;
}

function normalizeBlock(raw: ArrayLike<number>): number[] {
  const out = new Array<number>(128).fill(0);
  for (let i = 0; i < 128 && i < raw.length; i++) out[i] = raw[i] & 0xff;
  return out;
}

export function loadDisplay(input: LoadDisplayInput): DisplayState | null {
  const activeData = blankData();
  let hasActiveEdid = false;
  if (input.edid && input.edid.length >= 128) {
    const copyLen = Math.min(Math.floor(input.edid.length / 128) * 128, EDID_DATA_SIZE);
    if (copyLen >= 128 && isValidData(input.edid)) {
      for (let i = 0; i < copyLen; i++) activeData[i] = input.edid[i] & 0xff;
      hasActiveEdid = true;
    }
  }

  const overrideData = blankData();
  let override = false;
  if (input.overrideBlocks && input.overrideBlocks.length > 0) {
    const first = normalizeBlock(input.overrideBlocks[0]);
    if (isValidData(first)) {
      override = true;
      for (let i = 0; i < 128; i++) overrideData[i] = first[i];
      const count = Math.min(input.overrideBlocks.length - 1, MAX_EXT_BLOCKS);
      for (let b = 0; b < count; b++) {
        const blk = normalizeBlock(input.overrideBlocks[1 + b]);
        for (let i = 0; i < 128; i++) overrideData[128 + b * 128 + i] = blk[i];
      }
    }
  }

  if (!hasActiveEdid) {
    if (!input.active && !override) return null;
    if (input.displayId !== 'Default_Monitor') return null;
    const prefix = DEFAULT_EDID_PREFIX;
    for (let i = 0; i < prefix.length; i++) activeData[i] = prefix[i];
    hasActiveEdid = true;
  }

  const activeProps = readProperties(activeData, true, input.displayId);

  let restart = false;
  if (override) {
    let diff = false;
    for (let i = 0; i < 128; i++) if (activeData[i] !== overrideData[i]) { diff = true; break; }
    if (!diff) {
      for (let block = 1; block < MAX_BLOCKS; block++) {
        if (activeData[block * 128] !== 0 && overrideData[block * 128] !== 0) {
          for (let i = 0; i < 128; i++) {
            if (activeData[block * 128 + i] !== overrideData[block * 128 + i]) { diff = true; break; }
          }
          if (diff) break;
        }
      }
    }
    restart = diff;
  } else {
    for (let i = 0; i < EDID_DATA_SIZE; i++) overrideData[i] = activeData[i];
  }

  let props: PropertiesState;
  if (override) {
    props = newPropertiesState('', input.displayId);
    props.extensions = BLANK;
    // Start from the hardware EDID values so a legacy or corrupted override without
    // CRU backup values still exposes the monitor's original name/serial/range.
    props.idSerial = activeProps.idSerial;
    props.name = activeProps.name;
    props.serial = activeProps.serial;
    props.rangeLimits = { ...activeProps.rangeLimits, include: false };
    readPropertiesInto(props, overrideData, true);
    const overrideHasNoSerialId = overrideData[12] === 0 && overrideData[13] === 0 && overrideData[14] === 0 && overrideData[15] === 0;
    if (overrideHasNoSerialId && activeProps.idSerial !== '0') props.idSerial = activeProps.idSerial;
    if (input.backup) applyPropertiesBackup(props, input.backup);
    if (props.extensions === BLANK) props.extensions = overrideData[126];
  } else {
    props = clonePropertiesState(activeProps);
  }

  fixData(overrideData, override);
  const lists = readLists(overrideData);
  let work = displayWrite(overrideData, lists);
  fixIncludes(props, 4 - lists.detailed.length);
  writeProperties(work, props);
  clearChecksums(work);
  const resetData = cloneData(work);
  const resetProps = clonePropertiesState(props);
  calculateChecksums(work);

  return {
    displayId: input.displayId,
    deviceId: input.deviceId,
    active: input.active,
    override,
    activeData,
    overrideData: work,
    resetData,
    overrideProps: props,
    resetProps,
    restart,
    hasActiveEdid,
  };
}

export function stateToData(data: number[], props: PropertiesState): MonitorData {
  const lists = readLists(data);
  return {
    detailed: lists.detailed,
    standards: lists.standards,
    established: lists.established,
    extensionBlocks: lists.extensions.map((raw) => describeExtensionBlock(raw)),
    properties: props,
  };
}

export interface DraftEdits {
  detailed: DetailedResolution[];
  standards: StandardResolution[];
  established: boolean[];
  extensionBlocks: ExtensionBlock[];
  properties: PropertiesState;
}

export function dataFromDraft(state: DisplayState, draft: DraftEdits): { data: number[]; props: PropertiesState } {
  const props = clonePropertiesState(draft.properties);
  props.resetId = state.displayId;
  props.extRange = state.overrideProps.extRange;
  const lists: ListsState = {
    detailed: draft.detailed,
    standards: draft.standards,
    established: draft.established,
    extensions: draft.extensionBlocks.map((b) => (b.raw && b.raw.length === 128 ? b.raw.slice() : new Array<number>(128).fill(0))),
  };
  const data = displayWrite(state.overrideData, lists);
  writeProperties(data, props);
  clearChecksums(data);
  return { data, props };
}

export interface SavePlan {
  changed: boolean;
  deleteOverride: boolean;
  blocks?: number[][];
  backup?: PropertiesBackup;
  props?: PropertiesState;
  data?: number[];
}

export function buildPropertiesBackup(props: PropertiesState, slotsLeft: number): PropertiesBackup {
  const backup: PropertiesBackup = {};
  let count = 0;
  const hasRange = props.rangeLimits.include && isValidRangeLimits(props.rangeLimits, props.extRange ? 255 : 0) && !isBlankRange(props.rangeLimits);
  if (hasRange) count++;
  if (isValidName(props.name) && props.name.length > 0) {
    if (!props.includeName || count >= slotsLeft) {
      backup.oldName = props.name;
    }
  }
  if (props.includeName && isValidName(props.name) && props.name.length > 0) count++;
  backup.name = {
    include: props.includeName,
    value: isValidName(props.name) ? props.name.slice(0, NAME_SIZE) : '',
  };
  backup.serial = {
    include: props.includeSerial,
    value: isValidSerial(props.serial) ? props.serial.slice(0, SERIAL_SIZE) : '',
  };
  backup.range = {
    include: props.rangeLimits.include,
    vMin: props.rangeLimits.vMin,
    vMax: props.rangeLimits.vMax,
    hMin: props.rangeLimits.hMin,
    hMax: props.rangeLimits.hMax,
    maxPixelClock: props.rangeLimits.maxPixelClock,
  };
  backup.extensions = props.extensions;
  return backup;
}

export function propertiesStateFrom(data: DisplayProperties, resetId: string, extRange: boolean, extensions: number): PropertiesState {
  const base = newPropertiesState(data.deviceId, resetId);
  base.idSerial = data.idSerial;
  base.name = data.name;
  base.includeName = data.includeName;
  base.serial = data.serial;
  base.includeSerial = data.includeSerial;
  base.rangeLimits = { ...data.rangeLimits };
  base.extRange = extRange;
  base.extensions = extensions;
  base.includedName = data.includeName;
  base.includedSerial = data.includeSerial;
  base.includedRange = data.rangeLimits.include;
  return base;
}

export function planSave(
  state: DisplayState,
  draft: DraftEdits | null,
  deleted: boolean,
): SavePlan {
  if (deleted) {
    return { changed: true, deleteOverride: true };
  }

  if (!draft) return { changed: false, deleteOverride: false };

  const { data, props } = dataFromDraft(state, draft);
  const unchanged = sameData(data, state.resetData) && propertiesEqual(props, state.resetProps);

  if (unchanged) {
    return { changed: false, deleteOverride: false };
  }

  const next = data;
  calculateChecksums(next);

  if (next[126] === 0 && props.extensions > 0) {
    next[126] = 1;
    next[127] = (next[127] - 1) & 0xff;
    for (let i = 0; i < 128; i++) next[128 + i] = 0;
    next[128] = 0x02;
    next[129] = 0x03;
    next[130] = 0x04;
    next[255] = 0xfb;
  }

  const count = Math.max(1, Math.min(next[126], MAX_EXT_BLOCKS) + 1);
  const blocks: number[][] = [];
  for (let b = 0; b < count; b++) blocks.push(next.slice(b * 128, b * 128 + 128));

  const slotsLeft = Math.max(0, 4 - draft.detailed.length);
  const backup = buildPropertiesBackup(props, slotsLeft);

  return { changed: true, deleteOverride: false, blocks, backup, props, data: next };
}

export interface ParsedEdidFile {
  ok: boolean;
  error?: string;
  binary?: boolean;
  blocks?: number[][];
}

function isTextBytes(bytes: Uint8Array): boolean {
  if (bytes.length >= 128 && isValidData(bytes)) return false;
  let printable = 0;
  const limit = Math.min(bytes.length, 4096);
  for (let i = 0; i < limit; i++) {
    const c = bytes[i];
    if (c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127) || c >= 128) printable++;
  }
  return printable >= limit * 0.9;
}

function parseHexTokens(line: string): number[] | null {
  const tokens = line.trim().split(/[\s,]+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const out: number[] = [];
  for (const token of tokens) {
    if (!/^(?:0x)?[0-9a-fA-F]{1,2}$/.test(token)) return null;
    out.push(parseInt(token.replace(/^0x/i, ''), 16));
  }
  return out;
}

function parseInfText(text: string): number[][] | null {
  const blocks: number[][] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const parts = rawLine.split(/[,\s"]+/).filter(Boolean);
    if (parts.length < 5) continue;
    if (parts[0].toLowerCase() !== 'hkr' || parts[1].toLowerCase() !== 'edid_override') continue;
    const blockIndex = parseInt(parts[2], 10);
    if (!Number.isFinite(blockIndex) || blockIndex < 0 || blockIndex >= MAX_BLOCKS) continue;
    const hexFlag = parseInt(parts[3], 16);
    if (hexFlag !== 1) continue;
    const data: number[] = [];
    let bad = false;
    for (let i = 4; i < parts.length; i++) {
      if (!/^(?:0x)?[0-9a-fA-F]{1,2}$/.test(parts[i])) { bad = true; break; }
      data.push(parseInt(parts[i].replace(/^0x/i, ''), 16));
    }
    if (bad || data.length !== 128) return null;
    blocks[blockIndex] = data;
  }
  if (!blocks[0]) return null;
  let last = 0;
  for (let i = 1; i < MAX_BLOCKS; i++) if (blocks[i]) last = i;
  const out: number[][] = [];
  for (let i = 0; i <= last; i++) out.push(blocks[i] ?? new Array<number>(128).fill(0));
  return out;
}

export function parseEdidFile(bytes: Uint8Array): ParsedEdidFile {
  if (bytes.length === 0) return { ok: false, error: 'The file is empty.' };

  if (!isTextBytes(bytes)) {
    const blocks: number[][] = [];
    for (let off = 0; off + 128 <= bytes.length && blocks.length < MAX_BLOCKS; off += 128) {
      blocks.push(Array.from(bytes.slice(off, off + 128)));
    }
    if (blocks.length === 0 || !isValidData(blocks[0])) {
      return { ok: false, error: 'The EDID header is invalid (expected 00 FF FF FF FF FF FF 00).' };
    }
    return { ok: true, binary: true, blocks };
  }

  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const inf = parseInfText(text);
  if (inf) {
    if (!isValidData(inf[0])) return { ok: false, error: 'The EDID header is invalid (expected 00 FF FF FF FF FF FF 00).' };
    return { ok: true, binary: false, blocks: inf };
  }

  const allBytes: number[] = [];
  let lineRows = 0;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    const tokens = parseHexTokens(line);
    if (tokens && tokens.length === 16) {
      for (const b of tokens) allBytes.push(b);
      lineRows++;
    } else if (lineRows > 0) {
      break;
    }
  }
  if (allBytes.length < 128) {
    allBytes.length = 0;
    const dumpRe = /^(?:[0-9A-Fa-f]{3,4}\s{2}|\s*[0-9A-Fa-f]{2,4}\s*\|\s*)((?:[0-9A-Fa-f]{2}\s+){15}[0-9A-Fa-f]{2})/gm;
    let m: RegExpExecArray | null;
    while ((m = dumpRe.exec(text)) !== null) {
      for (const tok of m[1].trim().split(/\s+/)) allBytes.push(parseInt(tok, 16));
    }
  }
  if (allBytes.length < 128) {
    allBytes.length = 0;
    const tokens = text.match(/(?<![0-9A-Za-z])(?:[0-9A-Fa-f]{2})(?![0-9A-Za-z])/g);
    if (tokens) for (const tok of tokens) allBytes.push(parseInt(tok, 16));
  }
  if (allBytes.length < 128) {
    return {
      ok: false,
      error: 'No 128-byte EDID found. Use a .bin/.dat file, a CRU .inf or a hex dump (.txt).',
    };
  }
  const blocks: number[][] = [];
  for (let off = 0; off + 128 <= allBytes.length && blocks.length < MAX_BLOCKS; off += 128) {
    blocks.push(allBytes.slice(off, off + 128));
  }
  if (!isValidData(blocks[0])) {
    return { ok: false, error: 'The EDID header is invalid (expected 00 FF FF FF FF FF FF 00).' };
  }
  return { ok: true, binary: false, blocks };
}

export function effectiveBlockCount(data: number[]): number {
  let count = 1;
  for (let block = MAX_EXT_BLOCKS; block > 0; block--) {
    if (data[block * 128] !== 0) {
      count = block + 1;
      break;
    }
  }
  return Math.max(count, Math.min(data[126] + 1, MAX_BLOCKS));
}

export type ExportKind = 1 | 2 | 3 | 4;

export const EXPORT_KINDS: { value: ExportKind; label: string; ext: string; filter: string }[] = [
  { value: 1, label: 'BIN File (*.bin)', ext: 'bin', filter: '*.bin' },
  { value: 2, label: 'DAT File (*.dat)', ext: 'dat', filter: '*.dat' },
  { value: 3, label: 'INF File (*.inf)', ext: 'inf', filter: '*.inf' },
  { value: 4, label: 'TXT File (*.txt)', ext: 'txt', filter: '*.txt' },
];

export function buildExport(
  state: DisplayState,
  draft: DraftEdits,
  kind: ExportKind,
): { bytes: Uint8Array; text?: string } {
  const { data, props } = dataFromDraft(state, draft);
  calculateChecksums(data);

  if (kind === 3 && data[126] === 0 && props.extensions > 0) {
    data[126] = 1;
    data[127] = (data[127] - 1) & 0xff;
    for (let i = 0; i < 128; i++) data[128 + i] = 0;
    data[128] = 0x02;
    data[129] = 0x03;
    data[130] = 0x04;
    data[255] = 0xfb;
  }

  let count = 1;
  for (let block = MAX_EXT_BLOCKS; block > 0; block--) {
    if (data[block * 128] !== 0) {
      count = block + 1;
      break;
    }
  }

  if (kind === 1) {
    const bytes = new Uint8Array(count * 128);
    for (let i = 0; i < count * 128; i++) bytes[i] = data[i];
    return { bytes };
  }

  const hex = (value: number, width = 2) => value.toString(16).toUpperCase().padStart(width, '0');

  if (kind === 2) {
    const width = count * 8 <= 16 ? 1 : 3;
    const pad = ' '.repeat(width);
    let out = 'EDID BYTES:\r\n';
    out += `0x ${pad} 00 01 02 03 04 05 06 07 08 09 0A 0B 0C 0D 0E 0F\r\n`;
    out += `${pad}   ------------------------------------------------\r\n`;
    for (let line = 0; line < count * 8; line++) {
      out += `${hex(line, width)}0 |`;
      for (let i = 0; i < 16; i++) out += ` ${hex(data[line * 16 + i])}`;
      out += '\r\n';
    }
    return { bytes: new TextEncoder().encode(out), text: out };
  }

  if (kind === 4) {
    let out = '';
    for (let line = 0; line < count * 8; line++) {
      out += hex(data[line * 16]);
      for (let i = 1; i < 16; i++) out += ` ${hex(data[line * 16 + i])}`;
      out += '\r\n';
    }
    return { bytes: new TextEncoder().encode(out), text: out };
  }

  let out =
    '[Version]\r\n' +
    'Signature="$Windows NT$"\r\n' +
    'Class=Monitor\r\n' +
    'ClassGUID={4d36e96e-e325-11ce-bfc1-08002be10318}\r\n' +
    'Provider=%MFR%\r\n' +
    '\r\n' +
    '[Manufacturer]\r\n' +
    '%MFR%=Monitor,NTx86,NTamd64\r\n';
  const productId = props.deviceId;
  out += `\r\n[Monitor.NTx86]\r\n%MODEL%=Monitor.Install,MONITOR\\${productId}\r\n`;
  out += `\r\n[Monitor.NTamd64]\r\n%MODEL%=Monitor.Install,MONITOR\\${productId}\r\n`;
  out +=
    '\r\n[Monitor.Install]\r\n' +
    'DelReg=Monitor.DelReg\r\n' +
    '\r\n' +
    '[Monitor.Install.HW]\r\n' +
    'DelReg=Monitor.DelReg\r\n' +
    'AddReg=Monitor.AddReg\r\n' +
    '\r\n' +
    '[Monitor.DelReg]\r\n' +
    'HKR,EDID_OVERRIDE\r\n' +
    'HKR,MODES\r\n' +
    'HKR,,DPMS\r\n' +
    'HKR,,ICMProfile\r\n' +
    'HKR,,MaxResolution\r\n' +
    'HKR,,PreferredMode\r\n' +
    '\r\n' +
    '[Monitor.AddReg]\r\n';
  for (let line = 0; line < count; line++) {
    if (line > 0 && data[line * 128] === 0) continue;
    out += `HKR,EDID_OVERRIDE,"${line}",0x01`;
    for (let i = 0; i < 128; i++) out += `,0x${hex(data[line * 128 + i])}`;
    out += '\r\n';
  }
  out += '\r\n[Strings]\r\nMFR="EDID Override"\r\nMODEL="' + (props.name || productId) + '"\r\n';
  return { bytes: new TextEncoder().encode(out), text: out };
}

export function importIntoDraft(
  state: DisplayState,
  draft: DraftEdits | null,
  blocks: number[][],
  complete: boolean,
): { error?: string; draft?: DraftEdits } {
  const current = draft ?? {
    detailed: [],
    standards: [],
    established: [],
    extensionBlocks: [],
    properties: clonePropertiesState(state.overrideProps),
  };
  const baseData = draft ? dataFromDraft(state, draft).data : cloneData(state.overrideData);
  const overrideData = cloneData(baseData);
  if (!isValidData(blocks[0])) return { error: 'The EDID header is invalid (expected 00 FF FF FF FF FF FF 00).' };

  const baseBlock = blocks[0];
  const imported = blankData();
  for (let i = 0; i < 128; i++) imported[i] = baseBlock[i] & 0xff;

  if (complete) {
    for (let i = 0; i < 35; i++) overrideData[i] = imported[i];
  }
  for (let i = 35; i < 128; i++) overrideData[i] = imported[i];

  for (let i = 128; i < EDID_DATA_SIZE; i++) overrideData[i] = 0;
  const extCount = Math.min(blocks.length - 1, MAX_EXT_BLOCKS);
  for (let b = 0; b < extCount; b++) {
    if (!blocks[1 + b]) continue;
    for (let i = 0; i < 128; i++) overrideData[128 + b * 128 + i] = blocks[1 + b][i] & 0xff;
  }
  overrideData[126] = extCount;

  fixData(overrideData, true);
  const impProps = clonePropertiesState(state.overrideProps);
  impProps.resetId = state.displayId;
  impProps.extRange = state.overrideProps.extRange;
  readPropertiesInto(impProps, imported, true);
  resetIncludes(impProps);
  const baseProps = clonePropertiesState(current.properties);
  baseProps.resetId = state.displayId;
  baseProps.extRange = state.overrideProps.extRange;
  if (complete) {
    impProps.resetId = state.displayId;
    impProps.extensions = state.overrideProps.extensions;
    Object.assign(baseProps, impProps);
  } else {
    mergeProperties(baseProps, impProps);
  }

  const lists = readLists(overrideData);
  const clean = displayWrite(overrideData, lists);
  const finalLists = readLists(clean);

  const propsForState = clonePropertiesState(baseProps);
  propsForState.resetId = state.displayId;

  return {
    draft: {
      detailed: finalLists.detailed,
      standards: finalLists.standards,
      established: finalLists.established,
      extensionBlocks: finalLists.extensions.map((raw) => describeExtensionBlock(raw)),
      properties: propsForState,
    },
  };
}

export function realStandardCatalog(): StandardModeGroup[] {
  const groups = new Map<string, StandardModeGroup>();
  for (const [width, aspect] of STD_MODES) {
    const height = (width * STD_V_ASPECT[aspect]) / STD_H_ASPECT[aspect];
    const aspectName = STD_ASPECT_NAMES[aspect];
    const key = `${width}x${height}:${aspectName}`;
    groups.set(key, { width, height, aspect: aspectName, timings: Array.from({ length: 64 }, (_, i) => 60 + i) });
  }
  return Array.from(groups.values());
}

export function newExtensionRaw(kind: ExtensionKind): number[] {
  const raw = new Array<number>(128).fill(0);
  switch (kind) {
    case 'cea-861':
      raw[0] = 0x02;
      raw[1] = 0x03;
      raw[2] = 0x04;
      break;
    case 'vtb-ext':
      raw[0] = 0x10;
      raw[1] = 0x01;
      break;
    case 'displayid':
      raw[0] = 0x70;
      raw[1] = 0x12;
      break;
    default:
      break;
  }
  return raw;
}

export function isBlankExtension(raw: number[]): boolean {
  for (let i = 0; i < 128; i++) {
    const want = i === 0 ? 0x02 : i === 1 ? 0x03 : i === 2 ? 0x04 : i === 127 ? 0xfb : 0x00;
    if ((raw[i] & 0xff) !== want) return false;
  }
  return true;
}

export function draftFromData(data: number[], props: PropertiesState): DraftEdits {
  const lists = readLists(data);
  return {
    detailed: lists.detailed,
    standards: lists.standards,
    established: lists.established,
    extensionBlocks: lists.extensions.map((raw) => describeExtensionBlock(raw)),
    properties: clonePropertiesState(props),
  };
}

export function draftFromState(state: DisplayState): DraftEdits {
  return draftFromData(state.overrideData, state.overrideProps);
}

export function resetDraftFromState(state: DisplayState): DraftEdits {
  return draftFromData(state.resetData, state.resetProps);
}

export function toDisplayProperties(p: PropertiesState): DisplayProperties {
  return {
    deviceId: p.deviceId,
    idSerial: p.idSerial,
    name: p.name,
    includeName: p.includeName,
    serial: p.serial,
    includeSerial: p.includeSerial,
    rangeLimits: { ...p.rangeLimits },
  };
}

export function applyDisplayProperties(target: PropertiesState, next: DisplayProperties): PropertiesState {
  return {
    ...target,
    ...next,
    rangeLimits: { ...next.rangeLimits },
  };
}

export interface RealClipboard {
  bytes: number[];
  props: PropertiesState;
  sourceLabel: string;
}

export function buildClipboard(state: DisplayState, draft: DraftEdits, sourceLabel: string): RealClipboard {
  const { data } = dataFromDraft(state, draft);
  return { bytes: data, props: clonePropertiesState(draft.properties), sourceLabel };
}

export function pasteClipboard(state: DisplayState, draft: DraftEdits, clip: RealClipboard): DraftEdits {
  const base = dataFromDraft(state, draft).data;
  const merged = cloneData(base);
  for (let i = 35; i < EDID_DATA_SIZE; i++) merged[i] = clip.bytes[i] ?? 0;
  const lists = readLists(merged);
  const props = clonePropertiesState(draft.properties);
  props.resetId = state.displayId;
  mergeProperties(props, clip.props);
  return {
    detailed: lists.detailed,
    standards: lists.standards,
    established: lists.established,
    extensionBlocks: lists.extensions.map((raw) => describeExtensionBlock(raw)),
    properties: props,
  };
}
