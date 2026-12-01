// Avisos por email de la biblioteca: reserva lista para retirar y préstamo por vencer (o vencido).
// Los datos salen de la base y el texto que viene de ella va escapado en el HTML.
import { appUrl, escapeHtml, mailer } from './mailer.js';

const dateFormatter = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });
const formatDate = (value) => dateFormatter.format(new Date(value));
const linkTo = (path) => {
  const base = appUrl();
  return base ? `${base}${path}` : null;
};

const send = ({ user, subject, paragraphs, link, linkLabel }) => {
  const greeting = `Hola, ${user.first_name}:`;
  return mailer.send({
    to: user.email,
    name: `${user.first_name} ${user.last_name}`,
    subject,
    text: [greeting, '', ...paragraphs, ...(link ? ['', `${linkLabel}: ${link}`] : [])].join('\n'),
    html: `<p>${escapeHtml(greeting)}</p>${paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join('')}`
      + (link ? `<p><a href="${escapeHtml(link)}">${escapeHtml(linkLabel)}</a></p>` : ''),
  });
};

// El libro que esperaba quedó apartado para el lector.
export const sendHoldReadyEmail = ({ user, book, heldUntil }) => send({
  user,
  subject: `Tu reserva de "${book.title}" está lista · Biblioteca Digital`,
  paragraphs: [
    `"${book.title}" de ${book.author} ya está disponible y lo apartamos para ti.`,
    `Pídelo antes del ${formatDate(heldUntil)}: si no, pasa a la siguiente persona de la lista.`,
  ],
  link: linkTo(`/libros/${book._id}`),
  linkLabel: 'Pedir el libro',
});

// Recordatorio de devolución: antes del vencimiento, o si ya venció sin aviso previo.
export const sendDueReminderEmail = ({ user, book, dueDate, overdue }) => send({
  user,
  subject: overdue
    ? `Venció el préstamo de "${book.title}" · Biblioteca Digital`
    : `El préstamo de "${book.title}" vence pronto · Biblioteca Digital`,
  paragraphs: overdue
    ? [`El préstamo de "${book.title}" venció el ${formatDate(dueDate)}.`, 'Devuélvelo cuanto antes: otros lectores pueden estar esperándolo.']
    : [`El préstamo de "${book.title}" vence el ${formatDate(dueDate)}.`, 'Puedes devolverlo desde "Mis préstamos" cuando termines.'],
  link: linkTo('/mis-prestamos'),
  linkLabel: 'Ver mis préstamos',
});
