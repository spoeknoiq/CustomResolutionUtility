import { useMemo, useState } from 'react';
import { Check, CircleAlert, Info, MonitorCog, RotateCcw } from 'lucide-react';
import type { DisplayProperties, Monitor, RangeLimits } from '../types';
import { cloneData } from '../lib/slots';
import { Modal } from './Modal';
import { NumberField } from './NumberField';
import { useModalClose } from '../lib/exit';

interface PropertiesModalProps {
  monitor: Monitor;
  real?: boolean;
  extRange?: boolean;
  onClose: () => void;
  onSave: (properties: DisplayProperties) => void;
}

export function PropertiesModal({ monitor, real = false, extRange = false, onClose, onSave }: PropertiesModalProps) {
  const { closing, close } = useModalClose(onClose);
  const [value, setValue] = useState<DisplayProperties>(() => cloneData(monitor.properties));

  const setField = <K extends keyof DisplayProperties>(key: K, next: DisplayProperties[K]) => {
    setValue((previous) => ({ ...previous, [key]: next }));
  };

  const setRange = <K extends keyof RangeLimits>(key: K, next: RangeLimits[K]) => {
    setValue((previous) => ({ ...previous, rangeLimits: { ...previous.rangeLimits, [key]: next } }));
  };

  const errors = useMemo<string[]>(() => {
    const list: string[] = [];
    if (!/^[A-Z]{3}[0-9A-F]{4}$/.test(value.deviceId)) {
      list.push('Device ID must contain 3 letters followed by 4 hexadecimal digits (e.g. SAM7081).');
    }
    if (!/^\d{0,10}$/.test(value.idSerial) || (value.idSerial.length > 0 && Number(value.idSerial) > 4294967295)) {
      list.push('The electronic serial ID must be a whole number from 0 to 4294967295 (32 bits).');
    }
    if (value.includeName && value.name.trim().length === 0) {
      list.push('The monitor name cannot be empty when included.');
    }
    if (value.name.length > 13) {
      list.push('The monitor name is limited to 13 characters (EDID descriptor).');
    }
    if (value.includeSerial && value.serial.trim().length === 0) {
      list.push('The serial number cannot be empty when included.');
    }
    if (value.serial.length > 13) {
      list.push('The serial number is limited to 13 characters (EDID descriptor).');
    }
    const r = value.rangeLimits;
    const maxRate = extRange ? 510 : 255;
    if (r.include) {
      if (!(Number.isInteger(r.vMin) && Number.isInteger(r.vMax) && r.vMin >= 1 && r.vMax <= maxRate && r.vMin <= r.vMax)) {
        list.push(`Invalid vertical range: 1 ≤ min ≤ max ≤ ${maxRate} Hz.`);
      }
      if (!(Number.isInteger(r.hMin) && Number.isInteger(r.hMax) && r.hMin >= 1 && r.hMax <= maxRate && r.hMin <= r.hMax)) {
        list.push(`Invalid horizontal range: 1 ≤ min ≤ max ≤ ${maxRate} kHz.`);
      }
      if (!(r.maxPixelClock >= 10 && r.maxPixelClock <= 2550)) {
        list.push('Invalid maximum pixel clock: 10 to 2550 MHz.');
      } else if (real && r.maxPixelClock % 10 !== 0) {
        list.push('The maximum pixel clock must be a multiple of 10 MHz (encoded in units of 10 MHz).');
      }
    }
    return list;
  }, [value, real, extRange]);

  // Reset restores the monitor's original hardware EDID values, not the last saved override.
  const reset = () => setValue(cloneData(monitor.factory.properties));

  const includedDescriptors =
    (value.includeName && value.name.trim() ? 1 : 0) +
    (value.includeSerial && value.serial.trim() ? 1 : 0) +
    (value.rangeLimits.include ? 1 : 0);

  const save = () => {
    if (errors.length > 0) return;
    onSave({
      ...value,
      deviceId: value.deviceId.toUpperCase(),
      name: value.name.trim(),
      serial: value.serial.trim(),
    });
  };

  const r = value.rangeLimits;

  return (
    <Modal
      closing={closing}
      size="lg"
      tone="violet"
      icon={<MonitorCog size={19} />}
      title="Display properties"
      subtitle={`${monitor.label} · monitor identity and EDID descriptors`}
      onClose={close}
      footer={
        <>
          <span className="modal__foot-note">
            {includedDescriptors} property descriptor{includedDescriptors === 1 ? '' : 's'} · {monitor.detailed.length}{' '}
            detailed resolution{monitor.detailed.length === 1 ? '' : 's'}
          </span>
          <div className="modal__foot-actions">
            <button type="button" className="btn btn--ghost" onClick={close}>
              Cancel
            </button>
            <button type="button" className="btn btn--primary" onClick={save} disabled={errors.length > 0}>
              <Check size={16} />
              Save properties
            </button>
          </div>
        </>
      }
    >
      <div className="form-section">
        <div className="section-title section-title--first">Identity</div>
        <div className="form-grid form-grid--2">
          <div className="field">
            <label htmlFor="prop-device-id">Device ID</label>
            <div className="input-row">
              <input
                id="prop-device-id"
                className="input input--upper"
                type="text"
                value={value.deviceId}
                maxLength={7}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) =>
                  setField('deviceId', event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7))
                }
              />
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={reset}
                title="Restore the monitor's original hardware properties"
              >
                <RotateCcw size={13} />
                Reset
              </button>
            </div>
            <span className="field__hint">3 letters (manufacturer) + 4 hex digits — e.g. SAM7081</span>
          </div>

          <div className="field">
            <label htmlFor="prop-id-serial">Electronic serial ID</label>
            <input
              id="prop-id-serial"
              className="input input--mono"
              type="text"
              inputMode="numeric"
              value={value.idSerial}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => setField('idSerial', event.target.value.replace(/\D/g, '').slice(0, 10))}
            />
            <span className="field__hint">Up to 10 digits, used by the driver to identify the monitor</span>
          </div>
        </div>
      </div>

      <div className="form-section">
        <div className="section-title">
          Descriptors
          <span className="section-title__hint">Each included descriptor takes one of the 4 base EDID slots</span>
        </div>
        <div className="inc-list">
          <div className="inc-row">
            <div className="field">
              <label htmlFor="prop-name">Monitor name</label>
              <input
                id="prop-name"
                className="input"
                type="text"
                value={value.name}
                maxLength={13}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => {
                  const next = event.target.value.slice(0, 13);
                  setValue((previous) => ({
                    ...previous,
                    name: next,
                    includeName: next.length > 0 ? true : previous.includeName,
                  }));
                }}
              />
              <span className="field__hint">13 characters max · {value.name.length}/13</span>
            </div>
            <label className="check inc-row__check">
              <input
                type="checkbox"
                checked={value.includeName}
                onChange={(event) => setField('includeName', event.target.checked)}
              />
              Include if space permits
            </label>
          </div>

          <div className="inc-row">
            <div className="field">
              <label htmlFor="prop-serial">Serial number</label>
              <input
                id="prop-serial"
                className="input"
                type="text"
                value={value.serial}
                maxLength={13}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => {
                  const next = event.target.value.slice(0, 13);
                  setValue((previous) => ({
                    ...previous,
                    serial: next,
                    includeSerial: next.length > 0 ? true : previous.includeSerial,
                  }));
                }}
              />
              <span className="field__hint">13 characters max · {value.serial.length}/13</span>
            </div>
            <label className="check inc-row__check">
              <input
                type="checkbox"
                checked={value.includeSerial}
                onChange={(event) => setField('includeSerial', event.target.checked)}
              />
              Include if space permits
            </label>
          </div>
        </div>
      </div>

      <div className="form-section">
        <div className="range-head">
          <div className="section-title section-title--first">Frequency ranges</div>
          <label className="check">
            <input
              type="checkbox"
              checked={r.include}
              onChange={(event) => {
                const checked = event.target.checked;
                if (checked && real && (r.vMin < 1 || r.vMax < 1 || r.hMin < 1 || r.hMax < 1 || r.maxPixelClock < 10)) {
                  setValue((previous) => {
                    const blank = previous.rangeLimits.vMin < 1 || previous.rangeLimits.vMax < 1
                      || previous.rangeLimits.hMin < 1 || previous.rangeLimits.hMax < 1
                      || previous.rangeLimits.maxPixelClock < 10;
                    return blank
                      ? {
                          ...previous,
                          rangeLimits: { ...previous.rangeLimits, include: true, vMin: 50, vMax: 75, hMin: 30, hMax: 85, maxPixelClock: 600 },
                        }
                      : { ...previous, rangeLimits: { ...previous.rangeLimits, include: true } };
                  });
                } else {
                  setRange('include', checked);
                }
              }}
            />
            Include ranges
          </label>
        </div>
        <div className={`range-grid ${r.include ? '' : 'is-disabled'}`}>
          <div className="range-card">
            <div className="range-card__title">Vertical (Hz)</div>
            <div className="form-grid form-grid--2">
              <div className="field">
                <label htmlFor="prop-vmin">Minimum</label>
                <NumberField id="prop-vmin" value={r.vMin >= 0 ? r.vMin : Number.NaN} onChange={(v) => setRange('vMin', v)} min={1} max={extRange ? 510 : 255} disabled={!r.include} />
              </div>
              <div className="field">
                <label htmlFor="prop-vmax">Maximum</label>
                <NumberField id="prop-vmax" value={r.vMax >= 0 ? r.vMax : Number.NaN} onChange={(v) => setRange('vMax', v)} min={1} max={extRange ? 510 : 255} disabled={!r.include} />
              </div>
            </div>
          </div>
          <div className="range-card">
            <div className="range-card__title">Horizontal (kHz)</div>
            <div className="form-grid form-grid--2">
              <div className="field">
                <label htmlFor="prop-hmin">Minimum</label>
                <NumberField id="prop-hmin" value={r.hMin >= 0 ? r.hMin : Number.NaN} onChange={(v) => setRange('hMin', v)} min={1} max={extRange ? 510 : 255} disabled={!r.include} />
              </div>
              <div className="field">
                <label htmlFor="prop-hmax">Maximum</label>
                <NumberField id="prop-hmax" value={r.hMax >= 0 ? r.hMax : Number.NaN} onChange={(v) => setRange('hMax', v)} min={1} max={extRange ? 510 : 255} disabled={!r.include} />
              </div>
            </div>
          </div>
          <div className="range-card">
            <div className="range-card__title">Pixel clock</div>
            <div className="field">
              <label htmlFor="prop-pclk">Maximum</label>
              <NumberField
                id="prop-pclk"
                value={r.maxPixelClock >= 0 ? r.maxPixelClock : Number.NaN}
                onChange={(v) => setRange('maxPixelClock', v)}
                min={1}
                max={2550}
                disabled={!r.include}
                suffix="MHz"
              />
              <span className="field__hint">Maximum pixel clock — 10 to 2550 MHz, in steps of 10.</span>
            </div>
          </div>
        </div>
      </div>

      {errors.length > 0 && (
        <div className="banner banner--error" role="alert">
          <CircleAlert size={16} />
          <div>
            <strong>Fix the following issues:</strong>
            <ul className="banner__list">
              {errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="banner banner--info">
        <Info size={15} />
        <span>
          Properties are written into the base EDID descriptors of this monitor when you click OK. Pixel clock is encoded
          in 10 MHz steps; frequency ranges are encoded in 8-bit fields.
        </span>
      </div>
    </Modal>
  );
}
