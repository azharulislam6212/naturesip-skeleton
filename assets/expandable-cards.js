import { Component, defineElement } from '@theme/component';

class ExpandableCards extends Component {
  mount() {
    const activate = (/** @type {Event} */ event) => {
      const card = /** @type {Element} */ (event.target).closest?.('.expandable-card');
      if (!card || !this.contains(card) || card.classList.contains('is-active')) return;
      this.querySelector('.expandable-card.is-active')?.classList.remove('is-active');
      card.classList.add('is-active');
    };

    this.listen(this, 'pointerover', activate);
    this.listen(this, 'focusin', activate);
    this.listen(this, 'click', activate);
    this.listen(document, 'shopify:block:select', activate);
  }
}

defineElement('expandable-cards', ExpandableCards);
