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

class FitText extends Component {
  /** @type {ResizeObserver | null} */
  #observer = null;

  mount() {
    this.#observer = new ResizeObserver(() => this.#fit());
    this.#observer.observe(this);
    document.fonts?.ready.then(() => this.#fit());
  }

  unmount() {
    this.#observer?.disconnect();
  }

  #fit() {
    const { text } = this.refs;
    if (!text) return;
    text.style.fontSize = '100px';
    const width = text.getBoundingClientRect().width;
    text.style.fontSize = '';
    if (width > 0) this.style.setProperty('--fit-size', `${(100 * this.clientWidth) / width}px`);
  }
}

defineElement('footer-accordion', FooterAccordion);
defineElement('fit-text', FitText);
