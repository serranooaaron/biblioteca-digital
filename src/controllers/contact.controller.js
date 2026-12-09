import mongoose from 'mongoose';
import contactMessageModel from '../dao/models/ContactMessage.js';
import { createLoginLimiter, waitMessage } from '../utils/loginLimiter.js';
import { notifyTeam, readContact } from '../utils/contact.js';

// Cada envío cuenta, salga bien o no: hasta 3 por email y conexión y 5 por conexión cada hora.
// Alcanza para quien de verdad escribe y frena a quien quiera llenar la casilla del equipo.
export const contactLimiter = createLoginLimiter({ windowMs: 60 * 60 * 1000, maxPerAccount: 3, maxPerIp: 5 });

const thanks = (email) => `¡Gracias! Recibimos tu mensaje y te respondemos a ${email}.`;

const send = async (req, res) => {
  const wait = contactLimiter.retryAfter(req);
  if (wait) return res.status(429).set('Retry-After', String(wait)).send({ status: 'error', error: waitMessage(wait, 'Ya enviaste varios mensajes') });
  contactLimiter.fail(req);

  // Campo trampa: está oculto para las personas y solo lo completan los robots que llenan
  // todos los campos. Se responde igual que un envío correcto para no darles pistas.
  const { value, error } = readContact(req.body, req.user);
  if (req.body?.website) return res.status(201).send({ status: 'success', message: thanks(value?.email ?? 'tu email') });
  if (error) return res.status(400).send({ status: 'error', error });

  const saved = await contactMessageModel.create({ ...value, user: req.user?.id ?? null });
  res.status(201).send({ status: 'success', message: thanks(value.email) });

  // El aviso por email sale después de responder: si Brevo tarda o falla, la persona no espera
  // y el mensaje ya está guardado en el panel.
  notifyTeam(saved).catch((err) => console.error(`No se pudo avisar por email del mensaje ${saved._id}: ${err.message}`));
};

// Panel: marcar un mensaje como respondido o volverlo a pendiente.
const setStatus = async (req, res) => {
  const { id } = req.params;
  const status = req.body?.status;
  if (!mongoose.isValidObjectId(id)) return res.status(404).send({ status: 'error', error: 'Mensaje no encontrado' });
  if (status !== 'pendiente' && status !== 'respondido') return res.status(400).send({ status: 'error', error: 'Estado inválido' });
  const updated = await contactMessageModel.findByIdAndUpdate(
    id,
    { status, answeredAt: status === 'respondido' ? new Date() : null },
    { returnDocument: 'after', runValidators: true },
  ).lean();
  if (!updated) return res.status(404).send({ status: 'error', error: 'Mensaje no encontrado' });
  res.send({ status: 'success', payload: { id: updated._id, status: updated.status, answeredAt: updated.answeredAt } });
};

export default { send, setStatus };
