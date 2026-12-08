import { Component, defineElement } from '@theme/component';
import { DialogToggleEvent } from '@theme/events';

export class DialogComponent extends Component {
  /** @type {HTMLElement | null} */
  #returnFocus = null;

  /** @returns {HTMLDialogElement} */
  get dialog() {
    return this.refs.dialog;
  }

  get isOpen() {
    return Boolean(this.dialog?.open);
  }

  mount() {
    const { dialog, trigger } = this.refs;
    if (!dialog) return;

    if (trigger) this.listen(trigger, 'click', (event) => this.open(event.currentTarget));

    // A backdrop click must start and end on the backdrop. Picking an option
    // from a native <select> list can end with a click that reports the
    // dialog as its target; without this check it closed the dialog.
    let pressedBackdrop = false;
    this.listen(dialog, 'pointerdown', (event) => {
      pressedBackdrop = event.target === dialog && this.#outside(event);
    });
    this.listen(dialog, 'click', (event) => {
      const target = /** @type {Element} */ (event.target);
      if (target.closest('[ref="close"], [data-dialog-close]')) {
        this.close();
        return;
      }
      const backdrop = target === dialog && pressedBackdrop && this.#outside(/** @type {MouseEvent} */ (event));
      pressedBackdrop = false;
      if (backdrop) this.close();
    });
    this.listen(dialog, 'cancel', (event) => {
      event.preventDefault();
      this.close();
    });
  }

  unmount() {
    if (this.isOpen) document.documentElement.classList.remove('scroll-lock');
  }

  /** @param {EventTarget | null} [opener] */
  open(opener = document.activeElement) {
    if (this.isOpen) return;
    this.#returnFocus = opener instanceof HTMLElement ? opener : null;
    this.dialog.showModal();
    this.dialog.removeAttribute('data-closing');
    document.documentElement.classList.add('scroll-lock');
    this.#returnFocus?.setAttribute('aria-expanded', 'true');
    this.dispatchEvent(new DialogToggleEvent({ open: true, id: this.dialog.id }));
    this.afterOpen();
  }

  async close() {
    if (!this.isOpen) return;
    this.dialog.setAttribute('data-closing', '');
    await this.#finishAnimations();
    this.dialog.close();
    this.dialog.removeAttribute('data-closing');
    // A dialog opened from another (quick view over the cart drawer): the
    // page underneath stays locked while that one is still open.
    const underneath = /** @type {HTMLDialogElement | null} */ (document.querySelector('dialog:modal'));
    if (!underneath) document.documentElement.classList.remove('scroll-lock');
    this.#returnFocus?.setAttribute('aria-expanded', 'false');
    if (this.#returnFocus?.isConnected) this.#returnFocus.focus({ preventScroll: true });
    else underneath?.focus({ preventScroll: true });
    this.dispatchEvent(new DialogToggleEvent({ open: false, id: this.dialog.id }));
  }

  afterOpen() {}

  /**
   * Whether a pointer event lies outside the dialog's box (on the backdrop).
   * @param {MouseEvent} event
   */
  #outside(event) {
    const rect = this.dialog.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
  }

  #finishAnimations() {
    const animations = this.dialog.getAnimations({ subtree: true });
    return Promise.allSettled(animations.map((animation) => animation.finished));
  }
}

defineElement('dialog-component', DialogComponent);
