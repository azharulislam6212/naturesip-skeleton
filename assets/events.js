/** @template T @extends {CustomEvent<T>} */
export class ThemeEvent extends CustomEvent {
  /**
   * @param {string} type
   * @param {T} detail
   */
  constructor(type, detail) {
    super(type, { bubbles: true, composed: true, detail });
  }
}

export class CartUpdateEvent extends ThemeEvent {
  static eventName = 'cart:update';
  /** @param { { cart: any, source: string, itemCount: number } } detail */
  constructor(detail) {
    super(CartUpdateEvent.eventName, detail);
  }
}

export class CartErrorEvent extends ThemeEvent {
  static eventName = 'cart:error';
  /** @param { { message: string, source: string } } detail */
  constructor(detail) {
    super(CartErrorEvent.eventName, detail);
  }
}

export class VariantChangeEvent extends ThemeEvent {
  static eventName = 'variant:change';
  /** @param { { variant: any | null, sectionId: string, productUrl: string } } detail */
  constructor(detail) {
    super(VariantChangeEvent.eventName, detail);
  }
}

export class FilterUpdateEvent extends ThemeEvent {
  static eventName = 'filter:update';
  /** @param { { url: string, sectionId: string } } detail */
  constructor(detail) {
    super(FilterUpdateEvent.eventName, detail);
  }
}

export class DialogToggleEvent extends ThemeEvent {
  static eventName = 'dialog:toggle';
  /** @param { { open: boolean, id: string } } detail */
  constructor(detail) {
    super(DialogToggleEvent.eventName, detail);
  }
}

export class ScrollToEvent extends ThemeEvent {
  static eventName = 'scroll:to';
  /** @param { { top: number, handled: boolean } } detail */
  constructor(detail) {
    super(ScrollToEvent.eventName, detail);
  }
}

export class ContentUpdateEvent extends ThemeEvent {
  static eventName = 'content:update';
  /** @param { { root: Element } } detail */
  constructor(detail) {
    super(ContentUpdateEvent.eventName, detail);
  }
}
