import { api, confirmDialog, reloadWith, toast } from './app.js';

// Botones "Solicitar", "Cancelar solicitud", "Reservar" y "Salir de la lista" de cualquier página
// (catálogo, libro, mis préstamos). Cada bloque [data-book-actions] lleva el id y el título del libro.
const ACTIONS = [
  {
    selector: '[data-borrow]',
    busy: 'Solicitando…',
    run: (id) => api(`/api/loan-requests/${id}`, { method: 'POST' }),
    done: (title) => `Solicitaste “${title}”. Te avisamos por email cuando la biblioteca lo apruebe.`,
  },
  {
    selector: '[data-cancel-request]',
    busy: 'Cancelando…',
    confirm: (title) => `¿Cancelar tu solicitud de “${title}”? El libro queda libre para otro lector.`,
    confirmLabel: 'Cancelar solicitud',
    run: (id) => api(`/api/loan-requests/book/${id}`, { method: 'DELETE' }),
    done: (title) => `Cancelaste tu solicitud de “${title}”.`,
  },
  {
    selector: '[data-reserve]',
    busy: 'Reservando…',
    run: (id) => api(`/api/reservations/${id}`, { method: 'POST' }),
    done: (title) => `Reservaste “${title}”. Te avisamos acá cuando esté listo.`,
  },
  {
    selector: '[data-cancel-reservation]',
    busy: 'Cancelando…',
    confirm: (title) => `¿Salir de la lista de espera de “${title}”? Perderás tu lugar.`,
    confirmLabel: 'Salir de la lista',
    run: (id) => api(`/api/reservations/${id}`, { method: 'DELETE' }),
    done: (title) => `Saliste de la lista de espera de “${title}”.`,
  },
];

document.addEventListener('click', async (event) => {
  for (const action of ACTIONS) {
    const button = event.target.closest(action.selector);
    if (!button) continue;
    const { bookId, bookTitle } = button.closest('[data-book-actions]').dataset;
    if (action.confirm && !(await confirmDialog(action.confirm(bookTitle), { confirmLabel: action.confirmLabel, danger: true }))) return;

    const label = button.textContent;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = action.busy;
    try {
      await action.run(bookId);
      reloadWith(action.done(bookTitle));
    } catch (error) {
      toast(error.message, { type: 'error' });
      button.disabled = false;
      button.removeAttribute('aria-busy');
      button.textContent = label;
    }
    return;
  }
});
