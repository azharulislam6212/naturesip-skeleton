import { Component, defineElement } from '@theme/component';

class ProductStickyBar extends Component {
  /** @type {IntersectionObserver | null} */
  #observer = null;

  /** @type {ResizeObserver | null} */
  #resize = null;

  mount() {
    const section = this.closest('[data-product-section]');
    const target = section?.querySelector('.product .buy-buttons');
    if (!target) return;

    if (!this.matches(':popover-open')) this.showPopover?.();

    this.#observer = new IntersectionObserver(([entry]) => {
      this.#toggle(!entry.isIntersecting && entry.boundingClientRect.top < 0);
    });
    this.#observer.observe(target);

    this.#resize = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--sticky-cart-height', `${this.offsetHeight}px`);
    });
    this.#resize.observe(this);
  }

  unmount() {
    this.#observer?.disconnect();
    this.#resize?.disconnect();
    this.#observer = null;
    this.#resize = null;
    this.#toggle(false);
  }

  /** @param {boolean} visible */
  #toggle(visible) {
    document.documentElement.toggleAttribute('data-sticky-cart', visible);
    this.inert = !visible;
    if (!visible) /** @type {any} */ (this.querySelector('custom-select[data-open]'))?.close(false);
  }
}

defineElement('product-sticky-bar', ProductStickyBar);
