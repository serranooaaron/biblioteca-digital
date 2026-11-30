import mongoose from 'mongoose';
import { CONTACT_TOPICS, CONTACT_LIMITS, CONTACT_KEEP_DAYS } from '../../utils/contact.js';

// Mensajes del formulario de contacto de /ayuda. Los ve el panel de administración en "Mensajes".
// Un mensaje respondido guarda la fecha en answeredAt y MongoDB lo borra solo a los
// CONTACT_KEEP_DAYS días: los datos de contacto no se acumulan para siempre. Los pendientes no vencen.
const schema = new mongoose.Schema({
  topic: { type: String, enum: Object.keys(CONTACT_TOPICS), required: true },
  name: { type: String, required: true, trim: true, maxlength: CONTACT_LIMITS.name },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: CONTACT_LIMITS.email },
  message: { type: String, required: true, maxlength: CONTACT_LIMITS.message },
  // Cuenta desde la que se envió, si había sesión: el nombre y el email salen de ella.
  user: { type: mongoose.SchemaTypes.ObjectId, ref: 'Users', default: null },
  status: { type: String, enum: ['pendiente', 'respondido'], default: 'pendiente' },
  answeredAt: { type: Date, default: null },
}, { timestamps: true });

// El panel lista pendientes primero y los más nuevos arriba.
schema.index({ status: 1, createdAt: -1 });
// Borrado automático de los respondidos. Los documentos con answeredAt en null no vencen.
schema.index({ answeredAt: 1 }, { expireAfterSeconds: CONTACT_KEEP_DAYS * 24 * 60 * 60 });

const contactMessageModel = mongoose.model('ContactMessages', schema);

export default contactMessageModel;
