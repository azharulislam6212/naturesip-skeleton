import { Component, defineElement } from '@theme/component';

const MAX_COPIES = 12;

class MarqueeRow extends Component {
  /** @type {ResizeObserver | null} */
  #observer = null;

  mount() {
    this.#observer = new ResizeObserver(() => this.#build());
    this.#observer.observe(this);
    this.#observer.observe(this.refs.group);
  }

  unmount() {
    this.#observer?.disconnect();
  }

  #build() {
    const { track, group } = this.refs;
    const groupWidth = group.getBoundingClientRect().width;
    const viewport = this.getBoundingClientRect().width;
    if (groupWidth < 1 || viewport < 1) return;

    const copies = Math.min(Math.ceil(viewport / groupWidth) + 1, MAX_COPIES);
    const clones = track.querySelectorAll(':scope > [data-clone]');

    if (clones.length !== copies - 1) {
      clones.forEach((clone) => clone.remove());
      const fragment = document.createDocumentFragment();
      for (let i = 1; i < copies; i += 1) {
        const clone = /** @type {HTMLElement} */ (group.cloneNode(true));
        clone.removeAttribute('ref');
        clone.setAttribute('data-clone', '');
        clone.setAttribute('aria-hidden', 'true');
        clone.inert = true;
        clone.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
        fragment.append(clone);
      }
      track.append(fragment);
    }

    this.style.setProperty('--marquee-distance', `${groupWidth}px`);
  }
}

defineElement('marquee-row', MarqueeRow);
