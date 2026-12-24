import type { MouseEvent } from 'react';
import { Minus, Square, X } from 'lucide-react';
import { Logo } from './Logo';
import { closeWindow, minimizeWindow, startDraggingWindow, toggleMaximizeWindow } from '../lib/tauri';

interface TitleBarProps {
  dirty: boolean;
  onUnavailable: () => void;
}

export function TitleBar({ dirty, onUnavailable }: TitleBarProps) {
  const run = async (fn: () => Promise<boolean>) => {
    const ok = await fn();
    if (!ok) onUnavailable();
  };

  const dragWindow = (event: MouseEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('.titlebar__controls')) return;
    void startDraggingWindow();
  };

  return (
    <header className="titlebar" data-tauri-drag-region onMouseDown={dragWindow}>
      <div className="titlebar__brand" data-tauri-drag-region>
        <Logo size={16} />
        <span className="titlebar__title" data-tauri-drag-region>
          Custom Resolution Utility
        </span>
        {dirty && (
          <span className="titlebar__dirty" title="Unsaved changes" aria-label="Unsaved changes" />
        )}
      </div>
      <div className="titlebar__spacer" data-tauri-drag-region />
      <div className="titlebar__controls">
        <button className="winbtn" onClick={() => run(minimizeWindow)} aria-label="Minimize" title="Minimize">
          <Minus size={15} />
        </button>
        <button className="winbtn" onClick={() => run(toggleMaximizeWindow)} aria-label="Maximize" title="Maximize">
          <Square size={12} />
        </button>
        <button className="winbtn winbtn--close" onClick={() => run(closeWindow)} aria-label="Close" title="Close">
          <X size={16} />
        </button>
      </div>
    </header>
  );
}
