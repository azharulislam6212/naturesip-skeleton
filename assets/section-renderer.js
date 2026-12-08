import { morph } from '@theme/morph';
import { ContentUpdateEvent } from '@theme/events';

/** @type {Map<string, Promise<string>>} */
const cache = new Map();
const parser = new DOMParser();

/**
 * @param {string} sectionId
 * @param {string} [url]
 * @param { { signal?: AbortSignal, useCache?: boolean } } [options]
 */
export function fetchSection(sectionId, url = window.location.href, { signal, useCache = true } = {}) {
  const requestUrl = new URL(url, window.location.origin);
  requestUrl.searchParams.set('section_id', sectionId);
  const key = requestUrl.toString();

  if (useCache && cache.has(key)) return /** @type {Promise<string>} */ (cache.get(key));

  const request = fetch(key, { signal }).then((response) => {
    if (!response.ok) throw new Error(`Section ${sectionId} failed with ${response.status}`);
    return response.text();
  });
  if (useCache) {
    cache.set(key, request);
    request.catch(() => cache.delete(key));
  }
  return request;
}

/** @param {string} html */
export function parseHTML(html) {
  return parser.parseFromString(html, 'text/html');
}

/**
 * @param {Element} target
 * @param {string} html
 * @param {string[]} [selectors]
 */
export function updateFromHTML(target, html, selectors = []) {
  const doc = parseHTML(html);
  const source = doc.querySelector('.shopify-section') ?? doc.body.firstElementChild;
  if (!source) return;

  if (selectors.length === 0) {
    morph(target, source, { childrenOnly: true });
  } else {
    for (const selector of selectors) {
      const from = target.querySelector(selector);
      const to = source.querySelector(selector);
      if (from && to) morph(from, to);
    }
  }
  target.dispatchEvent(new ContentUpdateEvent({ root: target }));
}

/**
 * @param {Record<string, string | null> | undefined} sections
 */
export function applySections(sections) {
  if (!sections) return;
  for (const [id, html] of Object.entries(sections)) {
    if (!html) continue;
    const targets = [
      document.getElementById(`shopify-section-${id}`),
      ...document.querySelectorAll(`[data-section-target="${id}"]`),
    ].filter(Boolean);
    for (const target of targets) updateFromHTML(/** @type {Element} */ (target), html);
  }
}

export function cartSectionIds() {
  const ids = new Set(['cart-count']);
  for (const node of document.querySelectorAll('[data-cart-section]')) {
    const id = node.getAttribute('data-cart-section');
    if (id) ids.add(id);
  }
  return [...ids];
}

/**
 * Re-read the cart from Shopify and re-render the cart sections. Used after a
 * failed cart request: Shopify can still change the cart on an error (an add
 * above the stock fills the line up to what is left, then answers 422), so
 * the drawer and count must be brought back in line with the real cart.
 * @returns {Promise<any | null>} The cart, or null if it could not be read.
 */
export async function refreshCart() {
  try {
    const sectionsUrl = new URL(window.location.pathname, window.location.origin);
    sectionsUrl.searchParams.set('sections', cartSectionIds().join(','));
    const [cartResponse, sectionsResponse] = await Promise.all([
      fetch(`${window.Theme.routes.cart}.js`, { headers: { Accept: 'application/json' } }),
      fetch(sectionsUrl),
    ]);
    if (sectionsResponse.ok) applySections(await sectionsResponse.json());
    return cartResponse.ok ? await cartResponse.json() : null;
  } catch {
    return null;
  }
}
