// Avisos por email de la biblioteca: reserva lista para retirar, préstamo por vencer (o vencido) y
// respuesta a una solicitud de préstamo. Los datos salen de la base y el formato lo arma
// renderEmail, que escapa todo el texto en el HTML.
import { appUrl, mailer } from './mailer.js';
import { renderEmail } from './emailLayout.js';

const dateFormatter = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });
const formatDate = (value) => dateFormatter.format(new Date(value));
const linkTo = (base, path) => (base ? `${base}${path}` : null);
const bookLabel = (book) => (book.author ? `${book.title}, de ${book.author}` : book.title);

// Asunto, HTML y texto plano listos para enviar.
const build = (subject, mail) => ({ subject, ...renderEmail(mail) });

const deliver = (user, email) => mailer.send({
  to: user.email,
  name: `${user.first_name} ${user.last_name}`,
  ...email,
});

// ----- Armados: devuelven asunto y contenido sin tocar la base. Los usa el envío y
// scripts/preview-emails.js para ver cómo quedan.

// El libro que esperaba quedó apartado para el lector.
export const holdReadyEmail = ({ user, book, heldUntil, base }) => {
  const link = linkTo(base, `/libros/${book._id}`);
  return build(`Tu reserva de "${book.title}" está lista · Biblioteca Digital`, {
    preheader: `Lo apartamos para ti hasta el ${formatDate(heldUntil)}.`,
    badge: { label: 'Reserva lista', tone: 'ok' },
    title: 'Tu libro te está esperando',
    greeting: `Hola, ${user.first_name}:`,
    intro: [['"', { strong: book.title }, `"${book.author ? ` de ${book.author}` : ''} ya está disponible y lo apartamos para ti.`]],
    facts: [
      { label: 'Libro', value: bookLabel(book) },
      { label: 'Apartado hasta', value: formatDate(heldUntil) },
    ],
    body: [`Solicítalo antes del ${formatDate(heldUntil)}: si no, pasa a la siguiente persona de la lista.`],
    cta: link ? { label: 'Solicitar el libro', url: link } : null,
    siteUrl: base,
  });
};

// Recordatorio de devolución: antes del vencimiento, o si ya venció sin aviso previo.
export const dueReminderEmail = ({ user, book, dueDate, overdue, base }) => {
  const link = linkTo(base, '/mis-prestamos');
  return build(overdue
    ? `Venció el préstamo de "${book.title}" · Biblioteca Digital`
    : `El préstamo de "${book.title}" vence pronto · Biblioteca Digital`, {
    preheader: overdue ? `Venció el ${formatDate(dueDate)}: devuélvelo cuanto antes.` : `Vence el ${formatDate(dueDate)}.`,
    badge: overdue ? { label: 'Préstamo vencido', tone: 'alert' } : { label: 'Vence pronto', tone: 'wait' },
    title: overdue ? 'Tu préstamo ya venció' : 'Tu préstamo vence pronto',
    greeting: `Hola, ${user.first_name}:`,
    intro: overdue
      ? [['El préstamo de "', { strong: book.title }, `" venció el ${formatDate(dueDate)}.`]]
      : [['El préstamo de "', { strong: book.title }, `" vence el ${formatDate(dueDate)}.`]],
    facts: [
      { label: 'Libro', value: bookLabel(book) },
      { label: overdue ? 'Venció el' : 'Vence el', value: formatDate(dueDate) },
    ],
    body: [overdue
      ? 'Devuélvelo cuanto antes: otros lectores pueden estar esperándolo.'
      : 'Puedes devolverlo desde "Mis préstamos" cuando termines, o renovarlo una vez si nadie lo reservó.'],
    cta: link ? { label: 'Ver mis préstamos', url: link } : null,
    siteUrl: base,
  });
};

// Respuesta a una solicitud de préstamo: aprobada (con el vencimiento), rechazada (con el motivo
// si lo hay) o vencida porque nadie la respondió a tiempo. null si el estado no tiene email.
export const requestDecisionEmail = ({ user, book, status, reason, dueDate, base }) => {
  const link = linkTo(base, '/mis-prestamos');
  const common = { greeting: `Hola, ${user.first_name}:`, cta: link ? { label: 'Ver mis préstamos', url: link } : null, siteUrl: base };
  if (status === 'aprobada') {
    return build(`Aprobamos tu préstamo de "${book.title}" · Biblioteca Digital`, {
      ...common,
      preheader: dueDate ? `El préstamo vence el ${formatDate(dueDate)}.` : 'Ya puedes leerlo.',
      badge: { label: 'Préstamo aprobado', tone: 'ok' },
      title: '¡Tu préstamo está aprobado!',
      intro: [['La biblioteca aprobó tu solicitud de "', { strong: book.title }, `"${book.author ? ` de ${book.author}` : ''}.`]],
      facts: [
        { label: 'Libro', value: bookLabel(book) },
        ...(dueDate ? [{ label: 'Vence el', value: formatDate(dueDate) }] : []),
      ],
      body: dueDate ? [`El préstamo vence el ${formatDate(dueDate)}. Puedes renovarlo una vez si nadie lo reservó.`] : [],
    });
  }
  if (status === 'rechazada') {
    return build(`No pudimos prestarte "${book.title}" · Biblioteca Digital`, {
      ...common,
      preheader: reason ? `Motivo: ${reason}` : 'Revisa el catálogo para pedir otro libro.',
      badge: { label: 'Solicitud no aprobada', tone: 'alert' },
      title: 'No pudimos prestarte este libro',
      intro: [['La biblioteca no aprobó tu solicitud de "', { strong: book.title }, '".']],
      facts: [
        { label: 'Libro', value: bookLabel(book) },
        ...(reason ? [{ label: 'Motivo', value: reason }] : []),
      ],
      body: ['Si tienes dudas, escríbenos desde la página de Ayuda.'],
    });
  }
  if (status === 'vencida') {
    return build(`Venció tu solicitud de "${book.title}" · Biblioteca Digital`, {
      ...common,
      preheader: 'Puedes volver a solicitarlo si sigue disponible.',
      badge: { label: 'Solicitud vencida', tone: 'info' },
      title: 'Tu solicitud venció',
      intro: [['Tu solicitud de "', { strong: book.title }, '" no se respondió a tiempo y venció.']],
      facts: [{ label: 'Libro', value: bookLabel(book) }],
      body: ['Puedes volver a solicitarlo desde el catálogo si sigue disponible.'],
    });
  }
  return null;
};

// Libros de "Para leer después" que quedaron libres para pedir. Uno por lector con todos juntos.
const MAX_LISTED = 10;
export const readingListEmail = ({ user, books, base }) => {
  const shown = books.slice(0, MAX_LISTED);
  const rest = books.length - shown.length;
  const one = books.length === 1;
  return build(one
    ? `"${books[0].title}" ya se puede pedir · Biblioteca Digital`
    : `${books.length} libros de tu lista ya se pueden pedir · Biblioteca Digital`, {
    preheader: one ? 'Está disponible en la biblioteca.' : 'Están disponibles en la biblioteca.',
    badge: { label: 'Para leer después', tone: 'info' },
    title: one ? 'Un libro de tu lista está disponible' : 'Libros de tu lista están disponibles',
    greeting: `Hola, ${user.first_name}:`,
    intro: [one
      ? ['"', { strong: books[0].title }, '", que guardaste para leer después, ya se puede pedir.']
      : 'Estos libros que guardaste para leer después ya se pueden pedir:'],
    facts: shown.map((book) => ({ label: 'Libro', value: bookLabel(book) })),
    body: [
      ...(rest > 0 ? [`Y ${rest === 1 ? 'otro más' : `${rest} más`} en tu lista.`] : []),
      'Están libres para cualquier lector: solicítalos pronto si los quieres.',
    ],
    cta: base ? { label: 'Ver mi lista', url: `${base}/para-leer` } : null,
    note: 'Te escribimos porque tienes el aviso prendido en tu lista. Lo puedes apagar desde esa página.',
    siteUrl: base,
  });
};

// ----- Envíos: los usan los servicios, con los mismos argumentos que antes.

export const sendHoldReadyEmail = ({ user, book, heldUntil }) =>
  deliver(user, holdReadyEmail({ user, book, heldUntil, base: appUrl() }));

export const sendDueReminderEmail = ({ user, book, dueDate, overdue }) =>
  deliver(user, dueReminderEmail({ user, book, dueDate, overdue, base: appUrl() }));

export const sendRequestDecisionEmail = ({ user, book, status, reason, dueDate }) => {
  const email = requestDecisionEmail({ user, book, status, reason, dueDate, base: appUrl() });
  return email ? deliver(user, email) : null;
};

export const sendReadingListEmail = ({ user, books }) =>
  deliver(user, readingListEmail({ user, books, base: appUrl() }));
