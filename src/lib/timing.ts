import type { DetailedResolution, TimingFields, TimingMode } from '../types';

export interface TimingModeInfo {
  value: TimingMode;
  label: string;
  short: string;
  description: string;
}

export const TIMING_MODES: TimingModeInfo[] = [
  {
    value: 'manual',
    label: 'Manual',
    short: 'Manual',
    description: 'Enter front porches, sync widths and polarities yourself.',
  },
  {
    value: 'lcd-standard',
    label: 'LCD standard',
    short: 'LCD standard',
    description: 'Standard settings for LCD monitors and HD TVs.',
  },
  {
    value: 'lcd-native',
    label: 'LCD native',
    short: 'LCD native',
    description: 'Standard settings for the native refresh rate. Useful for high refresh rates.',
  },
  {
    value: 'lcd-reduced',
    label: 'LCD reduced',
    short: 'LCD reduced',
    description: 'Reduces the pixel clock to try to reach higher refresh rates.',
  },
  {
    value: 'crt-standard',
    label: 'CRT standard',
    short: 'CRT standard',
    description: 'Settings compatible with CRT monitors (CVT).',
  },
  {
    value: 'old-standard',
    label: 'Old standard',
    short: 'Old standard',
    description: 'Legacy GTF settings.',
  },
];

export function timingModeInfo(mode: TimingMode): TimingModeInfo {
  return TIMING_MODES.find((m) => m.value === mode) ?? TIMING_MODES[0];
}

const B = (n: number): bigint => BigInt(Math.round(n));

interface Work {
  hActive: number;
  vActive: number;
  interlaced: number;
  hFront: number;
  hSync: number;
  hBack: number;
  hBlank: number;
  hTotal: number;
  vFront: number;
  vSync: number;
  vBack: number;
  vBlank: number;
  vTotal: number;
  hPol: boolean;
  vPol: boolean;
  pClock: number;
  vRate: number;
  hRate: number;
  actualVRate: number;
  actualHRate: number;
}

const ASPECT_VSYNC: ReadonlyArray<readonly [number, number, number]> = [
  [2205, 2295, 5],
  [2352, 2448, 7],
  [2450, 2550, 6],
  [2940, 3060, 4],
  [3136, 3264, 7],
];

type TableRow = readonly number[];

const LCD_STANDARD: readonly TableRow[] = [
  [3840, 2160, 0, 59500, 60500, 176, 88, 296, 8, 10, 72, 1, 1],
  [3840, 2160, 0, 29500, 30500, 176, 88, 296, 8, 10, 72, 1, 1],
  [1920, 1080, 0, 59500, 60500, 88, 44, 148, 4, 5, 36, 1, 1],
  [1920, 1080, 0, 47500, 50500, 528, 44, 148, 4, 5, 36, 1, 1],
  [1920, 1080, 0, 29500, 30500, 88, 44, 148, 4, 5, 36, 1, 1],
  [1920, 1080, 0, 24500, 25500, 528, 44, 148, 4, 5, 36, 1, 1],
  [1920, 1080, 0, 23500, 24500, 638, 44, 148, 4, 5, 36, 1, 1],
  [1366, 768, 0, 59500, 60500, 70, 143, 213, 3, 3, 24, 1, 1],
  [1360, 768, 0, 59500, 60500, 64, 112, 256, 3, 6, 18, 1, 1],
  [1280, 720, 0, 59500, 60500, 110, 40, 220, 5, 5, 20, 1, 1],
  [1280, 720, 0, 47500, 50500, 440, 40, 220, 5, 5, 20, 1, 1],
  [720, 576, 0, 47500, 50500, 12, 64, 68, 5, 5, 39, 0, 0],
  [720, 480, 0, 59500, 60500, 16, 62, 60, 9, 6, 30, 0, 0],
  [640, 480, 0, 59500, 63500, 16, 96, 48, 10, 2, 33, 0, 0],
];

const LCD_NATIVE: readonly TableRow[] = [
  [3840, 2160, 0, 60000, 176, 88, 296, 8, 10, 72, 1, 1],
  [1920, 1080, 0, 60000, 88, 44, 148, 4, 5, 36, 1, 1],
  [1366, 768, 0, 59789, 70, 143, 213, 3, 3, 24, 1, 1],
  [1360, 768, 0, 60015, 64, 112, 256, 3, 6, 18, 1, 1],
  [1280, 720, 0, 60000, 110, 40, 220, 5, 5, 20, 1, 1],
  [720, 576, 0, 50000, 12, 64, 68, 5, 5, 39, 0, 0],
  [720, 480, 0, 59940, 16, 62, 60, 9, 6, 30, 0, 0],
  [640, 480, 0, 60000, 16, 96, 48, 10, 2, 33, 0, 0],
];

function recalcTotals(w: Work): void {
  w.hBlank = w.hFront + w.hSync + w.hBack;
  w.hTotal = w.hActive + w.hBlank;
  w.vBlank = w.vFront + w.vSync + w.vBack;
  w.vTotal = w.vActive + w.vBlank;
}

function calcPClockFromVRate(w: Work): void {
  const inter = w.interlaced;
  w.pClock = Number(
    (B(w.vRate) * B(w.hTotal) * B(w.vTotal * 2 + inter) + 19_999_999n) / 20_000_000n,
  );
}

function calcPClockForCVTRB(w: Work): void {
  const inter = w.interlaced;
  w.pClock = Number(
    (B(w.vRate) * B(w.hTotal) * B(w.vTotal * 2 + inter)) / 20_000_000n / 25n * 25n,
  );
}

function calcPClockForCVT(w: Work): void {
  w.pClock = Number((B(w.hTotal) * 100_000_000_000n) / getHPeriodForCVT(w) / 25n * 25n);
}

function calcPClockForGTF(w: Work): void {
  const inter = w.interlaced;
  w.pClock = Number(
    (B(w.vRate) * B(w.hTotal) * B(w.vTotal * 2 + inter) + 10_000_000n) / 20_000_000n,
  );
}

function calcActualVRate(w: Work): void {
  const inter = w.interlaced;
  w.actualVRate = Number(
    (B(w.pClock) * 20_000_000n) / B(w.hTotal) / B(w.vTotal * 2 + inter),
  );
}

function calcActualHRate(w: Work): void {
  w.actualHRate = Number((B(w.pClock) * 10_000n) / B(w.hTotal));
}

function getVSyncForCVT(w: Work): number {
  const aspect = w.interlaced
    ? Math.floor((w.vActive * 8000) / w.hActive)
    : Math.floor((w.vActive * 4000) / w.hActive);
  for (const [lo, hi, vs] of ASPECT_VSYNC) {
    if (aspect >= lo && aspect <= hi) return vs;
  }
  return 10;
}

function getHPeriodForCVT(w: Work): bigint {
  const num = 2_000_000_000_000_000_000n / B(w.vRate) - 550_000_000_000n * 2n;
  const den = B(w.vActive * 2 + 3 * 2 + w.interlaced);
  return num / den;
}

function getHPeriodForCVTRB(w: Work): bigint {
  return (2_000_000_000_000_000_000n / B(w.vRate) - 460_000_000_000n * 2n) / B(w.vActive * 2);
}

function getHPeriodForGTF(w: Work): bigint {
  const num = 2_000_000_000_000_000_000n / B(w.vRate) - 550_000_000_000n * 2n;
  const den = B(w.vActive * 2 + 1 * 2 + w.interlaced);
  return num / den;
}

function getHBlankForCVT(w: Work): number {
  let idealDutyCycle = 30n * 1_000_000_000_000n - 300n * getHPeriodForCVT(w);
  if (idealDutyCycle < 20_000_000_000_000n) idealDutyCycle = 20_000_000_000_000n;
  const denom = 100_000_000_000_000n - idealDutyCycle;
  if (denom <= 0n) throw new RangeError('Invalid CVT');
  return Number((B(w.hActive) * idealDutyCycle) / denom / 16n * 16n);
}

function getHBlankForGTF(w: Work): number {
  const idealDutyCycle = 30n * 1_000_000_000_000n - 300n * getHPeriodForGTF(w);
  const denom = 100_000_000_000_000n - idealDutyCycle;
  if (denom <= 0n) throw new RangeError('Invalid GTF');
  return Number(((B(w.hActive) * idealDutyCycle) / denom + 8n) / 16n * 16n);
}

function getVBackForCVT(w: Work): number {
  const vsyncVBack = Number(550_000_000_000n / getHPeriodForCVT(w)) + 1;
  return Math.max(6, vsyncVBack - getVSyncForCVT(w));
}

function getVBackForCVTRB(w: Work): number {
  const vBlank = Number(460_000_000_000n / getHPeriodForCVTRB(w)) + 1;
  return Math.max(6, vBlank - 3 - getVSyncForCVT(w));
}

function getVBackForGTF(w: Work): number {
  const vsyncVBack = Number((5_500_000_000_000n / getHPeriodForGTF(w) + 5n) / 10n);
  return vsyncVBack - 3;
}

function calculateCVTRB(w: Work): void {
  w.hPol = true;
  w.vPol = false;
  w.hFront = 48;
  w.hSync = 32;
  w.hBack = 80;
  w.vFront = 3;
  w.vSync = getVSyncForCVT(w);
  w.vBack = getVBackForCVTRB(w);
  recalcTotals(w);
  calcPClockForCVTRB(w);
  calcActualVRate(w);
  calcActualHRate(w);
  w.hRate = w.actualHRate;
}

function calculateCVT(w: Work): void {
  w.hPol = false;
  w.vPol = true;
  const hBlank = getHBlankForCVT(w);
  const hSync = Math.floor((w.hActive + hBlank) / 100) * 8;
  const hBack = Math.floor(hBlank / 2);
  w.hFront = hBack - hSync;
  w.hSync = hSync;
  w.hBack = hBack;
  w.vFront = 3;
  w.vSync = getVSyncForCVT(w);
  w.vBack = getVBackForCVT(w);
  recalcTotals(w);
  calcPClockForCVT(w);
  calcActualVRate(w);
  calcActualHRate(w);
  w.hRate = w.actualHRate;
}

function calculateGTF(w: Work): void {
  w.hPol = false;
  w.vPol = true;
  const hBlank = getHBlankForGTF(w);
  const hSync = Math.floor((w.hActive + hBlank + 50) / 100) * 8;
  const hBack = Math.floor(hBlank / 2);
  w.hFront = hBack - hSync;
  w.hSync = hSync;
  w.hBack = hBack;
  w.vFront = 1;
  w.vSync = 3;
  w.vBack = getVBackForGTF(w);
  recalcTotals(w);
  calcPClockForGTF(w);
  calcActualVRate(w);
  calcActualHRate(w);
  w.hRate = w.actualHRate;
}

function applyTableRow(w: Work, row: TableRow, offset: number): void {
  w.hFront = row[offset];
  w.hSync = row[offset + 1];
  w.hBack = row[offset + 2];
  w.vFront = row[offset + 3];
  w.vSync = row[offset + 4];
  w.vBack = row[offset + 5];
  w.hPol = row[offset + 6] === 1;
  w.vPol = row[offset + 7] === 1;
  recalcTotals(w);
  calcPClockFromVRate(w);
}

function calculateLCDStandard(w: Work): void {
  w.hPol = true;
  w.vPol = false;
  const row = LCD_STANDARD.find(
    (r) => r[0] === w.hActive && r[1] === w.vActive && r[2] === w.interlaced && w.vRate >= r[3] && w.vRate <= r[4],
  );
  if (row) {
    applyTableRow(w, row, 5);
  } else {
    const oldVRate = w.vRate;
    calculateCVTRB(w);
    calcPClockFromVRate(w);
    calcActualVRate(w);
    w.vRate = w.actualVRate;
    calculateCVTRB(w);
    calcPClockFromVRate(w);
    w.vRate = oldVRate;
  }
  calcActualVRate(w);
  calcActualHRate(w);
  w.hRate = w.actualHRate;
}

function calculateLCDNative(w: Work): void {
  w.hPol = true;
  w.vPol = false;
  const row = LCD_NATIVE.find(
    (r) => r[0] === w.hActive && r[1] === w.vActive && r[2] === w.interlaced,
  );
  if (row) {
    w.vRate = row[3];
    applyTableRow(w, row, 4);
  } else {
    const oldVRate = w.vRate;
    w.vRate = 60000;
    calculateCVTRB(w);
    calcPClockFromVRate(w);
    calcActualVRate(w);
    w.vRate = w.actualVRate;
    calculateCVTRB(w);
    w.vRate = oldVRate;
    calcPClockFromVRate(w);
  }
  calcActualVRate(w);
  calcActualHRate(w);
  w.hRate = w.actualHRate;
}

function calculateLCDReduced(w: Work): void {
  w.hPol = true;
  w.vPol = false;
  let oldVRate = w.vRate;
  calculateCVTRB(w);
  calcPClockFromVRate(w);
  calcActualVRate(w);
  w.vRate = w.actualVRate;
  calculateCVTRB(w);
  calcPClockFromVRate(w);
  w.vRate = oldVRate;

  const recalc = () => {
    recalcTotals(w);
    calcPClockFromVRate(w);
  };

  if (w.vRate > 60500) {
    if (w.hActive * w.vActive > 2457600) {
      while (w.pClock > 33000) {
        if (w.vBlank > 15) w.vBack--;
        else if (w.hBack > 48) {
          w.hBack -= 8;
          w.vBack = getVBackForCVTRB(w);
        } else if (w.vFront >= w.vSync && w.vFront >= w.vBack - 1 && w.vFront > 3) w.vFront--;
        else if (w.vSync >= w.vFront && w.vSync >= w.vBack && w.vSync > 3) w.vSync--;
        else if (w.vBack >= w.vFront && w.vBack >= w.vSync && w.vBack > 3) w.vBack--;
        else break;
        recalc();
      }

      if (w.pClock > 33000) {
        oldVRate = w.vRate;
        calculateCVTRB(w);
        calcPClockFromVRate(w);
        calcActualVRate(w);
        w.vRate = w.actualVRate;
        calculateCVTRB(w);
        calcPClockFromVRate(w);
        w.vRate = oldVRate;
      }

      while (w.pClock > 40000) {
        if (w.vBlank > 21) w.vBack--;
        else if (w.hBack > 56) {
          w.hBack -= 8;
          w.vBack = getVBackForCVTRB(w);
        } else break;
        recalc();
      }

      if (w.pClock > 40000) {
        oldVRate = w.vRate;
        calculateCVTRB(w);
        calcPClockFromVRate(w);
        calcActualVRate(w);
        w.vRate = w.actualVRate;
        calculateCVTRB(w);
        calcPClockFromVRate(w);
        w.vRate = oldVRate;
      }

      while (w.pClock > 40400) {
        if (w.vBlank > 21) w.vBack--;
        else if (w.hBack > 56) {
          w.hBack -= 8;
          w.vBack = getVBackForCVTRB(w);
        } else break;
        recalc();
      }

      if (w.hActive * w.vActive > 3686400) {
        if (w.pClock > 40400) {
          w.hFront = 48;
          w.hSync = 32;
          w.hBack = 48;
          w.vFront = 3;
          w.vSync = 3;
          w.vBack = 3;
          recalc();
        }
        if (w.pClock > 54000) {
          w.hFront = 16;
          w.hSync = 24;
          w.hBack = 24;
          w.vFront = 3;
          w.vSync = 3;
          w.vBack = 3;
          w.hPol = true;
          w.vPol = true;
          recalc();
        }
      } else {
        if (w.pClock > 40400) {
          w.hFront = 48;
          w.hSync = 32;
          w.hBack = 64;
          w.vFront = 2;
          w.vSync = 2;
          w.vBack = 2;
          recalc();
        }
        if (w.pClock > 54000) {
          w.hFront = 4;
          w.hSync = 16;
          w.hBack = 2;
          w.vFront = 1;
          w.vSync = 1;
          w.vBack = 7;
          w.hPol = true;
          w.vPol = true;
          recalc();
        }
      }
    } else if (w.pClock > 16500) {
      if (w.hActive === 1920 && w.vActive === 1080) {
        w.hPol = true;
        w.vPol = true;
      }
      w.hFront = 32;
      w.hSync = 40;
      w.hBack = 48;
      w.vFront = 3;
      w.vSync = getVSyncForCVT(w);
      w.vBack = getVSyncForCVT(w);
      recalc();

      while (w.pClock > 16500) {
        if (w.hFront >= w.hSync && w.hFront >= w.hBack - 8 && w.hFront > 8) w.hFront -= 8;
        else if (w.hSync >= w.hFront && w.hSync >= w.hBack && w.hSync > 8) w.hSync -= 8;
        else if (w.hBack >= w.hFront && w.hBack >= w.hSync && w.hBack > 8) w.hBack -= 8;
        else if (w.vFront >= w.vSync && w.vFront >= w.vBack - 1 && w.vFront > 3) w.vFront--;
        else if (w.vSync >= w.vFront && w.vSync >= w.vBack && w.vSync > 3) w.vSync--;
        else if (w.vBack >= w.vFront && w.vBack >= w.vSync && w.vBack > 3) w.vBack--;
        else break;
        recalc();
      }

      if (w.pClock > 16500) {
        w.hFront = 24;
        w.hSync = 32;
        w.hBack = 32;
        w.vFront = 3;
        w.vSync = getVSyncForCVT(w);
        w.vBack = getVSyncForCVT(w) * 2;
        recalc();
      }
    }
  }

  calcActualVRate(w);
  calcActualHRate(w);
  w.hRate = w.actualHRate;
}

function calculateCRTStandard(w: Work): void {
  w.hPol = false;
  w.vPol = true;
  const oldVRate = w.vRate;
  calculateCVT(w);
  calcPClockFromVRate(w);
  calcActualVRate(w);
  w.vRate = w.actualVRate;
  calculateCVT(w);
  calcPClockFromVRate(w);
  w.vRate = oldVRate;
  calcActualVRate(w);
  calcActualHRate(w);
  w.hRate = w.actualHRate;
}

function calculateOldStandard(w: Work): void {
  w.hPol = false;
  w.vPol = true;
  const oldVRate = w.vRate;
  calculateGTF(w);
  calcPClockFromVRate(w);
  calcActualVRate(w);
  w.vRate = w.actualVRate;
  calculateGTF(w);
  calcPClockFromVRate(w);
  w.vRate = oldVRate;
  calcActualVRate(w);
  calcActualHRate(w);
  w.hRate = w.actualHRate;
}

function isValidWork(w: Work): boolean {
  if (![w.hActive, w.vActive, w.hFront, w.hSync, w.vFront, w.vSync, w.pClock].every(Number.isFinite)) return false;
  if (w.hFront < 1 || w.hFront > 1023) return false;
  if (w.hSync < 1 || w.hSync > 1023) return false;
  if (w.hBack < 0 || w.hBack > 4093 || w.hSync + w.hFront + w.hBack > 4095) return false;
  if (w.vFront < 1 || w.vFront > 63) return false;
  if (w.vSync < 1 || w.vSync > 63) return false;
  if (w.vBack < 0 || w.vBack > 4093 || w.vBack + w.vFront + w.vSync > 4095) return false;
  if (w.hActive < 1 || w.hActive > 4095 || w.vActive < 1 || w.vActive > 4095) return false;
  if (w.hTotal > 8190 || w.vTotal > 8190) return false;
  if (w.pClock < 1 || w.pClock > 65535) return false;
  if (w.actualVRate < 1 || w.actualHRate < 1) return false;
  return true;
}

function workToFields(w: Work): TimingFields {
  return {
    hActive: w.hActive,
    vActive: w.vActive,
    interlaced: w.interlaced === 1,
    hFront: w.hFront,
    hSync: w.hSync,
    hBack: w.hBack,
    hBlank: w.hBlank,
    hTotal: w.hTotal,
    vFront: w.vFront,
    vSync: w.vSync,
    vBack: w.vBack,
    vBlank: w.vBlank,
    vTotal: w.vTotal,
    hPolarity: w.hPol,
    vPolarity: w.vPol,
    pClock: w.pClock,
    vRate: w.vRate,
    hRate: w.hRate,
    actualVRate: w.actualVRate,
    actualHRate: w.actualHRate,
    native: false,
  };
}

function fieldsToWork(f: TimingFields): Work {
  return {
    hActive: f.hActive,
    vActive: f.vActive,
    interlaced: f.interlaced ? 1 : 0,
    hFront: f.hFront,
    hSync: f.hSync,
    hBack: f.hBack,
    hBlank: f.hBlank,
    hTotal: f.hTotal,
    vFront: f.vFront,
    vSync: f.vSync,
    vBack: f.vBack,
    vBlank: f.vBlank,
    vTotal: f.vTotal,
    hPol: f.hPolarity,
    vPol: f.vPolarity,
    pClock: f.pClock,
    vRate: f.vRate,
    hRate: f.hRate,
    actualVRate: f.actualVRate,
    actualHRate: f.actualHRate,
  };
}

export type AutoTimingMode = Exclude<TimingMode, 'manual'>;

export function computeAutoTiming(
  hActive: number,
  vActive: number,
  refreshHz: number,
  mode: AutoTimingMode,
  interlaced = false,
): TimingFields | null {
  if (!Number.isFinite(hActive) || !Number.isFinite(vActive) || !Number.isFinite(refreshHz)) return null;
  if (hActive < 1 || hActive > 4095 || vActive < 1 || vActive > 4095) return null;
  if (refreshHz < 1 || refreshHz > 1000) return null;

  const vRate = Math.round(refreshHz * 1000);
  const w: Work = {
    hActive: Math.round(hActive),
    vActive: Math.round(vActive),
    interlaced: interlaced ? 1 : 0,
    hFront: 0,
    hSync: 0,
    hBack: 0,
    hBlank: 0,
    hTotal: 0,
    vFront: 0,
    vSync: 0,
    vBack: 0,
    vBlank: 0,
    vTotal: 0,
    hPol: false,
    vPol: false,
    pClock: 0,
    vRate,
    hRate: 0,
    actualVRate: 0,
    actualHRate: 0,
  };

  try {
    switch (mode) {
      case 'lcd-standard':
        calculateLCDStandard(w);
        break;
      case 'lcd-native':
        calculateLCDNative(w);
        break;
      case 'lcd-reduced':
        calculateLCDReduced(w);
        break;
      case 'crt-standard':
        calculateCRTStandard(w);
        break;
      case 'old-standard':
        calculateOldStandard(w);
        break;
    }
  } catch {
    return null;
  }

  if (!isValidWork(w)) return null;
  return workToFields(w);
}

export function computeManualTiming(fields: TimingFields): { timing: TimingFields | null; error?: string } {
  const w = fieldsToWork(fields);
  const ints = [
    w.hActive, w.vActive, w.hFront, w.hSync, w.hBack, w.vFront, w.vSync, w.vBack, w.vRate,
  ];
  if (ints.some((n) => !Number.isFinite(n) || n < 0)) {
    return { timing: null, error: 'Invalid numeric values.' };
  }
  if (w.vRate < 1000) return { timing: null, error: 'Vertical refresh rate must be greater than 1 Hz.' };
  recalcTotals(w);
  calcPClockFromVRate(w);
  calcActualVRate(w);
  calcActualHRate(w);
  w.hRate = w.actualHRate;

  if (w.hActive < 1 || w.hActive > 4095 || w.vActive < 1 || w.vActive > 4095) {
    return { timing: null, error: 'Active resolution out of range (1–4095).' };
  }
  if (w.hFront < 1 || w.hFront > 1023) return { timing: null, error: 'Horizontal front porch: 1 to 1023.' };
  if (w.hSync < 1 || w.hSync > 1023) return { timing: null, error: 'Horizontal sync width: 1 to 1023.' };
  if (w.hBack < 0 || w.hBack > 4093) return { timing: null, error: 'Horizontal back porch: 0 to 4093.' };
  if (w.vFront < 1 || w.vFront > 63) return { timing: null, error: 'Vertical front porch: 1 to 63.' };
  if (w.vSync < 1 || w.vSync > 63) return { timing: null, error: 'Vertical sync width: 1 to 63.' };
  if (w.vBack < 0 || w.vBack > 4093) return { timing: null, error: 'Vertical back porch: 0 to 4093.' };
  if (w.hTotal > 8190) return { timing: null, error: 'Horizontal total exceeds 8190 pixels.' };
  if (w.vTotal > 8190) return { timing: null, error: 'Vertical total exceeds 8190 lines.' };
  if (w.pClock > 65535) {
    return {
      timing: null,
      error: 'Pixel clock exceeds 655.35 MHz: beyond the reach of a classic detailed descriptor (DisplayID required).',
    };
  }
  if (w.pClock < 1) return { timing: null, error: 'Zero pixel clock.' };

  return { timing: workToFields(w) };
}

export function recomputeTiming(res: DetailedResolution): DetailedResolution {
  if (res.timing === 'manual') {
    const { timing } = computeManualTiming(res);
    return timing ? { ...res, ...timing, timing: 'manual', id: res.id } : res;
  }
  const auto = computeAutoTiming(res.hActive, res.vActive, res.vRate / 1000, res.timing, res.interlaced);
  return auto ? { ...res, ...auto, timing: res.timing, id: res.id, native: res.native } : res;
}

export function formatVRate(vRate: number): string {
  return `${(vRate / 1000).toFixed(3)} Hz`;
}

export function formatHRateFromHz(hRate: number): string {
  return `${(hRate / 1000).toFixed(3)} kHz`;
}

export function formatPixelClock(pClock: number): string {
  return `${(pClock / 100).toFixed(2)} MHz`;
}

export function detailedLabel(res: TimingFields): string {
  const lines = res.interlaced ? res.vActive * 2 : res.vActive;
  const pol = `${res.hPolarity ? '+' : '-'}/${res.vPolarity ? '+' : '-'}`;
  const suffix = res.native ? ' *' : '';
  return `${res.hActive}x${lines}${res.interlaced ? 'i' : ''} @ ${formatVRate(res.actualVRate)} (${formatPixelClock(res.pClock)}) [${pol}]${suffix}`;
}

export function refreshHzFromTiming(res: TimingFields): number {
  return Math.round(res.actualVRate / 10) / 100;
}

export interface InterfaceLimit {
  id: string;
  label: string;
  maxPixelClock: number;
  note: string;
}

export const INTERFACE_LIMITS: InterfaceLimit[] = [
  { id: 'hdmi-2.0', label: 'HDMI 2.0', maxPixelClock: 600, note: '18 Gbit/s TMDS' },
  { id: 'dp-1.4', label: 'DisplayPort 1.4', maxPixelClock: 1080, note: 'HBR3 · 32.4 Gbit/s' },
  { id: 'dp-2.1', label: 'DisplayPort 2.1', maxPixelClock: 2000, note: 'UHBR20 · 80 Gbit/s' },
];

export function videoBitrateGbps(pClock10kHz: number): number {
  return ((pClock10kHz / 100) * 24) / 1000;
}

export interface InterfaceCompat {
  id: string;
  label: string;
  note: string;
  ratio: number;
  status: 'ok' | 'tight' | 'over';
}

export function interfaceCompatibility(pClock10kHz: number): InterfaceCompat[] {
  const mhz = pClock10kHz / 100;
  return INTERFACE_LIMITS.map((itf) => {
    const ratio = mhz / itf.maxPixelClock;
    const status: InterfaceCompat['status'] = ratio > 1 ? 'over' : ratio > 0.85 ? 'tight' : 'ok';
    return { id: itf.id, label: itf.label, note: itf.note, ratio, status };
  });
}

export function maxRefreshForMode(
  hActive: number,
  vActive: number,
  mode: AutoTimingMode,
  maxClock10kHz = 65535,
): number | null {
  let best: number | null = null;
  for (let hz = 30; hz <= 500; hz += 1) {
    const t = computeAutoTiming(hActive, vActive, hz, mode);
    if (t && t.pClock <= maxClock10kHz && t.actualVRate >= hz * 995) best = hz;
  }
  return best;
}
