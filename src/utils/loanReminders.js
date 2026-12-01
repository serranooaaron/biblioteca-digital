// Recordatorios de devolución: un email por préstamo cuando faltan REMINDER_DAYS días o menos.
// Si el servicio estuvo dormido y el préstamo ya venció sin aviso, el email dice que venció.
// Corre al iniciar el servidor y cada hora (mientras el servicio está despierto).
import mongoose from 'mongoose';
import loanModel from '../dao/models/Loan.js';
import { LOAN_DAYS, loanStatus } from './loans.js';
import { sendDueReminderEmail } from './libraryEmails.js';

export const REMINDER_DAYS = 2;
const BATCH = 100;
const DAY_MS = 24 * 60 * 60 * 1000;

// Fin del día REMINDER_DAYS a partir de hoy: los préstamos que vencen hasta entonces.
const reminderLimit = (now) => {
  const limit = new Date(now);
  limit.setDate(limit.getDate() + REMINDER_DAYS);
  limit.setHours(23, 59, 59, 999);
  return limit;
};

export const sendDueReminders = async (now = new Date()) => {
  const limit = reminderLimit(now);
  // Los préstamos anteriores a dueDate se calculan desde la fecha en que se pidieron.
  // Los operadores los arma el servidor: se marcan como confiables para sanitizeFilter.
  const due = await loanModel.find({
    returned: false,
    reminderSentAt: null,
    $or: [
      { dueDate: mongoose.trusted({ $lte: limit }) },
      { dueDate: mongoose.trusted({ $exists: false }), createdAt: mongoose.trusted({ $lte: new Date(limit.getTime() - LOAN_DAYS * DAY_MS) }) },
    ],
  }).sort({ dueDate: 1 }).limit(BATCH).populate('user', 'first_name last_name email').populate('book', 'title author').lean();

  let sent = 0;
  for (const loan of due) {
    if (!loan.user || !loan.book) continue;
    // Se marca antes de enviar y de forma condicional: si dos corridas se cruzan, avisa una sola.
    const claimed = await loanModel.updateOne({ _id: loan._id, reminderSentAt: null }, { $set: { reminderSentAt: now } });
    if (claimed.modifiedCount !== 1) continue;
    const { dueDate, overdue } = loanStatus(loan, now);
    try {
      await sendDueReminderEmail({ user: loan.user, book: loan.book, dueDate, overdue });
      sent += 1;
    } catch (error) {
      // Sin aviso enviado, la marca se quita y la próxima corrida lo intenta de nuevo.
      await loanModel.updateOne({ _id: loan._id }, { $set: { reminderSentAt: null } });
      console.error(`No se pudo enviar el recordatorio del préstamo ${loan._id}: ${error.message}`);
    }
  }
  return sent;
};
