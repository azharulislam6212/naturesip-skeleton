import { Component, defineElement } from '@theme/component';
import { CartErrorEvent, CartUpdateEvent, ContentUpdateEvent } from '@theme/events';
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

/**
 * Cart page discount code field (blocks/_cart-discount.liquid): applies and
 * removes codes through the Cart API and re-renders the cart sections.
 */
class CartDiscount extends Component {
  mount() {
    this.listen(this, 'submit', (event) => {
      event.preventDefault();
      this.#apply();
    });
    this.listen(this, 'click', (event) => {
      const remove = /** @type {Element} */ (event.target).closest('[data-discount-remove]');
      if (remove) this.#remove(remove.getAttribute('data-discount-remove') ?? '');
    });
  }

  get #codes() {
    return (this.dataset.codes ?? '').split(',').map((code) => code.trim()).filter(Boolean);
  }

  /**
   * @param {string} message
   * @param {'error' | 'success' | ''} [tone]
   */
  #message(message, tone = '') {
    const output = this.querySelector('[ref="message"]');
    if (!output) return;
    output.textContent = message;
    output.setAttribute('data-tone', tone);
  }

  /** @returns {HTMLInputElement | null} */
  get #input() {
    return this.querySelector('[ref="input"]');
  }

  async #apply() {
    const input = this.#input;
    if (!input) return;
    const code = input.value.trim();
    input.removeAttribute('aria-invalid');
    if (!code) {
      input.setAttribute('aria-invalid', 'true');
      this.#message(t('discountEmpty'), 'error');
      input.focus();
      return;
    }
    if (this.#codes.some((value) => value.toLowerCase() === code.toLowerCase())) {
      this.#message(t('discountAlready', { code }), 'error');
      return;
    }
    this.#message(t('discountApplying'));
    const cart = await this.#update([...this.#codes, code]);
    if (!cart) return;
    // The block was re-rendered: work with the fresh field.
    const field = this.#input;
    const added = cart.discount_codes?.find((/** @type {any} */ item) => item.code.toLowerCase() === code.toLowerCase());
    if (added?.applicable) {
      this.#message(t('discountCodeApplied', { code }), 'success');
      if (field) field.value = '';
    } else {
      this.#message(t('discountNotApplicable', { code }), 'error');
      if (field) {
        field.value = code;
        field.setAttribute('aria-invalid', 'true');
      }
    }
    field?.focus({ preventScroll: true });
  }

  /** @param {string} code */
  async #remove(code) {
    if (!code) return;
    const cart = await this.#update(this.#codes.filter((value) => value.toLowerCase() !== code.toLowerCase()));
    if (!cart) return;
    this.#message(t('discountCodeRemoved', { code }), 'success');
    this.#input?.focus({ preventScroll: true });
  }

  /**
   * @param {string[]} codes
   * @returns {Promise<any | null>}
   */
  async #update(codes) {
    if (this.getAttribute('aria-busy') === 'true') return null;
    this.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch(`${window.Theme.routes.cartUpdate}.js`, jsonRequest({
        discount: codes.join(','),
        sections: cartSectionIds(),
        sections_url: window.location.pathname,
      }));
      const cart = await response.json();
      if (!response.ok || cart.status) throw new Error(cart.description || cart.message);
      applySections(cart.sections);
      this.dispatchEvent(new CartUpdateEvent({ cart, source: 'cart-discount', itemCount: cart.item_count }));
      return cart;
    } catch {
      this.#message(t('discountError'), 'error');
      announce(t('discountError'));
      return null;
    } finally {
      this.removeAttribute('aria-busy');
    }
  }
}

const RATES_POLL_DELAY = 500;
const RATES_POLL_TRIES = 20;

const ESTIMATE_FIELDS = ['country', 'province', 'zip'];

/**
 * Format cents with a Shopify money format ("${{amount}}", "Tk {{amount}}",
 * "{{amount_with_comma_separator}} €"…), so estimates read exactly like the
 * prices Liquid rendered.
 * @param {number} cents
 * @param {string} format
 */
function formatMoney(cents, format) {
  const placeholder = /\{\{\s*(\w+)\s*\}\}/;
  const match = format.match(placeholder);
  if (!match) return (cents / 100).toFixed(2);
  /** @param {number} precision @param {string} [thousands] @param {string} [decimal] */
  const amount = (precision, thousands = ',', decimal = '.') => {
    const [whole, fraction] = (cents / 100).toFixed(precision).split('.');
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, thousands);
    return fraction ? `${grouped}${decimal}${fraction}` : grouped;
  };
  /** @type {Record<string, () => string>} */
  const styles = {
    amount: () => amount(2),
    amount_no_decimals: () => amount(0),
    amount_with_comma_separator: () => amount(2, '.', ','),
    amount_no_decimals_with_comma_separator: () => amount(0, '.', ','),
    amount_with_apostrophe_separator: () => amount(2, "'", '.'),
    amount_no_decimals_with_space_separator: () => amount(0, ' ', '.'),
    amount_with_space_separator: () => amount(2, ' ', ','),
    amount_with_period_and_space_separator: () => amount(2, ' ', '.'),
  };
  return format.replace(placeholder, (styles[match[1]] ?? styles.amount)());
}

let rateGroupCount = 0;

class ShippingEstimator extends Component {
  /** @type {Node[]} What the results area showed before any estimate. */
  #hint = [];

  get #isPicker() {
    return this.hasAttribute('data-rate-picker');
  }

  mount() {
    const { form, results } = this.refs;
    if (!form) return;
    if (results) this.#hint = [...results.childNodes].map((node) => node.cloneNode(true));

    if (this.#isPicker) {
      // Choosing a rate adds it to the Total; a re-rendered cart keeps it.
      this.listen(this, 'change', (event) => {
        const target = /** @type {HTMLInputElement} */ (event.target);
        if (target.name === 'shipping_rate') this.#applyRate();
      });
      this.listen(document, CartUpdateEvent.eventName, () => this.#applyRate());
    }
    if (this.hasAttribute('data-auto-estimate')) this.#autoEstimate();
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
        this.#resetResults();
      }
    });
  }

  /** Back to the hint (picker) or empty, and the Total without shipping. */
  #resetResults() {
    const { results } = this.refs;
    if (!results) return;
    if (this.#isPicker) {
      results.replaceChildren(...this.#hint.map((node) => node.cloneNode(true)));
      this.#applyRate();
    } else {
      results.replaceChildren();
    }
  }

  /** Rates for the shopper's own country as the page opens, when no region is needed first. */
  async #autoEstimate() {
    await customElements.whenDefined('address-form');
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    const country = this.#field('country');
    const province = this.#field('province');
    if (!country?.value) return;
    if (province && !province.disabled && province.required && !province.value) return;
    this.#estimate(new FormData(/** @type {HTMLFormElement} */ (this.refs.form)), true);
  }

  /** Show the Total plus the chosen rate (or the plain Total when none is chosen). */
  #applyRate() {
    const section = this.closest('[data-cart-section]') ?? document;
    const total = /** @type {HTMLElement | null} */ (section.querySelector('[data-cart-total]'));
    if (!total?.dataset.moneyFormat) return;
    const chosen = /** @type {HTMLInputElement | null} */ (this.querySelector('input[name="shipping_rate"]:checked'));
    const cents = Number(total.dataset.cents) + (chosen ? Number(chosen.value) : 0);
    total.textContent = formatMoney(cents, total.dataset.moneyFormat);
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
      this.#resetResults();
      return false;
    }
    return true;
  }

  /**
   * @param {FormData} data
   * @param {boolean} [silent] Page-load estimate: on failure keep the hint, show no error.
   */
  async #estimate(data, silent = false) {
    const params = new URLSearchParams();
    for (const key of ['country', 'province', 'zip']) {
      params.set(`shipping_address[${key}]`, String(data.get(key) ?? ''));
    }

    this.setAttribute('aria-busy', 'true');
    const cartUrl = window.Theme.routes.cart;
    try {
      /** @param {any} errors */
      const fail = (errors) => (silent ? this.#resetResults() : this.#showErrors(errors));
      const prepare = await fetch(`${cartUrl}/prepare_shipping_rates.json?${params}`, { method: 'POST' });
      if (!prepare.ok) {
        fail(await prepare.json().catch(() => ({})));
        return;
      }
      for (let attempt = 0; attempt < RATES_POLL_TRIES; attempt += 1) {
        const response = await fetch(`${cartUrl}/async_shipping_rates.json?${params}`);
        const result = await response.json();
        if (!response.ok) {
          fail(result);
          return;
        }
        if (result?.shipping_rates) {
          this.#showRates(result.shipping_rates);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, RATES_POLL_DELAY));
      }
      fail({});
    } catch {
      if (silent) this.#resetResults();
      else this.#showErrors({});
    } finally {
      this.removeAttribute('aria-busy');
    }
  }

  /** @param {{ name: string, price: string, currency: string }[]} rates */
  #showRates(rates) {
    const { results } = this.refs;
    if (this.#isPicker) {
      this.#showRatePicker(rates);
      return;
    }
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
   * Cart page: the rates as radio options; the cheapest starts chosen and is
   * added to the Total as an estimate. The final rate is picked at checkout.
   * @param {{ name: string, price: string, currency: string }[]} rates
   */
  #showRatePicker(rates) {
    const { results } = this.refs;
    if (!rates.length) {
      results.replaceChildren(Object.assign(document.createElement('p'), { className: 'cart-shipping__hint', textContent: t('shippingRatesNone') }));
      this.#applyRate();
      return;
    }
    const format = /** @type {HTMLElement | null} */ (document.querySelector('[data-cart-total]'))?.dataset.moneyFormat;
    const priced = rates.map((rate) => ({ name: rate.name, cents: Math.round(Number(rate.price) * 100), currency: rate.currency }));
    const cheapest = priced.reduce((best, rate, index) => (rate.cents < priced[best].cents ? index : best), 0);
    const group = `ShippingRate-${(rateGroupCount += 1)}`;

    const list = document.createElement('ul');
    list.className = 'cart-shipping__list';
    list.setAttribute('role', 'list');
    priced.forEach((rate, index) => {
      const item = document.createElement('li');
      const label = document.createElement('label');
      label.className = 'cart-shipping__option';
      const input = Object.assign(document.createElement('input'), {
        type: 'radio',
        name: 'shipping_rate',
        className: 'cart-shipping__radio',
        value: String(rate.cents),
        checked: index === cheapest,
        id: `${group}-${index}`,
      });
      const price = format
        ? formatMoney(rate.cents, format)
        : new Intl.NumberFormat(document.documentElement.lang || undefined, { style: 'currency', currency: rate.currency }).format(rate.cents / 100);
      label.append(
        input,
        Object.assign(document.createElement('span'), { className: 'cart-shipping__name', textContent: rate.name }),
        Object.assign(document.createElement('span'), { className: 'cart-shipping__price', textContent: price })
      );
      item.append(label);
      list.append(item);
    });
    results.replaceChildren(list);
    this.#applyRate();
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
      // Shopify sends either a fragment ("is not valid for Albania") or a whole
      // sentence that already names the field ("Country/region not supported").
      // Only a fragment gets the field name in front, so nothing reads twice.
      const sentences = messages.map((message) => {
        const text = message.trim();
        const named = text.toLowerCase().startsWith(label.toLowerCase());
        return !named && /^\p{Ll}/u.test(text) ? `${label} ${text}` : text;
      });
      const text = [...new Set(sentences)].join('. ');
      if (this.#setFieldError(name, text)) first ??= name;
      else general.push(text);
    }

    if (first && !general.length) {
      this.#resetResults();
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

/**
 * Cart page reward progress (blocks/_cart-progress.liquid): the chevron
 * collapses the bar. The state is shared with the cart drawer's bar and kept
 * when the cart re-renders.
 */
const PROGRESS_KEY = 'cart-drawer:progress-collapsed';

class CartProgress extends Component {
  mount() {
    this.#apply(this.#stored());
    this.listen(this, 'click', (event) => {
      const toggle = /** @type {Element} */ (event.target).closest('[data-cart-progress-toggle]');
      if (!toggle) return;
      const collapsed = toggle.getAttribute('aria-expanded') === 'true';
      try {
        if (collapsed) sessionStorage.setItem(PROGRESS_KEY, '1');
        else sessionStorage.removeItem(PROGRESS_KEY);
      } catch {
        // Storage can be blocked; the state then lasts until the next re-render.
      }
      this.#apply(collapsed);
    });
    this.listen(document, ContentUpdateEvent.eventName, (event) => {
      if (event.target instanceof Node && event.target.contains(this)) this.#apply(this.#stored());
    });
  }

  #stored() {
    try {
      return sessionStorage.getItem(PROGRESS_KEY) === '1';
    } catch {
      return this.querySelector('[data-cart-progress-toggle]')?.getAttribute('aria-expanded') === 'false';
    }
  }

  /** @param {boolean} collapsed */
  #apply(collapsed) {
    const toggle = this.querySelector('[data-cart-progress-toggle]');
    if (!toggle) return;
    toggle.setAttribute('aria-expanded', String(!collapsed));
    this.querySelector('#' + CSS.escape(toggle.getAttribute('aria-controls') ?? ''))?.toggleAttribute('hidden', collapsed);
  }
}

defineElement('cart-items', CartItems);
defineElement('cart-progress', CartProgress);
defineElement('cart-note', CartNote);
defineElement('cart-discount', CartDiscount);
defineElement('cart-gift-wrap', CartGiftWrap);
defineElement('shipping-estimator', ShippingEstimator);
