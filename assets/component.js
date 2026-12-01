export class Component extends HTMLElement {
  /** @type {Record<string, any>} */
  refs = {};

  /** @type {AbortController | null} */
  #controller = null;

  get signal() {
    this.#controller ??= new AbortController();
    return this.#controller.signal;
  }

  connectedCallback() {
    this.#controller = new AbortController();
    this.updateRefs();
    this.mount();
  }

  disconnectedCallback() {
    this.#controller?.abort();
    this.#controller = null;
    this.unmount();
  }

  mount() {}

  unmount() {}

  updateRefs() {
    /** @type {Record<string, any>} */
    const refs = {};
    for (const node of this.querySelectorAll('[ref]')) {
      if (this.#ownedByNestedComponent(node)) continue;
      const name = node.getAttribute('ref') ?? '';
      if (name.endsWith('[]')) {
        const key = name.slice(0, -2);
        (refs[key] ??= []).push(node);
      } else {
        refs[name] = node;
      }
    }
    this.refs = refs;
  }

  /** @param {Element} node */
  #ownedByNestedComponent(node) {
    for (let parent = node.parentElement; parent && parent !== this; parent = parent.parentElement) {
      if (parent instanceof Component) return true;
    }
    return false;
  }

  /**
   * @param {EventTarget} target
   * @param {string} type
   * @param {(event: any) => void} listener
   * @param {AddEventListenerOptions} [options]
   */
  listen(target, type, listener, options = {}) {
    target.addEventListener(type, listener, { ...options, signal: this.signal });
  }
}

/**
 * @param {string} tag
 * @param {CustomElementConstructor} constructor
 */
export function defineElement(tag, constructor) {
  if (!customElements.get(tag)) customElements.define(tag, constructor);
}
