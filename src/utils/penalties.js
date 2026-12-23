// Bloqueo por atraso.
//
// - Quien devuelve un libro tarde no puede solicitar ni reservar libros durante tantos días como
//   días de atraso tuvo, con un máximo de MAX_BLOCK_DAYS. Si ya tenía un bloqueo más largo, queda
//   el más largo.
// - Mientras tenga un préstamo vencido sin devolver, tampoco puede pedir otro.
// - El personal (ayudante, administrador o admin dev) puede levantar el bloqueo.
// Lo que ya tiene en sus manos no cambia: puede devolverlo como siempre.
import mongoose from 'mongoose';
import loanModel from '../dao/models/Loan.js';
import userModel from '../dao/models/User.js';
import { loanStatus } from './loans.js';

export const MAX_BLOCK_DAYS = 30;

const dateFormatter = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long' });
export const formatBlockDate = (value) => dateFormatter.format(new Date(value));

// El bloqueo termina al final del día: "hasta el 12 de enero" incluye el 12.
const endOfDayAfter = (from, days) => {
  const until = new Date(from);
  until.setDate(until.getDate() + days);
  until.setHours(23, 59, 59, 999);
  return until;
};

// Días de atraso de un préstamo devuelto en `returnedAt` (0 si se devolvió a tiempo).
// Acepta el préstamo como documento de Mongoose o como objeto plano.
export const lateDays = (loan, returnedAt = new Date()) => {
  const plain = typeof loan?.toObject === 'function' ? loan.toObject() : loan;
  return loanStatus({ ...plain, returned: false }, returnedAt).overdueDays ?? 0;
};

// Bloqueo vigente de un lector, o null.
export const activeBlock = (user, now = new Date()) => (user?.blockedUntil && new Date(user.blockedUntil) > now
  ? { until: user.blockedUntil, reason: user.blockedReason ?? null }
  : null);

// Aplica el bloqueo de una devolución tardía. Devuelve { days, until } o null si fue a tiempo.
export const applyLateReturn = async ({ userId, loan, bookTitle, returnedAt = new Date() }) => {
  const days = lateDays(loan, returnedAt);
  if (days <= 0) return null;
  const blockDays = Math.min(days, MAX_BLOCK_DAYS);
  const until = endOfDayAfter(returnedAt, blockDays);
  // Condicional: si ya tenía un bloqueo que termina después, no se acorta.
  await userModel.updateOne(
    { _id: userId, $or: [{ blockedUntil: null }, { blockedUntil: mongoose.trusted({ $lt: until }) }] },
    { $set: { blockedUntil: until, blockedReason: `Devolviste "${String(bookTitle ?? 'un libro').slice(0, 120)}" con ${days} ${days === 1 ? 'día' : 'días'} de atraso` } },
  );
  return { days, until };
};

// Por qué el lector no puede pedir ni reservar ahora, o null si puede.
export const borrowBlock = async (userId, now = new Date()) => {
  const user = await userModel.findById(userId).select('blockedUntil blockedReason').lean();
  const block = activeBlock(user, now);
  if (block) return `No puedes pedir ni reservar libros hasta el ${formatBlockDate(block.until)}: ${block.reason ?? 'devolviste un libro con atraso'}`;
  const active = await loanModel.find({ user: userId, returned: false }).select('dueDate createdAt returned').lean();
  if (active.some((loan) => loanStatus(loan, now).overdue)) return 'Tienes un préstamo vencido: devuélvelo para pedir o reservar otro libro';
  return null;
};

// El personal levanta el bloqueo. Devuelve true si había uno vigente.
export const liftBlock = async (userId, now = new Date()) => {
  const result = await userModel.updateOne(
    { _id: userId, blockedUntil: mongoose.trusted({ $gt: now }) },
    { $set: { blockedUntil: null, blockedReason: null } },
  );
  return result.modifiedCount === 1;
};

// Lectores con un bloqueo vigente, para el panel.
export const blockedReaders = (now = new Date()) => userModel.find({ blockedUntil: mongoose.trusted({ $gt: now }) })
  .select('first_name last_name email blockedUntil blockedReason')
  .sort({ blockedUntil: 1 })
  .limit(100)
  .lean();
