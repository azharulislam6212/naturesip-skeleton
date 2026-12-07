import { Component, defineElement } from '@theme/component';
import { prefersReducedMotion } from '@theme/utilities';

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

    // Mobile: the sticky button scrolls back up to the main product's options and buy buttons.
    // Delegated, because variant changes re-render the bar's inner markup.
    this.listen(this, 'click', (event) => {
      if (!(event.target instanceof Element) || !event.target.closest('.product-sticky__jump')) return;
      const jumpTarget = section.querySelector('.product .variant-picker') || target;
      jumpTarget.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    });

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
