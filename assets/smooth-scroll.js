import { DialogToggleEvent, ScrollToEvent } from '@theme/events';
import { isDesignMode, isTouchDevice, prefersReducedMotion } from '@theme/utilities';

/** @type {any} */
let lenis = null;
let openDialogs = 0;

export async function initSmoothScroll() {
  if (lenis || prefersReducedMotion() || isDesignMode() || isTouchDevice()) return;

  const { default: Lenis } = await import('@theme/lenis');
  const lerp = Number(window.Theme?.settings?.smoothScrollLerp ?? 0.1);

  lenis = new Lenis({
    lerp,
    smoothWheel: true,
    syncTouch: false,
    anchors: { offset: -headerOffset() },
    naiveDimensions: true,
    prevent: (/** @type {HTMLElement} */ node) =>
      node.closest('dialog[open], .pswp, [data-lenis-prevent]:not(dialog)') !== null,
    virtualScroll: (/** @type {{ deltaX: number, deltaY: number }} */ { deltaX, deltaY }) =>
      Math.abs(deltaY) >= Math.abs(deltaX),
  });

  const frame = (/** @type {number} */ time) => {
    lenis?.raf(time);
    window.requestAnimationFrame(frame);
  };
  window.requestAnimationFrame(frame);

  document.addEventListener(ScrollToEvent.eventName, (event) => {
    if (!lenis) return;
    lenis.scrollTo(event.detail.top);
    event.detail.handled = true;
  });

  document.addEventListener(DialogToggleEvent.eventName, (event) => {
    openDialogs = Math.max(0, openDialogs + (event.detail.open ? 1 : -1));
    if (openDialogs > 0) lenis?.stop();
    else lenis?.start();
  });

  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', (event) => {
    if (event.matches) destroySmoothScroll();
  });
}

export function destroySmoothScroll() {
  lenis?.destroy();
  lenis = null;
}

function headerOffset() {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--header-height');
  return Number.parseFloat(value) || 0;
}
