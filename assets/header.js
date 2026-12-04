import { Component, defineElement } from '@theme/component';
import { DialogComponent } from '@theme/dialog';
import { isDesignMode } from '@theme/utilities';

class HeaderComponent extends Component {
  /** @type {ResizeObserver | null} */
  #resizeObserver = null;
  #lastScroll = 0;
  #height = 0;

  mount() {
    this.#resizeObserver = new ResizeObserver(() => this.#publishHeight());
    this.#resizeObserver.observe(this);
    this.#publishHeight();

    const mode = this.dataset.sticky ?? 'none';
    if (mode !== 'none' || this.hasAttribute('data-transparent')) {
      this.#lastScroll = window.scrollY;
      this.listen(window, 'scroll', () => this.#onScroll(mode), { passive: true });
      this.#onScroll(mode);
    }
  }

  unmount() {
    this.#resizeObserver?.disconnect();
  }

  #publishHeight() {
    const height = Math.round(this.offsetHeight);
    const root = document.documentElement.style;
    root.setProperty('--header-height', `${height}px`);
    if (this.hasAttribute('data-scrolled') && this.#height) return;
    this.#height = height;
    root.setProperty('--header-base-height', `${height}px`);
  }

  /** @param {string} mode */
  #onScroll(mode) {
    const current = window.scrollY;
    const scrolled = current > this.#height;

    const restoring = document.documentElement.hasAttribute('data-scroll-held');
    if (mode === 'scroll-up' && !restoring) {
      const hidden = scrolled && current > this.#lastScroll && !this.contains(document.activeElement);
      this.toggleAttribute('data-hidden', hidden);
    }

    const solid = scrolled && !(mode === 'scroll-up' && this.hasAttribute('data-hidden'));
    if (solid !== this.hasAttribute('data-scrolled')) {
      this.toggleAttribute('data-scrolled', solid);
      this.#swapScheme(solid);
    }
    this.#lastScroll = current;
  }

  /**
   * @param {boolean} solid
   */
  #swapScheme(solid) {
    const { scheme, transparentScheme } = this.dataset;
    if (!scheme || !transparentScheme) return;
    this.classList.replace(solid ? transparentScheme : scheme, solid ? scheme : transparentScheme);
  }
}

const CLOSE_DELAY = 300;

class HeaderMenu extends Component {
  /** @type {ResizeObserver | null} */
  #resizeObserver = null;
  #closeTimer = 0;

  get #items() {
    return /** @type {HTMLElement[]} */ ([...this.querySelectorAll('[data-menu-item]')]);
  }

  get #openItem() {
    return /** @type {HTMLElement | null} */ (this.querySelector('[data-menu-item][data-open]'));
  }

  /** @type {WeakSet<HTMLElement>} Items whose opener is wired up. */
  #bound = new WeakSet();
  /** @type {MutationObserver | null} */
  #mutationObserver = null;

  mount() {
    this.setAttribute('data-ready', '');
    this.#attachMegaMenus();
    this.#bindItems();

    const active = this.#items.find((item) =>
      item.matches(this.dataset.openOn === 'click' ? ':focus-within' : ':hover, :focus-within')
    );
    if (active) this.open(active);

    const header = this.closest('header-component');
    if (header) {
      this.#mutationObserver = new MutationObserver((records) => {
        const added = records.some((record) =>
          [...record.addedNodes].some((node) => node instanceof Element && node.matches('[data-mega-for]'))
        );
        if (!added) return;
        this.#attachMegaMenus();
        this.#bindItems();
      });
      this.#mutationObserver.observe(header, { childList: true, subtree: true });
    }

    this.listen(this, 'keydown', (event) => {
      const item = this.#openItem;
      if (event.key !== 'Escape' || !item) return;
      this.close(item);
      this.#button(item)?.focus();
    });
    this.listen(this, 'focusout', (event) => {
      const item = this.#openItem;
      if (item && !item.contains(/** @type {Node | null} */ (event.relatedTarget))) this.close(item);
    });
    this.listen(document, 'click', (event) => {
      if (!this.contains(/** @type {Node} */ (event.target))) this.closeAll();
    });

    for (const type of ['pointerover', 'focusin']) {
      this.listen(this, type, (event) => this.#placeFlyout(/** @type {Element} */ (event.target)));
    }

    this.listen(document, 'shopify:block:select', (event) => {
      const item = /** @type {Element} */ (event.target).closest?.('[data-menu-item]');
      if (item instanceof HTMLElement && this.contains(item)) this.open(item);
    });
    this.listen(document, 'shopify:block:deselect', () => this.closeAll());

    this.#resizeObserver = new ResizeObserver(() => this.#fit());
    this.#resizeObserver.observe(this.closest('header') ?? this);
    this.#resizeObserver.observe(this);
    this.#fit();
    document.fonts?.ready.then(() => this.#fit());
  }

  unmount() {
    this.#resizeObserver?.disconnect();
    this.#mutationObserver?.disconnect();
    clearTimeout(this.#closeTimer);
  }

  #bindItems() {
    const hover = this.dataset.openOn !== 'click';
    for (const item of this.#items) {
      const button = this.#button(item);
      if (!button || this.#bound.has(item)) continue;
      this.#bound.add(item);
      this.listen(button, 'click', () => (item.hasAttribute('data-open') ? this.close(item) : this.open(item)));
      if (!hover) continue;
      this.listen(item, 'pointerenter', (event) => event.pointerType === 'mouse' && this.open(item));
      if (isDesignMode()) continue;
      this.listen(item, 'pointerleave', (event) => event.pointerType === 'mouse' && this.#closeLater(item));
    }
  }

  #attachMegaMenus() {
    window.Theme?.attachHeaderMegaMenus?.(this);
  }

  /** @param {HTMLElement} item */
  open(item) {
    clearTimeout(this.#closeTimer);
    for (const other of this.#items) if (other !== item) this.close(other);
    item.setAttribute('data-open', '');
    this.#button(item)?.setAttribute('aria-expanded', 'true');
  }

  /** @param {HTMLElement} item */
  close(item) {
    item.removeAttribute('data-open');
    this.#button(item)?.setAttribute('aria-expanded', 'false');
  }

  closeAll() {
    for (const item of this.#items) this.close(item);
  }

  /** @param {Element} target */
  #placeFlyout(target) {
    const parent = target.closest?.('.dropdown__item--parent');
    const flyout = parent?.querySelector(':scope > .dropdown--flyout');
    if (!parent || !flyout || parent.closest('.header__dropdown--end')) return;

    parent.removeAttribute('data-flip');
    const rect = flyout.getBoundingClientRect();
    const rtl = getComputedStyle(parent).direction === 'rtl';
    const overflows = rtl ? rect.left < 0 : rect.right > document.documentElement.clientWidth;
    parent.toggleAttribute('data-flip', overflows);
  }

  /** @param {HTMLElement} item */
  #closeLater(item) {
    clearTimeout(this.#closeTimer);
    this.#closeTimer = window.setTimeout(() => this.close(item), CLOSE_DELAY);
  }

  /** @param {HTMLElement} item */
  #button(item) {
    return /** @type {HTMLButtonElement | null} */ (item.querySelector(':scope > [aria-expanded]'));
  }

  #fit() {
    const list = /** @type {HTMLElement | undefined} */ (this.refs.list);
    if (!list) return;
    window.Theme?.fitHeaderMenu?.(list);
    const more = /** @type {HTMLElement | null} */ (list.querySelector(':scope > [data-more]'));
    if (more?.hidden) this.close(more);
  }
}

class HeaderDrawer extends DialogComponent {
  mount() {
    super.mount();
    const menu = /** @type {HTMLElement | undefined} */ (this.refs.menu);
    if (!menu) return;

    this.listen(menu, 'click', (event) => {
      const target = /** @type {Element} */ (event.target);
      const opener = target.closest('[data-submenu-open]');
      if (opener instanceof HTMLElement) this.#openPanel(opener);
      else if (target.closest('[data-submenu-back]')) this.#back();
    });
    this.listen(menu, 'keydown', (event) => {
      if (event.key !== 'Escape' || !this.#current?.dataset.level || this.#current.dataset.level === '0') return;
      event.preventDefault();
      event.stopPropagation();
      this.#back();
    });
  }

  afterOpen() {
    this.#fillMegaMenus();
    this.dialog.querySelector('.drawer-menu__panel[data-open] :is(a, button)')?.focus();
  }

  async close() {
    await super.close();
    for (const panel of this.#panels) {
      panel.toggleAttribute('data-open', panel.dataset.level === '0');
      panel.removeAttribute('data-behind');
    }
    for (const opener of this.querySelectorAll('[data-submenu-open]')) opener.setAttribute('aria-expanded', 'false');
  }

  get #panels() {
    return /** @type {HTMLElement[]} */ ([...this.querySelectorAll('.drawer-menu__panel')]);
  }

  get #current() {
    return this.#panels.filter((panel) => panel.hasAttribute('data-open')).at(-1) ?? null;
  }

  /** @param {HTMLElement} opener */
  #openPanel(opener) {
    const panel = document.getElementById(opener.getAttribute('aria-controls') ?? '');
    const current = this.#current;
    if (!panel || !current) return;
    current.setAttribute('data-behind', '');
    panel.setAttribute('data-open', '');
    opener.setAttribute('aria-expanded', 'true');
    panel.scrollTop = 0;
    requestAnimationFrame(() => panel.querySelector('[data-submenu-back]')?.focus({ preventScroll: true }));
  }

  #back() {
    const panel = this.#current;
    if (!panel || panel.dataset.level === '0') return;
    const opener = this.querySelector(`[aria-controls="${panel.id}"]`);
    panel.removeAttribute('data-open');
    const previous = this.#current;
    previous?.removeAttribute('data-behind');
    opener?.setAttribute('aria-expanded', 'false');
    if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
  }

  #fillMegaMenus() {
    const menu = /** @type {HTMLElement | undefined} */ (this.refs.menu);
    const header = this.closest('header-component');
    if (!menu || !header) return;

    for (const mega of /** @type {NodeListOf<HTMLElement>} */ (header.querySelectorAll('[data-mega-for]'))) {
      const key = CSS.escape(mega.dataset.megaFor ?? '');
      const item = key ? menu.querySelector(`[data-drawer-key="${key}"]`) : null;
      const inner = mega.querySelector('.mega-menu__inner');
      if (!item || !inner || item.hasAttribute('data-mega-filled')) continue;
      item.setAttribute('data-mega-filled', '');

      const content = this.#panelFor(item, menu)?.querySelector('[data-submenu-content]');
      if (!content) continue;
      const copy = /** @type {HTMLElement} */ (inner.cloneNode(true));
      copy.className = 'drawer-mega';
      copy.removeAttribute('style');
      for (const node of copy.querySelectorAll('[id], [data-shopify-editor-block]')) {
        node.removeAttribute('id');
        node.removeAttribute('data-shopify-editor-block');
      }
      content.replaceChildren(copy);
    }
  }

  /**
   * @param {Element} item
   * @param {HTMLElement} menu
   */
  #panelFor(item, menu) {
    const opener = item.querySelector(':scope > [data-submenu-open]');
    if (opener) return document.getElementById(opener.getAttribute('aria-controls') ?? '');

    const link = /** @type {HTMLAnchorElement | null} */ (item.querySelector(':scope > a'));
    if (!link) return null;
    const id = `${menu.closest('nav')?.id || 'DrawerMenu'}-mega-${item.getAttribute('data-drawer-key')}`;
    const title = link.querySelector('.drawer-menu__label')?.textContent ?? '';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = link.className;
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', id);
    button.setAttribute('data-submenu-open', '');
    button.append(...link.childNodes);
    const chevron = menu.querySelector('.drawer-menu__chevron')?.cloneNode(true);
    if (chevron) button.append(chevron);
    link.replaceWith(button);

    const back = menu.querySelector('[data-submenu-back]')?.cloneNode(true);
    const panel = document.createElement('div');
    panel.className = 'drawer-menu__panel';
    panel.id = id;
    panel.dataset.level = '1';
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', title);
    if (back instanceof HTMLElement) {
      const label = back.querySelector('span');
      if (label) label.textContent = title;
      panel.append(back);
    } else {
      const fallback = document.createElement('button');
      fallback.type = 'button';
      fallback.className = 'drawer-menu__back';
      fallback.setAttribute('data-submenu-back', '');
      fallback.textContent = title;
      panel.append(fallback);
    }
    const content = document.createElement('div');
    content.className = 'drawer-menu__content';
    content.setAttribute('data-submenu-content', '');
    panel.append(content);
    menu.append(panel);
    return panel;
  }
}

defineElement('header-component', HeaderComponent);
defineElement('header-menu', HeaderMenu);
defineElement('header-drawer', HeaderDrawer);
