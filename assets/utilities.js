/** @returns {boolean} true when the visitor asked the OS to reduce motion. */
export function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** @returns {boolean} true inside the theme editor preview. */
export function isDesignMode() {
  return Boolean(window.Shopify?.designMode);
}

/** @returns {boolean} true on touch-first devices (no fine pointer). */
export function isTouchDevice() {
  return window.matchMedia('(pointer: coarse)').matches;
}

/**
 * @param {() => void} callback
 * @param {number} [timeout]
 */
export function onIdle(callback, timeout = 2000) {
  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(callback, { timeout });
  } else {
    window.setTimeout(callback, 200);
  }
}

/**
 * @template {(...args: any[]) => void} T
 * @param {T} fn
 * @param {number} wait
 * @returns {T & { cancel(): void } }
 */
export function debounce(fn, wait) {
  let timer = 0;
  const debounced = /** @type {T & { cancel(): void } } */ (
    (...args) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => fn(...args), wait);
    }
  );
  debounced.cancel = () => window.clearTimeout(timer);
  return debounced;
}

/**
 * @param {object} [body]
 * @returns {RequestInit}
 */
export function jsonRequest(body) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body ?? {}),
  };
}

/**
 * @template T
 * @param {ParentNode} root
 * @param {string} selector
 * @param {T} fallback
 * @returns {T}
 */
export function readJson(root, selector, fallback) {
  const node = root.querySelector(selector);
  if (!node?.textContent) return fallback;
  try {
    return JSON.parse(node.textContent);
  } catch {
    return fallback;
  }
}

/**
 * @param {string} key
 * @param {Record<string, string | number>} [values]
 */
export function t(key, values = {}) {
  let text = window.Theme?.strings?.[key] ?? key;
  // Liquid's `t` HTML-escapes the strings (don't → don&#39;t). They are
  // used as plain text here, so turn the entities back into characters.
  if (text.includes('&')) {
    const decoder = document.createElement('textarea');
    decoder.innerHTML = text;
    text = decoder.value;
  }
  for (const [name, value] of Object.entries(values)) {
    text = text.replaceAll(`[${name}]`, String(value));
  }
  return text;
}

/**
 * @param {string} message
 */
export function announce(message) {
  const region = document.getElementById('LiveRegion');
  if (!region) return;
  region.textContent = '';
  window.setTimeout(() => {
    region.textContent = message;
  }, 50);
}
