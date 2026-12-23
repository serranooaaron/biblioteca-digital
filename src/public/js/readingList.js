// Para leer después: aviso por libro y quitar de la lista, sin recargar la página.
// Solicitar y reservar los maneja bookActions.js, igual que en el catálogo.
import { api, toast } from './app.js';

const filled = document.querySelector('[data-reading-filled]');
const empty = document.querySelector('[data-reading-empty]');
const counter = document.querySelector('[data-reading-count]');

// Aviso: si el servidor no acepta el cambio, la casilla vuelve a como estaba.
document.querySelectorAll('[data-reading-notify]').forEach((input) => input.addEventListener('change', async () => {
  const notify = input.checked;
  input.disabled = true;
  try {
    const data = await api(`/api/reading-list/${encodeURIComponent(input.dataset.readingNotify)}`, { method: 'PATCH', body: { notify } });
    toast(data.message);
  } catch (error) {
    input.checked = !notify;
    toast(error.message, { type: 'error' });
  } finally {
    input.disabled = false;
    input.focus();
  }
}));

// Quitar: el libro sale de la lista y el foco pasa al siguiente (o al anterior).
document.querySelectorAll('[data-reading-remove]').forEach((button) => button.addEventListener('click', async () => {
  if (button.dataset.busy) return;
  button.dataset.busy = '1';
  const item = button.closest('[data-reading-item]');
  try {
    await api(`/api/reading-list/${encodeURIComponent(button.dataset.readingRemove)}`, { method: 'DELETE' });
    const next = item.nextElementSibling ?? item.previousElementSibling;
    item.remove();
    const left = document.querySelectorAll('[data-reading-item]').length;
    if (counter) counter.textContent = left;
    if (left === 0) {
      filled.hidden = true;
      empty.hidden = false;
      empty.querySelector('a')?.focus();
    } else {
      next?.querySelector('[data-reading-remove]')?.focus();
    }
    toast('Lo quitamos de tu lista');
  } catch (error) {
    delete button.dataset.busy;
    toast(error.message, { type: 'error' });
  }
}));
