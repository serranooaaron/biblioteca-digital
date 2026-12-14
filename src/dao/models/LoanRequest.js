import mongoose from 'mongoose';

// Solicitud de préstamo: el lector pide un libro y el personal de la biblioteca (ayudante,
// administrador o admin dev) la aprueba o la rechaza. Si nadie responde, vence sola.
export const REQUEST_STATUSES = ['pendiente', 'aprobada', 'rechazada', 'cancelada', 'vencida'];
export const REQUEST_REASON_MAX = 300;

const schema = new mongoose.Schema({
  user: { type: mongoose.SchemaTypes.ObjectId, ref: 'Users', required: true },
  book: { type: mongoose.SchemaTypes.ObjectId, ref: 'Books', required: true },
  status: { type: String, enum: REQUEST_STATUSES, default: 'pendiente' },
  // Hasta cuándo espera respuesta.
  expiresAt: { type: Date, required: true },
  // Quién respondió, cuándo y, si la rechazó, por qué.
  decidedBy: { type: mongoose.SchemaTypes.ObjectId, ref: 'Users', default: null },
  decidedAt: { type: Date, default: null },
  reason: { type: String, default: null, maxLength: REQUEST_REASON_MAX },
  // El préstamo que se creó al aprobarla.
  loan: { type: mongoose.SchemaTypes.ObjectId, ref: 'Loans', default: null },
}, { timestamps: true });

// Un libro tiene como mucho una solicitud pendiente: el índice lo garantiza aunque dos lectores
// la pidan a la vez.
schema.index({ book: 1 }, { unique: true, partialFilterExpression: { status: 'pendiente' } });
// Solicitudes de un lector ("Mis préstamos") y cola del panel / vencimiento, de la más vieja a la más nueva.
schema.index({ user: 1, status: 1, createdAt: -1 });
schema.index({ status: 1, expiresAt: 1 });

export default mongoose.model('LoanRequests', schema);
