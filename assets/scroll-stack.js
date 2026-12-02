import { Component, defineElement } from '@theme/component';

const STAGGER = 0.5;
const FLIGHT = 1.6;

/** @param {number} value */
const clamp = (value) => Math.min(1, Math.max(0, value));

/** @param {number} t */
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

class ScrollStack extends Component {
  /** @type {HTMLElement[]} */
  #cards = [];
  #frame = 0;

  get #duration() {
    return Math.max(0, this.#cards.length - 2) * STAGGER + FLIGHT;
  }

  mount() {
    this.#cards = [...this.querySelectorAll('.stack-card')];
    this.#cards.forEach((card, index) => {
      card.style.zIndex = String(this.#cards.length - index);
      card.style.setProperty('--spin', `${((index * 47) % 41) - 20}deg`);
    });
    this.style.setProperty('--stack-steps', String(Math.max(0, this.#cards.length - 1)));

    this.listen(window, 'scroll', () => this.#schedule(), { passive: true });
    this.listen(window, 'resize', () => this.#schedule());
    this.listen(document, 'shopify:block:select', (event) => this.#reveal(/** @type {Element} */ (event.target)));
    this.#update();
  }

  unmount() {
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
  }

  #schedule() {
    if (this.#frame) return;
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0;
      this.#update();
    });
  }

  get #range() {
    return this.offsetHeight - window.innerHeight;
  }

  #update() {
    if (this.#cards.length < 2) return;
    const range = this.#range;
    const time = (range > 0 ? clamp(-this.getBoundingClientRect().top / range) : 0) * this.#duration;

    this.#cards.slice(0, -1).forEach((card, index) => {
      card.style.setProperty('--fly', ease(clamp((time - index * STAGGER) / FLIGHT)).toFixed(4));
    });
  }

  /** @param {Element} target */
  #reveal(target) {
    const index = this.#cards.findIndex((card) => card.contains(target));
    if (index < 1) return;
    const top = this.getBoundingClientRect().top + window.scrollY;
    const progress = Math.min(1, ((index - 1) * STAGGER + FLIGHT) / this.#duration);
    window.scrollTo({ top: top + this.#range * progress, behavior: 'instant' });
  }
}

defineElement('scroll-stack', ScrollStack);
