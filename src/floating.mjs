// Shared behaviour for floating masthead panels (Pulse and Contents):
// position:fixed placement under an anchor, viewport clamping, outside-click
// and Escape dismissal. Panels stay out of document flow, so opening, closing
// or updating them never shifts the page underneath.
import { useEffect, useLayoutEffect, useState } from 'react';

export function useAnchoredPanel({ anchorRef, panelRef, open, onClose, maxWidth = 368, deps = [] }) {
  const [pos, setPos] = useState({ top: 0, left: 0, arrowLeft: 0, width: maxWidth, maxHeight: 420 });

  useLayoutEffect(() => {
    if (!open || !anchorRef?.current) return;
    function place() {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const r = anchor.getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      // Once the page scrolls the anchor out of view, a pointer would aim at nothing: close.
      if (r.bottom < 0 || r.top > vh) {
        onClose();
        return;
      }
      const margin = vw <= 320 ? 8 : 12;
      const width = Math.min(maxWidth, vw - margin * 2);
      const idealLeft = r.left + r.width / 2 - width / 2;
      const left = Math.max(margin, Math.min(idealLeft, vw - width - margin));
      const top = Math.max(8, Math.round(r.bottom + 10));
      setPos({ top, left, arrowLeft: r.left + r.width / 2 - left, width, maxHeight: Math.max(180, vh - top - 12) });
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, { passive: true });
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place);
    };
  }, [open, anchorRef, maxWidth, onClose, ...deps]);

  useEffect(() => {
    if (!open) return;
    function outside(e) {
      if (panelRef.current && !panelRef.current.contains(e.target) && !anchorRef?.current?.contains(e.target)) onClose();
    }
    function onKey(e) {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      onClose();
      anchorRef?.current?.focus({ preventScroll: true });
    }
    // Shift+Tab (or Tab) away from the trigger itself, to anywhere but the panel, closes it.
    function anchorBlur(e) {
      if (!e.relatedTarget || !panelRef.current?.contains(e.relatedTarget)) onClose();
    }
    const anchor = anchorRef?.current;
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', onKey);
    anchor?.addEventListener('focusout', anchorBlur);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', onKey);
      anchor?.removeEventListener('focusout', anchorBlur);
    };
  }, [open, onClose, anchorRef, panelRef]);

  // Keyboard focus leaving the panel (Tab past its last control) closes it.
  function onBlur(e) {
    const next = e.relatedTarget;
    if (next && !panelRef.current?.contains(next) && !anchorRef?.current?.contains(next)) onClose();
  }

  const style = { top: pos.top, left: pos.left, width: pos.width,
    '--arrow-left': `${pos.arrowLeft}px`, '--popover-max-height': `${pos.maxHeight}px` };
  return { style, onBlur };
}
