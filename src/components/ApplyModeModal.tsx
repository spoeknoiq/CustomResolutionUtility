import { Clock, Pin, Save } from 'lucide-react';
import { Modal } from './Modal';
import { useModalClose } from '../lib/exit';

type ApplyMode = 'temporary' | 'permanent';

interface ApplyModeModalProps {
  monitorLabel: string;
  onApply: (mode: ApplyMode) => void;
  onClose: () => void;
}

const PERMANENT_ENABLED = false;

export function ApplyModeModal({ monitorLabel, onApply, onClose }: ApplyModeModalProps) {
  const { closing, close } = useModalClose(onClose);

  return (
    <Modal
      key="choose"
      panelKey="choose"
      closing={closing}
      size="md"
      tone="cyan"
      icon={<Save size={19} />}
      title="Save changes"
      subtitle={`Choose how long the overrides for ${monitorLabel} should stay active`}
      onClose={close}
      footer={
        <div className="modal__foot-actions modal__foot-actions--end">
          <button type="button" className="btn btn--ghost" onClick={close}>
            Cancel
          </button>
        </div>
      }
    >
      <div className="apply-options">
        <button
          type="button"
          className="choice-card choice-card--temporary"
          onClick={() => onApply('temporary')}
          title="Apply the overrides temporarily (until Windows is reinstalled)"
        >
          <span className="choice-card__icon apply-option__icon--temporary">
            <Clock size={15} />
          </span>
          <span className="choice-card__body">
            <span className="choice-card__title">Temporary</span>
            <span className="choice-card__desc">
              <b>Keeps the EDID, name and resolutions until Windows is reinstalled.</b> Temporary changes stay active
              across restarts and driver updates, and are cleared when Windows is reinstalled or the display
              configuration is reset.
            </span>
          </span>
        </button>

        <button
          type="button"
          className="choice-card choice-card--permanent is-disabled"
          disabled={!PERMANENT_ENABLED}
          aria-disabled={!PERMANENT_ENABLED}
          title="Permanent mode is not available yet"
          onClick={() => {
            if (PERMANENT_ENABLED) onApply('permanent');
          }}
        >
          <span className="choice-card__icon apply-option__icon--permanent">
            <Pin size={15} />
          </span>
          <span className="choice-card__body">
            <span className="choice-card__title">
              Permanent
              <span className="choice-card__badge">Coming soon</span>
            </span>
            <span className="choice-card__desc">
              <b>Stores the EDID, name and resolutions permanently.</b> Permanent changes stay applied even after
              reinstalling Windows or updating the display driver.
            </span>
          </span>
        </button>
      </div>
    </Modal>
  );
}
