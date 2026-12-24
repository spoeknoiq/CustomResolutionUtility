import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  CircleAlert,
  Gauge,
  History,
  Lock,
  Monitor as MonitorIcon,
  MonitorCheck,
  SlidersHorizontal,
  Sparkles,
  Tv,
  type LucideIcon,
} from 'lucide-react';
import type { DetailedResolution, Monitor, TimingFields, TimingMode } from '../types';
import {
  INTERFACE_LIMITS,
  TIMING_MODES,
  computeAutoTiming,
  computeManualTiming,
  formatHRateFromHz,
  formatVRate,
  interfaceCompatibility,
  timingModeInfo,
} from '../lib/timing';
import { newId } from '../lib/id';
import { Modal } from './Modal';
import { NumberField } from './NumberField';
import { useModalClose } from '../lib/exit';
import { TimingDiagram } from './TimingDiagram';

interface DetailedResolutionModalProps {
  initial: DetailedResolution | null;
  monitor: Monitor;
  onClose: () => void;
  onSave: (resolution: DetailedResolution) => void;
}

interface Porches {
  hFront: number;
  hSync: number;
  hBack: number;
  vFront: number;
  vSync: number;
  vBack: number;
  hPolarity: boolean;
  vPolarity: boolean;
}

type PorchNumberKey = 'hFront' | 'hSync' | 'hBack' | 'vFront' | 'vSync' | 'vBack';

const MODE_ICONS: Record<TimingMode, LucideIcon> = {
  manual: SlidersHorizontal,
  'lcd-standard': MonitorIcon,
  'lcd-native': Sparkles,
  'lcd-reduced': Gauge,
  'crt-standard': Tv,
  'old-standard': History,
};

const PRESETS: ReadonlyArray<{ w: number; h: number; hz: number }> = [
  { w: 2560, h: 1440, hz: 144 },
  { w: 2560, h: 1440, hz: 120 },
  { w: 3840, h: 2160, hz: 60 },
  { w: 1920, h: 1080, hz: 240 },
  { w: 1920, h: 1080, hz: 144 },
  { w: 1280, h: 720, hz: 60 },
];

function porchesFrom(t: TimingFields): Porches {
  return {
    hFront: t.hFront,
    hSync: t.hSync,
    hBack: t.hBack,
    vFront: t.vFront,
    vSync: t.vSync,
    vBack: t.vBack,
    hPolarity: t.hPolarity,
    vPolarity: t.vPolarity,
  };
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

interface InitialState {
  hActive: number;
  vActive: number;
  refresh: number;
  interlaced: boolean;
  mode: TimingMode;
  manual: Porches;
}

function buildInitial(initial: DetailedResolution | null, monitor: Monitor): InitialState {
  if (initial) {
    return {
      hActive: initial.hActive,
      vActive: initial.vActive,
      refresh: round3(initial.vRate / 1000),
      interlaced: initial.interlaced,
      mode: initial.timing,
      manual: porchesFrom(initial),
    };
  }
  const base = monitor.detailed[0];
  if (base) {
    const refresh = round3(base.vRate / 1000);
    const standard = computeAutoTiming(base.hActive, base.vActive, refresh, 'lcd-standard', false) ?? base;
    return {
      hActive: base.hActive,
      vActive: base.vActive,
      refresh,
      interlaced: false,
      mode: 'lcd-standard',
      manual: porchesFrom(standard),
    };
  }
  const fallback = computeAutoTiming(1920, 1080, 60, 'lcd-standard')!;
  return {
    hActive: 1920,
    vActive: 1080,
    refresh: 60,
    interlaced: false,
    mode: 'lcd-standard',
    manual: porchesFrom(fallback),
  };
}

export function DetailedResolutionModal({ initial, monitor, onClose, onSave }: DetailedResolutionModalProps) {
  const { closing, close } = useModalClose(onClose);
  const [init] = useState(() => buildInitial(initial, monitor));
  const [hActive, setHActive] = useState(init.hActive);
  const [vActive, setVActive] = useState(init.vActive);
  const [refresh, setRefresh] = useState(init.refresh);
  const [interlaced, setInterlaced] = useState(init.interlaced);
  const [mode, setMode] = useState<TimingMode>(init.mode);
  const [manual, setManual] = useState<Porches>(init.manual);
  const lastValid = useRef<TimingFields | null>(initial);

  const evaluation = useMemo<{ timing: TimingFields | null; error: string | null }>(() => {
    if (
      !Number.isFinite(hActive) ||
      !Number.isFinite(vActive) ||
      !Number.isFinite(refresh) ||
      hActive <= 0 ||
      vActive <= 0 ||
      refresh <= 0
    ) {
      return { timing: null, error: 'Enter a positive width, height and refresh rate.' };
    }
    if (!Number.isInteger(hActive) || !Number.isInteger(vActive)) {
      return { timing: null, error: 'Width and height must be whole numbers.' };
    }
    if (mode === 'manual') {
      const base: TimingFields = {
        ...manual,
        hActive,
        vActive,
        interlaced,
        vRate: Math.round(refresh * 1000),
        hBlank: 0,
        hTotal: 0,
        vBlank: 0,
        vTotal: 0,
        pClock: 0,
        hRate: 0,
        actualVRate: 0,
        actualHRate: 0,
      };
      const result = computeManualTiming(base);
      return { timing: result.timing, error: result.timing ? null : (result.error ?? 'Invalid manual timing.') };
    }
    const auto = computeAutoTiming(hActive, vActive, refresh, mode, interlaced);
    if (!auto) {
      return {
        timing: null,
        error: `Unable to compute a valid “${timingModeInfo(mode).label}” timing: the pixel clock exceeds 655.35 MHz or the totals exceed the limits of a detailed descriptor.`,
      };
    }
    return { timing: auto, error: null };
  }, [hActive, vActive, refresh, interlaced, mode, manual]);

  useEffect(() => {
    if (evaluation.timing) lastValid.current = evaluation.timing;
  }, [evaluation.timing]);

  const isManual = mode === 'manual';
  const timing = evaluation.timing;
  const shown = timing ?? lastValid.current;
  const stale = !timing;

  const porchValue = (key: PorchNumberKey): number => {
    if (isManual) return manual[key];
    return shown ? shown[key] : 0;
  };

  const setPorch = (key: PorchNumberKey, value: number) => {
    setManual((previous) => ({ ...previous, [key]: value }));
  };

  const shownH = isManual ? manual.hPolarity : (shown?.hPolarity ?? false);
  const shownV = isManual ? manual.vPolarity : (shown?.vPolarity ?? false);

  const selectMode = (next: TimingMode) => {
    if (next === mode) return;
    if (next === 'manual') {
      const source: TimingFields | Porches | null = timing ?? lastValid.current;
      if (source) setManual(porchesFrom(source as TimingFields));
    }
    setMode(next);
  };

  const applyPreset = (preset: { w: number; h: number; hz: number }) => {
    setHActive(preset.w);
    setVActive(preset.h);
    setRefresh(preset.hz);
    setInterlaced(false);
  };

  const save = () => {
    if (!evaluation.timing) return;
    onSave({
      ...evaluation.timing,
      id: initial?.id ?? newId('d'),
      timing: mode,
    });
  };

  const pixelClockMHz = shown ? shown.pClock / 100 : null;
  const compat = shown ? interfaceCompatibility(shown.pClock) : [];

  return (
    <Modal
      closing={closing}
      size="xl"
      tone="cyan"
      icon={<MonitorCheck size={19} />}
      title={initial ? 'Edit detailed resolution' : 'New detailed resolution'}
      subtitle={`${monitor.label} · values are recalculated live using CRU formulas`}
      onClose={close}
      footer={
        <>
          <span className="modal__foot-note">
            {initial ? 'Changes replace the selected resolution.' : 'The resolution will be added to the detailed list.'}
          </span>
          <div className="modal__foot-actions">
            <button type="button" className="btn btn--ghost" onClick={close}>
              Cancel
            </button>
            <button type="button" className="btn btn--primary" onClick={save} disabled={!evaluation.timing}>
              <Check size={16} />
              {initial ? 'Save changes' : 'Add resolution'}
            </button>
          </div>
        </>
      }
    >
      <div className="preset-row">
        <span className="preset-row__label">Presets</span>
        {PRESETS.map((preset) => {
          const active = hActive === preset.w && vActive === preset.h && Math.abs(refresh - preset.hz) < 0.0005;
          return (
            <button
              key={`${preset.w}-${preset.h}-${preset.hz}`}
              type="button"
              className={`chip chip--preset ${active ? 'is-active' : ''}`}
              onClick={() => applyPreset(preset)}
              title={`Apply ${preset.w} × ${preset.h} @ ${preset.hz} Hz`}
            >
              {preset.w} × {preset.h} <span>@{preset.hz}</span>
            </button>
          );
        })}
      </div>

      <div className="res-grid">
        <div className="field">
          <label htmlFor="det-x">Width</label>
          <NumberField id="det-x" value={hActive} onChange={setHActive} min={1} max={4095} size="lg" suffix="px" tone="accent" />
        </div>
        <span className="res-grid__x" aria-hidden="true">
          ×
        </span>
        <div className="field">
          <label htmlFor="det-y">Height</label>
          <NumberField id="det-y" value={vActive} onChange={setVActive} min={1} max={4095} size="lg" suffix="px" tone="accent" />
        </div>
        <div className="field">
          <label htmlFor="det-hz">Refresh rate</label>
          <NumberField
            id="det-hz"
            value={refresh}
            onChange={setRefresh}
            min={1}
            max={1000}
            integer={false}
            size="lg"
            suffix="Hz"
            tone="accent"
          />
        </div>
        <label className="check check--interlaced" title="Interlaced mode: the height is the number of lines per field.">
          <input type="checkbox" checked={interlaced} onChange={(event) => setInterlaced(event.target.checked)} />
          Interlaced
        </label>
      </div>

      <div className="section-title">
        Timing calculation mode
        <span className="section-title__hint">As in CRU: automatic or manual</span>
      </div>
      <div className="mode-grid" role="radiogroup" aria-label="Timing calculation mode">
        {TIMING_MODES.map((item) => {
          const Icon = MODE_ICONS[item.value];
          const active = mode === item.value;
          return (
            <button
              key={item.value}
              type="button"
              role="radio"
              aria-checked={active}
              className={`mode-card ${active ? 'is-active' : ''}`}
              onClick={() => selectMode(item.value)}
            >
              <Icon size={15} />
              <span>{item.label}</span>
              {active && <Check size={13} className="mode-card__check" />}
            </button>
          );
        })}
      </div>
      <p className="mode-desc">{timingModeInfo(mode).description}</p>

      {evaluation.error && (
        <div className="banner banner--error" role="alert">
          <CircleAlert size={15} />
          <span>{evaluation.error}</span>
        </div>
      )}

      <div className="timing-layout">
        <section className="subpanel">
          <div className="subpanel__head">
            <span>Timing parameters</span>
            {isManual ? (
              <span className="tag tag--editable">Editable</span>
            ) : (
              <span className="tag">
                <Lock size={10} /> Automatic calculation
              </span>
            )}
          </div>

          <div className="param-group">
            <div className="param-group__title">Horizontal</div>
            <div className="param-grid">
              <div className="field">
                <label>Front porch</label>
                <NumberField
                  ariaLabel="Front porch horizontal"
                  value={porchValue('hFront')}
                  onChange={(v) => setPorch('hFront', v)}
                  min={isManual ? 1 : undefined}
                  max={isManual ? 1023 : undefined}
                  disabled={!isManual}
                  suffix="px"
                />
              </div>
              <div className="field">
                <label>Sync width</label>
                <NumberField
                  ariaLabel="Horizontal sync width"
                  value={porchValue('hSync')}
                  onChange={(v) => setPorch('hSync', v)}
                  min={isManual ? 1 : undefined}
                  max={isManual ? 1023 : undefined}
                  disabled={!isManual}
                  suffix="px"
                />
              </div>
              <div className="field">
                <label>Back porch</label>
                <NumberField
                  ariaLabel="Back porch horizontal"
                  value={porchValue('hBack')}
                  onChange={(v) => setPorch('hBack', v)}
                  min={isManual ? 0 : undefined}
                  max={isManual ? 4093 : undefined}
                  disabled={!isManual}
                  suffix="px"
                />
              </div>
            </div>
          </div>

          <div className="param-group">
            <div className="param-group__title">Vertical</div>
            <div className="param-grid">
              <div className="field">
                <label>Front porch</label>
                <NumberField
                  ariaLabel="Front porch vertical"
                  value={porchValue('vFront')}
                  onChange={(v) => setPorch('vFront', v)}
                  min={isManual ? 1 : undefined}
                  max={isManual ? 63 : undefined}
                  disabled={!isManual}
                  suffix="lines"
                />
              </div>
              <div className="field">
                <label>Sync width</label>
                <NumberField
                  ariaLabel="Vertical sync width"
                  value={porchValue('vSync')}
                  onChange={(v) => setPorch('vSync', v)}
                  min={isManual ? 1 : undefined}
                  max={isManual ? 63 : undefined}
                  disabled={!isManual}
                  suffix="lines"
                />
              </div>
              <div className="field">
                <label>Back porch</label>
                <NumberField
                  ariaLabel="Back porch vertical"
                  value={porchValue('vBack')}
                  onChange={(v) => setPorch('vBack', v)}
                  min={isManual ? 0 : undefined}
                  max={isManual ? 4093 : undefined}
                  disabled={!isManual}
                  suffix="lines"
                />
              </div>
            </div>
          </div>

          <div className="pol-grid">
            <div className="pol">
              <span className="pol__label">Horizontal polarity</span>
              <div className="seg" role="group" aria-label="Horizontal polarity">
                <button
                  type="button"
                  className={`seg__btn ${!shownH ? 'is-active' : ''}`}
                  disabled={!isManual}
                  onClick={() => setManual((p) => ({ ...p, hPolarity: false }))}
                  aria-pressed={!shownH}
                >
                  −
                </button>
                <button
                  type="button"
                  className={`seg__btn ${shownH ? 'is-active' : ''}`}
                  disabled={!isManual}
                  onClick={() => setManual((p) => ({ ...p, hPolarity: true }))}
                  aria-pressed={shownH}
                >
                  +
                </button>
              </div>
            </div>
            <div className="pol">
              <span className="pol__label">Vertical polarity</span>
              <div className="seg" role="group" aria-label="Vertical polarity">
                <button
                  type="button"
                  className={`seg__btn ${!shownV ? 'is-active' : ''}`}
                  disabled={!isManual}
                  onClick={() => setManual((p) => ({ ...p, vPolarity: false }))}
                  aria-pressed={!shownV}
                >
                  −
                </button>
                <button
                  type="button"
                  className={`seg__btn ${shownV ? 'is-active' : ''}`}
                  disabled={!isManual}
                  onClick={() => setManual((p) => ({ ...p, vPolarity: true }))}
                  aria-pressed={shownV}
                >
                  +
                </button>
              </div>
            </div>
          </div>

          <div className="mini-stats">
            <div className="mini-stat">
              <span>Horizontal total</span>
              <b>{shown ? `${shown.hTotal} px` : '—'}</b>
            </div>
            <div className="mini-stat">
              <span>Vertical total</span>
              <b>{shown ? `${shown.vTotal} lines` : '—'}</b>
            </div>
            <div className="mini-stat">
              <span>Blanking H / V</span>
              <b>{shown ? `${shown.hBlank} / ${shown.vBlank}` : '—'}</b>
            </div>
          </div>
        </section>

        <section className="subpanel subpanel--live">
          <div className="subpanel__head">
            <span>Timing preview</span>
            <span className="tag tag--live">
              <Activity size={10} /> Live
            </span>
          </div>

          <div className={stale ? 'is-stale' : ''}>
            <TimingDiagram timing={shown} />

            <div className="live-hero">
              <div>
                <div className="live-hero__label">Pixel clock</div>
                <div className="live-hero__value">
                  {pixelClockMHz !== null ? pixelClockMHz.toFixed(2) : '—'}
                  <small>MHz</small>
                </div>
              </div>
              <div className="live-hero__side">
                <div>
                  <span>Actual vertical refresh rate</span>
                  <b>{shown ? formatVRate(shown.actualVRate) : '—'}</b>
                </div>
                <div>
                  <span>Horizontal frequency</span>
                  <b>{shown ? formatHRateFromHz(shown.actualHRate) : '—'}</b>
                </div>
              </div>
            </div>

            <div className="compat">
              <div className="compat__title">
                Interface compatibility <span>8-bit RGB · 24 bpp</span>
              </div>
              {compat.map((it) => {
                const limit = INTERFACE_LIMITS.find((entry) => entry.id === it.id)?.maxPixelClock ?? 0;
                return (
                  <div key={it.id} className={`compat__row is-${it.status}`} title={`${it.label}: ${it.note}`}>
                    <div className="compat__top">
                      <span className="compat__name">{it.label}</span>
                      <span className="compat__note">{it.note}</span>
                      <span className="compat__state">
                        {it.status === 'ok' ? 'Supported' : it.status === 'tight' ? 'Near limit' : 'Exceeded'}
                      </span>
                    </div>
                    <div className="compat__track">
                      <span
                        className="compat__fill"
                        style={{ width: `${Math.min(100, Math.max(0, it.ratio * 100))}%` }}
                      />
                    </div>
                    <div className="compat__nums">
                      {pixelClockMHz !== null ? pixelClockMHz.toFixed(2) : '—'} / {limit} MHz
                      <span>{Math.round(it.ratio * 100)}%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>
    </Modal>
  );
}
