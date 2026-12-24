import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export type ModalTone = 'cyan' | 'violet' | 'amber' | 'rose' | 'green';
export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

interface ModalProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  tone?: ModalTone;
  size?: ModalSize;
  closing?: boolean;
  panelKey?: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}

export function Modal({
  title,
  subtitle,
  icon,
  tone = 'cyan',
  size = 'md',
  closing = false,
  panelKey,
  onClose,
  footer,
  children,
}: ModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeRef.current();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => dialogRef.current?.focus(), 60);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(focusTimer);
    };
  }, []);

  return (
    <div
      className={`overlay ${closing ? 'is-closing' : ''}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeRef.current();
      }}
    >
      <div
        key={panelKey}
        ref={dialogRef}
        className={`modal modal--${size} ${panelKey !== undefined ? 'modal--step' : ''} ${closing ? 'is-closing' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className="modal__head">
          {icon && <span className={`modal__icon modal__icon--${tone}`}>{icon}</span>}
          <div className="modal__heading">
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Close window" title="Close (Esc)">
            <X size={17} />
          </button>
        </header>
        <div className="modal__body">{children}</div>
        {footer && <footer className="modal__foot">{footer}</footer>}
      </div>
    </div>
  );
}
