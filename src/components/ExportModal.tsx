import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, FileCode2, FileText, Info } from 'lucide-react';
import type { Monitor } from '../types';
import { Modal } from './Modal';
import { useModalClose } from '../lib/exit';

interface ExportModalProps {
  monitor: Monitor;
  onClose: () => void;
  onNotify: (kind: 'success' | 'info' | 'warning' | 'error', title: string, message?: string) => void;
  realContent: { txt: string; inf: string };
  onDownloadReal: (tab: 'txt' | 'inf', content: string, fileName: string) => void;
}

type ExportTab = 'txt' | 'inf';

function safeFileName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function ExportModal({ monitor, onClose, onNotify, realContent, onDownloadReal }: ExportModalProps) {
  const { closing, close } = useModalClose(onClose);
  const [tab, setTab] = useState<ExportTab>('txt');
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const content = useMemo(
    () => (tab === 'txt' ? realContent.txt : realContent.inf),
    [tab, realContent],
  );

  const fileName = useMemo(() => {
    const base = safeFileName(`${monitor.properties.deviceId}_${monitor.properties.name || 'monitor'}`) || 'monitor';
    return `${base}.${tab}`;
  }, [monitor.properties.deviceId, monitor.properties.name, tab]);

  const copy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(content);
      ok = true;
    } catch {
      try {
        const area = document.createElement('textarea');
        area.value = content;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        ok = document.execCommand('copy');
        document.body.removeChild(area);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1800);
    } else {
      onNotify('warning', 'Copy failed', 'Select the text and press Ctrl+C.');
    }
  };

  const download = () => {
    onDownloadReal(tab, content, fileName);
  };

  return (
    <Modal
      closing={closing}
      size="lg"
      tone="cyan"
      icon={<FileCode2 size={19} />}
      title="Export configuration"
      subtitle={`${monitor.label} · preview of the generated EDID and driver file`}
      onClose={close}
      footer={
        <>
          <span className="modal__foot-note">{content.length.toLocaleString('en-US')} characters · {fileName}</span>
          <div className="modal__foot-actions">
            <button type="button" className="btn btn--ghost" onClick={close}>
              Close
            </button>
            <button type="button" className="btn btn--ghost" onClick={copy}>
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? 'Copied!' : 'Copy'}
            </button>
            <button type="button" className="btn btn--primary" onClick={download}>
              <Download size={15} />
              Download
            </button>
          </div>
        </>
      }
    >
      <div className="export-head">
        <div className="tabs" role="tablist" aria-label="Export format">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'txt'}
            className={`tab ${tab === 'txt' ? 'is-active' : ''}`}
            onClick={() => setTab('txt')}
          >
            <FileText size={14} />
            EDID · .txt
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'inf'}
            className={`tab ${tab === 'inf' ? 'is-active' : ''}`}
            onClick={() => setTab('inf')}
          >
            <FileCode2 size={14} />
            Driver · .inf
          </button>
        </div>
        <span className="export-head__name mono">{fileName}</span>
      </div>

      <pre className="codeblock" tabIndex={0} aria-label={`Preview of ${fileName}`}>
        {content}
      </pre>

      <div className="banner banner--info banner--tight">
        <Info size={15} />
        <span>
          Preview generated from the monitor&apos;s current EDID configuration. Download saves this file through the
          Windows file dialog.
        </span>
      </div>
    </Modal>
  );
}
