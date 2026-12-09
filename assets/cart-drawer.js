import { defineElement } from '@theme/component';
import { DialogComponent } from '@theme/dialog';
import { CartUpdateEvent, ContentUpdateEvent } from '@theme/events';
import { applySections, cartSectionIds } from '@theme/section-renderer';
import { announce, jsonRequest, t } from '@theme/utilities';

const PROGRESS_KEY = 'cart-drawer:progress-collapsed';

/**
 * @typedef {{ code: string, applicable: boolean }} DiscountCode
 * @typedef {{ discount_codes?: DiscountCode[], item_count: number, sections?: Record<string, string> }} Cart
 */

class CartDrawer extends DialogComponent {
  /** Milestone discount states already tried, so a refused code is not retried in a loop. */
  #discountTried = new Set();
  #discountBusy = false;
  /** Footer panel the shopper has open ('shipping', 'discount', 'note'); '' when none. */
  #panel = '';
  /** Upsell request already loaded (product + cart products). */
  #upsellKey = '';
  /** @type {AbortController | null} */
  #upsellRequest = null;

  mount() {
    super.mount();
    this.listen(document, CartUpdateEvent.eventName, (event) => {
      // Not on the cart page: the cart there updates in place instead.
      if (document.body.classList.contains('template-cart')) return;
      if (event.detail.source === 'product-form' || event.detail.source === 'quick-add') this.open();
    });

    // The section is re-rendered (morphed) after every cart change: put the
    // UI state back and keep focus inside the open drawer.
    this.listen(document, ContentUpdateEvent.eventName, (event) => {
      if (!(event.target instanceof Node) || !event.target.contains(this)) return;
      this.#syncProgress();
      this.#applyPanel();
      this.#keepFocus();
      this.#syncDiscount();
      this.#loadUpsell();
    });

    this.listen(this, 'click', (event) => {
      const target = /** @type {Element} */ (event.target);

      const progress = target.closest('[data-cart-progress-toggle]');
      if (progress) this.#setProgressCollapsed(progress.getAttribute('aria-expanded') === 'true');

      const opener = target.closest('button[data-panel-open]');
      if (opener) {
        const name = opener.getAttribute('data-panel-open') ?? '';
        this.#setPanel(this.#panel === name ? '' : name);
      }

      if (target.closest('[data-panel-close]')) this.#setPanel('');

      const promo = target.closest('[data-discount-promo]');
      if (promo) {
        const form = /** @type {HTMLFormElement | null} */ (this.querySelector('[data-discount-form]'));
        const field = /** @type {HTMLInputElement | null} */ (form?.querySelector('input[name="discount"]'));
        if (form && field) {
          field.value = promo.getAttribute('data-discount-promo') ?? '';
          this.#applyCode(form);
        }
      }

      const remove = target.closest('[data-discount-remove]');
      if (remove) this.#removeCode(remove.getAttribute('data-discount-remove') ?? '');
    });

    this.listen(this, 'submit', (event) => {
      const form = /** @type {HTMLFormElement} */ (event.target);
      if (form.matches('[data-discount-form]')) {
        event.preventDefault();
        this.#applyCode(form);
        return;
      }
      if (form.id !== 'CartForm-drawer') return;
      const button = /** @type {SubmitEvent} */ (event).submitter;
      if (!button || button.getAttribute('aria-busy') === 'true') return;
      // Stop double submits while the browser leaves for checkout.
      button.setAttribute('aria-busy', 'true');
      window.addEventListener('pageshow', () => button.removeAttribute('aria-busy'), { once: true });
    });

    // Escape closes an open panel first, not the whole drawer. The capture
    // listener runs before the dialog's own cancel handler.
    if (this.dialog) {
      this.listen(
        this.dialog,
        'cancel',
        (event) => {
          if (!this.#panel) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          this.#setPanel('');
        },
        { capture: true }
      );
    }

    this.#syncProgress();
    this.#syncDiscount();
  }

  afterOpen() {
    this.#syncProgress();
    this.#loadUpsell();
    this.dialog.querySelector('[ref="close"]')?.focus();
  }

  async close() {
    this.#setPanel('', false);
    await super.close();
  }

  /* ---------- Reward progress ---------- */

  /** @param {boolean} collapsed */
  #setProgressCollapsed(collapsed) {
    try {
      if (collapsed) sessionStorage.setItem(PROGRESS_KEY, '1');
      else sessionStorage.removeItem(PROGRESS_KEY);
    } catch {
      // Storage can be blocked; the state then lasts until the next re-render.
    }
    this.#applyProgress(collapsed);
  }

  #syncProgress() {
    let collapsed = false;
    try {
      collapsed = sessionStorage.getItem(PROGRESS_KEY) === '1';
    } catch {
      collapsed = this.querySelector('[data-cart-progress-toggle]')?.getAttribute('aria-expanded') === 'false';
    }
    this.#applyProgress(collapsed);
  }

  /** @param {boolean} collapsed */
  #applyProgress(collapsed) {
    const toggle = this.querySelector('[data-cart-progress-toggle]');
    if (!toggle) return;
    const panel = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    toggle.setAttribute('aria-expanded', String(!collapsed));
    panel?.toggleAttribute('hidden', collapsed);
  }

  /* ---------- Footer panels ---------- */

  /**
   * @param {string} name Panel to open; '' closes.
   * @param {boolean} [moveFocus]
   */
  #setPanel(name, moveFocus = true) {
    const previous = this.#panel;
    this.#panel = name && this.querySelector(`[data-panel="${name}"]`) ? name : '';
    this.#applyPanel();
    if (!moveFocus) return;
    if (this.#panel) {
      const title = /** @type {HTMLElement | null} */ (this.querySelector(`[data-panel="${this.#panel}"] .cart-panel__title`));
      title?.focus({ preventScroll: true });
    } else if (previous) {
      const tab = /** @type {HTMLElement | null} */ (this.querySelector(`button[data-panel-open="${previous}"]`));
      tab?.focus({ preventScroll: true });
    }
  }

  #applyPanel() {
    if (this.#panel && !this.querySelector(`[data-panel="${this.#panel}"]`)) this.#panel = '';
    // Not `data-panel-open`: that marks the tab buttons, and on the footer it
    // turned every click inside an open panel into "close the panel".
    this.querySelector('[data-cart-footer]')?.toggleAttribute('data-has-panel', Boolean(this.#panel));
    for (const panel of this.querySelectorAll('[data-panel]')) {
      const open = panel.getAttribute('data-panel') === this.#panel;
      panel.toggleAttribute('data-open', open);
      panel.toggleAttribute('inert', !open);
    }
    for (const tab of this.querySelectorAll('button[data-panel-open]')) {
      tab.setAttribute('aria-expanded', String(tab.getAttribute('data-panel-open') === this.#panel));
    }
  }

  /* ---------- Discount codes ---------- */

  /** Codes in the cart, from the discount form. */
  #codes() {
    const form = this.querySelector('[data-discount-form]');
    return (form?.getAttribute('data-discount-codes') ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
  }

  /**
   * @param {string} message
   * @param {'error' | 'success' | ''} [tone]
   */
  #discountMessage(message, tone = '') {
    const output = this.querySelector('[data-discount-message]');
    if (!output) return;
    output.textContent = message;
    output.setAttribute('data-tone', tone);
  }

  /** @param {HTMLFormElement} form */
  async #applyCode(form) {
    const input = /** @type {HTMLInputElement} */ (form.elements.namedItem('discount'));
    const code = input.value.trim();
    input.removeAttribute('aria-invalid');
    if (!code) {
      input.setAttribute('aria-invalid', 'true');
      this.#discountMessage(t('discountEmpty'), 'error');
      input.focus();
      return;
    }
    if (this.#codes().some((value) => value.toLowerCase() === code.toLowerCase())) {
      this.#discountMessage(t('discountAlready', { code }), 'error');
      return;
    }

    const button = form.querySelector('[type="submit"]');
    if (button?.getAttribute('aria-busy') === 'true') return;
    button?.setAttribute('aria-busy', 'true');
    this.#discountMessage(t('discountApplying'));
    const cart = await this.#updateCodes([...this.#codes(), code]);
    // The form was re-rendered: work with the fresh elements.
    this.querySelector('[data-discount-form] [type="submit"]')?.removeAttribute('aria-busy');
    if (!cart) return;

    const field = /** @type {HTMLInputElement | null} */ (this.querySelector('#CartDiscountCode'));
    const added = cart.discount_codes?.find((item) => item.code.toLowerCase() === code.toLowerCase());
    if (added?.applicable) {
      this.#discountMessage(t('discountCodeApplied', { code }), 'success');
      if (field) field.value = '';
    } else {
      this.#discountMessage(t('discountNotApplicable', { code }), 'error');
      if (field) {
        field.value = code;
        field.setAttribute('aria-invalid', 'true');
      }
    }
    field?.focus({ preventScroll: true });
  }

  /** @param {string} code */
  async #removeCode(code) {
    if (!code) return;
    const next = this.#codes().filter((value) => value.toLowerCase() !== code.toLowerCase());
    // A removed milestone code is the shopper's choice: do not add it back.
    const holder = /** @type {HTMLElement | null} */ (this.querySelector('[data-cart-discount]'));
    if (holder?.dataset.discountCode?.toLowerCase() === code.toLowerCase()) {
      this.#discountTried.add(`true|${next.join(',')}`);
    }
    const cart = await this.#updateCodes(next);
    if (!cart) return;
    this.#discountMessage(t('discountCodeRemoved', { code }), 'success');
    /** @type {HTMLElement | null} */ (this.querySelector('#CartDiscountCode'))?.focus({ preventScroll: true });
  }

  /**
   * Replace the cart's discount codes and re-render the cart sections.
   * @param {string[]} codes
   * @returns {Promise<Cart | null>}
   */
  async #updateCodes(codes) {
    this.querySelector('cart-items')?.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch(
        `${window.Theme.routes.cartUpdate}.js`,
        jsonRequest({ discount: codes.join(','), sections: cartSectionIds(), sections_url: window.location.pathname })
      );
      const cart = await response.json();
      if (!response.ok || cart.status) throw new Error(cart.description || cart.message);
      applySections(cart.sections);
      this.dispatchEvent(new CartUpdateEvent({ cart, source: 'cart-discount', itemCount: cart.item_count }));
      return cart;
    } catch {
      this.#discountMessage(t('discountError'), 'error');
      announce(t('discountError'));
      return null;
    } finally {
      this.querySelector('cart-items')?.removeAttribute('aria-busy');
    }
  }

  /**
   * Keep the milestone discount code in step with the cart: add it once the
   * cart reaches the milestone, take it off when it drops below. Other codes
   * the shopper entered are kept.
   */
  async #syncDiscount() {
    const holder = /** @type {HTMLElement | null} */ (this.querySelector('[data-cart-discount]'));
    if (!holder || this.#discountBusy) return;

    const code = holder.dataset.discountCode ?? '';
    const eligible = holder.dataset.discountEligible === 'true';
    const codes = (holder.dataset.discountCodes ?? '').split(',').map((value) => value.trim()).filter(Boolean);
    const same = (/** @type {string} */ value) => value.toLowerCase() === code.toLowerCase();
    const applied = codes.some(same);

    let next;
    if (eligible && !applied) next = [...codes, code];
    else if (!eligible && applied) next = codes.filter((value) => !same(value));
    else return;

    const state = `${eligible}|${codes.join(',')}`;
    if (this.#discountTried.has(state)) return;
    this.#discountTried.add(state);

    this.#discountBusy = true;
    try {
      const cart = await this.#updateCodes(next);
      if (cart) announce(t(eligible ? 'discountApplied' : 'discountRemoved', { code }));
    } finally {
      this.#discountBusy = false;
    }
  }

  /* ---------- Upsell ---------- */

  /**
   * Load "Complete your order" (sections/cart-upsell.liquid) through the
   * recommendations endpoint, and again whenever the cart's products change.
   */
  async #loadUpsell() {
    const holder = /** @type {HTMLElement | null} */ (this.querySelector('[data-upsell]'));
    const content = holder?.querySelector('[data-upsell-content]');
    if (!holder || !content || !this.isOpen) return;
    const { url, key } = holder.dataset;
    if (!url || !key || key === this.#upsellKey) return;
    this.#upsellKey = key;

    this.#upsellRequest?.abort();
    const request = new AbortController();
    this.#upsellRequest = request;
    const products = (holder.dataset.products ?? '').split(',').filter(Boolean);
    const intent = holder.dataset.intent === 'related' ? 'related' : 'complementary';
    const limit = 10;

    /** Recommendations (Search & Discovery) for one product, as a parsed carousel. */
    const fetchFor = async (/** @type {string} */ productId, /** @type {string} */ wanted) => {
      const response = await fetch(`${url}&product_id=${encodeURIComponent(productId)}&intent=${wanted}`, {
        signal: request.signal,
      });
      if (!response.ok) throw new Error(String(response.status));
      const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
      return doc.querySelector('.cart-upsell [data-has-products]');
    };

    try {
      // The chosen kind first, for every cart product; with complementary,
      // Shopify's related products fill in after them (complementary ones
      // exist only where they were set up in Search & Discovery). A product
      // whose request fails is skipped, not the whole carousel.
      const intents = intent === 'complementary' ? ['complementary', 'related'] : ['related'];
      const requests = intents.flatMap((wanted) => products.map((id) => fetchFor(id, wanted)));
      const results = await Promise.allSettled(requests);
      if (request.signal.aborted) return;
      /** @param {number} group */
      const carouselsOf = (group) =>
        results
          .slice(group * products.length, (group + 1) * products.length)
          .flatMap((result) => (result.status === 'fulfilled' && result.value ? [result.value] : []));
      const groups = intents.map((_, group) => carouselsOf(group)).filter((group) => group.length);
      if (!groups.length && results.every((result) => result.status === 'rejected')) throw new Error('upsell');
      const fresh = groups.length ? this.#mergeUpsell(groups, limit) : null;
      content.replaceChildren(...(fresh ? [document.importNode(fresh, true)] : []));
      holder.toggleAttribute('hidden', !fresh);
    } catch (error) {
      if (/** @type {Error} */ (error).name === 'AbortError') return;
      // No upsell is better than a broken one; try again on the next change.
      this.#upsellKey = '';
      holder.setAttribute('hidden', '');
    }
  }

  /**
   * One carousel from several: the first one's markup, with their cards group
   * by group (complementary before related), and within a group in turn
   * (round robin, so each cart product is represented), without duplicates,
   * up to the limit.
   * @param {Element[][]} groups
   * @param {number} limit
   */
  #mergeUpsell(groups, limit) {
    const base = groups[0][0];
    const track = base.querySelector('.slider__track');
    if (!track) return base;
    /** @type {Element[]} */
    const slides = [];
    const seen = new Set();
    for (const carousels of groups) {
      const lists = carousels.map((carousel) => [...carousel.querySelectorAll('.slider__slide[data-product-id]')]);
      for (let index = 0; slides.length < limit && lists.some((list) => index < list.length); index += 1) {
        for (const list of lists) {
          const slide = list[index];
          const id = slide?.getAttribute('data-product-id');
          if (!slide || !id || seen.has(id) || slides.length >= limit) continue;
          seen.add(id);
          slides.push(slide);
        }
      }
    }
    if (!slides.length) return null;
    track.replaceChildren(...slides);
    // Arrows are rendered for 2+ cards; the merge can leave one.
    if (slides.length < 2) base.querySelector('.cart-carousel__arrows')?.remove();
    return base;
  }

  /* ---------- Focus ---------- */

  /** When the focused control was removed by a re-render, move focus to a sensible place. */
  #keepFocus() {
    if (!this.isOpen) return;
    const active = document.activeElement;
    if (active && active !== document.body && this.dialog.contains(active)) return;
    const target =
      this.dialog.querySelector('.cart-drawer-item__title') ??
      this.dialog.querySelector('.cart-empty a, .cart-empty button') ??
      this.dialog.querySelector('[ref="close"]');
    /** @type {HTMLElement | null} */ (target)?.focus({ preventScroll: true });
  }
}

defineElement('cart-drawer', CartDrawer);
