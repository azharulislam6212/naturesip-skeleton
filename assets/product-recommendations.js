import { Component, defineElement } from '@theme/component';
import { ContentUpdateEvent } from '@theme/events';
import { isDesignMode } from '@theme/utilities';

class ProductRecommendations extends Component {
  /** @type {IntersectionObserver | null} */
  #observer = null;

  mount() {
    this.#observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      this.#observer?.disconnect();
      this.#load();
    }, { rootMargin: '0px 0px 600px 0px' });
    // While the section is hidden (data-pending) it has no size: watch its
    // place in the page (the section wrapper) instead.
    this.#observer.observe(this.#section?.hasAttribute('data-pending') ? this.#wrapper ?? this : this);
  }

  get #section() {
    return /** @type {HTMLElement | null} */ (this.closest('.section'));
  }

  get #wrapper() {
    return /** @type {HTMLElement | null} */ (this.closest('[data-recommendations-wrapper]') ?? this.closest('.shopify-section'));
  }

  unmount() {
    this.#observer?.disconnect();
  }

  async #load() {
    const url = this.dataset.url;
    if (!url) return;
    try {
      const response = await fetch(url);
      const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
      const fresh = this.id ? doc.getElementById(this.id) : doc.querySelector('product-recommendations');
      if (fresh?.querySelector('[data-has-products]') || (isDesignMode() && fresh?.children.length)) {
        this.replaceChildren(...[...fresh.childNodes].map((node) => document.importNode(node, true)));
        this.dispatchEvent(new ContentUpdateEvent({ root: this }));
        this.#reveal();
      } else {
        this.#hide();
      }
    } catch {
      this.#hide();
    }
  }

  #hide() {
    this.#wrapper?.setAttribute('hidden', '');
  }

  /** Show the section once its products are in, with a soft fade up. */
  #reveal() {
    const section = this.#section;
    if (!section?.hasAttribute('data-pending')) return;
    section.removeAttribute('data-pending');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    section.animate(
      [
        { opacity: 0, translate: '0 1.5rem' },
        { opacity: 1, translate: '0 0' },
      ],
      { duration: 500, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  }
}

defineElement('product-recommendations', ProductRecommendations);
