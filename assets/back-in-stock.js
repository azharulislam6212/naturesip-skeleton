import { Component, defineElement } from '@theme/component';
import { t } from '@theme/utilities';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class NotifyForm extends Component {
  mount() {
    const form = this.querySelector('form');
    if (!form) return;
    this.listen(form, 'submit', (event) => {
      event.preventDefault();
      this.#submit(form);
    });
    this.listen(form, 'input', () => this.#setError(''));
  }

  /** @param {HTMLFormElement} form */
  async #submit(form) {
    const email = /** @type {HTMLInputElement} */ (this.refs.email);
    const value = email.value.trim();
    if (!EMAIL.test(value)) {
      this.#setError(t(value ? 'emailInvalid' : 'emailRequired'));
      email.focus();
      return;
    }

    const button = form.querySelector('[type="submit"]');
    button?.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        body: new FormData(form),
        headers: { Accept: 'text/html' },
      });

      if (response.url.includes('/challenge')) {
        HTMLFormElement.prototype.submit.call(form);
        return;
      }

      if (response.ok && response.url.includes('contact_posted=true')) {
        this.#success();
        return;
      }

      const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
      const returned = doc.getElementById(form.id);
      const error = returned?.querySelector('.form-message--error:not([hidden])')?.textContent?.trim();
      if (error) this.#setError(error);
      else if (returned?.querySelector('[ref="success"]:not([hidden])')) this.#success();
      else HTMLFormElement.prototype.submit.call(form);
    } catch {
      this.#setError(t('networkError'));
    } finally {
      button?.removeAttribute('aria-busy');
    }
  }

  #success() {
    const { fields, success } = this.refs;
    fields?.setAttribute('hidden', '');
    success?.removeAttribute('hidden');
    success?.focus();
  }

  /** @param {string} message */
  #setError(message) {
    const { error, email } = this.refs;
    if (error) {
      error.textContent = message;
      error.toggleAttribute('hidden', !message);
    }
    if (message) email?.setAttribute('aria-invalid', 'true');
    else email?.removeAttribute('aria-invalid');
  }
}

defineElement('notify-form', NotifyForm);
