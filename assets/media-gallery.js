import { Component, defineElement } from '@theme/component';
import { VariantChangeEvent } from '@theme/events';
import { openZoom, preloadZoom } from '@theme/media-zoom';

const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
const DRAG_THRESHOLD = 5;
const SWIPE_RATIO = 0.15;
const FLICK_SPEED = 0.4;

class MediaGallery extends Component {
  /** @type {IntersectionObserver | null} */
  #observer = null;

  #currentId = '';

  /** True while select() scrolls the track, so passing slides are not marked current. */
  #scrolling = false;

  #scrollTimer = 0;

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
      if (this.hasAttribute('data-filter')) this.#filter(mediaId);
      if (this.#isGrid()) this.#markFeatured(mediaId);
      this.select(mediaId);
    });

    this.#observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && !this.#scrolling) this.#markCurrent(/** @type {HTMLElement} */ (entry.target).dataset.mediaId);
      }
    }, { root: track, threshold: 0.6 });
    for (const slide of track.children) this.#observer.observe(slide);

    const current = thumbnails.find((thumbnail) => thumbnail.getAttribute('aria-current') === 'true');
    this.#instant = true;
    if (current && current !== thumbnails[0]) {
      this.select(current.dataset.mediaId, 'instant');
    } else {
      this.#markCurrent(/** @type {HTMLElement | undefined} */ (track.children[0])?.dataset.mediaId);
    }
    this.#instant = false;

    if (this.hasAttribute('data-filter')) this.#updateTotal();
  }

  unmount() {
    this.#observer?.disconnect();
    clearTimeout(this.#scrollTimer);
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
    const track = this.refs.track;
    const slide = this.slides.find((item) => item.dataset.mediaId === mediaId);
    if (!slide) return;

    const scrollsSideways = track.scrollWidth > track.clientWidth + 1;
    if (scrollsSideways) {
      this.#holdObserver(track);
      track.scrollTo({ left: slide.offsetLeft - track.offsetLeft, behavior });
    } else if (this.#isGrid()) {
      const box = slide.getBoundingClientRect();
      if (box.top < 0 || box.bottom > window.innerHeight) slide.scrollIntoView({ block: 'nearest', behavior });
    }
    this.#markCurrent(mediaId);
  }

  /**
   * Jumping several slides (thumbnail click, variant change) scrolls past the
   * slides in between; without this each of them would briefly become current
   * and drag the thumbnail strip back and forth. When the scroll settles, the
   * slide actually in view is marked, in case a swipe interrupted it.
   * @param {HTMLElement} track
   */
  #holdObserver(track) {
    this.#scrolling = true;
    clearTimeout(this.#scrollTimer);
    const release = (/** @type {Event | undefined} */ event) => {
      if (!this.#scrolling) return;
      this.#scrolling = false;
      clearTimeout(this.#scrollTimer);
      track.removeEventListener('scrollend', release);
      // Timer fallback (no scrollend support): just hand back to the observer.
      if (!event) return;
      const left = track.scrollLeft;
      let nearest = this.slides[0];
      for (const slide of this.slides) {
        if (Math.abs(slide.offsetLeft - track.offsetLeft - left) < Math.abs((nearest?.offsetLeft ?? 0) - track.offsetLeft - left)) nearest = slide;
      }
      this.#markCurrent(nearest?.dataset.mediaId);
    };
    track.addEventListener('scrollend', release, { once: true });
    this.#scrollTimer = setTimeout(() => release(), 1200);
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
   */
  #glide(scroller, axis, target) {
    const key = axis === 'left' ? 'scrollLeft' : 'scrollTop';
    const max = axis === 'left' ? scroller.scrollWidth - scroller.clientWidth : scroller.scrollHeight - scroller.clientHeight;
    const to = Math.min(Math.max(target, 0), max);
    const from = scroller[key];
    cancelAnimationFrame(this.#glides.get(scroller) ?? 0);
    if (Math.abs(to - from) < 1) return;

    if (this.#instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      scroller[key] = to;
      return;
    }

    const duration = 300;
    const startTime = performance.now();
    scroller.style.scrollBehavior = 'auto';
    const frame = (/** @type {number} */ now) => {
      const progress = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      scroller[key] = from + (to - from) * eased;
      if (progress < 1) {
        this.#glides.set(scroller, requestAnimationFrame(frame));
      } else {
        scroller.style.scrollBehavior = '';
      }
    };
    this.#glides.set(scroller, requestAnimationFrame(frame));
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
