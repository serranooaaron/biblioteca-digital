import bookModel from '../dao/models/Book.js';
import loanModel from '../dao/models/Loan.js';
import userModel from '../dao/models/User.js';
import reviewModel from '../dao/models/Review.js';
import reservationModel from '../dao/models/Reservation.js';
import loanRequestModel from '../dao/models/LoanRequest.js';
import books from './books.js';
import { createHash } from '../utils/index.js';

// Carga los libros por título y autor (no duplica si se corre varias veces).
const EDITION_FIELDS = ['isbn', 'publisher', 'coverId', 'openLibraryWork', 'openLibraryEdition', 'genres'];

// Crea los libros que faltan. A los que ya existían sin datos de la edición (nunca se
// completaron desde el panel) les suma ISBN, editorial, portada y géneros, sin pisar nada más.
export const seedBooks = async () => {
  await bookModel.bulkWrite(
    books.map((book) => ({
      updateOne: {
        filter: { title: book.title, author: book.author },
        update: { $setOnInsert: { ...book, available: true } },
        upsert: true,
      },
    }))
  );
  return bookModel.bulkWrite(
    books.map((book) => ({
      updateOne: {
        filter: { title: book.title, author: book.author, openLibraryWork: null, isbn: null },
        update: { $set: Object.fromEntries(EDITION_FIELDS.filter((key) => book[key] !== undefined).map((key) => [key, book[key]])) },
      },
    }))
  );
};

// Registra un préstamo de ejemplo con el vencimiento a tantos días de hoy (negativo = vencido).
export const seedLoan = async ({ user, title, daysLeft }) => {
  const book = await bookModel.findOne({ title });
  const dueDate = new Date();
  dueDate.setDate(dueDate.getDate() + daysLeft);
  dueDate.setHours(23, 59, 59, 999);
  await loanModel.create({ user: user._id, book: book._id, dueDate });
  await bookModel.updateOne({ _id: book._id }, { available: false, borrower: user._id });
  await userModel.updateOne({ _id: user._id }, { $push: { books: { _id: book._id } } });
};

// Reseña de ejemplo de un libro que el lector ya leyó (registra el préstamo devuelto) y recalcula el puntaje.
export const seedReview = async ({ user, title, rating, comment }) => {
  const book = await bookModel.findOne({ title });
  if (!book) return;
  await loanModel.create({ user: user._id, book: book._id, returned: true, returnedAt: new Date() });
  await reviewModel.updateOne({ book: book._id, user: user._id }, { $set: { rating, comment } }, { upsert: true });
  const [summary] = await reviewModel.aggregate([
    { $match: { book: book._id } },
    { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]);
  await bookModel.updateOne({ _id: book._id }, { ratingAvg: Math.round(summary.avg * 10) / 10, ratingCount: summary.count });
};

// Reserva de ejemplo: el libro debe estar prestado a otro usuario.
export const seedReservation = async ({ user, title }) => {
  const book = await bookModel.findOne({ title });
  if (!book) return;
  await reservationModel.updateOne({ book: book._id, user: user._id }, { $setOnInsert: { book: book._id, user: user._id } }, { upsert: true });
};

// Solicitud de préstamo pendiente de ejemplo: el libro queda apartado para el lector.
export const seedLoanRequest = async ({ user, title, daysLeft = 2 }) => {
  const book = await bookModel.findOne({ title, available: true });
  if (!book) return;
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + daysLeft);
  expiresAt.setHours(23, 59, 59, 999);
  await bookModel.updateOne({ _id: book._id }, { $set: { available: false, requestedBy: user._id, heldFor: null, heldUntil: null } });
  await loanRequestModel.create({ user: user._id, book: book._id, expiresAt });
};

// Crea un usuario si todavía no existe ese email.
export const seedUser = async ({ email, password, role = 'user', first_name, last_name }) => {
  if (!email || !password) return null;
  const existing = await userModel.findOne({ email: email.toLowerCase() });
  if (existing) return existing;
  return userModel.create({ first_name, last_name, email, password: await createHash(password), role });
};
