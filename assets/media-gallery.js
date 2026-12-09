import { Component, defineElement } from '@theme/component';
import { VariantChangeEvent } from '@theme/events';
import { openZoom, preloadZoom } from '@theme/media-zoom';

const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
const DRAG_THRESHOLD = 5;
const SWIPE_RATIO = 0.15;
const FLICK_SPEED = 0.4;
/** Main image slide duration (ms), like Swiper's speed. */
const SLIDE_SPEED = 400;
/** Pause before the first slide to the variant image, so the first image is seen. */
const START_DELAY = 300;

class MediaGallery extends Component {
  /** @type {IntersectionObserver | null} */
  #observer = null;

  #currentId = '';

  /** True while select() scrolls the track, so passing slides are not marked current. */
  #scrolling = false;

  #startTimer = 0;

  /** Jump the thumbnail strip instead of gliding (first paint). */
  #instant = false;

  mount() {
    const { track, thumbnails = [], previous, next } = this.refs;
    if (!track) return;

    for (const thumbnail of thumbnails) {
      this.listen(thumbnail, 'click', () => this.select(thumbnail.dataset.mediaId));
    }
    if (previous) this.listen(previous, 'click', () => this.#step(-1));
    if (next) this.listen(next, 'click', () => this.#step(1));

    this.#setUpZoom();
    this.#setUpDrag(track, true);
    const list = thumbnails[0]?.closest('ul');
    if (list) this.#setUpDrag(list, false);

    this.listen(document, VariantChangeEvent.eventName, (event) => {
      const { variant, sectionId } = event.detail;
      if (sectionId !== this.dataset.sectionId || !variant?.featured_media) return;
      const mediaId = String(variant.featured_media.id);
      if (this.hasAttribute('data-filter')) {
        // Hiding another variant's images shifts the slides: keep the image
        // in view where it is, so the slide to the new one starts from it.
        const track = this.refs.track;
        const shown = this.slides.find((slide) => slide.dataset.mediaId === this.#currentId);
        this.#filter(mediaId);
        if (shown && !shown.hidden) this.#jump(track, shown.offsetLeft - track.offsetLeft);
      }
      if (this.#isGrid()) this.#markFeatured(mediaId);
      this.select(mediaId);
    });

    this.#observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && !this.#scrolling) this.#markCurrent(/** @type {HTMLElement} */ (entry.target).dataset.mediaId);
      }
    }, { root: track, threshold: 0.6 });
    for (const slide of track.children) this.#observer.observe(slide);

    // Page opened on a variant whose image is not the first (e.g. the 2nd
    // thumbnail is active): show the first image, then slide to that one,
    // the same way a slide change does, instead of opening straight on it.
    const current = thumbnails.find((thumbnail) => thumbnail.getAttribute('aria-current') === 'true');
    const first = this.slides[0]?.dataset.mediaId;
    this.#instant = true;
    this.#markCurrent(first);
    this.#instant = false;
    const target = current?.dataset.mediaId;
    if (target && target !== first) {
      if (track.scrollWidth > track.clientWidth + 1) {
        this.#startTimer = window.setTimeout(() => this.select(target), START_DELAY);
      } else {
        this.#markCurrent(target);
      }
    }

    if (this.hasAttribute('data-filter')) this.#updateTotal();
  }

  unmount() {
    this.#observer?.disconnect();
    clearTimeout(this.#startTimer);
    if (this.refs.track) cancelAnimationFrame(this.#glides.get(this.refs.track) ?? 0);
  }

  /** @returns {HTMLElement[]} */
  get slides() {
    return /** @type {HTMLElement[]} */ ([...this.refs.track.children]).filter((slide) => !slide.hidden);
  }

  /**
   * @param {string | undefined} mediaId
   * @param {ScrollBehavior} [behavior]
   */
  select(mediaId, behavior = 'smooth') {
    // A click or variant change before the opening slide wins over it.
    clearTimeout(this.#startTimer);
    const track = this.refs.track;
    const slide = this.slides.find((item) => item.dataset.mediaId === mediaId);
    if (!slide) return;

    const scrollsSideways = track.scrollWidth > track.clientWidth + 1;
    if (scrollsSideways) {
      // Swiper-like: the track slides to the slide with an eased animation
      // (scroll snap paused meanwhile, so it can't jump), and the slides it
      // passes are not marked current on the way.
      const left = slide.offsetLeft - track.offsetLeft;
      this.#scrolling = true;
      const done = () => {
        this.#scrolling = false;
      };
      if (behavior === 'instant' || this.#instant) {
        this.#jump(track, left);
        requestAnimationFrame(done);
      } else {
        this.#glide(track, 'left', left, { pauseSnap: true, duration: SLIDE_SPEED, done });
      }
    } else if (this.#isGrid()) {
      const box = slide.getBoundingClientRect();
      if (box.top < 0 || box.bottom > window.innerHeight) slide.scrollIntoView({ block: 'nearest', behavior });
    }
    this.#markCurrent(mediaId);
  }

  /** @param {number} direction - -1 previous, 1 next. */
  #step(direction) {
    const slides = this.slides;
    const index = slides.findIndex((slide) => slide.dataset.mediaId === this.#currentId);
    const target = slides[Math.min(Math.max(index + direction, 0), slides.length - 1)];
    if (target) this.select(target.dataset.mediaId);
  }

  /** @param {string} mediaId */
  #filter(mediaId) {
    const items = /** @type {HTMLElement[]} */ ([...this.querySelectorAll('[data-group]')]);
    const group = items.find((item) => item.dataset.mediaId === mediaId)?.dataset.group;
    if (group === undefined) return;
    for (const item of items) item.hidden = item.dataset.group !== '' && item.dataset.group !== group;
    this.#currentId = '';
    this.#updateTotal();
  }

  #updateTotal() {
    const { total } = this.refs;
    if (total) total.textContent = String(this.slides.length);
  }

  #isGrid() {
    return this.classList.contains('media-gallery--grid');
  }

  /**
   * @param {string} mediaId
   */
  #markFeatured(mediaId) {
    for (const slide of this.slides) slide.toggleAttribute('data-featured', slide.dataset.mediaId === mediaId);
  }

  /** @param {string | undefined} mediaId */
  #markCurrent(mediaId) {
    if (!mediaId || mediaId === this.#currentId) return;
    this.#currentId = mediaId;

    const { thumbnails = [], previous, next, counter } = this.refs;
    for (const thumbnail of thumbnails) {
      const current = thumbnail.dataset.mediaId === mediaId;
      thumbnail.setAttribute('aria-current', String(current));
      if (current) this.#revealThumbnail(thumbnail);
    }

    const slides = this.slides;
    const index = slides.findIndex((slide) => slide.dataset.mediaId === mediaId);
    if (previous) previous.disabled = index <= 0;
    if (next) next.disabled = index >= slides.length - 1;
    if (counter) counter.textContent = String(index + 1);
  }

  /**
   * @param {HTMLElement} thumbnail
   */
  #revealThumbnail(thumbnail) {
    const list = thumbnail.closest('ul');
    if (!list) return;
    const item = /** @type {HTMLElement} */ (thumbnail.parentElement);
    const style = getComputedStyle(list);

    // Swiper-like: scroll only when the active thumbnail is not fully in view,
    // and only far enough to line it up with the edge it was hidden behind.
    // Going forward it lands on the end edge (the cut-off thumbnail is left
    // behind at the start); going back it lands on the start edge.
    if (list.scrollWidth > list.clientWidth + 1) {
      const padStart = parseFloat(style.paddingLeft) || 0;
      const padEnd = parseFloat(style.paddingRight) || 0;
      const start = item.offsetLeft - list.offsetLeft;
      const end = start + item.offsetWidth;
      if (start - padStart < list.scrollLeft) {
        this.#glide(list, 'left', start - padStart);
      } else if (end + padEnd > list.scrollLeft + list.clientWidth) {
        this.#glide(list, 'left', end + padEnd - list.clientWidth);
      }
    } else if (list.scrollHeight > list.clientHeight + 1) {
      const padStart = parseFloat(style.paddingTop) || 0;
      const padEnd = parseFloat(style.paddingBottom) || 0;
      const start = item.offsetTop - list.offsetTop;
      const end = start + item.offsetHeight;
      if (start - padStart < list.scrollTop) {
        this.#glide(list, 'top', start - padStart);
      } else if (end + padEnd > list.scrollTop + list.clientHeight) {
        this.#glide(list, 'top', end + padEnd - list.clientHeight);
      }
    }
  }

  /** @type {WeakMap<HTMLElement, number>} */
  #glides = new WeakMap();

  /**
   * Swiper-style eased scroll (300ms, ease-out) of a thumbnail strip.
   * @param {HTMLElement} scroller
   * @param {'left' | 'top'} axis
   * @param {number} target
   * @param {{ pauseSnap?: boolean, duration?: number, done?: () => void }} [options]
   */
  #glide(scroller, axis, target, { pauseSnap = false, duration = 300, done = () => {} } = {}) {
    const key = axis === 'left' ? 'scrollLeft' : 'scrollTop';
    const max = axis === 'left' ? scroller.scrollWidth - scroller.clientWidth : scroller.scrollHeight - scroller.clientHeight;
    const to = Math.min(Math.max(target, 0), max);
    const from = scroller[key];
    cancelAnimationFrame(this.#glides.get(scroller) ?? 0);
    if (Math.abs(to - from) < 1) {
      done();
      return;
    }

    if (this.#instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (axis === 'left') this.#jump(scroller, to);
      else scroller[key] = to;
      done();
      return;
    }

    const startTime = performance.now();
    scroller.style.scrollBehavior = 'auto';
    // Mandatory scroll snap would pull every frame back to a snap point.
    if (pauseSnap) scroller.style.scrollSnapType = 'none';
    const frame = (/** @type {number} */ now) => {
      const progress = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      scroller[key] = from + (to - from) * eased;
      if (progress < 1) {
        this.#glides.set(scroller, requestAnimationFrame(frame));
      } else {
        scroller.style.scrollBehavior = '';
        if (pauseSnap) scroller.style.scrollSnapType = '';
        done();
      }
    };
    this.#glides.set(scroller, requestAnimationFrame(frame));
  }

  /**
   * Move a scroller to a position at once, without smooth scrolling or a
   * scroll snap pulling it elsewhere.
   * @param {HTMLElement} scroller
   * @param {number} left
   */
  #jump(scroller, left) {
    cancelAnimationFrame(this.#glides.get(scroller) ?? 0);
    scroller.style.scrollBehavior = 'auto';
    scroller.style.scrollSnapType = 'none';
    scroller.scrollLeft = left;
    scroller.style.scrollBehavior = '';
    scroller.style.scrollSnapType = '';
  }

  /**
   * Nearest thumbnail start to a scroll position, so a released drag settles
   * on whole thumbnails like Swiper.
   * @param {HTMLElement} list
   * @param {number} position
   */
  #snapPoint(list, position) {
    const max = list.scrollWidth - list.clientWidth;
    if (position >= max - 1) return max;
    const pad = parseFloat(getComputedStyle(list).paddingLeft) || 0;
    let best = 0;
    for (const item of /** @type {HTMLElement[]} */ ([...list.children])) {
      if (item.hidden) continue;
      const point = item.offsetLeft - list.offsetLeft - pad;
      if (Math.abs(point - position) < Math.abs(best - position)) best = point;
    }
    return Math.min(Math.max(best, 0), max);
  }

  #setUpZoom() {
    const mode = this.dataset.zoom ?? 'click';
    const stylesheet = this.dataset.zoomStylesheet;
    if (mode === 'none' || !stylesheet) return;

    this.listen(this, 'click', (event) => {
      const link = /** @type {Element} */ (event.target).closest('[data-zoom-item]');
      if (!link) return;
      event.preventDefault();
      this.#zoom(/** @type {HTMLAnchorElement} */ (link));
    });
    this.listen(this, 'pointerenter', () => preloadZoom(stylesheet), { once: true });
    this.listen(this, 'focusin', () => preloadZoom(stylesheet), { once: true });

    if (mode !== 'hover') return;

    this.listen(this.refs.track, 'pointermove', (event) => {
      if (!finePointer.matches || event.pointerType !== 'mouse' || this.hasAttribute('data-dragging')) return;
      const link = /** @type {HTMLElement | null} */ (/** @type {Element} */ (event.target).closest('[data-zoom-item]'));
      if (!link) return;
      const box = link.getBoundingClientRect();
      link.style.setProperty('--zoom-x', `${((event.clientX - box.left) / box.width) * 100}%`);
      link.style.setProperty('--zoom-y', `${((event.clientY - box.top) / box.height) * 100}%`);
      link.toggleAttribute('data-magnified', true);
    });
    this.listen(this.refs.track, 'pointerout', (event) => {
      const link = /** @type {Element} */ (event.target).closest('[data-zoom-item]');
      const into = /** @type {Node | null} */ (event.relatedTarget);
      if (link && !(into && link.contains(into))) link.removeAttribute('data-magnified');
    });
  }

  /**
   * Mouse drag for a native scroller; touch keeps native swiping.
   * @param {HTMLElement} scroller
   * @param {boolean} paged - Snap to the next slide on release instead of gliding.
   */
  #setUpDrag(scroller, paged) {
    let dragged = false;
    let snapTimer = 0;

    this.listen(scroller, 'dragstart', (event) => event.preventDefault());
    this.listen(scroller, 'click', (event) => {
      if (!dragged) return;
      event.preventDefault();
      event.stopPropagation();
    }, { capture: true });

    this.listen(scroller, 'pointerdown', (/** @type {PointerEvent} */ event) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      if (scroller.scrollWidth <= scroller.clientWidth + 1) return;

      const startX = event.clientX;
      const startScroll = scroller.scrollLeft;
      const startIndex = this.slides.findIndex((slide) => slide.dataset.mediaId === this.#currentId);
      let lastX = startX;
      let lastTime = performance.now();
      let speed = 0;
      let moved = false;
      dragged = false;

      const controller = new AbortController();
      const options = { signal: controller.signal };

      window.addEventListener('pointermove', (move) => {
        const dx = move.clientX - startX;
        if (!moved) {
          if (Math.abs(dx) < DRAG_THRESHOLD) return;
          moved = true;
          clearTimeout(snapTimer);
          cancelAnimationFrame(this.#glides.get(scroller) ?? 0);
          scroller.style.scrollSnapType = 'none';
          for (const link of this.querySelectorAll('[data-magnified]')) link.removeAttribute('data-magnified');
          scroller.style.scrollBehavior = 'auto';
          this.toggleAttribute('data-dragging', true);
        }
        const now = performance.now();
        speed = (move.clientX - lastX) / Math.max(now - lastTime, 1);
        lastX = move.clientX;
        lastTime = now;
        scroller.scrollLeft = startScroll - dx;
      }, options);

      const end = () => {
        controller.abort();
        if (!moved) return;
        dragged = true;
        setTimeout(() => (dragged = false));
        this.removeAttribute('data-dragging');
        scroller.style.scrollBehavior = '';

        if (paged) {
          const slides = this.slides;
          const dx = lastX - startX;
          const flick = Math.abs(speed) > FLICK_SPEED;
          let index = startIndex;
          if (flick || Math.abs(dx) > scroller.clientWidth * SWIPE_RATIO) index -= Math.sign(dx);
          const target = slides[Math.min(Math.max(index, 0), slides.length - 1)];
          if (target) this.select(target.dataset.mediaId);
        } else {
          this.#glide(scroller, 'left', this.#snapPoint(scroller, scroller.scrollLeft - speed * 250));
        }
        snapTimer = setTimeout(() => (scroller.style.scrollSnapType = ''), 600);
      };
      window.addEventListener('pointerup', end, options);
      window.addEventListener('pointercancel', end, options);
    });
  }

  /** @param {HTMLAnchorElement} link */
  #zoom(link) {
    link.removeAttribute('data-magnified');
    const items = /** @type {HTMLAnchorElement[]} */ ([...this.querySelectorAll('[data-zoom-item]')]);
    openZoom(items, items.indexOf(link), {
      stylesheet: this.dataset.zoomStylesheet,
      onChange: (index) => this.select(items[index]?.closest('[data-media-id]')?.getAttribute('data-media-id') ?? undefined),
    });
  }
}

defineElement('media-gallery', MediaGallery);
