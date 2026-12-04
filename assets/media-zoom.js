import { t } from '@theme/utilities';

/** @type {Promise<any> | null} */
let lightboxModule = null;

/** @param {string} path */
const icon = (path) =>
  `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${path}"/></svg>`;

const CONTROLS = [
  { action: 'prev', label: 'previous', path: 'M19 12H5m6-6-6 6 6 6' },
  { action: 'close', label: 'close', path: 'M6 6l12 12M18 6 6 18' },
  { action: 'next', label: 'next', path: 'M5 12h14m-6-6 6 6-6 6' },
];

/** @param {string | undefined} href */
function loadStylesheet(href) {
  if (!href || document.querySelector(`link[href="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.append(link);
}

/**
 * @param {string} [stylesheet] URL of photoswipe.css
 */
export function preloadZoom(stylesheet) {
  lightboxModule ??= import('@theme/photoswipe-lightbox');
  loadStylesheet(stylesheet);
  return lightboxModule;
}

/**
 * @param {HTMLAnchorElement[]} items
 * @param {number} index
 * @param { { stylesheet?: string, onChange?: (index: number) => void } } [options]
 */
export async function openZoom(items, index, { stylesheet, onChange } = {}) {
  const { default: PhotoSwipeLightbox } = await preloadZoom(stylesheet);

  const dataSource = items.map((item) => {
    const image = item.querySelector('img');
    return {
      src: item.href,
      width: Number(item.dataset.width),
      height: Number(item.dataset.height),
      alt: image?.alt ?? '',
      msrc: image?.currentSrc,
      element: item,
    };
  });

  const lightbox = new PhotoSwipeLightbox({
    dataSource,
    pswpModule: () => import('@theme/photoswipe'),
    bgOpacity: 1,
    padding: { top: 0, bottom: 0, left: 0, right: 0 },
    showHideAnimationType: 'zoom',
    arrowPrev: false,
    arrowNext: false,
    close: false,
    zoom: false,
    counter: false,
    errorMsg: t('imageError'),
    returnFocus: true,
  });

  lightbox.addFilter('thumbEl', (/** @type {any} */ thumb, /** @type {any} */ data) => data.element?.querySelector('img') ?? thumb);
  lightbox.on('change', () => onChange?.(lightbox.pswp.currIndex));
  lightbox.on('uiRegister', () => {
    lightbox.pswp.ui.registerElement({
      name: 'controls',
      appendTo: 'root',
      order: 20,
      html: CONTROLS.map(
        ({ action, label, path }) =>
          `<button type="button" class="pswp__control pswp__control--${action}" data-action="${action}" aria-label="${t(label)}">${icon(path)}</button>`
      ).join(''),
      onInit: (/** @type {HTMLElement} */ element, /** @type {any} */ pswp) => {
        element.addEventListener('click', (event) => {
          const button = /** @type {HTMLElement | null} */ (/** @type {Element} */ (event.target).closest('[data-action]'));
          if (button) pswp[button.dataset.action]();
        });
      },
    });
  });
  lightbox.init();
  lightbox.loadAndOpen(index);
  return lightbox;
}
