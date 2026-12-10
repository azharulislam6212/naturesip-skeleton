import { Component, defineElement } from '@theme/component';
import { DialogComponent } from '@theme/dialog';
import { fetchSection } from '@theme/section-renderer';
import { CartUpdateEvent, ContentUpdateEvent } from '@theme/events';
import { t } from '@theme/utilities';

/** Placeholder with the quick view's layout, shown while the product loads. */
const SKELETON = `<div class="quick-view__layout quick-view__skeleton" aria-hidden="true">
  <div class="quick-view__skeleton-media"></div>
  <div class="quick-view__info">
    <span class="quick-view__skeleton-line" style="--w: 75%; --h: 2rem"></span>
    <span class="quick-view__skeleton-line" style="--w: 35%"></span>
    <span class="quick-view__skeleton-line" style="--w: 90%"></span>
    <span class="quick-view__skeleton-line" style="--w: 60%"></span>
    <span class="quick-view__skeleton-line" style="--w: 100%; --h: 3.25rem"></span>
  </div>
</div>`;

class QuickViewDialog extends DialogComponent {
  /** @type {AbortController | null} */
  #request = null;
  /** @type {Animation | null} */
  #resize = null;

  mount() {
    super.mount();
    this.listen(document, CartUpdateEvent.eventName, (event) => {
      if (event.detail.source === 'quick-add') this.close();
    });
    this.listen(this, 'click', (event) => {
      const link = /** @type {Element} */ (event.target).closest('a[data-sibling-link]');
      if (!(link instanceof HTMLAnchorElement) || link.hasAttribute('aria-current')) return;
      event.preventDefault();
      this.#load(link.href);
    });
  }

  /**
   * @param {string} productUrl
   * @param {HTMLElement} opener
   */
  show(productUrl, opener) {
    // Open at about the final size (a placeholder of the same layout), so the
    // dialog doesn't open small and jump when the product arrives.
    this.refs.content.innerHTML = SKELETON;
    this.open(opener);
    this.#load(productUrl);
  }

  /**
   * Put new content in without a jump: the dialog keeps its height and
   * scroll position for a moment, then eases to the new height while the
   * content fades in.
   * @param {Node[]} nodes
   * @param {{ keepScroll?: boolean }} [options]
   */
  #swap(nodes, { keepScroll = false } = {}) {
    const content = this.refs.content;
    const dialog = /** @type {HTMLElement} */ (this.refs.dialog);
    const from = dialog.getBoundingClientRect().height;
    const scroll = dialog.scrollTop;

    this.#resize?.cancel();
    content.replaceChildren(...nodes);
    dialog.scrollTop = keepScroll ? scroll : 0;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const to = dialog.getBoundingClientRect().height;
    if (from > 0 && Math.abs(to - from) > 1) {
      this.#resize = dialog.animate([{ height: `${from}px` }, { height: `${to}px` }], {
        duration: 320,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      });
    }
    content.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
  }

  /** @param {string} productUrl */
  async #load(productUrl) {
    const content = this.refs.content;
    this.#request?.abort();
    this.#request = new AbortController();

    const first = !!content.querySelector('.quick-view__skeleton');
    content.setAttribute('aria-busy', 'true');
    try {
      const html = await fetchSection('quick-view', productUrl, {
        signal: this.#request.signal,
        // Stock changes: always ask for the product as it is now.
        useCache: false,
      });
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const view = doc.querySelector('[data-quick-view-content]');
      if (!view) throw new Error('Quick view content missing');
      this.#swap([document.importNode(view, true)], { keepScroll: !first });
      this.dispatchEvent(new ContentUpdateEvent({ root: content }));
      /** @type {HTMLElement | null} */ (content.querySelector('h2, [tabindex="-1"]'))?.focus({ preventScroll: true });
    } catch (error) {
      if (/** @type {Error} */ (error).name !== 'AbortError') {
        const message = document.createElement('p');
        message.className = 'quick-view__error';
        message.textContent = t('networkError');
        this.#swap([message]);
      }
    } finally {
      content.removeAttribute('aria-busy');
    }
  }
}

class QuickViewButton extends Component {
  mount() {
    const button = this.querySelector('button');
    if (!button) return;
    this.listen(button, 'click', () => {
      const dialog = /** @type {QuickViewDialog | null} */ (document.querySelector('quick-view-dialog'));
      const url = this.dataset.productUrl;
      if (!url) return;
      if (dialog) dialog.show(url, button);
      else window.location.assign(url);
    });
  }
}

defineElement('quick-view-dialog', QuickViewDialog);
defineElement('quick-view-button', QuickViewButton);
