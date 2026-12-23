// Utilidades compartidas por todas las páginas: avisos, llamadas a la API,
// menú móvil y cierre de sesión.

// Avisos a la vista como mucho: el más viejo deja lugar al nuevo, así nunca se apilan fuera de la pantalla.
const MAX_TOASTS = 3;

export const toast = (message, { type = 'ok' } = {}) => {
  const container = document.getElementById('toasts');
  if (!container) return;
  // El mismo aviso no se repite: si ya está a la vista, se reemplaza y vuelve a contar su tiempo.
  [...container.children].find((item) => item.dataset.message === message)?.remove();
  const el = document.createElement('div');
  el.dataset.message = message;
  el.className = `toast${type === 'error' ? ' toast--error' : ''}`;
  el.textContent = message;
  container.append(el);
  while (container.children.length > MAX_TOASTS) container.firstElementChild.remove();
  // Los errores quedan más tiempo: hay que alcanzar a leerlos.
  setTimeout(() => el.remove(), type === 'error' ? 7000 : 4000);
};

// Diálogo de confirmación propio (reemplaza a confirm() del navegador): se cierra con Escape,
// con "Cancelar" o tocando fuera, y devuelve true solo si se confirma.
export const confirmDialog = (message, { confirmLabel = 'Confirmar', cancelLabel = 'Cancelar', danger = false } = {}) =>
  new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'modal confirm';
    dialog.setAttribute('aria-labelledby', 'confirm-message');

    const text = document.createElement('p');
    text.id = 'confirm-message';
    text.className = 'confirm__message';
    text.textContent = message;

    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn--ghost';
    cancel.textContent = cancelLabel;

    const accept = document.createElement('button');
    accept.type = 'button';
    accept.className = `btn ${danger ? 'btn--danger' : 'btn--primary'}`;
    accept.textContent = confirmLabel;

    const actions = document.createElement('div');
    actions.className = 'modal__foot';
    actions.append(cancel, accept);
    dialog.append(text, actions);
    document.body.append(dialog);

    const opener = document.activeElement;
    const close = (result) => {
      dialog.close();
      dialog.remove();
      opener?.focus?.();
      resolve(result);
    };
    cancel.addEventListener('click', () => close(false));
    accept.addEventListener('click', () => close(true));
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(false); });
    dialog.addEventListener('click', (event) => { if (event.target === dialog) close(false); });

    dialog.showModal();
    // En acciones que no se pueden deshacer el foco arranca en "Cancelar".
    (danger ? cancel : accept).focus();
  });

// fetch a la API; acepta JSON o FormData. Lanza un Error con el mensaje del servidor si falla.
export const api = async (url, { method = 'GET', body } = {}) => {
  const isForm = body instanceof FormData;
  const res = await fetch(url, {
    method,
    headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || 'Ocurrió un error, intenta de nuevo');
    error.status = res.status;
    throw error;
  }
  return data;
};

// Muestra un aviso después de recargar la página (si el navegador permite sessionStorage).
const FLASH_KEY = 'biblioteca-flash';
export const reloadWith = (message) => {
  try { sessionStorage.setItem(FLASH_KEY, message); } catch {}
  window.location.reload();
};
try {
  const flash = sessionStorage.getItem(FLASH_KEY);
  if (flash) {
    sessionStorage.removeItem(FLASH_KEY);
    toast(flash);
  }
} catch {}

// Aviso "confirma tu email": reenvía el link. El botón queda deshabilitado mientras envía.
document.querySelectorAll('[data-verify-resend]').forEach((button) => button.addEventListener('click', async () => {
  button.disabled = true;
  try {
    const data = await api('/api/sessions/verify/resend', { method: 'POST' });
    toast(data.message);
  } catch (error) {
    toast(error.message, { type: 'error' });
  } finally {
    button.disabled = false;
  }
}));

document.querySelector('[data-logout]')?.addEventListener('click', async () => {
  await api('/api/sessions/logout', { method: 'POST' }).catch(() => {});
  window.location.href = '/';
});

// Portadas que no cargan (Open Library sin esa tapa, o una imagen subida que ya no está en el
// servidor): se muestra la tapa generada con el título. Las que fallaron antes de que cargue
// este script se detectan al revisar las imágenes ya terminadas.
const useFallbackCover = (img) => {
  const fallback = img.nextElementSibling;
  if (!fallback?.matches('[data-cover-fallback]')) return;
  fallback.hidden = false;
  img.remove();
};
document.addEventListener('error', (event) => {
  if (event.target instanceof HTMLImageElement && event.target.matches('[data-cover-img]')) useFallbackCover(event.target);
}, true);
document.querySelectorAll('[data-cover-img]').forEach((img) => {
  if (img.complete && img.naturalWidth === 0) useFallbackCover(img);
});

// Botón de tema: alterna entre claro y oscuro y recuerda la elección. Sin elección guardada
// manda la preferencia del sistema (y el botón muestra el tema que se ve en ese momento).
const THEME_KEY = 'biblioteca-tema';
const themeToggle = document.querySelector('[data-theme-toggle]');
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
const currentTheme = () => document.documentElement.dataset.theme || (systemDark.matches ? 'dark' : 'light');
const paintThemeToggle = () => {
  if (!themeToggle) return;
  const label = currentTheme() === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro';
  themeToggle.setAttribute('aria-label', label);
  themeToggle.title = label;
};
themeToggle?.addEventListener('click', () => {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem(THEME_KEY, next); } catch {}
  // La barra del navegador del celular toma el color del tema elegido.
  document.querySelectorAll('[data-theme-color]').forEach((meta) => {
    meta.media = meta.dataset.themeColor === next ? 'all' : 'not all';
  });
  // Sin aviso: el cambio se ve en toda la página y el botón cambia de ícono y de etiqueta.
  paintThemeToggle();
});
systemDark.addEventListener('change', paintThemeToggle);
// Con un tema guardado, la barra del navegador también lo sigue desde el primer momento.
if (document.documentElement.dataset.theme) {
  document.querySelectorAll('[data-theme-color]').forEach((meta) => {
    meta.media = meta.dataset.themeColor === document.documentElement.dataset.theme ? 'all' : 'not all';
  });
}
paintThemeToggle();

const navToggle = document.querySelector('[data-nav-toggle]');
navToggle?.addEventListener('click', () => {
  const nav = document.getElementById('main-nav');
  const open = nav.classList.toggle('is-open');
  navToggle.setAttribute('aria-expanded', String(open));
});

document.addEventListener('click', (event) => {
  const menu = document.querySelector('.user-menu[open]');
  if (menu && !menu.contains(event.target)) menu.removeAttribute('open');
});

// "Para leer después" en el catálogo y en la página del libro: <button data-save-book="ID" aria-pressed>.
// Guarda o quita sin recargar. No se deshabilita mientras espera (perdería el foco del teclado):
// un segundo clic en el medio se ignora.
document.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-save-book]');
  if (!button) return;
  event.preventDefault();
  if (button.dataset.busy) return;
  const id = button.dataset.saveBook;
  const saved = button.getAttribute('aria-pressed') === 'true';
  button.dataset.busy = '1';
  button.setAttribute('aria-busy', 'true');
  try {
    await api(`/api/reading-list/${encodeURIComponent(id)}`, { method: saved ? 'DELETE' : 'POST' });
    document.querySelectorAll('button[data-save-book]').forEach((item) => {
      if (item.dataset.saveBook === id) item.setAttribute('aria-pressed', String(!saved));
    });
    document.querySelectorAll('[data-save-hint]').forEach((item) => { if (item.dataset.saveHint === id) item.hidden = saved; });
    toast(saved ? 'Lo quitamos de tu lista' : 'Guardado para leer después');
  } catch (error) {
    if (error.status === 401) {
      window.location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
      return;
    }
    toast(error.message, { type: 'error' });
  } finally {
    delete button.dataset.busy;
    button.removeAttribute('aria-busy');
  }
});
