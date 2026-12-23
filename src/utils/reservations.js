import mongoose from 'mongoose';
import bookModel from '../dao/models/Book.js';
import { booksService, reservationsService, usersService } from '../services/index.js';
import { sendHoldReadyEmail } from './libraryEmails.js';

export const HOLD_DAYS = 3;
export const MAX_RESERVATIONS = 3;

// El apartado dura hasta el final del día número HOLD_DAYS, igual que el vencimiento de los préstamos.
export const holdUntilFrom = (start = new Date()) => {
  const until = new Date(start);
  until.setDate(until.getDate() + HOLD_DAYS);
  until.setHours(23, 59, 59, 999);
  return until;
};

export const isHeld = (book, now = new Date()) => Boolean(book.heldFor && book.heldUntil && new Date(book.heldUntil) > now);
export const isHeldFor = (book, userId, now = new Date()) => isHeld(book, now) && String(book.heldFor) === String(userId);

// Avisa por email que el libro quedó apartado. Sale después de responder: si Brevo falla,
// el apartado sigue en pie y el lector lo ve igual en la página.
const notifyHold = async (userId, book, heldUntil) => {
  const user = await usersService.getUserById(userId);
  if (!user || !book) return;
  await sendHoldReadyEmail({ user, book, heldUntil });
};

// Aparta el libro para el primero de su lista de espera, o lo deja libre si no espera nadie.
export const assignHold = async (bookId) => {
  const next = await reservationsService.getAll({ book: bookId }).sort({ createdAt: 1, _id: 1 }).limit(1).lean();
  const hold = next.length ? { heldFor: next[0].user, heldUntil: holdUntilFrom() } : { heldFor: null, heldUntil: null };
  const book = await booksService.update(bookId, hold);
  if (hold.heldFor) {
    notifyHold(hold.heldFor, book, hold.heldUntil).catch((error) => console.error(`No se pudo avisar la reserva del libro ${bookId}: ${error.message}`));
  }
  return book;
};

// Apartados que nadie retiró a tiempo: ese lector pierde su lugar y el libro pasa al siguiente de la lista.
export const releaseExpiredHolds = async (now = new Date()) => {
  // Operador puesto por el servidor: se marca como confiable para sanitizeFilter.
  const expired = await booksService.getAll({ heldUntil: mongoose.trusted({ $ne: null, $lt: now }) }).select('heldFor heldUntil').lean();
  let released = 0;
  for (const book of expired) {
    // Corre en cada página: si dos pedidos encuentran el mismo apartado vencido, solo uno lo
    // libera (y avisa al siguiente). El otro no encuentra nada que cambiar.
    const claimed = await bookModel.updateOne(
      { _id: book._id, heldFor: book.heldFor, heldUntil: book.heldUntil },
      { $set: { heldFor: null, heldUntil: null } },
    );
    if (claimed.modifiedCount !== 1) continue;
    await reservationsService.deleteMany({ book: book._id, user: book.heldFor });
    await assignHold(book._id);
    released += 1;
  }
  return released;
};

// Lugar de un lector en la lista de un libro (1 = el próximo).
export const positionOf = async (reservation) =>
  (await reservationsService.count({ book: reservation.book, createdAt: mongoose.trusted({ $lt: reservation.createdAt }) })) + 1;

// Reservas de un lector con su lugar en cada lista: Map<bookId, { position, createdAt }>.
export const reservationsOf = async (userId) => {
  const mine = await reservationsService.getAll({ user: userId }).sort({ createdAt: 1 }).lean();
  const entries = await Promise.all(
    mine.map(async (reservation) => [String(reservation.book), { position: await positionOf(reservation), createdAt: reservation.createdAt }])
  );
  return new Map(entries);
};

// Qué puede hacer un lector con un libro: solicitarlo, reservarlo, o ver su lugar en la lista.
// myRequests: solicitudes pendientes del lector (Map<bookId, { expiresAt }>).
// savedIds: libros que el lector guardó para leer después.
export const bookState = (book, { userId, myBookIds = new Set(), myReservations = new Map(), myRequests = new Map(), savedIds = new Set(), waiting = {}, now = new Date() } = {}) => {
  const id = String(book._id);
  const held = isHeld(book, now);
  const heldForMe = Boolean(userId) && held && String(book.heldFor) === String(userId);
  const mine = myBookIds.has(id);
  const canBorrow = Boolean(book.available) && (!held || heldForMe);
  const reservation = myReservations.get(id);
  const myRequest = myRequests.get(id);
  return {
    mine,
    canBorrow,
    // Lo solicitó este lector y espera el OK de la biblioteca.
    requestedByMe: Boolean(myRequest) && !book.available,
    requestExpiresAt: myRequest?.expiresAt ?? null,
    heldForMe,
    heldForOther: Boolean(book.available) && held && !heldForMe,
    heldUntil: held ? book.heldUntil : null,
    reservedByMe: Boolean(reservation) && !heldForMe,
    position: reservation?.position ?? null,
    waiting: waiting[id] || 0,
    saved: savedIds.has(id),
  };
};
