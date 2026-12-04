import { Component, defineElement } from '@theme/component';
import { FilterUpdateEvent } from '@theme/events';
import { fetchSection, updateFromHTML } from '@theme/section-renderer';
import { debounce } from '@theme/utilities';

const RESULT_PARTS = ['[data-facets-results]', '[data-facets-active]', '[data-facets-count]', '[data-facets-filters]'];

class FacetsForm extends Component {
  /** @type {AbortController | null} */
  #request = null;

  get section() {
    return /** @type {HTMLElement} */ (this.closest('.shopify-section'));
  }

  mount() {
    const apply = debounce(() => this.#apply(this.#urlFromForms()), 400);

    this.listen(this.section, 'input', (event) => {
      const target = /** @type {HTMLInputElement} */ (event.target);
      if (!target.closest('form[data-facets]')) return;
      if (target.name === 'sort_by') this.#syncSort(target);
      apply();
    });
    this.listen(this.section, 'submit', (event) => {
      if (!/** @type {Element} */ (event.target).matches('form[data-facets]')) return;
      event.preventDefault();
      apply.cancel();
      this.#apply(this.#urlFromForms());
    });
    this.listen(this.section, 'click', (event) => {
      const more = /** @type {Element} */ (event.target).closest('[data-facets-more]');
      if (more instanceof HTMLElement) {
        this.#showMore(more);
        return;
      }
      const link = /** @type {Element} */ (event.target).closest('a[data-facets-link]');
      if (!link) return;
      event.preventDefault();
      this.#apply(/** @type {HTMLAnchorElement} */ (link).href);
    });
    this.listen(window, 'popstate', () => this.#apply(window.location.href, false));
  }

  #groupState() {
    /** @type {Map<string, { open: boolean, visible: number }>} */
    const state = new Map();
    for (const group of this.section.querySelectorAll('details[data-facet-key]')) {
      const visible = group.querySelectorAll('.accordion__content > ul > li:not([hidden])').length;
      state.set(group.getAttribute('data-facet-key') ?? '', { open: /** @type {HTMLDetailsElement} */ (group).open, visible });
    }
    return state;
  }

  /** @param {Map<string, { open: boolean, visible: number }>} state */
  #restoreGroups(state) {
    for (const group of this.section.querySelectorAll('details[data-facet-key]')) {
      const saved = state.get(group.getAttribute('data-facet-key') ?? '');
      if (!saved) continue;
      /** @type {HTMLDetailsElement} */ (group).open = saved.open;

      const items = group.querySelectorAll('.accordion__content > ul > li');
      items.forEach((item, index) => {
        if (index < saved.visible) /** @type {HTMLElement} */ (item).hidden = false;
      });
      if (!group.querySelector('.accordion__content > ul > li[hidden]')) group.querySelector('[data-facets-more]')?.remove();
    }
  }

  /** @param {HTMLElement} button */
  #showMore(button) {
    const list = /** @type {HTMLElement | null} */ (button.previousElementSibling);
    if (!list) return;
    const hidden = [...list.querySelectorAll(':scope > li[hidden]')];
    const step = Number(button.dataset.facetsMore) || 12;
    const from = list.offsetHeight;

    hidden.slice(0, step).forEach((item, index) => {
      item.hidden = false;
      item.classList.add('facets__item--reveal');
      item.style.setProperty('--reveal-delay', `${index * 30}ms`);
    });
    if (hidden.length <= step) button.remove();

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    list.animate([{ height: `${from}px` }, { height: `${list.offsetHeight}px` }], {
      duration: 450,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    });
  }

  /** @param {HTMLInputElement} source */
  #syncSort(source) {
    for (const field of this.section.querySelectorAll('[name="sort_by"]')) {
      if (field === source) continue;
      if (field instanceof HTMLInputElement && field.type === 'radio') {
        field.checked = field.value === source.value;
      } else if (field instanceof HTMLSelectElement || field instanceof HTMLInputElement) {
        if (field.value === source.value) continue;
        field.value = source.value;
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  }

  #urlFromForms() {
    const params = new URLSearchParams();
    for (const form of this.section.querySelectorAll('form[data-facets]')) {
      for (const [key, value] of new FormData(/** @type {HTMLFormElement} */ (form))) {
        if (value === '' || key === 'page') continue;
        if (key === 'sort_by') params.set(key, String(value));
        else params.append(key, String(value));
      }
    }
    return `${window.location.pathname}?${params.toString()}`;
  }

  /**
   * @param {string} url
   * @param {boolean} [push]
   */
  async #apply(url, push = true) {
    this.#request?.abort();
    this.#request = new AbortController();
    const section = this.section;
    const sectionId = section.id.replace('shopify-section-', '');
    const results = section.querySelector('[data-facets-results]');

    results?.setAttribute('aria-busy', 'true');
    try {
      const html = await fetchSection(sectionId, url, { signal: this.#request.signal });
      const state = this.#groupState();
      updateFromHTML(section, html, RESULT_PARTS);
      this.#restoreGroups(state);
      if (push) window.history.pushState({}, '', url);
      this.dispatchEvent(new FilterUpdateEvent({ url, sectionId }));
      if (push && results && results.getBoundingClientRect().top < 0) {
        results.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
    } catch (error) {
      if (/** @type {Error} */ (error).name !== 'AbortError') window.location.href = url;
    } finally {
      results?.removeAttribute('aria-busy');
    }
  }
}

class PriceRange extends Component {
  mount() {
    const { minRange, maxRange, minInput, maxInput } = this.refs;
    if (!minRange || !maxRange || !minInput || !maxInput) return;
    this.listen(minRange, 'input', () => this.#fromRange(minRange));
    this.listen(maxRange, 'input', () => this.#fromRange(maxRange));
    this.listen(minInput, 'input', () => this.#fromInputs());
    this.listen(maxInput, 'input', () => this.#fromInputs());
  }

  /** @param {HTMLInputElement} moved */
  #fromRange(moved) {
    const { minRange, maxRange, minInput, maxInput } = this.refs;
    let min = Number(minRange.value);
    let max = Number(maxRange.value);
    if (min > max) {
      if (moved === minRange) minRange.value = String((min = max));
      else maxRange.value = String((max = min));
    }
    const top = Number(maxRange.max);
    minInput.value = min > 0 ? String(min) : '';
    maxInput.value = max < top ? String(max) : '';
    this.#paint(min, max);
  }

  #fromInputs() {
    const { minRange, maxRange, minInput, maxInput } = this.refs;
    const top = Number(maxRange.max);
    const min = Math.min(Math.max(Number(minInput.value) || 0, 0), top);
    const max = Math.max(Math.min(maxInput.value === '' ? top : Number(maxInput.value), top), min);
    minRange.value = String(min);
    maxRange.value = String(max);
    this.#paint(min, max);
  }

  /**
   * @param {number} min
   * @param {number} max
   */
  #paint(min, max) {
    const top = Number(this.refs.maxRange.max) || 1;
    this.style.setProperty('--range-start', `${(min / top) * 100}%`);
    this.style.setProperty('--range-end', `${(max / top) * 100}%`);

    const { summary } = this.refs;
    if (!summary?.dataset.currency) return;
    const format = new Intl.NumberFormat(document.documentElement.lang || undefined, {
      style: 'currency',
      currency: summary.dataset.currency,
    });
    summary.textContent = `${format.format(min)} - ${format.format(max)}`;
  }
}

defineElement('facets-form', FacetsForm);
defineElement('price-range', PriceRange);
