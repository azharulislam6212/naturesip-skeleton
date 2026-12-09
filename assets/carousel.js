import { Component, defineElement } from '@theme/component';
import { t } from '@theme/utilities';

const MOBILE_QUERY = '(max-width: 749px)';
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const SPEED = 500;
const THRESHOLD = 5;
const SHORT_SWIPE = 300;
const RESISTANCE = 0.85;
const CLONE_ATTRIBUTES = ['id', 'data-animate', 'data-animate-pending', 'data-animate-text', 'data-animate-stagger', 'data-shopify-editor-block'];
const FOCUSABLE = 'a, button, input, select, textarea, [tabindex]';
const NO_DRAG = 'input, textarea, select, [contenteditable]';

export class SliderComponent extends Component {
  /** @type {ResizeObserver | null} */
  #resizeObserver = null;
  /** @type {IntersectionObserver | null} */
  #intersectionObserver = null;
  /** @type {MediaQueryList | null} */
  #mobileQuery = null;
  /** @type {HTMLButtonElement[]} */
  #externalButtons = [];

  #active = false;
  #looping = false;
  #current = 0;
  #activePage = -1;
  #translate = 0;
  #moving = false;

  /** @type {Set<string>} */
  #holds = new Set();
  #autoplayTimer = 0;
  #settleTimer = 0;

  /** @type {{ x: number, y: number, start: number, from: number, index: number, time: number, moved: boolean, controller: AbortController } | null} */
  #drag = null;
  #suppressClick = false;

  get slides() {
    return /** @type {HTMLElement[]} */ ([...(this.refs.track?.children ?? [])].filter((slide) => !slide.hasAttribute('data-clone')));
  }

  get #items() {
    return /** @type {HTMLElement[]} */ ([...this.refs.track.children]);
  }

  get #offset() {
    return this.#looping ? this.slides.length : 0;
  }

  get #rtl() {
    return getComputedStyle(this.refs.track).direction === 'rtl';
  }

  get #speed() {
    return matchMedia(REDUCED_MOTION).matches ? 0 : SPEED;
  }

  get #viewport() {
    const track = this.refs.track;
    const style = getComputedStyle(track);
    return track.clientWidth - parseFloat(style.paddingInlineStart) - parseFloat(style.paddingInlineEnd);
  }

  /** @param {HTMLElement} item */
  #edge(item) {
    const first = this.#items[0];
    if (!first) return 0;
    return this.#rtl
      ? first.offsetLeft + first.offsetWidth - (item.offsetLeft + item.offsetWidth)
      : item.offsetLeft - first.offsetLeft;
  }

  get #max() {
    const items = this.#items;
    const last = items.at(-1);
    if (!last) return 0;
    return Math.max(0, this.#edge(last) + last.offsetWidth - this.#viewport);
  }

  get #stride() {
    const [, second] = this.#items;
    return second ? this.#edge(second) || 1 : this.#items[0]?.offsetWidth || 1;
  }

  get #perView() {
    const gap = parseFloat(getComputedStyle(this.refs.track).columnGap) || 0;
    return Math.max(1, Math.round((this.#viewport + gap) / this.#stride));
  }

  get #lastIndex() {
    if (this.#looping) return this.#items.length - this.#perView;
    const items = this.#items;
    const max = this.#max;
    const index = items.findIndex((item) => this.#edge(item) >= max - 1);
    return index < 0 ? items.length - 1 : index;
  }

  /** @param {number} index */
  #snap(index) {
    const item = this.#items[index];
    if (!item) return 0;
    let x = this.#edge(item);
    // Centred slides (like Swiper's centeredSlides with bounds): a middle
    // slide sits in the centre with the same cut-off on both sides; the first
    // and last stay against the start and end.
    if (this.#centered) x -= (this.#viewport - item.offsetWidth) / 2;
    return Math.max(0, Math.min(x, this.#max));
  }

  /** Mobile, edge-to-edge sliders (.slider--bleed-mobile) centre their slides. */
  get #centered() {
    return this.classList.contains('slider--bleed-mobile') && matchMedia('(max-width: 749px)').matches;
  }

  get currentIndex() {
    const count = this.slides.length;
    if (!count) return 0;
    return (((this.#current - this.#offset) % count) + count) % count;
  }

  get #atStart() {
    return !this.#looping && this.#current <= 0;
  }

  get #atEnd() {
    return !this.#looping && this.#current >= this.#lastIndex;
  }

  get #page() {
    if (this.#looping) return this.currentIndex;
    if (this.#atEnd) return this.slides.length - 1;
    return Math.min(this.#current, this.slides.length - 1);
  }

  get #scrollable() {
    return this.dataset.scrollable === 'true';
  }

  get #autoplayDelay() {
    return Number(this.dataset.autoplay) || 0;
  }

  mount() {
    const { track, previous, next } = this.refs;
    if (!track) return;

    if (previous) this.listen(previous, 'click', () => this.step(-1));
    if (next) this.listen(next, 'click', () => this.step(1));
    this.#claimExternalControls();
    this.#bindPagination();

    this.listen(track, 'transitionend', (event) => event.target === track && event.propertyName === 'transform' && this.#settle());
    this.listen(track, 'pointerdown', (event) => this.#dragStart(event));
    this.listen(track, 'dragstart', (event) => event.preventDefault());
    this.listen(track, 'click', (event) => this.#blockClickAfterDrag(event), { capture: true });
    this.listen(track, 'focusin', (event) => this.#revealFocus(event));

    this.listen(this, 'pointerenter', (event) => event.pointerType === 'mouse' && this.#hold('hover'));
    this.listen(this, 'pointerleave', () => this.#release('hover'));
    this.listen(this, 'focusin', () => this.#hold('focus'));
    this.listen(this, 'focusout', (event) => !this.contains(/** @type {Node} */ (event.relatedTarget)) && this.#release('focus'));
    this.listen(document, 'visibilitychange', () => (document.hidden ? this.#hold('hidden') : this.#release('hidden')));
    this.listen(document, 'shopify:block:select', (event) => this.#onEditorSelect(event));
    this.listen(document, 'shopify:block:deselect', () => this.#release('editor'));

    this.#intersectionObserver = new IntersectionObserver(([entry]) =>
      entry.isIntersecting ? this.#release('offscreen') : this.#hold('offscreen')
    );
    this.#intersectionObserver.observe(this);

    if (this.hasAttribute('data-mobile-only')) {
      this.#mobileQuery = matchMedia(MOBILE_QUERY);
      this.listen(this.#mobileQuery, 'change', () => this.#setup());
    }

    this.#resizeObserver = new ResizeObserver(() => this.#onResize());
    this.#resizeObserver.observe(track);
    this.#setup();
  }

  unmount() {
    this.#resizeObserver?.disconnect();
    this.#intersectionObserver?.disconnect();
    this.#drag?.controller.abort();
    clearTimeout(this.#autoplayTimer);
    clearTimeout(this.#settleTimer);
    this.#externalButtons[0]?.closest('[data-slider-controls]')?.removeAttribute('data-claimed');
    this.#externalButtons = [];
  }

  /** @param {number} direction */
  step(direction) {
    if (!this.#scrollable) return;
    this.#loopFix();
    this.#slideTo(this.#current + direction);
  }

  /**
   * @param {number} index
   * @param {ScrollBehavior} [behavior]
   */
  goTo(index, behavior = 'smooth') {
    this.#slideTo(this.#offset + index, behavior === 'smooth' ? this.#speed : 0);
  }

  update() {
    const { previous, next, pagination } = this.refs;
    const scrollable = this.#active && this.#max > 1;

    this.dataset.scrollable = String(scrollable);
    const disable = (/** @type {number} */ direction) => !scrollable || (direction < 0 ? this.#atStart : this.#atEnd);
    if (previous) previous.disabled = disable(-1);
    if (next) next.disabled = disable(1);
    for (const button of this.#externalButtons) button.disabled = disable(Number(button.dataset.sliderStep));

    if (pagination && scrollable) this.#renderPagination(pagination);
    this.#markActive();
    this.#markSlots();
  }

  #markSlots() {
    const current = this.#current;
    this.#items.forEach((item, index) => item.toggleAttribute('data-slot-odd', Math.abs(index - current) % 2 === 1));
  }

  #markActive() {
    const count = this.slides.length;
    const page = this.currentIndex;
    if (!count || page === this.#activePage) return;
    const first = this.#activePage < 0;
    this.#activePage = page;
    if (first) return;
    this.#items.forEach((item, index) => item.toggleAttribute('data-active', index % count === page));
  }

  #setup() {
    this.#active = !this.#mobileQuery || this.#mobileQuery.matches;
    this.#syncLoop();
    if (this.#active) {
      this.#setTranslate(this.#snap(this.#current), 0);
    } else {
      this.#current = 0;
      this.#translate = 0;
      this.refs.track.style.transform = '';
      this.refs.track.style.transitionDuration = '';
    }
    this.update();
    this.#schedule();
  }

  #onResize() {
    if (!this.#active || this.#moving || this.#drag) return;
    this.#syncLoop();
    this.#current = Math.min(this.#current, this.#lastIndex);
    this.#setTranslate(this.#snap(this.#current), 0);
    this.update();
  }

  #syncLoop() {
    const count = this.slides.length;
    const wanted = this.#active && this.hasAttribute('data-loop') && count > 1 && count > this.#perView;
    if (wanted === this.#looping) return;

    const realIndex = this.currentIndex;
    const track = this.refs.track;
    for (const clone of track.querySelectorAll(':scope > [data-clone]')) clone.remove();
    this.#looping = wanted;

    if (wanted) {
      const real = this.slides;
      track.prepend(...real.map((slide) => this.#clone(slide)));
      track.append(...real.map((slide) => this.#clone(slide)));
    }
    this.#current = this.#offset + realIndex;
  }

  /** @param {HTMLElement} slide */
  #clone(slide) {
    const copy = /** @type {HTMLElement} */ (slide.cloneNode(true));
    copy.setAttribute('data-clone', '');
    copy.setAttribute('aria-hidden', 'true');
    for (const node of [copy, ...copy.querySelectorAll('*')]) {
      for (const name of CLONE_ATTRIBUTES) node.removeAttribute(name);
      if (node.matches(FOCUSABLE)) node.setAttribute('tabindex', '-1');
    }
    return copy;
  }

  #claimExternalControls() {
    const controls = this.closest('.shopify-section')?.querySelector('[data-slider-controls]');
    if (!(controls instanceof HTMLElement) || controls.hasAttribute('data-claimed')) return;

    controls.setAttribute('data-claimed', '');
    this.#externalButtons = /** @type {HTMLButtonElement[]} */ ([...controls.querySelectorAll('[data-slider-step]')]);
    for (const button of this.#externalButtons) {
      this.listen(button, 'click', () => this.step(Number(button.dataset.sliderStep)));
    }
  }

  /**
   * @param {number} x
   * @param {number} speed
   */
  #setTranslate(x, speed) {
    const track = this.refs.track;
    this.#translate = x;
    track.style.transitionDuration = `${speed}ms`;
    this.style.setProperty('--slider-duration', `${speed}ms`);
    track.style.transform = `translate3d(${this.#rtl ? x : -x}px, 0, 0)`;
    this.#renderScrollbar();
  }

  #liveTranslate() {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(this.refs.track).transform);
    return Math.abs(matrix.m41);
  }

  /**
   * @param {number} index
   * @param {number} [speed]
   */
  #slideTo(index, speed = this.#speed) {
    if (!this.#items.length) return;
    this.#current = Math.max(0, Math.min(index, Math.max(0, this.#lastIndex)));
    const x = this.#snap(this.#current);
    const moved = Math.abs(x - this.#translate) >= 1;
    this.#setTranslate(x, moved ? speed : 0);
    this.update();

    clearTimeout(this.#settleTimer);
    if (!moved || !speed) {
      this.#settle();
      return;
    }
    this.#moving = true;
    this.#settleTimer = window.setTimeout(() => this.#settle(), speed + 80);
  }

  #loopFix() {
    if (!this.#looping) return;
    const count = this.slides.length;
    const shift = this.#current < count ? count : this.#current >= count * 2 ? -count : 0;
    if (!shift) return;
    this.#current += shift;
    this.setAttribute('data-instant', '');
    this.#setTranslate(this.#snap(this.#current), 0);
    this.#markSlots();
    void this.refs.track.offsetWidth;
    requestAnimationFrame(() => this.removeAttribute('data-instant'));
  }

  #settle() {
    clearTimeout(this.#settleTimer);
    if (this.#drag?.moved) return;
    this.#moving = false;
    this.removeAttribute('data-dragging');
    this.#loopFix();
    this.update();

    const counter = this.refs.counter;
    if (counter) counter.textContent = t('slidePosition', { index: this.currentIndex + 1, count: this.slides.length });
    this.#schedule();
  }

  /** @param {number} position */
  #nearest(position, direction = 0, short = false) {
    const last = Math.max(0, this.#lastIndex);
    if (position <= 0) return 0;
    if (position >= this.#snap(last)) return last;

    let index = 0;
    while (index < last && this.#snap(index + 1) <= position) index++;
    const from = this.#snap(index);
    const to = this.#snap(index + 1);
    const ratio = to > from ? (position - from) / (to - from) : 0;

    if (short && direction) return direction > 0 ? index + 1 : index;
    if (direction > 0) return ratio >= 0.5 ? index + 1 : index;
    if (direction < 0) return ratio > 0.5 ? index + 1 : index;
    return ratio >= 0.5 ? index + 1 : index;
  }

  /** @param {PointerEvent} event */
  #dragStart(event) {
    if (event.button !== 0 || !this.#scrollable || !this.#active) return;
    const target = /** @type {Element} */ (event.target);
    if (target.closest(NO_DRAG)) return;
    if (event.pointerType === 'mouse') event.preventDefault();

    clearTimeout(this.#settleTimer);
    if (this.#moving) {
      this.#setTranslate(this.#liveTranslate(), 0);
      this.#moving = false;
    }
    this.#loopFix();

    const controller = new AbortController();
    this.#drag = {
      x: event.clientX,
      y: event.clientY,
      start: this.#translate,
      from: this.#translate,
      index: this.#current,
      time: performance.now(),
      moved: false,
      controller,
    };
    const options = { signal: controller.signal };
    window.addEventListener('pointermove', (move) => this.#dragMove(move), options);
    window.addEventListener('pointerup', (up) => this.#dragEnd(up), options);
    window.addEventListener('pointercancel', () => this.#dragEnd(null), options);
  }

  /** @param {PointerEvent} event */
  #dragMove(event) {
    const drag = this.#drag;
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;

    if (!drag.moved) {
      if (Math.abs(dx) < THRESHOLD && Math.abs(dy) < THRESHOLD) return;
      if (event.pointerType !== 'mouse' && Math.abs(dy) > Math.abs(dx)) {
        this.#dragEnd(null);
        return;
      }
      drag.moved = true;
      drag.time = performance.now();
      drag.x = event.clientX;
      this.setAttribute('data-dragging', '');
      this.#hold('drag');
      return;
    }

    let x = drag.start - (event.clientX - drag.x) * (this.#rtl ? -1 : 1);
    if (!this.#looping) {
      const max = this.#max;
      if (x < 0) x = -((-x) ** RESISTANCE);
      else if (x > max) x = max + (x - max) ** RESISTANCE;
    }
    this.#setTranslate(x, 0);
  }

  /** @param {PointerEvent | null} event */
  #dragEnd(event) {
    const drag = this.#drag;
    if (!drag) return;
    drag.controller.abort();
    this.#drag = null;

    if (!drag.moved) {
      if (Math.abs(this.#translate - this.#snap(this.#current)) >= 1) this.#slideTo(this.#nearest(this.#translate));
      return;
    }

    this.#suppressClick = true;
    setTimeout(() => (this.#suppressClick = false));
    this.#release('drag');

    const distance = this.#translate - drag.start;
    const direction = Math.abs(distance) < 1 ? 0 : Math.sign(distance);
    const short = !!event && performance.now() - drag.time < SHORT_SWIPE;
    this.#slideTo(this.#nearest(this.#translate, direction, short));
  }

  /** @param {MouseEvent} event */
  #blockClickAfterDrag(event) {
    if (!this.#suppressClick) return;
    event.preventDefault();
    event.stopPropagation();
  }

  /** @param {FocusEvent} event */
  #revealFocus(event) {
    if (this.#drag || !this.#scrollable) return;
    const items = this.#items;
    const index = items.findIndex((item) => item.contains(/** @type {Node} */ (event.target)));
    if (index < 0) return;
    const start = this.#edge(items[index]);
    const end = start + items[index].offsetWidth;
    if (start >= this.#translate - 1 && end <= this.#translate + this.#viewport + 1) return;
    this.#slideTo(index);
  }

  #bindPagination() {
    const pagination = this.refs.pagination;
    if (!pagination) return;

    this.listen(pagination, 'click', (event) => {
      const dot = /** @type {HTMLElement} */ (event.target).closest('[data-page]');
      if (dot instanceof HTMLElement) this.#slideTo(this.#offset + Number(dot.dataset.page));
    });

    if (pagination.dataset.type !== 'scrollbar') return;
    this.listen(pagination, 'pointerdown', (event) => this.#scrollbarStart(event, pagination));
  }

  get #thumbSize() {
    const content = this.#viewport + this.#max;
    return content > 0 ? Math.min(1, this.#viewport / content) : 1;
  }

  /**
   * @param {PointerEvent} event
   * @param {HTMLElement} bar
   */
  #scrollbarStart(event, bar) {
    if (event.button !== 0 || !this.#scrollable || this.#looping) return;
    event.preventDefault();

    const size = this.#thumbSize;
    const thumbStart = Number(bar.style.getPropertyValue('--progress-offset')) || 0;
    const startRatio = this.#barRatio(event, bar);
    const onThumb = startRatio >= thumbStart && startRatio <= thumbStart + size;
    const grab = onThumb ? startRatio - thumbStart : size / 2;
    const travel = 1 - size;
    const place = (/** @type {PointerEvent} */ pointer) => {
      const fraction = travel > 0 ? Math.min(1, Math.max(0, (this.#barRatio(pointer, bar) - grab) / travel)) : 0;
      this.#setTranslate(fraction * this.#max, 0);
    };

    clearTimeout(this.#settleTimer);
    this.#moving = false;
    this.#hold('drag');
    this.setAttribute('data-dragging', '');
    bar.setPointerCapture?.(event.pointerId);
    place(event);

    const controller = new AbortController();
    const end = () => {
      controller.abort();
      this.#release('drag');
      this.removeAttribute('data-dragging');
      this.#slideTo(this.#nearest(this.#translate));
    };
    const options = { signal: controller.signal };
    window.addEventListener('pointermove', place, options);
    window.addEventListener('pointerup', end, options);
    window.addEventListener('pointercancel', end, options);
  }

  /**
   * @param {PointerEvent} pointer
   * @param {HTMLElement} bar
   */
  #barRatio(pointer, bar) {
    const rect = bar.getBoundingClientRect();
    if (rect.height > rect.width) {
      return Math.min(1, Math.max(0, (pointer.clientY - rect.top) / rect.height));
    }
    const ratio = Math.min(1, Math.max(0, (pointer.clientX - rect.left) / rect.width));
    return this.#rtl ? 1 - ratio : ratio;
  }

  #renderScrollbar() {
    const pagination = this.refs.pagination;
    if (!pagination || pagination.dataset.type !== 'scrollbar') return;

    let size = this.#thumbSize;
    let travelled = 0;
    if (this.#looping) {
      const count = this.slides.length;
      size = Math.min(1, this.#perView / count);
      travelled = count > 1 ? this.currentIndex / (count - 1) : 0;
    } else {
      const max = this.#max;
      const x = this.#translate;
      travelled = max > 0 ? x / max : 0;
      if (x < 0) size *= Math.max(0.2, 1 + x / this.#viewport);
      if (x > max) size *= Math.max(0.2, 1 - (x - max) / this.#viewport);
      travelled = Math.min(1, Math.max(0, travelled));
    }
    pagination.style.setProperty('--progress-size', String(size));
    pagination.style.setProperty('--progress-offset', String(travelled * (1 - size)));
  }

  /** @param {HTMLElement} pagination */
  #renderPagination(pagination) {
    const count = this.slides.length;
    const page = this.#page;

    switch (pagination.dataset.type) {
      case 'dots':
        pagination.querySelectorAll('[data-page]').forEach((dot, index) => {
          dot.toggleAttribute('aria-current', index === page);
        });
        break;
      case 'numbers': {
        const current = pagination.querySelector('[data-current]');
        if (current) current.textContent = String(page + 1);
        break;
      }
      case 'progress':
        pagination.style.setProperty('--progress-size', String((page + 1) / count));
        break;
      default:
        this.#renderScrollbar();
    }
  }

  /** @param {string} reason */
  #hold(reason) {
    this.#holds.add(reason);
    clearTimeout(this.#autoplayTimer);
  }

  /** @param {string} reason */
  #release(reason) {
    if (!this.#holds.delete(reason)) return;
    this.#schedule();
  }

  #schedule() {
    clearTimeout(this.#autoplayTimer);
    const delay = this.#autoplayDelay;
    if (!delay || !this.#active || this.#holds.size || matchMedia(REDUCED_MOTION).matches) return;
    this.#autoplayTimer = window.setTimeout(() => this.#advance(), delay);
  }

  #advance() {
    if (!this.#scrollable) return;
    if (this.#atEnd) this.#slideTo(0);
    else this.step(1);
  }

  /** @param {Event} event */
  #onEditorSelect(event) {
    const block = /** @type {HTMLElement} */ (event.target);
    const slide = this.slides.findIndex((item) => item.contains(block));
    if (slide < 0) return;
    this.#hold('editor');
    this.goTo(slide, 'instant');
  }
}

defineElement('slider-component', SliderComponent);
