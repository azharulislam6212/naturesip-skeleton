import { Component, defineElement } from '@theme/component';
import { DialogComponent } from '@theme/dialog';
import { fetchSection } from '@theme/section-renderer';
import { CartUpdateEvent, ContentUpdateEvent } from '@theme/events';
import { t } from '@theme/utilities';

class QuickViewDialog extends DialogComponent {
  /** @type {AbortController | null} */
  #request = null;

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
    this.refs.content.replaceChildren();
    this.open(opener);
    this.#load(productUrl);
  }

  /** @param {string} productUrl */
  async #load(productUrl) {
    const content = this.refs.content;
    this.#request?.abort();
    this.#request = new AbortController();

    content.setAttribute('aria-busy', 'true');
    try {
      const html = await fetchSection('quick-view', productUrl, {
        signal: this.#request.signal,
        // Stock changes: always ask for the product as it is now.
        useCache: false,
      });
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const view = doc.querySelector('[data-quick-view-content]');
      content.replaceChildren(...(view ? [document.importNode(view, true)] : []));
      this.dispatchEvent(new ContentUpdateEvent({ root: content }));
      content.querySelector('h2, [tabindex="-1"]')?.focus();
    } catch (error) {
      if (/** @type {Error} */ (error).name !== 'AbortError') content.textContent = t('networkError');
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
