import { api, confirmDialog, reloadWith, toast } from './app.js';

// "Renovar": pide LOAN_DAYS días más. El servidor vuelve a comprobar que se pueda.
const renew = async (button) => {
  const loan = button.closest('[data-loan]');
  const title = loan.querySelector('h3').textContent;
  if (!(await confirmDialog(`¿Renovar “${title}”? Va a vencer el ${button.dataset.renewUntil}.`, { confirmLabel: 'Renovar' }))) return;

  button.disabled = true;
  button.textContent = 'Renovando…';
  try {
    await api(`/api/loans/${loan.dataset.loan}/renew`, { method: 'PUT' });
    reloadWith(`Renovaste “${title}”: ahora vence el ${button.dataset.renewUntil}.`);
  } catch (error) {
    toast(error.message, { type: 'error' });
    button.disabled = false;
    button.textContent = 'Renovar';
  }
};

// "Devolver": registra la devolución y recarga para pasar el libro al historial.
document.querySelector('[data-active-list]')?.addEventListener('click', async (event) => {
  const renewButton = event.target.closest('[data-renew]');
  if (renewButton) return renew(renewButton);
  const button = event.target.closest('[data-return]');
  if (!button) return;
  const loan = button.closest('[data-loan]');
  const title = loan.querySelector('h3').textContent;
  if (!(await confirmDialog(`¿Devolver “${title}”?`, { confirmLabel: 'Devolver' }))) return;

  button.disabled = true;
  try {
    const result = await api(`/api/loans/${loan.dataset.loan}/return`, { method: 'PUT' });
    // Devuelto tarde: el servidor dice hasta cuándo no puede pedir ni reservar.
    reloadWith(result.payload?.lateDays ? `Devolviste “${title}”. ${result.message}.` : `Devolviste “${title}”. ¡Gracias!`);
  } catch (error) {
    toast(error.message, { type: 'error' });
    button.disabled = false;
  }
});
