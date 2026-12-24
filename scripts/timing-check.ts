import { computeAutoTiming, detailedLabel, formatHRateFromHz, type AutoTimingMode } from '../src/lib/timing';

const cases: Array<[number, number, number, AutoTimingMode]> = [
  [2560, 1440, 144, 'lcd-standard'],
  [2560, 1440, 144, 'lcd-reduced'],
  [2560, 1440, 144, 'lcd-native'],
  [2560, 1440, 120, 'lcd-standard'],
  [3840, 2160, 60, 'lcd-standard'],
  [1920, 1080, 60, 'lcd-standard'],
  [1280, 720, 60, 'lcd-standard'],
  [640, 480, 60, 'lcd-standard'],
  [1920, 1080, 240, 'lcd-reduced'],
  [1920, 1080, 75, 'crt-standard'],
  [1280, 1024, 85, 'old-standard'],
  [2560, 1440, 240, 'lcd-standard'],
];

for (const [w, h, hz, mode] of cases) {
  const t = computeAutoTiming(w, h, hz, mode);
  if (!t) {
    console.log(`${w}x${h} @ ${hz} [${mode}] -> impossible`);
    continue;
  }
  console.log(
    `${w}x${h} @ ${hz} [${mode}] -> ${detailedLabel(t)} | H ${t.hFront}/${t.hSync}/${t.hBack} total ${t.hTotal} | V ${t.vFront}/${t.vSync}/${t.vBack} total ${t.vTotal} | Hrate ${formatHRateFromHz(t.actualHRate)}`,
  );
}

