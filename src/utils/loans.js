import { daysBetween, endOfDay } from './libraryDay.js';

export const LOAN_DAYS = 14;
// Libros prestados a la vez por lector. Lo usan el préstamo, "Mis préstamos", el registro y la ayuda.
export const MAX_ACTIVE_LOANS = 3;
const DUE_SOON_DAYS = 3;

// El préstamo vence al terminar el día número LOAN_DAYS, sin importar la hora en que se pidió.
export const dueDateFrom = (start = new Date()) => endOfDay(start, LOAN_DAYS);

// Renovaciones por préstamo. Cada una suma LOAN_DAYS desde el vencimiento actual: un libro
// puede quedar en manos del mismo lector hasta 2 × LOAN_DAYS días si nadie lo espera.
export const MAX_RENEWALS = 1;

// Vencimiento después de renovar: LOAN_DAYS días más desde el vencimiento actual.
export const renewedDueDate = (loan) => dueDateFrom(loan.dueDate ?? dueDateFrom(loan.createdAt));

// Por qué no se puede renovar un préstamo, o null si se puede. `waiting` es cuántos lectores
// tienen reservado el libro. Lo usan la API y "Mis préstamos", así dicen lo mismo.
export const renewalBlock = (loan, { waiting = 0 } = {}, now = new Date()) => {
  if (loan.returned) return 'El libro ya fue devuelto';
  if ((loan.renewals ?? 0) >= MAX_RENEWALS) return 'Ya renovaste este préstamo: cuando termines, devuélvelo';
  if (loanStatus(loan, now).overdue) return 'El préstamo está vencido: devuelve el libro para no demorar a otros lectores';
  if (waiting > 0) return waiting === 1 ? 'Hay un lector esperando este libro' : `Hay ${waiting} lectores esperando este libro`;
  return null;
};

// Estado del vencimiento de un préstamo. Los préstamos anteriores a esta función no tienen
// dueDate guardado: para ellos se calcula desde la fecha en que se pidieron.
export const loanStatus = (loan, now = new Date()) => {
  const dueDate = loan.dueDate ?? dueDateFrom(loan.createdAt);
  if (loan.returned) return { dueDate, overdue: false, dueSoon: false, dueToday: false };

  const daysLeft = daysBetween(now, dueDate);
  return {
    dueDate,
    daysLeft,
    overdueDays: Math.max(0, -daysLeft),
    overdue: daysLeft < 0,
    dueToday: daysLeft === 0,
    dueSoon: daysLeft > 0 && daysLeft <= DUE_SOON_DAYS,
  };
};
