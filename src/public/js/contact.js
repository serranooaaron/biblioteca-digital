import { api } from './app.js';

// Formulario de contacto de /ayuda: valida en el navegador, cuenta los caracteres del mensaje,
// envía con el botón deshabilitado y al terminar reemplaza el formulario por el aviso.
// El servidor vuelve a validar todo: esto solo ahorra un viaje.
const form = document.querySelector('[data-contact-form]');

if (form) {
  const errorEl = form.querySelector('[data-form-error]');
  const submit = form.querySelector('[type="submit"]');
  const message = form.querySelector('[data-contact-message]');
  const count = form.querySelector('[data-contact-count]');
  const max = Number(message.maxLength);

  const updateCount = () => {
    const used = message.value.length;
    count.textContent = used ? `${used} de ${max} caracteres.` : `Hasta ${max} caracteres.`;
  };
  message.addEventListener('input', updateCount);
  updateCount();

  // Al corregir un campo marcado, deja de verse como inválido.
  form.addEventListener('input', (event) => event.target.removeAttribute('aria-invalid'));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorEl.textContent = '';
    if (!form.checkValidity()) {
      const invalid = form.querySelector(':invalid');
      const label = invalid.type === 'radio' ? 'Tema' : invalid.labels?.[0]?.textContent.trim();
      errorEl.textContent = `${label ? `${label}: ` : ''}${invalid.validationMessage}`;
      invalid.setAttribute('aria-invalid', 'true');
      invalid.focus();
      return;
    }
    const label = submit.textContent;
    submit.disabled = true;
    submit.setAttribute('aria-busy', 'true');
    submit.textContent = 'Enviando…';
    try {
      const data = await api('/api/contact', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      form.hidden = true;
      const done = form.parentElement.querySelector('[data-form-done]');
      done.textContent = data.message;
      done.hidden = false;
      done.tabIndex = -1;
      done.focus();
    } catch (error) {
      errorEl.textContent = error.message;
      submit.disabled = false;
      submit.removeAttribute('aria-busy');
      submit.textContent = label;
    }
  });
}
