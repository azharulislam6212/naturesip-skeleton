import { Component, defineElement } from '@theme/component';

const DESKTOP = '(min-width: 750px)';

class FooterAccordion extends Component {
  /** @type {MediaQueryList | null} */
  #query = null;

  mount() {
    const details = this.querySelector('details');
    const summary = details?.querySelector('summary');
    if (!details || !summary) return;

    this.#query = matchMedia(DESKTOP);
    const sync = () => {
      details.open = this.#query?.matches ?? true;
    };

    this.listen(this.#query, 'change', sync);
    this.listen(summary, 'click', (event) => {
      if (this.#query?.matches) event.preventDefault();
    });
    sync();
  }
}

defineElement('footer-accordion', FooterAccordion);
