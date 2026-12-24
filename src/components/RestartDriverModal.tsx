import { useEffect, useRef, useState } from 'react';
import { BadgeCheck, CircleAlert, CircleCheck, Info, LoaderCircle, RefreshCw, RotateCw } from 'lucide-react';
import type { DriverInfo } from '../types';
import { Modal } from './Modal';
import { useModalClose } from '../lib/exit';

interface RestartDriverModalProps {
  monitorLabel: string;
  overrideCount: number;
  activeMonitorCount: number;
  driver: DriverInfo;
  action: () => Promise<unknown>;
  onClose: () => void;
}

type Phase = 'confirm' | 'running' | 'done' | 'error';

function stepsFor(driver: DriverInfo): string[] {
  return [
    'Stopping display adapters',
    'Applying EDID overrides',
    `Restarting the ${driver.vendor} ${driver.version} driver`,
    'Detecting monitors and modes',
  ];
}

function errorText(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return String((error as { message?: unknown })?.message ?? error);
}

export function RestartDriverModal({
  monitorLabel,
  overrideCount,
  activeMonitorCount,
  driver,
  action,
  onClose,
}: RestartDriverModalProps) {
  const { closing, close } = useModalClose(onClose);
  const [phase, setPhase] = useState<Phase>('confirm');
  const [step, setStep] = useState(0);
  const [driverDone, setDriverDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const steps = stepsFor(driver);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen<{ step: number }>('real-restart-progress', (event) => {
          if (disposed) return;
          const next = Number(event.payload?.step);
          if (Number.isFinite(next)) {
            setStep(Math.max(0, Math.min(steps.length, Math.trunc(next))));
          }
        }),
      )
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [steps.length]);

  useEffect(() => {
    if (phase !== 'running') return;
    if (step < steps.length || !driverDone) return;
    const timer = window.setTimeout(() => {
      if (mounted.current) setPhase('done');
    }, 460);
    return () => window.clearTimeout(timer);
  }, [phase, step, driverDone, steps.length]);

  const start = () => {
    setPhase('running');
    setStep(0);
    setDriverDone(false);
    setError(null);
    void action()
      .then(
        () => {
          if (mounted.current) setDriverDone(true);
        },
        (err) => {
          if (mounted.current) {
            setError(errorText(err));
            setPhase('error');
          }
        },
      );
  };

  const requestClose = () => {
    if (phase === 'running') return;
    close();
  };

  const progress =
    phase === 'confirm' ? 0 : phase === 'done' || phase === 'error' ? 100 : Math.min(90, (step / steps.length) * 100);

  return (
    <Modal
      closing={closing}
      size="md"
      tone={phase === 'error' ? 'rose' : phase === 'done' ? 'green' : 'cyan'}
      icon={
        phase === 'error' ? (
          <CircleAlert size={19} />
        ) : phase === 'done' ? (
          <BadgeCheck size={19} />
        ) : phase === 'running' ? (
          <RefreshCw size={19} className="spin" />
        ) : (
          <RotateCw size={19} />
        )
      }
      title={
        phase === 'confirm'
          ? 'Restart the display driver?'
          : phase === 'running'
            ? 'Restarting the driver…'
            : phase === 'error'
              ? 'Display driver restart failed'
              : 'Display driver restarted'
      }
      subtitle={
        phase === 'confirm'
          ? `Saved overrides for ${monitorLabel} are about to be applied`
          : `${driver.gpu} · driver ${driver.version}`
      }
      onClose={close}
      footer={
        phase === 'confirm' ? (
          <div className="modal__foot-actions modal__foot-actions--end">
            <button type="button" className="btn btn--ghost" onClick={requestClose}>
              Later
            </button>
            <button type="button" className="btn btn--primary" onClick={start}>
              Restart now
            </button>
          </div>
        ) : phase === 'running' ? (
          <div className="modal__foot-note modal__foot-note--center">Do not close the window during the operation.</div>
        ) : (
          <div className="modal__foot-actions modal__foot-actions--end">
            <button type="button" className="btn btn--primary" onClick={requestClose}>
              {phase === 'error' ? 'Close' : 'Finish'}
            </button>
          </div>
        )
      }
    >
      {phase === 'confirm' && (
        <div className="restart-intro">
          <p>
            Saved changes for <b>{monitorLabel}</b> require restarting the display driver to take effect.
          </p>
          <div className="banner banner--info banner--tight">
            <Info size={15} />
            <span>
              Your screens may flicker briefly. Windows will disable and re-enable the display adapter to reload the EDID
              overrides (about 6 seconds).
            </span>
          </div>
        </div>
      )}

      {phase !== 'confirm' && (
        <div className="restart-body">
          <ol className="steps">
            {steps.map((label, index) => {
              const state = index < step ? 'done' : index === step && phase === 'running' ? 'active' : 'pending';
              return (
                <li key={label} className={`step step--${state}`}>
                  <span className="step__marker">
                    {state === 'done' ? (
                      <CircleCheck size={18} />
                    ) : state === 'active' ? (
                      <LoaderCircle size={18} className="spin" />
                    ) : (
                      <span className="step__dot" />
                    )}
                  </span>
                  <span className="step__label">{label}</span>
                  <span className="step__state">
                    {state === 'done' ? 'Done' : state === 'active' ? 'In progress…' : 'Waiting'}
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)} aria-label="Restart progress">
            <span className="progress__fill" style={{ width: `${progress}%` }} />
          </div>
          <div className="progress__caption">
            <span>
              {phase === 'done'
                ? 'Done'
                : phase === 'error'
                  ? 'Failed'
                  : `Step ${Math.min(step + 1, steps.length)} of ${steps.length}`}
            </span>
            <span className="mono">{Math.round(progress)} %</span>
          </div>

          {phase === 'error' && (
            <div className="banner banner--error banner--tight" role="alert">
              <CircleAlert size={15} />
              <span>
                <strong>The display driver was not restarted</strong>
                {error ?? 'Unknown error.'}
              </span>
            </div>
          )}

          {phase === 'done' && (
            <div className="restart-done">
              <div className="restart-done__stats">
                <span>
                  <b>{activeMonitorCount}</b> active {activeMonitorCount === 1 ? 'monitor' : 'monitors'}
                </span>
                <span>
                  <b>{overrideCount}</b> {overrideCount === 1 ? 'override' : 'overrides'} applied
                </span>
                <span>
                  <b>0</b> {overrideCount === 1 ? 'error' : 'errors'}
                </span>
              </div>
              <p className="restart-done__text">
                Your custom resolutions are ready to use. Open the Windows display settings to select the new modes.
              </p>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
