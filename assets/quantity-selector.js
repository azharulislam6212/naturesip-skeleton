import { Component, defineElement } from '@theme/component';

class QuantitySelector extends Component {
  mount() {
    const { input, minus, plus } = this.refs;
    if (!input) return;
    if (minus) this.listen(minus, 'click', () => this.#step(-1));
    if (plus) this.listen(plus, 'click', () => this.#step(1));
    this.listen(input, 'change', () => {
      this.#format();
      this.#syncButtons();
    });
    this.#syncButtons();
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
