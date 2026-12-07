import { Component, defineElement } from '@theme/component';

class QuantitySelector extends Component {
  mount() {
    const { input, minus, plus } = this.refs;
    if (!input) return;
    if (minus) this.listen(minus, 'click', () => this.#step(-1));
    if (plus) this.listen(plus, 'click', () => this.#step(1));
    // Typing is free (any number, like Dawn); the cart decides whether it fits
    // and the product form shows its error. Only an empty or invalid entry is
    // put back to the minimum.
    this.listen(input, 'input', () => this.#syncButtons());
    this.listen(input, 'change', () => {
      this.#normalize();
      this.#format();
      this.#syncButtons();
    });
    this.#syncButtons();
  }

  /** Re-check value and buttons after the markup around it was re-rendered. */
  sync() {
    if (!this.refs.input) return;
    this.#normalize();
    this.#format();
    this.#syncButtons();
  }

  #normalize() {
    const input = /** @type {HTMLInputElement} */ (this.refs.input);
    const min = Number(input.min || 1);
    const value = Math.trunc(Number(input.value));
    if (input.value.trim() === '' || !Number.isFinite(value) || value < min) {
      input.value = String(min);
    } else if (String(value) !== input.value) {
      input.value = String(value);
    }
  }

  /** Two-digit display (01, 02 …) when the input asks for it. */
  #format() {
    const input = /** @type {HTMLInputElement} */ (this.refs.input);
    if (!input.hasAttribute('data-pad') || input.value === '') return;
    const value = Math.trunc(Number(input.value));
    if (Number.isFinite(value) && value >= 0 && value < 10) input.value = String(value).padStart(2, '0');
  }

  /** @param {number} direction */
  #step(direction) {
    const input = /** @type {HTMLInputElement} */ (this.refs.input);
    const before = input.value;
    if (direction > 0) input.stepUp();
    else input.stepDown();
    if (input.value !== before) {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      this.#format();
    }
    this.#syncButtons();
  }

  #syncButtons() {
    const { input, minus, plus } = this.refs;
    const value = Number(input.value);
    const min = Number(input.min || 0);
    const max = input.max ? Number(input.max) : Infinity;
    if (minus) minus.disabled = value <= min;
    if (plus) plus.disabled = value >= max;
  }
}

defineElement('quantity-selector', QuantitySelector);
