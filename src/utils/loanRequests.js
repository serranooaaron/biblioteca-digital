// Solicitudes de préstamo: el lector pide un libro, el libro queda apartado para él y el personal
// de la biblioteca la aprueba (se crea el préstamo) o la rechaza. Si nadie responde en
// REQUEST_DAYS días, vence sola. Cada cambio de estado es condicional ("solo si sigue pendiente"):
// dos respuestas a la vez, o una respuesta y el vencimiento, aplican una sola.
import mongoose from 'mongoose';
import bookModel from '../dao/models/Book.js';
import loanRequestModel from '../dao/models/LoanRequest.js';
import { booksService, loansService, reservationsService, usersService } from '../services/index.js';
import { MAX_ACTIVE_LOANS, dueDateFrom } from './loans.js';
import { borrowBlock } from './penalties.js';
import { assignHold, isHeld, isHeldFor, releaseExpiredHolds } from './reservations.js';
import { sendRequestDecisionEmail } from './libraryEmails.js';

export const REQUEST_DAYS = 3;

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// La solicitud espera hasta el final del día número REQUEST_DAYS, como los apartados.
export const requestExpiresFrom = (start = new Date()) => {
  const until = new Date(start);
  until.setDate(until.getDate() + REQUEST_DAYS);
  until.setHours(23, 59, 59, 999);
  return until;
};

// Solicitudes pendientes de un lector: cuentan para el tope de libros a la vez.
export const pendingRequestsOf = (userId) => loanRequestModel.find({ user: userId, status: 'pendiente' }).lean();

// Presta un libro: lo suma a los libros del lector, lo marca prestado, lo saca de su lista de
// espera y crea el préstamo. Lo usan el préstamo que registra el personal y la aprobación.
export const startLoan = async ({ user, book }) => {
  user.books.push(book._id);
  await usersService.update(user._id, { books: user.books });
  await booksService.update(book._id, { available: false, borrower: user._id, heldFor: null, heldUntil: null, requestedBy: null });
  await reservationsService.deleteMany({ book: book._id, user: user._id });
  return loansService.create({ user: user._id, book: book._id, dueDate: dueDateFrom() });
};

// Libera el libro de una solicitud que no se aprobó. Si alguien lo esperaba, queda apartado
// para el primero de la lista; si no, vuelve a estar disponible.
const releaseBook = async (request) => {
  await bookModel.updateOne({ _id: request.book, requestedBy: request.user }, { $set: { available: true, requestedBy: null } });
  await assignHold(request.book);
};

// Avisa al lector por email después de responder: si el email falla, la decisión queda igual.
const notify = (request, extra = {}) => {
  Promise.all([usersService.getUserById(request.user), booksService.getBy({ _id: request.book })])
    .then(([user, book]) => (user && book ? sendRequestDecisionEmail({ user, book, status: request.status, reason: request.reason, ...extra }) : null))
    .catch((error) => console.error(`No se pudo avisar la solicitud ${request._id}: ${error.message}`));
};

// Pasa una solicitud pendiente a otro estado. Devuelve la solicitud actualizada o null si ya no
// estaba pendiente (otro la respondió antes o venció).
const closeRequest = (filter, set) => loanRequestModel.findOneAndUpdate(
  { ...filter, status: 'pendiente' },
  { $set: { decidedAt: new Date(), ...set } },
  { returnDocument: 'after' },
).lean();

// Solicitudes que nadie respondió a tiempo: vencen, el libro se libera y el lector recibe un email.
export const expireLoanRequests = async (now = new Date()) => {
  const stale = await loanRequestModel.find({ status: 'pendiente', expiresAt: mongoose.trusted({ $lt: now }) }).select('_id').lean();
  let expired = 0;
  for (const { _id } of stale) {
    const request = await closeRequest({ _id }, { status: 'vencida' });
    if (!request) continue;
    await releaseBook(request);
    notify(request);
    expired += 1;
  }
  return expired;
};

// Un lector solicita un libro disponible (o apartado para él).
export const createRequest = async ({ userId, bookId }) => {
  if (!mongoose.isValidObjectId(bookId)) throw new RequestError(404, 'Book not found');
  await Promise.all([releaseExpiredHolds(), expireLoanRequests()]);
  const [user, book] = await Promise.all([usersService.getUserById(userId), booksService.getBy({ _id: bookId })]);
  if (!user) throw new RequestError(404, 'User not found');
  if (!book) throw new RequestError(404, 'Book not found');
  if (String(book.requestedBy) === String(user._id)) throw new RequestError(409, 'Ya solicitaste este libro: espera el OK de la biblioteca');
  if (!book.available) throw new RequestError(400, 'El libro no está disponible: puedes reservarlo');
  if (isHeld(book) && !isHeldFor(book, user._id)) throw new RequestError(409, 'Este libro está reservado para otro lector');
  const blocked = await borrowBlock(user._id);
  if (blocked) throw new RequestError(403, blocked);
  const pending = await loanRequestModel.countDocuments({ user: user._id, status: 'pendiente' });
  if (user.books.length + pending >= MAX_ACTIVE_LOANS) {
    throw new RequestError(400, `Puedes tener hasta ${MAX_ACTIVE_LOANS} libros a la vez, contando las solicitudes que esperan el OK`);
  }

  // Tomar el libro en una sola operación: de dos lectores que lo piden a la vez, gana uno.
  const now = new Date();
  const claimed = await bookModel.updateOne(
    {
      _id: book._id,
      available: true,
      requestedBy: null,
      $or: [{ heldFor: null }, { heldFor: user._id }, { heldUntil: mongoose.trusted({ $lt: now }) }],
    },
    { $set: { available: false, requestedBy: user._id, heldFor: null, heldUntil: null } },
  );
  if (claimed.modifiedCount !== 1) throw new RequestError(409, 'Otro lector acaba de solicitar este libro: puedes reservarlo');

  try {
    const request = await loanRequestModel.create({ user: user._id, book: book._id, expiresAt: requestExpiresFrom(now) });
    // Quien lo solicita sale de su lista de espera: ya lo tiene apartado.
    await reservationsService.deleteMany({ book: book._id, user: user._id });
    return request;
  } catch (error) {
    await bookModel.updateOne({ _id: book._id, requestedBy: user._id }, { $set: { available: true, requestedBy: null } });
    if (error.code === 11000) throw new RequestError(409, 'Otro lector acaba de solicitar este libro: puedes reservarlo');
    throw error;
  }
};

const findPending = async (requestId) => {
  if (!mongoose.isValidObjectId(requestId)) throw new RequestError(404, 'Solicitud no encontrada');
  const request = await loanRequestModel.findById(requestId).lean();
  if (!request) throw new RequestError(404, 'Solicitud no encontrada');
  if (request.status !== 'pendiente') throw new RequestError(409, 'La solicitud ya no está pendiente');
  if (request.expiresAt < new Date()) {
    await expireLoanRequests();
    throw new RequestError(409, 'La solicitud venció: el libro se liberó');
  }
  return request;
};

// El personal aprueba: se crea el préstamo, que vence LOAN_DAYS días desde hoy.
export const approveRequest = async ({ requestId, staffId }) => {
  const pending = await findPending(requestId);
  const user = await usersService.getUserById(pending.user);
  if (!user) {
    await rejectRequest({ requestId, staffId, reason: 'La cuenta del lector ya no existe' });
    throw new RequestError(409, 'La cuenta del lector ya no existe: la solicitud se cerró');
  }
  const request = await closeRequest({ _id: pending._id, expiresAt: mongoose.trusted({ $gte: new Date() }) }, { status: 'aprobada', decidedBy: staffId });
  if (!request) throw new RequestError(409, 'La solicitud ya no está pendiente');

  const book = await booksService.getBy({ _id: request.book });
  const loan = await startLoan({ user, book });
  await loanRequestModel.updateOne({ _id: request._id }, { $set: { loan: loan._id } });
  notify(request, { dueDate: loan.dueDate });
  return { request, loan };
};

// El personal rechaza, con un motivo opcional que le llega al lector.
export const rejectRequest = async ({ requestId, staffId, reason }) => {
  if (reason !== undefined && reason !== null && typeof reason !== 'string') throw new RequestError(400, 'El motivo tiene que ser texto');
  const text = typeof reason === 'string' ? reason.replace(/\s+/g, ' ').trim() : '';
  if (text.length > 300) throw new RequestError(400, 'El motivo puede tener hasta 300 caracteres');
  const pending = await findPending(requestId);
  const request = await closeRequest({ _id: pending._id }, { status: 'rechazada', decidedBy: staffId, reason: text || null });
  if (!request) throw new RequestError(409, 'La solicitud ya no está pendiente');
  await releaseBook(request);
  notify(request);
  return request;
};

// El lector se arrepiente antes de la respuesta.
export const cancelRequest = async ({ userId, bookId }) => {
  if (!mongoose.isValidObjectId(bookId)) throw new RequestError(404, 'Solicitud no encontrada');
  const request = await closeRequest({ user: userId, book: bookId }, { status: 'cancelada' });
  if (!request) throw new RequestError(404, 'No tienes una solicitud pendiente de este libro');
  await releaseBook(request);
  return request;
};

// Al borrar una cuenta, sus solicitudes pendientes se cancelan y los libros se liberan.
export const cancelRequestsOf = async (userId) => {
  const pending = await pendingRequestsOf(userId);
  for (const { book } of pending) await cancelRequest({ userId, bookId: book }).catch(() => null);
};
