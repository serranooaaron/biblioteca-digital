// "Para leer después": cada lector guarda libros y, si quiere, recibe un email cuando uno que
// estaba ocupado (prestado, solicitado o apartado para otro) queda libre para pedirlo.
//
// Los avisos salen de un barrido periódico (src/app.js, con los recordatorios de cada hora):
// compara cada libro con lo que el lector ya sabe (seenAvailable) y no depende de por dónde se
// liberó (devolución, solicitud rechazada o vencida, apartado que nadie retiró).
import mongoose from 'mongoose';
import bookModel from '../dao/models/Book.js';
import readingListModel from '../dao/models/ReadingListItem.js';
import userModel from '../dao/models/User.js';
import { isEmailVerified } from './emailVerification.js';
import { sendReadingListEmail } from './libraryEmails.js';
import { isHeld } from './reservations.js';

export const MAX_READING_LIST = 50;
export const ALERT_GAP_HOURS = 12;

export class ReadingListError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Libre para cualquiera: disponible y sin apartar para nadie.
export const isFreeForAll = (book, now = new Date()) => Boolean(book?.available) && !isHeld(book, now);

const bookIdOf = (value) => {
  if (!mongoose.Types.ObjectId.isValid(value)) throw new ReadingListError(404, 'Ese libro no existe');
  return new mongoose.Types.ObjectId(String(value));
};

export const savedIdsOf = async (userId) =>
  new Set((await readingListModel.find({ user: userId }).select('book').lean()).map((item) => String(item.book)));

// Guarda un libro. Si ya estaba, no cambia nada.
export const addToList = async ({ userId, bookId: raw }) => {
  const bookId = bookIdOf(raw);
  const book = await bookModel.findById(bookId).select('available heldFor heldUntil').lean();
  if (!book) throw new ReadingListError(404, 'Ese libro no existe');
  if (await readingListModel.exists({ user: userId, book: bookId })) return { created: false };
  if (await readingListModel.countDocuments({ user: userId }) >= MAX_READING_LIST) {
    throw new ReadingListError(409, `Puedes guardar hasta ${MAX_READING_LIST} libros. Quita alguno para sumar otro`);
  }
  try {
    const result = await readingListModel.updateOne(
      { user: userId, book: bookId },
      { $setOnInsert: { notify: true, seenAvailable: isFreeForAll(book) } },
      { upsert: true },
    );
    return { created: result.upsertedCount === 1 };
  } catch (error) {
    // Dos clics a la vez: el índice único deja uno solo.
    if (error?.code === 11000) return { created: false };
    throw error;
  }
};

export const removeFromList = async ({ userId, bookId: raw }) => {
  const { deletedCount } = await readingListModel.deleteOne({ user: userId, book: bookIdOf(raw) });
  return { removed: deletedCount === 1 };
};

// Prende o apaga el aviso de un libro. Al prenderlo se toma el libro como está ahora.
export const setNotify = async ({ userId, bookId: raw, notify }) => {
  const bookId = bookIdOf(raw);
  if (typeof notify !== 'boolean') throw new ReadingListError(400, 'Indica si quieres el aviso (true o false)');
  const item = await readingListModel.findOne({ user: userId, book: bookId }).lean();
  if (!item) throw new ReadingListError(404, 'Ese libro no está en tu lista');
  const set = { notify };
  if (notify && !item.notify) {
    const book = await bookModel.findById(bookId).select('available heldFor heldUntil').lean();
    if (book) set.seenAvailable = isFreeForAll(book);
  }
  await readingListModel.updateOne({ _id: item._id }, { $set: set });
  return { notify };
};

// La lista del lector, del más nuevo al más viejo, con su libro. Las entradas de libros borrados
// se limpian al pasar.
export const listOf = async (userId) => {
  const items = await readingListModel.find({ user: userId }).sort({ createdAt: -1 }).limit(MAX_READING_LIST).populate('book').lean();
  const orphans = items.filter((item) => !item.book).map((item) => item._id);
  if (orphans.length) await readingListModel.deleteMany({ _id: mongoose.trusted({ $in: orphans }) });
  return items.filter((item) => item.book);
};

export const removeBookFromLists = (bookId) => readingListModel.deleteMany({ book: bookId });

// ----- Avisos

let sweeping = false;

// Recorre las entradas con aviso y manda un email por lector con los libros que quedaron libres.
// Un libro que se ocupa solo se anota, así su vuelta se avisa. Devuelve a cuántos les escribió.
export const sweepReadingListAlerts = async ({ now = new Date() } = {}) => {
  if (sweeping) return 0;
  sweeping = true;
  try {
    const items = await readingListModel.find({ notify: true }).populate('book', 'title author available heldFor heldUntil').lean();
    const freed = [];
    const taken = [];
    for (const item of items) {
      if (!item.book) continue;
      const free = isFreeForAll(item.book, now);
      if (free && !item.seenAvailable) freed.push(item);
      if (!free && item.seenAvailable) taken.push(item._id);
    }
    if (taken.length) await readingListModel.updateMany({ _id: mongoose.trusted({ $in: taken }) }, { $set: { seenAvailable: false } });
    if (!freed.length) return 0;

    const byUser = new Map();
    for (const item of freed) byUser.set(String(item.user), [...(byUser.get(String(item.user)) ?? []), item]);
    const users = await userModel.find({ _id: mongoose.trusted({ $in: [...byUser.keys()] }) })
      .select('first_name last_name email emailVerified readingListNotifiedAt').lean();
    const gap = ALERT_GAP_HOURS * 60 * 60 * 1000;
    let notified = 0;

    for (const user of users) {
      // Sin el email confirmado no se le escribe: el aviso espera.
      if (!isEmailVerified(user)) continue;
      const last = user.readingListNotifiedAt ?? null;
      if (last && now - new Date(last) < gap) continue;
      // Se reserva el envío antes de mandarlo: dos barridos a la vez no mandan dos emails.
      const claimed = await userModel.updateOne({ _id: user._id, readingListNotifiedAt: last }, { $set: { readingListNotifiedAt: now } });
      if (!claimed.modifiedCount) continue;
      const mine = byUser.get(String(user._id));
      try {
        await sendReadingListEmail({ user, books: mine.map((item) => item.book) });
      } catch (error) {
        await userModel.updateOne({ _id: user._id }, { $set: { readingListNotifiedAt: last } });
        console.error(`No se pudo avisar la lista de ${user.email}: ${error.message}`);
        continue;
      }
      await readingListModel.updateMany({ _id: mongoose.trusted({ $in: mine.map((item) => item._id) }) }, { $set: { seenAvailable: true } });
      notified += 1;
    }
    return notified;
  } finally {
    sweeping = false;
  }
};
