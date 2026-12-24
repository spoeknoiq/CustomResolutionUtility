import { useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import type { Monitor } from '../types';
import { canAddStandard, standardKey } from '../lib/slots';

export interface StandardCatalogItem {
  width: number;
  height: number;
  aspect: string;
  refreshRate: number;
}

interface StandardCatalogProps {
  monitor: Monitor;
  onAdd: (item: StandardCatalogItem) => void;
}

export function StandardCatalog({ monitor, onAdd }: StandardCatalogProps) {
  const [query, setQuery] = useState('');

  const availability = canAddStandard(monitor);
  const added = useMemo(
    () => new Set(monitor.standards.map((s) => standardKey(s.width, s.height, s.refreshRate))),
    [monitor.standards],
  );

  const groups = useMemo(
    () =>
      monitor.catalog
        .map((group) => ({ ...group, timings: group.timings.filter((rate) => rate >= 60 && rate <= 123) }))
        .filter((group) => group.timings.length > 0),
    [monitor.catalog],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    const compact = q.replace(/[\s×x]/g, '');
    return groups.filter(
      (group) =>
        `${group.width}x${group.height}`.includes(compact) ||
        `${group.width} × ${group.height}`.toLowerCase().includes(q) ||
        group.aspect.includes(q) ||
        group.timings.some((rate) => String(rate) === q),
    );
  }, [groups, query]);

  return (
    <section className="panel catalog-panel" aria-label="Established resolutions">
      <header className="panel__head">
        <div className="panel__titles">
          <h2 className="panel__title">Established resolutions</h2>
          <p className="panel__sub">Monitor catalog · click a refresh rate to add it</p>
        </div>
      </header>

      <div className="search">
        <Search size={13} />
        <input
          type="search"
          placeholder="Search for a resolution…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="Search established resolutions"
        />
      </div>

      <div className="catalog list-scroll">
        {filtered.map((group) => (
          <div key={`${group.width}x${group.height}:${group.aspect}`} className="cat-group">
            <div className="cat-group__head">
              <span className="cat-group__name">
                {group.width} × {group.height}
              </span>
              <span className="cat-group__aspect">{group.aspect}</span>
            </div>
            <div className="cat-group__rates">
              {group.timings.map((rate) => {
                const key = standardKey(group.width, group.height, rate);
                const isAdded = added.has(key);
                const disabled = isAdded || !availability.ok;
                const title = isAdded
                  ? 'Already in standard resolutions'
                  : !availability.ok
                    ? availability.reason
                    : `Add ${group.width} × ${group.height} @ ${rate} Hz`;
                return (
                  <button
                    key={rate}
                    type="button"
                    className={`chip chip--rate ${isAdded ? 'is-added' : ''}`}
                    disabled={disabled}
                    title={title}
                    onClick={() => onAdd({ width: group.width, height: group.height, aspect: group.aspect, refreshRate: rate })}
                  >
                    {isAdded && <Check size={10} />}
                    {rate}
                    <small>Hz</small>
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        {filtered.length === 0 && (
          <div className="empty empty--compact">
            <span>No resolutions match “{query}”.</span>
          </div>
        )}
      </div>

      <footer className="catalog-panel__foot">
        <span>
          {availability.ok
            ? 'Added refresh rates appear in “Standard resolutions”.'
            : availability.reason}
        </span>
      </footer>
    </section>
  );
}
