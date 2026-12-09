import { Component, defineElement } from '@theme/component';
import { CartErrorEvent, CartUpdateEvent, VariantChangeEvent } from '@theme/events';
import { applySections, cartSectionIds, refreshCart } from '@theme/section-renderer';
import { announce, t } from '@theme/utilities';

class ProductForm extends Component {
  /** The current form. A variant change re-renders the buy buttons, which can
   * swap the <form> element, so it is never cached. */
  get form() {
    return /** @type {HTMLFormElement | null} */ (this.querySelector('form'));
  }

  mount() {
    if (!this.form) return;

    // Listen on the element itself (submit and change bubble), not on the
    // form: a replaced form would otherwise submit natively and leave for
    // the cart page instead of opening the drawer.
    this.listen(this, 'submit', (event) => {
      const form = /** @type {HTMLFormElement} */ (event.target);
      if (!(form instanceof HTMLFormElement) || form.closest('product-form') !== this) return;
      event.preventDefault();
      this.#submit(form);
    });

    this.listen(this, 'change', (event) => {
      const form = this.form;
      if (!form) return;
      const input = /** @type {HTMLInputElement} */ (event.target);
      // A new quantity is a new attempt: drop the last add-to-cart error.
      if (input.name === 'quantity') this.#setError('');
      if (input.name !== 'selling_plan' || !input.dataset.cta) return;
      const submit = form.querySelector('[type="submit"]:not([data-unavailable]) .button__label');
      if (submit) submit.textContent = input.dataset.cta;
    });

    // The cart changed somewhere else (drawer, cart page, gift wrap): keep the
    // "X in cart" note true, and drop an error the change may have made stale.
    this.listen(document, CartUpdateEvent.eventName, (event) => {
      const { cart, source } = event.detail;
      if (source === 'product-form' || source === 'quick-add') return;
      if (!cart || typeof cart.item_count !== 'number' || !Array.isArray(cart.items)) return;
      const form = this.form;
      if (!form) return;
      const variantId = Number(new FormData(form).get('id'));
      if (!variantId) return;
      this.#updateInCart({ variant_id: variantId, quantity: this.#quantityIn(cart, variantId) });
      this.#setError('');
    });

    this.listen(document, VariantChangeEvent.eventName, (event) => {
      if (event.detail.sectionId !== this.dataset.sectionId) return;
      const idInput = /** @type {HTMLInputElement | null} */ (this.form?.querySelector('input[name="id"]'));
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
    const variantId = Number(body.get('id'));
    const inCartBefore = this.#inCart(variantId);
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
        if (isDrawer) {
          // Stock in a cart is not reserved, so a variant can look available
          // while this shopper already holds the last ones: say so.
          const quantity = await this.#resync(variantId, inCartBefore);
          if (quantity) this.#setError(`${message} ${t('alreadyInCart', { quantity })}`);
        }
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
   * After a refused add, bring the page back in line with the real cart.
   * Shopify fills the line up to the stock left before refusing, so the add
   * may have partly gone through: then the drawer opens on the new quantity,
   * and the error stays on the form.
   * @param {number} variantId
   * @param {number | null} inCartBefore Quantity of the variant in the cart before the add, if known
   * @returns {Promise<number | null>} The variant's quantity in the cart now
   */
  async #resync(variantId, inCartBefore) {
    const cart = await refreshCart();
    if (!cart) return null;
    const quantity = this.#quantityIn(cart, variantId);
    this.#updateInCart({ variant_id: variantId, quantity });
    if (inCartBefore === null || quantity === inCartBefore) return quantity;
    const source = this.closest('[data-quick-view]') ? 'quick-add' : 'product-form';
    this.dispatchEvent(new CartUpdateEvent({ cart, source, itemCount: cart.item_count }));
    return quantity;
  }

  /**
   * Total quantity of a variant across the cart's lines.
   * @param {{ items?: { variant_id: number, quantity: number }[] }} cart
   * @param {number} variantId
   */
  #quantityIn(cart, variantId) {
    return (cart.items ?? [])
      .filter((item) => item.variant_id === variantId)
      .reduce((sum, item) => sum + item.quantity, 0);
  }

  /**
   * Quantity of a variant in the cart, from the "X in cart" note.
   * @param {number} variantId
   * @returns {number | null} null when the page has no note for it
   */
  #inCart(variantId) {
    const note = document.querySelector(`[data-in-cart][data-variant-id="${variantId}"]`);
    if (!note) return null;
    return Number(note.getAttribute('data-quantity') ?? 0);
  }

  /**
   * Refresh the "X in cart" note for the variant just added. The add response
   * carries the line's new total quantity.
   * @param {{ variant_id?: number, quantity?: number }} item
   */
  #updateInCart(item) {
    if (!item.variant_id || item.quantity === undefined) return;
    for (const note of document.querySelectorAll(`[data-in-cart][data-variant-id="${item.variant_id}"]`)) {
      note.setAttribute('data-quantity', String(item.quantity));
      if (item.quantity === 0) {
        note.setAttribute('hidden', '');
        continue;
      }
      const template = note.getAttribute('data-template') ?? '';
      note.textContent = template.replace('[quantity]', String(item.quantity));
      note.removeAttribute('hidden');
      note.parentElement?.removeAttribute('hidden');
    }
  }

  /** @param {string} message */
  #setError(message) {
    this.updateRefs();
    const error = this.refs.error;
    if (!error) return;
    (this.refs.errorText ?? error).textContent = message;
    error.toggleAttribute('hidden', !message);
  }
}

defineElement('product-form', ProductForm);
