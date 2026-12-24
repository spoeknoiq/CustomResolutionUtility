import { Layers, RectangleHorizontal, ScanLine } from 'lucide-react';
import type { Monitor } from '../types';
import {
  extensionSlotsLeft,
  detailedSlotsLeft,
  maxDetailedResolutions,
  maxStandardResolutions,
  standardSlotsLeft,
} from '../lib/slots';
import { EXTENSION_KIND_LABEL, extensionSummaryBody, pluralize, propertyDescriptors } from '../lib/format';
import { formatHRateFromHz, formatPixelClock, formatVRate, timingModeInfo } from '../lib/timing';
import { PanelActions } from './PanelActions';

interface SelectionPanelProps {
  monitor: Monitor;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onAdd: () => void;
  onEdit: (id?: string) => void;
  onDelete: () => void;
  onClear: () => void;
  onReset: () => void;
  onMove: (direction: -1 | 1) => void;
}

function slotsBadge(slots: number, singular = 'slot left', plural = 'slots left'): string {
  return slots === 0 ? 'Full' : pluralize(slots, singular, plural);
}

export function DetailedPanel({
  monitor,
  selectedId,
  onSelect,
  onAdd,
  onEdit,
  onDelete,
  onClear,
  onReset,
  onMove,
}: SelectionPanelProps) {
  const slots = detailedSlotsLeft(monitor);
  const max = maxDetailedResolutions(monitor.standards.length);
  const list = monitor.detailed;
  const selectedIndex = list.findIndex((item) => item.id === selectedId);
  const selected = selectedIndex >= 0 ? list[selectedIndex] : null;
  const descriptors = propertyDescriptors(monitor.properties);
  const resetDisabled = JSON.stringify(list) === JSON.stringify(monitor.loaded.detailed);

  return (
    <section className="panel panel--detailed" aria-label="Detailed resolutions">
      <header className="panel__head">
        <div className="panel__titles">
          <h2 className="panel__title">
            <ScanLine size={14} className="panel__glyph panel__glyph--cyan" />
            Detailed resolutions
            <span className={`slot-badge ${slots === 0 ? 'is-full' : ''}`}>({slotsBadge(slots)})</span>
          </h2>
          <p className="panel__sub">
            {list.length} of {max} used
            {descriptors.length > 0
              ? ` · ${pluralize(descriptors.length, 'property descriptor')} shown`
              : ''}
          </p>
        </div>
      </header>

      <div className="panel__body">
        <div className="list list-scroll list-scroll--detailed">
          {list.length === 0 && (
            <div className="empty empty--compact">
              <span>No custom detailed resolutions.</span>
            </div>
          )}

          {list.map((res) => {
            const lines = res.interlaced ? res.vActive * 2 : res.vActive;
            const isSelected = res.id === selectedId;
            const mode = timingModeInfo(res.timing);
            return (
              <button
                key={res.id}
                type="button"
                className={`row ${isSelected ? 'is-selected' : ''}`}
                aria-pressed={isSelected}
                onClick={() => onSelect(isSelected ? null : res.id)}
                onDoubleClick={() => {
                  onSelect(res.id);
                  onEdit(res.id);
                }}
                title="Click to select · double-click to edit"
              >
                <span className="row__main">
                  <span className="row__title">
                    <span className="row__res">
                      {res.hActive} × {lines}
                      {res.interlaced ? 'i' : ''}
                    </span>
                    <span className="row__refresh">@ {formatVRate(res.actualVRate)}</span>
                    <span className="badge badge--mode">{mode.label}</span>
                  </span>
                  <span className="row__sub">
                    <span className="row__clock">{formatPixelClock(res.pClock)}</span>
                    <i className="sep" />
                    <span>
                      Total {res.hTotal} × {res.vTotal}
                    </span>
                    <i className="sep" />
                    <span>{formatHRateFromHz(res.actualHRate)}</span>
                    <span className="pol" title="Horizontal / vertical sync polarity">
                      {res.hPolarity ? '+' : '−'}/{res.vPolarity ? '+' : '−'}
                    </span>
                  </span>
                </span>
              </button>
            );
          })}

          {descriptors.map((descriptor) => (
            <div
              key={descriptor.key}
              className="row row--virtual"
              title="Descriptor included via “Display properties”: it does not use a detailed resolution slot."
            >
              <span className="row__main">
                <span className="row__virtual-text">{descriptor.text}</span>
              </span>
              <span className="badge badge--virtual">Descriptor</span>
            </div>
          ))}
        </div>
      </div>

      <PanelActions
        addDisabled={slots === 0}
        editDisabled={!selected}
        deleteDisabled={!selected}
        clearDisabled={list.length === 0}
        resetDisabled={resetDisabled}
        upDisabled={!selected || selectedIndex <= 0}
        downDisabled={!selected || selectedIndex >= list.length - 1}
        onAdd={onAdd}
        onEdit={() => onEdit()}
        onDelete={onDelete}
        onClear={onClear}
        onReset={onReset}
        onUp={() => onMove(-1)}
        onDown={() => onMove(1)}
      />
    </section>
  );
}

export function StandardPanel({
  monitor,
  selectedId,
  onSelect,
  onAdd,
  onEdit,
  onDelete,
  onClear,
  onReset,
  onMove,
}: SelectionPanelProps) {
  const slots = standardSlotsLeft(monitor);
  const max = maxStandardResolutions(monitor.detailed.length);
  const list = monitor.standards;
  const selectedIndex = list.findIndex((item) => item.id === selectedId);
  const selected = selectedIndex >= 0 ? list[selectedIndex] : null;
  const resetDisabled = JSON.stringify(list) === JSON.stringify(monitor.loaded.standards);

  return (
    <section className="panel panel--standard" aria-label="Standard resolutions">
      <header className="panel__head">
        <div className="panel__titles">
          <h2 className="panel__title">
            <RectangleHorizontal size={14} className="panel__glyph panel__glyph--violet" />
            Standard resolutions
            <span className={`slot-badge ${slots === 0 ? 'is-full' : ''}`}>({slotsBadge(slots)})</span>
          </h2>
          <p className="panel__sub">
            {list.length} of {max} used · 2-byte EDID timings
          </p>
        </div>
      </header>

      <div className="panel__body">
        <div className="list list-scroll list-scroll--standard">
          {list.length === 0 && (
            <div className="empty empty--compact">
              <span>No standard resolutions. Add one from the catalog or with “Add”.</span>
            </div>
          )}

          {list.map((std) => {
            const isSelected = std.id === selectedId;
            return (
              <button
                key={std.id}
                type="button"
                className={`row ${isSelected ? 'is-selected' : ''}`}
                aria-pressed={isSelected}
                onClick={() => onSelect(isSelected ? null : std.id)}
                onDoubleClick={() => {
                  onSelect(std.id);
                  onEdit(std.id);
                }}
                title="Click to select · double-click to edit"
              >
                <span className="row__main">
                  <span className="row__title">
                    <span className="row__res">
                      {std.width} × {std.height}
                    </span>
                    <span className="row__refresh row__refresh--violet">@ {std.refreshRate} Hz</span>
                    <span className="badge badge--mode">{std.aspect}</span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <PanelActions
        addDisabled={slots === 0}
        editDisabled={!selected}
        deleteDisabled={!selected}
        clearDisabled={list.length === 0}
        resetDisabled={resetDisabled}
        upDisabled={!selected || selectedIndex <= 0}
        downDisabled={!selected || selectedIndex >= list.length - 1}
        onAdd={onAdd}
        onEdit={() => onEdit()}
        onDelete={onDelete}
        onClear={onClear}
        onReset={onReset}
        onUp={() => onMove(-1)}
        onDown={() => onMove(1)}
      />
    </section>
  );
}

export function ExtensionPanel({
  monitor,
  selectedId,
  onSelect,
  onAdd,
  onEdit,
  onDelete,
  onClear,
  onReset,
  onMove,
}: SelectionPanelProps) {
  const slots = extensionSlotsLeft(monitor.extensionBlocks);
  const list = monitor.extensionBlocks;
  const selectedIndex = list.findIndex((item) => item.id === selectedId);
  const selected = selectedIndex >= 0 ? list[selectedIndex] : null;
  const resetDisabled = JSON.stringify(list) === JSON.stringify(monitor.loaded.extensionBlocks);

  return (
    <section className="panel panel--extension" aria-label="Extension blocks">
      <header className="panel__head">
        <div className="panel__titles">
          <h2 className="panel__title">
            <Layers size={14} className="panel__glyph panel__glyph--fuchsia" />
            Extension blocks
            <span className={`slot-badge ${slots === 0 ? 'is-full' : ''}`}>({slotsBadge(slots)})</span>
          </h2>
          <p className="panel__sub">
            {list.length} of 7 used · CTA-861, VTB-EXT, DisplayID
          </p>
        </div>
      </header>

      <div className="panel__body">
        <div className="list list-scroll list-scroll--extension">
          {list.length === 0 && (
            <div className="empty empty--compact">
              <span>No extension blocks. Add a CTA-861 block for TV and HDMI features.</span>
            </div>
          )}

          {list.map((block) => {
            const isSelected = block.id === selectedId;
            return (
              <button
                key={block.id}
                type="button"
                className={`row ${isSelected ? 'is-selected' : ''}`}
                aria-pressed={isSelected}
                onClick={() => onSelect(isSelected ? null : block.id)}
                onDoubleClick={() => {
                  onSelect(block.id);
                  onEdit(block.id);
                }}
                title="Click to select · double-click to edit"
              >
                <span className="row__main">
                  <span className="row__title">
                    <span className="row__block-name">{EXTENSION_KIND_LABEL[block.kind]}</span>
                    {block.kind === 'vtb-ext' && <span className="badge badge--mode">Must stay last</span>}
                  </span>
                  <span className="row__sub row__sub--wrap">{extensionSummaryBody(block)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <PanelActions
        addDisabled={slots === 0}
        editDisabled={!selected}
        deleteDisabled={!selected}
        clearDisabled={list.length === 0}
        resetDisabled={resetDisabled}
        upDisabled={!selected || selectedIndex <= 0}
        downDisabled={!selected || selectedIndex >= list.length - 1}
        onAdd={onAdd}
        onEdit={() => onEdit()}
        onDelete={onDelete}
        onClear={onClear}
        onReset={onReset}
        onUp={() => onMove(-1)}
        onDown={() => onMove(1)}
      />
    </section>
  );
}
