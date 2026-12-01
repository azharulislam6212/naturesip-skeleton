import { ContentUpdateEvent } from '@theme/events';
import { prefersReducedMotion } from '@theme/utilities';

const SELECTOR = '[data-animate]:not([data-animated]):not([data-animate="none"])';

const MAX_STAGGER = 7;

const GRADIENT_TEXT = '.text-gradient, .highlight-gradient em';

/**
 * @param {Element} element
 */
function sliceGradient(element) {
  const pieces = /** @type {HTMLElement[]} */ ([...element.querySelectorAll('.animate-piece')]);
  pieces.at(-1)?.addEventListener('animationend', () => element.setAttribute('data-animate-done', ''), { once: true });
  /** @type {Map<HTMLElement, string>} */
  const owners = new Map();
  for (const piece of pieces) {
    const owner = /** @type {HTMLElement | null} */ (piece.parentElement?.closest(GRADIENT_TEXT) ?? null);
    if (!owner || !element.contains(owner)) continue;
    if (!owners.has(owner)) owners.set(owner, getComputedStyle(piece).backgroundImage);

    const x = piece.offsetParent === owner ? piece.offsetLeft : piece.offsetLeft - owner.offsetLeft;
    const y = piece.offsetParent === owner ? piece.offsetTop : piece.offsetTop - owner.offsetTop;
    Object.assign(piece.style, {
      backgroundImage: owners.get(owner),
      backgroundSize: `${owner.offsetWidth}px ${owner.offsetHeight}px`,
      backgroundPosition: `${-x}px ${-y}px`,
    });
    piece.setAttribute('data-slice', '');
  }
  if (!owners.size) return;
  for (const owner of owners.keys()) owner.setAttribute('data-sliced', '');

  pieces.at(-1)?.addEventListener(
    'animationend',
    () => {
      for (const owner of owners.keys()) owner.removeAttribute('data-sliced');
      for (const piece of pieces) {
        piece.removeAttribute('data-slice');
        Object.assign(/** @type {HTMLElement} */ (piece).style, { backgroundImage: '', backgroundSize: '', backgroundPosition: '' });
      }
    },
    { once: true }
  );
}

/** @type {WeakMap<Element, number>} stagger parent → elements released this frame */
const staggerBatches = new WeakMap();

/**
 * @param {Element} element
 */
function staggerOrder(element) {
  const parent = element.parentElement?.closest('[data-animate-stagger]');
  if (!parent) return 0;
  const order = staggerBatches.get(parent) ?? 0;
  if (order === 0) requestAnimationFrame(() => staggerBatches.delete(parent));
  staggerBatches.set(parent, order + 1);
  return Math.min(order, MAX_STAGGER);
}

/** @param {Element} element */
function release(element) {
  /** @type {HTMLElement} */ (element).style.setProperty('--stagger-index', String(staggerOrder(element)));
  if (element.hasAttribute('data-split')) sliceGradient(element);

  element.removeAttribute('data-animate-pending');
  element.setAttribute('data-animated', '');
}

const observer =
  'IntersectionObserver' in window
    ? new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            observer?.unobserve(entry.target);
            release(entry.target);
          }
        },
        { rootMargin: '0px 0px -50px 0px', threshold: 0 }
      )
    : null;

/**
 * @param {Element} element
 */
function isOnScreen(element) {
  if (!(element instanceof HTMLElement) || !element.offsetParent) return false;
  let top = 0;
  for (let node = /** @type {HTMLElement | null} */ (element); node; node = /** @type {HTMLElement | null} */ (node.offsetParent)) {
    top += node.offsetTop;
  }
  top -= window.scrollY;
  return top < window.innerHeight && top + element.offsetHeight > 0;
}

/**
 * @param {ParentNode} [root]
 */
export function initAnimations(root = document) {
  if (prefersReducedMotion() || !observer) return;

  const elements = [...root.querySelectorAll(SELECTOR)];
  if (root instanceof Element && root.matches(SELECTOR)) elements.unshift(root);

  for (const element of elements) {
    if (isOnScreen(element)) {
      if (element.hasAttribute('data-split')) sliceGradient(element);
      element.setAttribute('data-animated', '');
      continue;
    }
    element.setAttribute('data-animate-pending', '');
    observer.observe(element);
  }
}

export async function startAnimations() {
  if (document.documentElement.classList.contains('is-restoring-scroll')) {
    await new Promise((resolve) => document.addEventListener('theme:scroll-restored', resolve, { once: true }));
  }
  initAnimations(document);
}

document.addEventListener(ContentUpdateEvent.eventName, (event) => initAnimations(event.detail.root));
document.addEventListener('shopify:section:load', (event) => initAnimations(/** @type {Element} */ (event.target)));
