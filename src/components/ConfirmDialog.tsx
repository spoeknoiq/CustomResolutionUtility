import type { ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Modal } from './Modal';
import { useModalClose } from '../lib/exit';

interface ConfirmDialogProps {
  title: string;
  message: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning';
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'warning',
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const { closing, close } = useModalClose(onClose);

  return (
    <Modal
      closing={closing}
      size="sm"
      tone={tone === 'danger' ? 'rose' : 'amber'}
      icon={<TriangleAlert size={19} />}
      title={title}
      onClose={close}
      footer={
        <div className="modal__foot-actions modal__foot-actions--end">
          <button type="button" className="btn btn--ghost" onClick={close}>
            {cancelLabel}
          </button>
          <button type="button" className={`btn ${tone === 'danger' ? 'btn--danger' : 'btn--primary'}`} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      }
    >
      <div className="confirm-text">{message}</div>
    </Modal>
  );
}
