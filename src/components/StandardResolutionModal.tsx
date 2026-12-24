import { useMemo, useState } from 'react';
import { Check, CircleAlert, RectangleHorizontal, Search } from 'lucide-react';
import type { Monitor, StandardModeGroup, StandardResolution } from '../types';
import { newId } from '../lib/id';
import { Modal } from './Modal';
import { useModalClose } from '../lib/exit';

interface StandardResolutionModalProps {
  initial: StandardResolution | null;
  monitor: Monitor;
  onClose: () => void;
  onSave: (standard: StandardResolution) => void;
}

function groupKey(group: Pick<StandardModeGroup, 'width' | 'height' | 'aspect'>): string {
  return `${group.width}x${group.height}:${group.aspect}`;
}

function isEncodableRate(rate: number): boolean {
  return Number.isInteger(rate) && rate >= 60 && rate <= 123;
}

export function StandardResolutionModal({ initial, monitor, onClose, onSave }: StandardResolutionModalProps) {
  const { closing, close } = useModalClose(onClose);
  const groups = useMemo<StandardModeGroup[]>(() => {
    const list: StandardModeGroup[] = monitor.catalog
      .map((group) => ({ ...group, timings: group.timings.filter(isEncodableRate) }))
      .filter((group) => group.timings.length > 0);
    if (initial) {
      let group = list.find(
        (g) => g.width === initial.width && g.height === initial.height && g.aspect === initial.aspect,
      );
      if (!group) {
        group = {
          width: initial.width,
          height: initial.height,
          aspect: initial.aspect,
          timings: [initial.refreshRate],
        };
        list.unshift(group);
      } else if (!group.timings.includes(initial.refreshRate)) {
        group.timings = [...group.timings, initial.refreshRate].sort((a, b) => a - b);
      }
    }
    return list;
  }, [monitor.catalog, initial]);

  const [selectedKey, setSelectedKey] = useState(() => {
    const match = initial
      ? groups.find((g) => g.width === initial.width && g.height === initial.height && g.aspect === initial.aspect)
      : groups[0];
    return groupKey(match ?? groups[0]);
  });
  const [refresh, setRefresh] = useState(() => {
    const match = initial
      ? groups.find((g) => g.width === initial.width && g.height === initial.height && g.aspect === initial.aspect)
      : groups[0];
    if (initial && match?.timings.includes(initial.refreshRate)) return initial.refreshRate;
    if (match?.timings.includes(60)) return 60;
    return match?.timings[0] ?? 60;
  });
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        `${g.width}x${g.height}`.includes(q.replace(/\s|×/g, '')) ||
        `${g.width} × ${g.height}`.toLowerCase().includes(q) ||
        g.aspect.includes(q),
    );
  }, [groups, query]);

  const group = groups.find((g) => groupKey(g) === selectedKey) ?? groups[0];

  const chooseGroup = (next: StandardModeGroup) => {
    setSelectedKey(groupKey(next));
    if (!next.timings.includes(refresh)) {
      setRefresh(next.timings.includes(60) ? 60 : next.timings[0]);
    }
  };

  const duplicate = monitor.standards.some(
    (s) =>
      s.id !== initial?.id &&
      s.width === group.width &&
      s.height === group.height &&
      s.refreshRate === refresh,
  );

  const save = () => {
    if (duplicate) return;
    onSave({
      id: initial?.id ?? newId('s'),
      width: group.width,
      height: group.height,
      aspect: group.aspect,
      refreshRate: refresh,
    });
  };

  return (
    <Modal
      closing={closing}
      size="lg"
      tone="violet"
      icon={<RectangleHorizontal size={19} />}
      title={initial ? 'Edit standard resolution' : 'New standard resolution'}
      subtitle={`${monitor.label} · 2-byte standard timings, refresh rates from 60 to 123 Hz`}
      onClose={close}
      footer={
        <>
          <span className="modal__foot-note">
            {group.timings.length > 1 ? `${group.timings.length} refresh rates available` : '1 refresh rate available'} for{' '}
            {group.width} × {group.height}
          </span>
          <div className="modal__foot-actions">
            <button type="button" className="btn btn--ghost" onClick={close}>
              Cancel
            </button>
            <button type="button" className="btn btn--primary" onClick={save} disabled={duplicate}>
              <Check size={16} />
              {initial ? 'Save changes' : 'Add resolution'}
            </button>
          </div>
        </>
      }
    >
      <div className="picker">
        <div className="picker__col">
          <div className="search">
            <Search size={14} />
            <input
              type="search"
              placeholder="Search for a resolution…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Search for a resolution"
            />
          </div>
          <div className="picker__list" role="listbox" aria-label="Resolution">
            {filtered.map((item) => {
              const selected = groupKey(item) === groupKey(group);
              return (
                <button
                  key={groupKey(item)}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`pick-row ${selected ? 'is-selected' : ''}`}
                  onClick={() => chooseGroup(item)}
                >
                  <span className="pick-row__name">
                    {item.width} × {item.height}
                  </span>
                  <span className="badge badge--muted">{item.aspect}</span>
                  <span className="pick-row__rates">{item.timings.join(' · ')} Hz</span>
                </button>
              );
            })}
            {filtered.length === 0 && (
              <div className="empty empty--compact">
                <span>No resolutions match “{query}”.</span>
              </div>
            )}
          </div>
        </div>

        <div className="picker__col">
          <div className="picker__subtitle">Refresh rate</div>
          <div className="rate-list" role="radiogroup" aria-label="Refresh rate">
            {group.timings.map((rate) => {
              const selected = refresh === rate;
              return (
                <button
                  key={rate}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`rate-card ${selected ? 'is-active' : ''}`}
                  onClick={() => setRefresh(rate)}
                >
                  <span className="rate-card__value">
                    {rate} <small>Hz</small>
                  </span>
                  <span className="rate-card__hint">{rate === 60 ? 'Standard' : rate <= 75 ? 'Extended' : 'High end'}</span>
                  {selected && <Check size={14} />}
                </button>
              );
            })}
          </div>

          <div className="pick-preview">
            <div className="pick-preview__label">Standard resolution</div>
            <div className="pick-preview__value">
              {group.width} × {group.height} <span>({group.aspect})</span> @ {refresh} Hz
            </div>
            <div className="pick-preview__meta">
              2-byte standard descriptor · {group.timings.includes(refresh) ? 'encodable as-is in the EDID' : 'custom refresh rate'}
            </div>
          </div>

          {duplicate && (
            <div className="banner banner--error" role="alert">
              <CircleAlert size={15} />
              <span>This standard resolution is already present for this monitor.</span>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
