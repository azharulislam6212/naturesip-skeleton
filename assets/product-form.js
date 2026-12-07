import { Component, defineElement } from '@theme/component';
import { CartErrorEvent, CartUpdateEvent, VariantChangeEvent } from '@theme/events';
import { applySections, cartSectionIds } from '@theme/section-renderer';
import { announce, t } from '@theme/utilities';

class ProductForm extends Component {
  mount() {
    const form = this.querySelector('form');
    if (!form) return;

    this.listen(form, 'submit', (event) => {
      event.preventDefault();
      this.#submit(form);
    });

    this.listen(form, 'change', (event) => {
      const input = /** @type {HTMLInputElement} */ (event.target);
      // A new quantity is a new attempt: drop the last add-to-cart error.
      if (input.name === 'quantity') this.#setError('');
      if (input.name !== 'selling_plan' || !input.dataset.cta) return;
      const submit = form.querySelector('[type="submit"]:not([data-unavailable]) .button__label');
      if (submit) submit.textContent = input.dataset.cta;
    });

    this.listen(document, VariantChangeEvent.eventName, (event) => {
      if (event.detail.sectionId !== this.dataset.sectionId) return;
      const idInput = /** @type {HTMLInputElement | null} */ (form.querySelector('input[name="id"]'));
      if (idInput && event.detail.variant) idInput.value = String(event.detail.variant.id);
    });
  }

  /** @param {HTMLFormElement} form */
  async #submit(form) {
    const submit = /** @type {HTMLButtonElement | null} */ (form.querySelector('[type="submit"]'));
    if (submit?.getAttribute('aria-disabled') === 'true') return;

    this.#setError('');
    submit?.setAttribute('aria-busy', 'true');
    submit?.setAttribute('aria-disabled', 'true');

    const body = new FormData(form);
    const isDrawer = window.Theme.settings.cartType === 'drawer';
    if (isDrawer) {
      body.append('sections', cartSectionIds().join(','));
      body.append('sections_url', window.location.pathname);
    }

    try {
      const response = await fetch(`${window.Theme.routes.cartAdd}.js`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body,
      });
      const result = await response.json();

      if (!response.ok || result.status) {
        const message = result.description || result.message || t('cartError');
        this.#setError(message);
        this.dispatchEvent(new CartErrorEvent({ message, source: 'product-form' }));
        return;
      }

      if (!isDrawer) {
        window.location.href = window.Theme.routes.cart;
        return;
      }

      applySections(result.sections);
      this.#updateInCart(result);
      announce(t('addedToCart'));
      const source = this.closest('[data-quick-view]') ? 'quick-add' : 'product-form';
      this.dispatchEvent(new CartUpdateEvent({ cart: result, source, itemCount: -1 }));
    } catch {
      this.#setError(t('cartError'));
    } finally {
      submit?.removeAttribute('aria-busy');
      submit?.setAttribute('aria-disabled', submit.hasAttribute('data-unavailable') ? 'true' : 'false');
    }
  }

  /**
   * Refresh the "X in cart" note for the variant just added. The add response
   * carries the line's new total quantity.
   * @param {{ variant_id?: number, quantity?: number }} item
   */
  #updateInCart(item) {
    if (!item.variant_id || !item.quantity) return;
    for (const note of document.querySelectorAll(`[data-in-cart][data-variant-id="${item.variant_id}"]`)) {
      const template = note.getAttribute('data-template') ?? '';
      note.textContent = template.replace('[quantity]', String(item.quantity));
      note.removeAttribute('hidden');
      note.parentElement?.removeAttribute('hidden');
    }
  }

  /** @param {string} message */
  #setError(message) {
    const error = this.refs.error;
    if (!error) return;
    (this.refs.errorText ?? error).textContent = message;
    error.toggleAttribute('hidden', !message);
  }
}

defineElement('product-form', ProductForm);
