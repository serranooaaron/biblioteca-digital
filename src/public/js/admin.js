import { confirmDialog, api, reloadWith, toast } from './app.js';

const failWith = (button) => (error) => {
  toast(error.message, { type: 'error' });
  if (button) button.disabled = false;
};

/* ---------- Libros ---------- */
const dialog = document.getElementById('book-dialog');
const form = document.getElementById('book-form');
const errorEl = form.querySelector('[data-form-error]');
let editingId = null;

/* ---------- Datos de la edición (Open Library) ---------- */
const lookupStatus = form.querySelector('[data-lookup-status]');
const lookupResults = form.querySelector('[data-lookup-results]');
const olCover = form.querySelector('[data-ol-cover]');
const olCoverImg = form.querySelector('[data-ol-cover-img]');
const genreBoxes = [...form.querySelectorAll('input[type="checkbox"][name="genres"]')];
const coverThumb = (id) => `https://covers.openlibrary.org/b/id/${id}-S.jpg?default=false`;

const showOlCover = (coverId) => {
  form.elements.coverId.value = coverId ?? '';
  olCover.hidden = !coverId;
  if (coverId) olCoverImg.src = coverThumb(coverId);
};
form.querySelector('[data-ol-cover-clear]').addEventListener('click', () => showOlCover(null));

const setGenres = (genres = []) => genreBoxes.forEach((box) => { box.checked = genres.includes(box.value); });

const fillEdition = (book = {}) => {
  form.elements.isbn.value = book.isbn ?? '';
  form.elements.publisher.value = book.publisher ?? '';
  form.elements.openLibraryWork.value = book.openLibraryWork ?? '';
  form.elements.openLibraryEdition.value = book.openLibraryEdition ?? '';
  showOlCover(book.coverId);
  setGenres(book.genres);
};

// Cada resultado se arma con textContent: nada de lo que llega de Open Library se interpreta como HTML.
const renderCandidate = (candidate) => {
  const item = document.createElement('li');
  item.className = 'edition__result';
  if (candidate.coverId) {
    const img = document.createElement('img');
    img.src = coverThumb(candidate.coverId);
    img.alt = '';
    img.width = 40;
    img.height = 60;
    img.loading = 'lazy';
    item.append(img);
  }
  const info = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = candidate.title;
  const meta = document.createElement('small');
  meta.textContent = [
    candidate.authors.join(', '),
    candidate.publisher && `${candidate.publisher}${candidate.editionYear ? ` (${candidate.editionYear})` : ''}`,
    candidate.isbn && `ISBN ${candidate.isbn}`,
    candidate.spanish ? 'en español' : null,
  ].filter(Boolean).join(' · ');
  info.append(title, meta);
  const use = document.createElement('button');
  use.type = 'button';
  use.className = 'btn btn--sm btn--primary';
  use.textContent = 'Usar estos datos';
  use.addEventListener('click', () => {
    fillEdition(candidate);
    if (!form.elements.publishedYear.value && candidate.firstYear) form.elements.publishedYear.value = candidate.firstYear;
    lookupResults.replaceChildren();
    lookupStatus.textContent = `Datos de "${candidate.title}" cargados: revísalos y toca Guardar.`;
    form.elements.isbn.focus();
  });
  item.append(info, use);
  return item;
};

form.querySelector('[data-lookup]').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  const title = form.elements.title.value.trim();
  if (!title) {
    lookupStatus.textContent = 'Escribe el título para buscar.';
    form.elements.title.focus();
    return;
  }
  button.disabled = true;
  lookupResults.replaceChildren();
  lookupStatus.textContent = 'Buscando en Open Library…';
  try {
    const params = new URLSearchParams({ title, author: form.elements.author.value.trim() });
    const { payload } = await api(`/api/books/lookup?${params}`);
    lookupStatus.textContent = payload.length ? `${payload.length} ${payload.length === 1 ? 'resultado' : 'resultados'}. Elige la edición que tiene la biblioteca.` : 'No encontramos ese libro. Prueba con menos palabras o carga los datos a mano.';
    lookupResults.replaceChildren(...payload.map(renderCandidate));
  } catch (error) {
    lookupStatus.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

// Un JSON con los géneros como lista (Object.fromEntries se quedaría solo con el último).
const toBody = (data) => ({ ...Object.fromEntries(data), genres: data.getAll('genres').filter(Boolean) });

const openBookForm = (book) => {
  editingId = book?._id ?? null;
  form.reset();
  errorEl.textContent = '';
  lookupStatus.textContent = '';
  lookupResults.replaceChildren();
  fillEdition(book ?? {});
  document.getElementById('book-dialog-title').textContent = editingId ? 'Editar libro' : 'Nuevo libro';
  if (book) {
    form.elements.title.value = book.title;
    form.elements.author.value = book.author;
    form.elements.publishedYear.value = book.publishedYear;
  }
  dialog.showModal();
  form.elements.title.focus();
};

document.querySelector('[data-new-book]')?.addEventListener('click', () => openBookForm(null));
dialog.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', () => dialog.close()));

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorEl.textContent = '';
  if (!form.checkValidity()) {
    const invalid = form.querySelector(':invalid');
    errorEl.textContent = `${invalid.labels?.[0]?.textContent ?? 'Campo'}: ${invalid.validationMessage}`;
    invalid.focus();
    return;
  }

  const data = new FormData(form);
  const hasCover = form.elements.cover.files.length > 0;
  if (!hasCover) data.delete('cover');

  // Alta con portada -> /withcover (multipart); alta sin portada -> JSON; edición -> PUT multipart.
  let request;
  if (editingId) request = api(`/api/books/${editingId}`, { method: 'PUT', body: data });
  else if (hasCover) request = api('/api/books/withcover', { method: 'POST', body: data });
  else request = api('/api/books', { method: 'POST', body: toBody(data) });

  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    await request;
    reloadWith(editingId ? 'Libro actualizado' : 'Libro agregado al catálogo');
  } catch (error) {
    errorEl.textContent = error.message === 'Incomplete values' ? 'Completa todos los campos' : error.message;
    submit.disabled = false;
  }
});

document.querySelector('[data-books-table]')?.addEventListener('click', async (event) => {
  const row = event.target.closest('[data-book]');
  if (!row) return;
  const book = JSON.parse(row.dataset.book);

  if (event.target.closest('[data-edit-book]')) return openBookForm(book);

  const del = event.target.closest('[data-delete-book]');
  if (del && (await confirmDialog(`¿Borrar “${book.title}” del catálogo? No se puede deshacer.`, { confirmLabel: 'Borrar', danger: true }))) {
    del.disabled = true;
    api(`/api/books/${book._id}`, { method: 'DELETE' }).then(() => reloadWith('Libro borrado'), failWith(del));
  }
});

/* ---------- Préstamos ---------- */
document.querySelector('[data-lend-form]')?.addEventListener('submit', (event) => {
  event.preventDefault();
  const lendForm = event.currentTarget;
  const { uid, bid } = Object.fromEntries(new FormData(lendForm));
  if (!uid || !bid) return toast('Elige un usuario y un libro', { type: 'error' });
  const submit = lendForm.querySelector('[type="submit"]');
  submit.disabled = true;
  api(`/api/loans/${uid}/${bid}`, { method: 'POST' }).then(() => reloadWith('Préstamo registrado'), failWith(submit));
});

document.querySelector('[data-loans-table]')?.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-return-loan]');
  if (!button) return;
  const row = button.closest('[data-loan]');
  if (!(await confirmDialog('¿Registrar la devolución de este libro?', { confirmLabel: 'Registrar devolución' }))) return;
  button.disabled = true;
  api(`/api/loans/${row.dataset.loan}/return`, { method: 'PUT' })
    .then((result) => reloadWith(result.payload?.lateDays ? `Devolución registrada. ${result.message}.` : 'Devolución registrada'), failWith(button));
});

// Lectores bloqueados por atraso: el personal puede levantar el bloqueo.
document.querySelector('[data-blocked-list]')?.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-lift-block]');
  if (!button) return;
  const name = button.dataset.name;
  if (!(await confirmDialog(`¿Levantar el bloqueo de ${name}? Va a poder pedir y reservar libros desde ahora.`, { confirmLabel: 'Levantar bloqueo' }))) return;
  button.disabled = true;
  api(`/api/loans/blocks/${button.dataset.liftBlock}`, { method: 'DELETE' }).then(() => reloadWith(`Levantaste el bloqueo de ${name}`), failWith(button));
});

/* ---------- Usuarios ---------- */
const usersTable = document.querySelector('[data-users-table]');

usersTable?.addEventListener('change', (event) => {
  const select = event.target.closest('[data-role]');
  if (!select) return;
  const row = select.closest('[data-user]');
  const previous = select.querySelector('[selected]')?.value;
  select.disabled = true;
  api(`/api/users/${row.dataset.user}`, { method: 'PUT', body: { role: select.value } })
    .then(() => {
      toast(`${row.dataset.userName} ahora es ${select.selectedOptions[0].textContent.toLowerCase()}`);
      select.querySelectorAll('option').forEach((option) => option.toggleAttribute('selected', option.value === select.value));
      select.disabled = false;
    })
    .catch((error) => {
      toast(error.message, { type: 'error' });
      if (previous) select.value = previous;
      select.disabled = false;
    });
});

usersTable?.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-delete-user]');
  if (!button) return;
  const row = button.closest('[data-user]');
  if (!(await confirmDialog(`¿Borrar la cuenta de ${row.dataset.userName}? No se puede deshacer.`, { confirmLabel: 'Borrar cuenta', danger: true }))) return;
  button.disabled = true;
  api(`/api/users/${row.dataset.user}`, { method: 'DELETE' }).then(() => reloadWith('Usuario borrado'), failWith(button));
});

/* ---------- Mensajes de contacto ---------- */
// Marcar como respondido (o volver a pendiente) cambia la tarjeta y los contadores en el lugar, sin recargar.
const updatePending = (change) => {
  const number = document.querySelector('[data-pending-number]');
  const pending = Math.max(0, Number(number.textContent) + change);
  number.textContent = pending;
  document.querySelector('[data-pending-badge]').hidden = pending === 0;
  document.querySelector('[data-pending-text]').textContent = `${pending} ${pending === 1 ? 'mensaje pendiente' : 'mensajes pendientes'}`;
};
document.querySelector('[data-messages]')?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-message-status]');
  if (!button) return;
  const card = button.closest('[data-message]');
  const status = button.dataset.messageStatus;
  button.disabled = true;
  api(`/api/contact/${card.dataset.message}`, { method: 'PATCH', body: { status } })
    .then(() => {
      const answered = status === 'respondido';
      card.classList.toggle('message--pending', !answered);
      const badge = card.querySelector('[data-message-badge]');
      badge.textContent = answered ? 'Respondido' : 'Pendiente';
      badge.classList.toggle('badge--ok', answered);
      badge.classList.toggle('badge--off', !answered);
      button.dataset.messageStatus = answered ? 'pendiente' : 'respondido';
      button.textContent = answered ? 'Volver a pendiente' : 'Marcar como respondido';
      button.classList.toggle('btn--primary', !answered);
      button.disabled = false;
      updatePending(answered ? -1 : 1);
      toast(answered ? 'Mensaje marcado como respondido' : 'Mensaje de nuevo pendiente');
    })
    .catch(failWith(button));
});

/* ---------- Solicitudes de préstamo ---------- */
// Aprobar crea el préstamo; rechazar libera el libro y le manda el motivo (si hay) al lector.
document.querySelector('[data-requests]')?.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-approve], [data-reject]');
  if (!button) return;
  const card = button.closest('[data-request]');
  const { requestTitle: title, requestReader: reader } = card.dataset;
  const approving = button.matches('[data-approve]');
  const reason = card.querySelector('[name="reason"]').value.trim();
  const question = approving
    ? `¿Aprobar el préstamo de “${title}” a ${reader}?`
    : `¿Rechazar la solicitud de ${reader} para “${title}”?${reason ? '' : ' No escribiste un motivo.'}`;
  if (!(await confirmDialog(question, { confirmLabel: approving ? 'Aprobar' : 'Rechazar', danger: !approving }))) return;

  const buttons = card.querySelectorAll('button');
  buttons.forEach((item) => { item.disabled = true; });
  button.setAttribute('aria-busy', 'true');
  try {
    await api(`/api/loan-requests/${card.dataset.request}/${approving ? 'approve' : 'reject'}`, { method: 'PUT', body: approving ? undefined : { reason } });
    reloadWith(approving ? `Aprobaste el préstamo de “${title}” a ${reader}.` : `Rechazaste la solicitud de ${reader}.`);
  } catch (error) {
    toast(error.message, { type: 'error' });
    buttons.forEach((item) => { item.disabled = false; });
    button.removeAttribute('aria-busy');
  }
});
