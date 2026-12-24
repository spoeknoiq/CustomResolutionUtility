import type { TimingFields } from '../types';

type Tone = 'active' | 'front' | 'sync' | 'back';

interface Segment {
  key: string;
  name: string;
  short: string;
  value: number;
  tone: Tone;
}

interface BarProps {
  label: string;
  total: number;
  unit: string;
  segments: Segment[];
}

function Bar({ label, total, unit, segments }: BarProps) {
  const aria = segments.map((s) => `${s.name} ${s.value} ${unit}`).join(', ');
  return (
    <div className="diagram__group">
      <div className="diagram__head">
        <span className="diagram__label">{label}</span>
        <span className="diagram__total">
          {total} <small>{unit}</small>
        </span>
      </div>
      <div className="tbar" role="img" aria-label={`${label}: ${aria}`}>
        {segments.map((segment) =>
          segment.value > 0 ? (
            <div
              key={segment.key}
              className={`tbar__seg tbar__seg--${segment.tone}`}
              style={{ width: `${(segment.value / total) * 100}%` }}
              title={`${segment.name}: ${segment.value} ${unit}`}
            >
              {segment.value / total > 0.09 && <span>{segment.short}</span>}
            </div>
          ) : null,
        )}
      </div>
      <div className="legend">
        {segments.map((segment) => (
          <span key={segment.key} className="legend__item" title={`${segment.name}: ${segment.value} ${unit}`}>
            <i className={`legend__dot legend__dot--${segment.tone}`} />
            {segment.name}
            <b>{segment.value}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

export function TimingDiagram({ timing }: { timing: TimingFields | null }) {
  if (!timing) {
    return (
      <div className="diagram diagram--empty">
        <span>No timing can be computed with these values.</span>
      </div>
    );
  }

  const horizontal: Segment[] = [
    { key: 'active', name: 'Active', short: 'Active', value: timing.hActive, tone: 'active' },
    { key: 'front', name: 'Front', short: 'FP', value: timing.hFront, tone: 'front' },
    { key: 'sync', name: 'Sync', short: 'Sync', value: timing.hSync, tone: 'sync' },
    { key: 'back', name: 'Back', short: 'BP', value: timing.hBack, tone: 'back' },
  ];
  const vertical: Segment[] = [
    { key: 'active', name: 'Active', short: 'Active', value: timing.vActive, tone: 'active' },
    { key: 'front', name: 'Front', short: 'FP', value: timing.vFront, tone: 'front' },
    { key: 'sync', name: 'Sync', short: 'Sync', value: timing.vSync, tone: 'sync' },
    { key: 'back', name: 'Back', short: 'BP', value: timing.vBack, tone: 'back' },
  ];

  return (
    <div className="diagram">
      <Bar label="Horizontal line" total={timing.hTotal} unit="px" segments={horizontal} />
      <Bar label="Vertical frame" total={timing.vTotal} unit="lines" segments={vertical} />
    </div>
  );
}
