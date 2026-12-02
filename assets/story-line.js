import { Component, defineElement } from '@theme/component';

/** @param {number} value */
const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));

class StoryLine extends Component {
  /** @type {ResizeObserver | null} */
  #resizeObserver = null;
  /** @type {{ element: HTMLElement, start: number, width: number }[]} */
  #panels = [];
  #frame = 0;
  #distance = 0;
  #intro = 0;
  #viewport = 0;
  #direction = -1;

  get #length() {
    return Number(getComputedStyle(this).getPropertyValue('--story-length')) || 1;
  }

  mount() {
    this.#resizeObserver = new ResizeObserver(() => this.#measure());
    this.#resizeObserver.observe(this.refs.track);
    this.#resizeObserver.observe(this.refs.stage);

    this.listen(window, 'scroll', () => this.#schedule(), { passive: true });
    this.listen(document, 'shopify:block:select', (event) => this.#reveal(/** @type {Element} */ (event.target)));
    this.#measure();
  }

  unmount() {
    this.#resizeObserver?.disconnect();
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
  }

  #measure() {
    const { track, stage } = this.refs;
    this.#viewport = stage.clientWidth;
    this.#direction = getComputedStyle(this).direction === 'rtl' ? 1 : -1;
    this.#distance = Math.max(0, track.scrollWidth - this.#viewport);
    this.#intro = track.querySelector(':scope > .story-intro') ? window.innerHeight : 0;
    this.#panels = [...track.querySelectorAll(':scope > .story-panel')].map((element) => ({
      element: /** @type {HTMLElement} */ (element),
      start: /** @type {HTMLElement} */ (element).offsetLeft,
      width: /** @type {HTMLElement} */ (element).offsetWidth,
    }));
    this.style.setProperty('--story-scroll', `${Math.round(this.#intro + this.#distance * this.#length)}px`);
    this.#update();
  }

  #schedule() {
    if (this.#frame) return;
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0;
      this.#update();
    });
  }

  #update() {
    const box = this.getBoundingClientRect();
    const scrolled = Math.max(0, -box.top);
    const intro = this.#intro ? clamp(scrolled / (this.#intro * 0.65)) : 1;
    const x = clamp((scrolled - this.#intro) / this.#length, 0, this.#distance);

    this.style.setProperty('--story-intro', intro.toFixed(4));
    this.refs.track.style.transform = `translate3d(${(this.#direction * x).toFixed(2)}px, 0, 0)`;

    const progress = this.#distance ? x / this.#distance : 1;
    const focus = x + this.#viewport * (0.5 + progress * 0.5);
    for (const { element, start, width } of this.#panels) {
      element.style.setProperty('--story-fill', clamp((focus - start) / width).toFixed(4));
      element.toggleAttribute('data-reached', focus >= start);
    }
  }

  /** @param {Element} target */
  #reveal(target) {
    const panel = this.#panels.find(({ element }) => element.contains(target));
    if (!panel) return;
    const top = this.getBoundingClientRect().top + window.scrollY;
    const offset = panel.element.classList.contains('story-intro') ? this.#intro : this.#intro + panel.start * this.#length;
    window.scrollTo({ top: top + Math.min(offset, this.#intro + this.#distance * this.#length), behavior: 'instant' });
  }
}

defineElement('story-line', StoryLine);
