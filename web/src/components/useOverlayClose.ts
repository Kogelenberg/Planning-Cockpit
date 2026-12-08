import { useEffect, useRef } from 'react';

/**
 * Sluit een paneel met Escape of met een klik op de donkere achtergrond — maar
 * alleen als de klik daar ook begon. Zo sluit het paneel niet per ongeluk als je
 * tekst selecteert en de muis buiten het paneel loslaat.
 */
export function useOverlayClose(onClose: () => void) {
  const pressedOnBackdrop = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented) close.current();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return {
    onMouseDown: (e: React.MouseEvent) => {
      pressedOnBackdrop.current = e.target === e.currentTarget;
    },
    onClick: (e: React.MouseEvent) => {
      if (e.target === e.currentTarget && pressedOnBackdrop.current) close.current();
      pressedOnBackdrop.current = false;
    },
  };
}
