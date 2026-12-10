import { isDesignMode, onIdle } from '@theme/utilities';

/** @type {Record<string, { module: string, load: 'eager' | 'visible' | 'interaction' }>} */
const REGISTRY = {
  'header-component': { module: '@theme/header', load: 'eager' },
  'header-menu': { module: '@theme/header', load: 'eager' },
  'header-drawer': { module: '@theme/header', load: 'interaction' },
  'search-modal': { module: '@theme/predictive-search', load: 'interaction' },
  'predictive-search': { module: '@theme/predictive-search', load: 'interaction' },
  'dialog-component': { module: '@theme/dialog', load: 'interaction' },
  'custom-select': { module: '@theme/custom-select', load: 'visible' },
  'slider-component': { module: '@theme/carousel', load: 'visible' },
  'cart-drawer': { module: '@theme/cart-drawer', load: 'eager' },
  'scroll-to-top': { module: '@theme/scroll-to-top', load: 'eager' },
  'cart-items': { module: '@theme/cart', load: 'interaction' },
  'cart-gift-wrap': { module: '@theme/cart', load: 'visible' },
  'shipping-estimator': { module: '@theme/cart', load: 'visible' },
  'cart-note': { module: '@theme/cart', load: 'interaction' },
  'cart-discount': { module: '@theme/cart', load: 'visible' },
  'cart-progress': { module: '@theme/cart', load: 'eager' },
  'product-form': { module: '@theme/product-form', load: 'interaction' },
  'notify-form': { module: '@theme/back-in-stock', load: 'interaction' },
  'variant-picker': { module: '@theme/variant-picker', load: 'interaction' },
  'product-sticky-bar': { module: '@theme/product-sticky-bar', load: 'eager' },
  'media-gallery': { module: '@theme/media-gallery', load: 'visible' },
  'product-media-player': { module: '@theme/product-media', load: 'visible' },
  'quantity-selector': { module: '@theme/quantity-selector', load: 'interaction' },
  'facets-form': { module: '@theme/facets', load: 'interaction' },
  'price-range': { module: '@theme/facets', load: 'interaction' },
  'pagination-component': { module: '@theme/pagination', load: 'eager' },
  // Eager: the section stays hidden until its products load, so it can't wait to be seen.
  'product-recommendations': { module: '@theme/product-recommendations', load: 'eager' },
  'quick-view-button': { module: '@theme/quick-view', load: 'interaction' },
  'quick-view-dialog': { module: '@theme/quick-view', load: 'interaction' },
  'localization-form': { module: '@theme/store-utilities', load: 'interaction' },
  'pickup-availability': { module: '@theme/store-utilities', load: 'visible' },
  'address-form': { module: '@theme/store-utilities', load: 'visible' },
  'deferred-media': { module: '@theme/store-utilities', load: 'interaction' },
  'video-player': { module: '@theme/store-utilities', load: 'visible' },
  'text-scroll': { module: '@theme/store-utilities', load: 'interaction' },
  'share-copy': { module: '@theme/store-utilities', load: 'visible' },
  'hero-slideshow': { module: '@theme/hero-slideshow', load: 'eager' },
  'scroll-media': { module: '@theme/scroll-media', load: 'visible' },
  'image-sequence': { module: '@theme/scroll-media', load: 'visible' },
  'story-line': { module: '@theme/story-line', load: 'eager' },
  'scroll-stack': { module: '@theme/scroll-stack', load: 'eager' },
  'marquee-row': { module: '@theme/marquee', load: 'visible' },
  'expandable-cards': { module: '@theme/expandable-cards', load: 'visible' },
  'footer-accordion': { module: '@theme/footer', load: 'eager' },
};

/** @type {Map<string, Promise<unknown>>} */
const modules = new Map();
/** @type {WeakSet<Element>} */
const seen = new WeakSet();
const debug = isDesignMode();

/** @param {string} tag */
function load(tag) {
  const entry = REGISTRY[tag];
  if (!entry) return;
  if (!modules.has(entry.module)) {
    const promise = import(entry.module).catch((error) => {
      modules.delete(entry.module);
      console.error(`[theme] could not load ${entry.module}`, error);
    });
    modules.set(entry.module, promise);
  }
}

const visibility = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    visibility.unobserve(entry.target);
    load(entry.target.localName);
  }
}, { rootMargin: '300px 0px' });

/** @param {Element} element */
function onFirstInteraction(element) {
  const controller = new AbortController();
  const trigger = () => {
    controller.abort();
    load(element.localName);
  };
  for (const type of ['pointerenter', 'focusin', 'touchstart']) {
    element.addEventListener(type, trigger, { passive: true, signal: controller.signal });
  }
}

/** @param {Element} element */
function register(element) {
  if (seen.has(element)) return;
  seen.add(element);

  const entry = REGISTRY[element.localName];
  if (!entry) {
    if (debug && !customElements.get(element.localName)) {
      queueMicrotask(() => {
        if (!customElements.get(element.localName)) console.warn(`[theme] <${element.localName}> has no loader entry`);
      });
    }
    return;
  }
  if (modules.has(entry.module)) return;
  if (entry.load === 'eager') load(element.localName);
  else if (entry.load === 'visible') visibility.observe(element);
  else onFirstInteraction(element);
}

/** @param {ParentNode} root */
function scan(root) {
  if (root instanceof Element && root.localName.includes('-')) register(root);
  for (const element of root.querySelectorAll('*')) {
    if (element.localName.includes('-')) register(element);
  }
}

scan(document.body);
new MutationObserver((records) => {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node instanceof Element) scan(node);
    }
  }
}).observe(document.body, { childList: true, subtree: true });

// A product form submitted before <product-form> has loaded (a quick tap, a
// keyboard Enter) would post natively and leave for the cart page. Hold the
// submit, load the module, then submit again through the component.
document.addEventListener(
  'submit',
  (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const owner = form.closest('product-form');
    if (!owner || customElements.get('product-form')) return;
    event.preventDefault();
    const submitter = /** @type {SubmitEvent} */ (event).submitter;
    load('product-form');
    customElements.whenDefined('product-form').then(() => {
      requestAnimationFrame(() => form.requestSubmit(submitter instanceof HTMLElement && submitter.closest('form') === form ? submitter : undefined));
    });
  },
  { capture: true }
);

document.addEventListener('shopify:section:load', (event) => {
  if (event.target instanceof Element) scan(event.target);
});

document.addEventListener('click', async (event) => {
  const opener = /** @type {Element} */ (event.target).closest('[data-dialog-open]');
  if (!(opener instanceof HTMLElement)) return;
  const dialog = document.getElementById(opener.dataset.dialogOpen ?? '');
  const owner = dialog?.closest('dialog-component, cart-drawer, header-drawer, search-modal, quick-view-dialog');
  if (!owner) return;
  event.preventDefault();
  load(owner.localName);
  await customElements.whenDefined(owner.localName);
  /** @type {any} */ (owner).open(opener);
});

if (matchMedia('(hover: hover)').matches) {
  /** @param {Event} event */
  const cardVideo = (event) =>
    /** @type {HTMLVideoElement | null | undefined} */ (
      /** @type {Element} */ (event.target).closest?.('.product-card')?.querySelector('.product-card__video')
    );

  document.addEventListener('pointerover', (event) => {
    const video = cardVideo(event);
    if (video?.paused) video.play().catch(() => {});
  });

  document.addEventListener('pointerout', (event) => {
    const video = cardVideo(event);
    const card = video?.closest('.product-card');
    if (!video || card?.contains(/** @type {Node | null} */ (event.relatedTarget))) return;
    video.pause();
  });
}

if (window.Theme?.settings?.animations) {
  import('@theme/animations').then(({ startAnimations }) => startAnimations());
}

onIdle(() => {
  const settings = window.Theme?.settings ?? {};
  if (settings.smoothScroll) import('@theme/smooth-scroll').then(({ initSmoothScroll }) => initSmoothScroll());
});
