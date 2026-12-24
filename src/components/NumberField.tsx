import { useEffect, useRef, useState } from 'react';

interface NumberFieldProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  integer?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
  suffix?: string;
  size?: 'md' | 'lg';
  tone?: 'default' | 'accent';
}

export function NumberField({
  value,
  onChange,
  min,
  max,
  integer = true,
  disabled,
  id,
  className,
  placeholder,
  ariaLabel,
  suffix,
  size = 'md',
  tone = 'default',
}: NumberFieldProps) {
  const [text, setText] = useState(() => (Number.isFinite(value) ? String(value) : ''));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(Number.isFinite(value) ? String(value) : '');
  }, [value]);

  const classes = [
    'input',
    size === 'lg' ? 'input--lg' : '',
    suffix ? 'input--with-unit' : '',
    tone === 'accent' ? 'input--accent' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const input = (
    <input
      id={id}
      className={classes}
      type="text"
      inputMode={integer ? 'numeric' : 'decimal'}
      autoComplete="off"
      spellCheck={false}
      value={text}
      placeholder={placeholder}
      disabled={disabled}
      aria-label={ariaLabel}
      onFocus={() => {
        focused.current = true;
      }}
      onChange={(event) => {
        const raw = event.target.value.replace(',', '.');
        setText(raw);
        if (raw.trim() === '') return;
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) onChange(parsed);
      }}
      onBlur={() => {
        focused.current = false;
        const parsed = Number(text.replace(',', '.'));
        if (text.trim() === '' || !Number.isFinite(parsed)) {
          setText(Number.isFinite(value) ? String(value) : '');
          return;
        }
        let next = integer ? Math.round(parsed) : parsed;
        if (min !== undefined && next < min) next = min;
        if (max !== undefined && next > max) next = max;
        setText(String(next));
        if (next !== value) onChange(next);
      }}
    />
  );

  if (!suffix) return input;
  return (
    <span className="input-unit-wrap">
      {input}
      <span className="input-unit" aria-hidden="true">
        {suffix}
      </span>
    </span>
  );
}
