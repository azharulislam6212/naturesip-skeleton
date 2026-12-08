import { Component, defineElement } from '@theme/component';
import { CartErrorEvent, CartUpdateEvent } from '@theme/events';
import { applySections, cartSectionIds, refreshCart } from '@theme/section-renderer';
import { announce, debounce, jsonRequest, t } from '@theme/utilities';

class CartItems extends Component {
  mount() {
    const updateQuantity = debounce((/** @type {HTMLInputElement} */ input) => {
      this.#change(Number(input.dataset.line), Number(input.value));
    }, 350);

    this.listen(this, 'change', (event) => {
      const target = /** @type {HTMLInputElement} */ (event.target);
      if (target.matches('[data-line-quantity]')) updateQuantity(target);
    });

    this.listen(this, 'click', (event) => {
      const remove = /** @type {Element} */ (event.target).closest('[data-line-remove]');
      if (!remove) return;
      event.preventDefault();
      if (remove.getAttribute('aria-busy') === 'true') return;
      this.#change(Number(remove.getAttribute('data-line-remove')), 0, remove);
    });
  }

  /**
   * @param {number} line 1-based line index
   * @param {number} quantity
   * @param {Element} [trigger] Control that shows a spinner while the request runs
   */
  async #change(line, quantity, trigger) {
    this.setAttribute('aria-busy', 'true');
    trigger?.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch(`${window.Theme.routes.cartChange}.js`, jsonRequest({
        line,
        quantity,
        sections: cartSectionIds(),
        sections_url: window.location.pathname,
      }));
      const cart = await response.json();

      if (!response.ok || cart.status) {
        const message = cart.description || cart.message || t('cartError');
        // Re-render first (it would wipe the message), then show the error.
        const fresh = await refreshCart();
        this.#showError(message);
        this.dispatchEvent(new CartErrorEvent({ message, source: 'cart-items' }));
        if (fresh) this.dispatchEvent(new CartUpdateEvent({ cart: fresh, source: 'cart-items', itemCount: fresh.item_count }));
        return;
      }

      applySections(cart.sections);
      announce(quantity === 0 ? t('itemRemoved') : t('cartUpdated'));
      this.dispatchEvent(new CartUpdateEvent({ cart, source: 'cart-items', itemCount: cart.item_count }));
    } catch {
      this.#showError(t('cartError'));
    } finally {
      this.removeAttribute('aria-busy');
      trigger?.removeAttribute('aria-busy');
    }
  }

  /** @param {string} message */
  #showError(message) {
    const error = this.querySelector('[data-cart-error]');
    if (!error) return;
    error.textContent = message;
    error.removeAttribute('hidden');
  }
}

/**
 * @param {string} route Cart API route, without .js
 * @param {object} body
 * @param {string} source CartUpdateEvent source
 * @param {Element} from Element dispatching the events
 */
async function updateCart(route, body, source, from) {
  const response = await fetch(`${route}.js`, jsonRequest({
    ...body,
    sections: cartSectionIds(),
    sections_url: window.location.pathname,
  }));
  const cart = await response.json();
  if (!response.ok || cart.status) {
    const message = cart.description || cart.message || t('cartError');
    from.dispatchEvent(new CartErrorEvent({ message, source }));
    announce(message);
    const fresh = await refreshCart();
    if (fresh) from.dispatchEvent(new CartUpdateEvent({ cart: fresh, source, itemCount: fresh.item_count }));
    return;
  }
  applySections(cart.sections);
  const itemCount = cart.item_count ?? undefined;
  from.dispatchEvent(new CartUpdateEvent({ cart, source, itemCount }));
  announce(t('cartUpdated'));
}

class CartNote extends Component {
  mount() {
    const save = debounce((/** @type {string} */ note) => this.#save(note), 500);
    this.listen(this, 'input', (event) => save(/** @type {HTMLTextAreaElement} */ (event.target).value));
  }

  /** @param {string} note */
  async #save(note) {
    await fetch(`${window.Theme.routes.cartUpdate}.js`, jsonRequest({ note }));
    announce(t('noteSaved'));
  }
}

class CartGiftWrap extends Component {
  mount() {
    const { input } = this.refs;
    if (!input) return;
    this.listen(input, 'change', () => this.#toggle(/** @type {HTMLInputElement} */ (input).checked));
  }

  /** @param {boolean} add */
  async #toggle(add) {
    const { variantId, lineKey } = this.dataset;
    this.setAttribute('aria-busy', 'true');
    try {
      if (add) {
        await updateCart(window.Theme.routes.cartAdd, { items: [{ id: Number(variantId), quantity: 1 }] }, 'gift-wrap', this);
      } else if (lineKey) {
        await updateCart(window.Theme.routes.cartChange, { id: lineKey, quantity: 0 }, 'gift-wrap', this);
      }
    } catch {
      announce(t('cartError'));
    } finally {
      this.removeAttribute('aria-busy');
    }
  }
}

const RATES_POLL_DELAY = 500;
const RATES_POLL_TRIES = 20;

const ESTIMATE_FIELDS = ['country', 'province', 'zip'];

class ShippingEstimator extends Component {
  mount() {
    const { form } = this.refs;
    if (!form) return;
    this.listen(form, 'submit', (event) => {
      event.preventDefault();
      if (this.getAttribute('aria-busy') === 'true') return;
      if (!this.#validate()) return;
      this.#estimate(new FormData(/** @type {HTMLFormElement} */ (form)));
    });
    // Fixing a field clears its error; a new country clears the old results.
    this.listen(form, 'input', (event) => this.#clearField(/** @type {HTMLInputElement} */ (event.target).name));
    this.listen(form, 'change', (event) => {
      const name = /** @type {HTMLInputElement} */ (event.target).name;
      this.#clearField(name);
      if (name === 'country') {
        this.#clearField('province');
        this.refs.results?.replaceChildren();
      }
    });
  }

  /** @param {string} name */
  #field(name) {
    const form = /** @type {HTMLFormElement} */ (this.refs.form);
    const field = form.elements.namedItem(name);
    return field instanceof HTMLInputElement || field instanceof HTMLSelectElement ? field : null;
  }

  /**
   * Show a message under a field (an element with data-error-for="name").
   * @param {string} name
   * @param {string} message
   * @returns {boolean} Whether the field had a place for it
   */
  #setFieldError(name, message) {
    const field = this.#field(name);
    const output = this.querySelector(`[data-error-for="${name}"]`);
    if (!field || !output) return false;
    field.setAttribute('aria-invalid', 'true');
    output.textContent = message;
    output.removeAttribute('hidden');
    return true;
  }

  /** @param {string} name */
  #clearField(name) {
    if (!ESTIMATE_FIELDS.includes(name)) return;
    this.#field(name)?.removeAttribute('aria-invalid');
    const output = this.querySelector(`[data-error-for="${name}"]`);
    if (output) {
      output.textContent = '';
      output.setAttribute('hidden', '');
    }
  }

  /** Check the address before asking Shopify; focus the first problem. */
  #validate() {
    for (const name of ESTIMATE_FIELDS) this.#clearField(name);
    /** @type {string[]} */
    const invalid = [];
    const country = this.#field('country');
    if (country && !country.value) {
      this.#setFieldError('country', t('estimateCountryRequired'));
      invalid.push('country');
    }
    const province = this.#field('province');
    if (province && !province.disabled && province.required && !province.value) {
      this.#setFieldError('province', t('estimateProvinceRequired'));
      invalid.push('province');
    }
    const zip = this.#field('zip');
    if (zip && zip.value.trim().length > 12) {
      this.#setFieldError('zip', t('estimateZipInvalid'));
      invalid.push('zip');
    }
    if (invalid.length) {
      this.#field(invalid[0])?.focus();
      this.refs.results?.replaceChildren();
      return false;
    }
    return true;
  }

  /** @param {FormData} data */
  async #estimate(data) {
    const params = new URLSearchParams();
    for (const key of ['country', 'province', 'zip']) {
      params.set(`shipping_address[${key}]`, String(data.get(key) ?? ''));
    }

    this.setAttribute('aria-busy', 'true');
    const cartUrl = window.Theme.routes.cart;
    try {
      const prepare = await fetch(`${cartUrl}/prepare_shipping_rates.json?${params}`, { method: 'POST' });
      if (!prepare.ok) {
        this.#showErrors(await prepare.json());
        return;
      }
      for (let attempt = 0; attempt < RATES_POLL_TRIES; attempt += 1) {
        const response = await fetch(`${cartUrl}/async_shipping_rates.json?${params}`);
        const result = await response.json();
        if (!response.ok) {
          this.#showErrors(result);
          return;
        }
        if (result?.shipping_rates) {
          this.#showRates(result.shipping_rates);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, RATES_POLL_DELAY));
      }
      this.#showErrors({});
    } catch {
      this.#showErrors({});
    } finally {
      this.removeAttribute('aria-busy');
    }
  }

  /** @param {{ name: string, price: string, currency: string }[]} rates */
  #showRates(rates) {
    const { results } = this.refs;
    if (!rates.length) {
      results.replaceChildren(Object.assign(document.createElement('p'), { textContent: t('shippingRatesNone') }));
      return;
    }
    const heading = document.createElement('p');
    heading.textContent = rates.length === 1 ? t('shippingRatesOne') : t('shippingRatesOther', { count: rates.length });
    const list = document.createElement('ul');
    list.className = 'cart-estimator__rates';
    for (const rate of rates) {
      const item = document.createElement('li');
      const price = new Intl.NumberFormat(document.documentElement.lang || undefined, {
        style: 'currency',
        currency: rate.currency,
      }).format(Number(rate.price));
      item.append(Object.assign(document.createElement('span'), { textContent: rate.name }));
      item.append(Object.assign(document.createElement('strong'), { textContent: price }));
      list.append(item);
    }
    results.replaceChildren(heading, list);
  }

  /**
   * Shopify's errors, per field (e.g. { zip: ['is not valid for Bangladesh'] }).
   * Each goes under its field when the form has a place for it, labelled with
   * the field's own label; the rest are listed in the results.
   * @param {Record<string, string[] | string>} errors
   */
  #showErrors(errors) {
    /** @type {string[]} */
    const general = [];
    /** @type {string | null} */
    let first = null;
    for (const [name, value] of Object.entries(errors ?? {})) {
      const messages = (Array.isArray(value) ? value : [value]).filter(Boolean).map(String);
      if (!messages.length) continue;
      const field = this.#field(name);
      const label = (field?.labels?.[0]?.textContent ?? name).trim();
      const text = messages.map((message) => `${label} ${message}`).join('. ');
      if (this.#setFieldError(name, text)) first ??= name;
      else general.push(text);
    }

    if (first && !general.length) {
      this.refs.results.replaceChildren();
      this.#field(first)?.focus();
      return;
    }
    const error = document.createElement('p');
    error.className = 'cart-estimator__error';
    error.setAttribute('role', 'alert');
    error.textContent = general.length ? general.join('. ') : t('cartError');
    this.refs.results.replaceChildren(error);
    if (first) this.#field(first)?.focus();
  }
}

defineElement('cart-items', CartItems);
defineElement('cart-note', CartNote);
defineElement('cart-gift-wrap', CartGiftWrap);
defineElement('shipping-estimator', ShippingEstimator);
