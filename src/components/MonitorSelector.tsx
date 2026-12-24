import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Monitor as MonitorIcon, Star } from 'lucide-react';
import type { Monitor } from '../types';
import { monitorHeadline } from '../lib/format';

interface MonitorSelectorProps {
  monitors: Monitor[];
  selected: Monitor;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (id: string) => void;
  plain?: boolean;
}

const MENU_EXIT_MS = 200;

export function MonitorSelector({ monitors, selected, open, onOpenChange, onSelect, plain = false }: MonitorSelectorProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);
  const [menuVisible, setMenuVisible] = useState(open);
  const [menuClosing, setMenuClosing] = useState(false);
  const orderedMonitors = [...monitors].sort((a, b) => Number(b.active) - Number(a.active));

  useEffect(() => {
    if (open) {
      if (closeTimer.current !== null) {
        window.clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }
      setMenuVisible(true);
      setMenuClosing(false);
    } else if (menuVisible) {
      setMenuClosing(true);
      closeTimer.current = window.setTimeout(() => {
        closeTimer.current = null;
        setMenuVisible(false);
        setMenuClosing(false);
      }, MENU_EXIT_MS);
    }
  }, [open]);

  useEffect(
    () => () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) onOpenChange(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onOpenChange(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onOpenChange]);

  return (
    <div className="monitor-select" ref={rootRef}>
      <button
        type="button"
        className={`monitor-select__trigger ${open ? 'is-open' : ''}`}
        onClick={() => onOpenChange(!open)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Select a monitor"
      >
        <MonitorIcon size={17} className="monitor-select__icon" />
        <span className="monitor-select__text">
          <span className="monitor-select__line">
            <span className="monitor-select__label">{selected.label}</span>
          </span>
          <span className="monitor-select__sub">
            {selected.model} · {selected.connection}
          </span>
        </span>
        {!plain && (
          <span className="monitor-select__badges">
            {selected.active ? (
              <span className="badge badge--green">
                <span className="dot" />
                Active
              </span>
            ) : (
              <span className="badge badge--muted">
                <span className="dot" />
                Inactive
              </span>
            )}
            {selected.hasOverride && (
              <span className="badge badge--amber">
                <Star size={10} fill="currentColor" />
                Override
              </span>
            )}
          </span>
        )}
        <ChevronDown size={16} className={`monitor-select__chev ${open ? 'is-open' : ''}`} />
      </button>

      {menuVisible && (
        <div
          className={`monitor-menu ${menuClosing ? 'is-closing' : ''}`}
          role="listbox"
          aria-label="Monitor list"
        >
          <div className="monitor-menu__head">
            <span>Detected monitors</span>
            <span className="monitor-menu__count">{monitors.length}</span>
          </div>
          {orderedMonitors.map((m) => {
            const isSelected = m.id === selected.id;
            return (
              <button
                key={m.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`monitor-menu__item ${isSelected ? 'is-selected' : ''}`}
                onClick={() => onSelect(m.id)}
              >
                <MonitorIcon size={16} className="monitor-menu__icon" />
                <span className="monitor-menu__info">
                  <span className="monitor-menu__name">{m.label}</span>
                  <span className="monitor-menu__meta">
                    {m.model} · {m.connection} · {monitorHeadline(m)}
                  </span>
                </span>
                <span className="monitor-menu__badges">
                  {!plain && m.active ? (
                    <span className="dot dot--green" title="Active" />
                  ) : null}
                  {!plain && !m.active ? (
                    <span className="dot dot--muted" title="Inactive" />
                  ) : null}
                  {!plain && m.hasOverride && (
                    <span className="star" title="Saved override">
                      <Star size={12} fill="currentColor" />
                    </span>
                  )}
                  {isSelected && <Check size={15} className="monitor-menu__check" />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
