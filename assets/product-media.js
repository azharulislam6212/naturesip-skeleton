import { Component, defineElement } from '@theme/component';

const MODEL_UI_CSS = 'https://cdn.shopify.com/shopifycloud/model-viewer-ui/assets/v1.0/model-viewer-ui.css';

/** Load Shopify's model viewer UI stylesheet once per page. */
function loadModelStyles() {
  if (document.getElementById('model-viewer-ui-css')) return;
  const link = document.createElement('link');
  link.id = 'model-viewer-ui-css';
  link.rel = 'stylesheet';
  link.href = MODEL_UI_CSS;
  document.head.append(link);
}

/**
 * model-viewer lowers its canvas resolution (down to 50%) whenever the frame
 * rate dips, e.g. while the page is smooth-scrolling or animating, which makes
 * the model look pixelated and blurry. Keep it rendering at full resolution.
 */
customElements.whenDefined('model-viewer').then((ModelViewer) => {
  /** @type {any} */ (ModelViewer).minimumRenderScale = 1;
});

/**
 * Product gallery media that is not a plain image:
 * - data-type="video": uploaded MP4, poster + play button, then the native player.
 * - data-type="external": YouTube / Vimeo embed, shown straight away.
 * - data-type="model": 3D model, poster + 3D button, then Shopify's model viewer UI.
 * Anything playing pauses when its slide scrolls out of view.
 */
class ProductMediaPlayer extends Component {
  /** @type {IntersectionObserver | null} */
  #observer = null;

  /** @type {any} */
  #ui = null;

  mount() {
    this.listen(this, 'click', (event) => {
      const target = /** @type {Element} */ (event.target);
      if (target.closest('[data-player-close]')) {
        event.stopPropagation();
        this.stop();
      } else if (target.closest('[data-player-play]')) {
        event.preventDefault();
        this.play();
      }
    });

    // Keep the gallery's drag and smooth scroll away from an active 3D model.
    for (const type of ['pointerdown', 'wheel', 'touchstart']) {
      this.listen(this, type, (event) => {
        if (this.hasAttribute('data-active') && /** @type {Element} */ (event.target).closest('model-viewer, .shopify-model-viewer-ui, video')) {
          event.stopPropagation();
        }
      }, { passive: true });
    }

    this.#observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) this.pause();
    }, { threshold: 0.4 });
    this.#observer.observe(this);
  }

  unmount() {
    this.#observer?.disconnect();
    this.#observer = null;
  }

  play() {
    const type = this.dataset.type;
    this.setAttribute('data-active', '');

    if (type === 'video') {
      const video = this.querySelector('video');
      if (!video) return;
      video.play().catch(() => {});
      video.focus({ preventScroll: true });
      return;
    }

    if (type === 'model') {
      if (!this.querySelector('model-viewer')) {
        const template = this.querySelector('template');
        if (!template) return;
        this.append(document.importNode(template.content, true));
        loadModelStyles();
        const viewer = this.querySelector('model-viewer');
        /** @type {any} */ (window).Shopify?.loadFeatures?.([
          {
            name: 'model-viewer-ui',
            version: '1.0',
            onLoad: (/** @type {Error | undefined} */ error) => {
              const shopify = /** @type {any} */ (window).Shopify;
              if (error || this.#ui || !viewer || !shopify?.ModelViewerUI) return;
              this.#ui = new shopify.ModelViewerUI(viewer);
              if (this.hasAttribute('data-active')) this.#ui.play?.();
            },
          },
        ]);
      } else {
        this.#ui?.play?.();
      }
    }
  }

  pause() {
    if (!this.hasAttribute('data-active')) return;
    const type = this.dataset.type;

    if (type === 'video') {
      this.querySelector('video')?.pause();
    } else if (type === 'external') {
      const frame = this.querySelector('iframe');
      const message =
        this.dataset.host === 'vimeo'
          ? { method: 'pause' }
          : { event: 'command', func: 'pauseVideo', args: [] };
      frame?.contentWindow?.postMessage(JSON.stringify(message), '*');
    } else if (type === 'model') {
      this.#ui?.pause?.();
      // Shopify's own poster button is hidden; show ours again instead.
      this.removeAttribute('data-active');
    }
  }

  /** Close a 3D model and return to its poster. */
  stop() {
    if (document.fullscreenElement && this.contains(document.fullscreenElement)) {
      document.exitFullscreen?.().catch(() => {});
    }
    this.pause();
    this.removeAttribute('data-active');
    /** @type {HTMLElement | null} */ (this.querySelector('[data-player-play]'))?.focus({ preventScroll: true });
  }
}

defineElement('product-media-player', ProductMediaPlayer);
