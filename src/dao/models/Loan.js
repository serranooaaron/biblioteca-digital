import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  user: { type: mongoose.SchemaTypes.ObjectId, ref: 'Users', required: true },
  book: { type: mongoose.SchemaTypes.ObjectId, ref: 'Books', required: true },
  returned: { type: Boolean, default: false },
  dueDate: Date,
  returnedAt: Date,
  // Cuándo se envió el recordatorio de devolución (uno por préstamo).
  reminderSentAt: { type: Date, default: null },
  // Renovaciones: cuántas se hicieron (los préstamos anteriores no tienen el campo y cuentan 0)
  // y cuándo fue la última.
  renewals: { type: Number, default: 0, min: 0 },
  renewedAt: { type: Date, default: null },
}, { timestamps: true });

// Cada página del lector cuenta sus préstamos activos, y el panel lista los activos del más nuevo al más viejo.
schema.index({ user: 1, returned: 1 });
schema.index({ returned: 1, createdAt: -1 });
// Recordatorios: los activos sin aviso, del que vence antes al que vence después.
schema.index({ returned: 1, reminderSentAt: 1, dueDate: 1 });

export default mongoose.model('Loans', schema);
