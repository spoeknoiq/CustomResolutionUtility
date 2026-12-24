import type { DetailedResolution, MonitorData } from '../types';
import { newId } from './id';

export interface ParsedImport {
  sourceLabel: string | null;
  data: MonitorData;
  detailedCount: number;
  standardCount: number;
  extensionCount: number;
  blocks?: number[][];
  binary?: boolean;
}

export type ParseResult = { ok: true; value: ParsedImport } | { ok: false; error: string };

export function decodeManufacturer(hi: number, lo: number): string {
  const value = (hi << 8) | lo;
  const a = (value >> 10) & 31;
  const b = (value >> 5) & 31;
  const c = value & 31;
  return [a, b, c]
    .map((part) => String.fromCharCode(64 + Math.min(26, Math.max(1, part))))
    .join('');
}

export function decodeText(bytes: Uint8Array, offset: number): string {
  let out = '';
  for (let i = 0; i < 13; i++) {
    const code = bytes[offset + 5 + i];
    if (code === 0x0a || code === 0) break;
    if (code >= 0x20 && code !== 0x7f) out += String.fromCharCode(code);
  }
  return out.trim();
}

export function decodeDetailed(bytes: Uint8Array, offset: number): DetailedResolution | null {
  const pClock = bytes[offset] | (bytes[offset + 1] << 8);
  if (pClock === 0) return null;
  const hActive = bytes[offset + 2] | ((bytes[offset + 4] & 0xf0) << 4);
  const hBlank = bytes[offset + 3] | ((bytes[offset + 4] & 0x0f) << 8);
  const vActive = bytes[offset + 5] | ((bytes[offset + 7] & 0xf0) << 4);
  const vBlank = bytes[offset + 6] | ((bytes[offset + 7] & 0x0f) << 8);
  const hFront = bytes[offset + 8] | ((bytes[offset + 11] & 0xc0) << 2);
  const hSync = bytes[offset + 9] | ((bytes[offset + 11] & 0x30) << 4);
  const vFront = (bytes[offset + 10] >> 4) | ((bytes[offset + 11] & 0x0c) << 2);
  const vSync = (bytes[offset + 10] & 0x0f) | ((bytes[offset + 11] & 0x03) << 4);
  if (hActive === 0 || vActive === 0) return null;

  const flags = bytes[offset + 17];
  const interlaced = (flags & 0x80) !== 0;
  const hPolarity = (flags & 0x02) !== 0;
  const vPolarity = (flags & 0x04) !== 0;

  const hTotal = hActive + hBlank;
  const vTotal = vActive + vBlank;
  if (hTotal <= 0 || vTotal <= 0) return null;
  const hBack = Math.max(0, hBlank - hFront - hSync);
  const vBack = Math.max(0, vBlank - vFront - vSync);
  const inter = interlaced ? 1 : 0;
  const actualVRate = Number(
    (BigInt(pClock) * 20_000_000n) / BigInt(hTotal) / BigInt(vTotal * 2 + inter),
  );
  const actualHRate = Number((BigInt(pClock) * 10_000n) / BigInt(hTotal));
  if (actualVRate <= 0) return null;

  return {
    id: newId('d'),
    timing: 'manual',
    hActive,
    vActive,
    interlaced,
    hFront,
    hSync,
    hBack,
    hBlank,
    hTotal,
    vFront,
    vSync,
    vBack,
    vBlank,
    vTotal,
    hPolarity,
    vPolarity,
    pClock,
    vRate: actualVRate,
    hRate: actualHRate,
    actualVRate,
    actualHRate,
    native: false,
  };
}
