import { useCallback, useEffect, useRef, useState } from 'react';

export const EXIT_DURATION_MS = 200;

export function useModalClose(onClose: () => void) {
  const [closing, setClosing] = useState(false);
  const timer = useRef<number | null>(null);

  const close = useCallback(() => {
    if (closing) return;
    setClosing(true);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      onClose();
    }, EXIT_DURATION_MS);
  }, [closing, onClose]);

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  return { closing, close };
}
