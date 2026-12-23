// Formulario de contacto: temas, límites, validación y el aviso por email al equipo que responde.
import { appUrl, mailer } from './mailer.js';
import { renderEmail } from './emailLayout.js';

// Cada tema llega a quien se encarga: la selección de libros o el responsable de préstamos.
// envKey: variable con el email de ese equipo; si falta, se usa CONTACT_EMAIL y después MAIL_FROM.
export const CONTACT_TOPICS = {
  libro: { label: 'Sugerir un libro', team: 'Selección de libros', envKey: 'CONTACT_EMAIL_LIBROS', hint: 'Le llega al equipo que elige los libros del catálogo.' },
  prestamo: { label: 'Consulta sobre un préstamo', team: 'Préstamos', envKey: 'CONTACT_EMAIL_PRESTAMOS', hint: 'Le llega al responsable de préstamos y reservas.' },
};

export const CONTACT_LIMITS = { name: 80, email: 254, messageMin: 10, message: 2000 };
// Días que se guarda un mensaje después de marcarlo como respondido.
export const CONTACT_KEEP_DAYS = 180;

// Caracteres habituales de un email y nada más: la dirección después va en un link mailto: del
// panel, y un "?" o un "&" podrían agregarle destinatarios o un asunto.
const EMAIL_FORMAT = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const clean = (value) => (typeof value === 'string' ? value.trim() : '');
// Un renglón: sin saltos ni espacios repetidos (nombre, asunto).
const oneLine = (value) => clean(value).replace(/\s+/g, ' ');

export const isEmail = (value) => typeof value === 'string' && value.length <= CONTACT_LIMITS.email && EMAIL_FORMAT.test(value);

// Valida lo que llega del formulario y devuelve solo los campos permitidos, o el primer error.
// Con sesión, nombre y email salen de la cuenta y se ignoran los del formulario.
export const readContact = (body, user) => {
  const topic = clean(body?.topic);
  if (!Object.hasOwn(CONTACT_TOPICS, topic)) return { error: 'Elige un tema' };
  const name = user ? user.name : oneLine(body?.name);
  const email = user ? user.email : clean(body?.email).toLowerCase();
  // Saltos de línea normalizados y como mucho dos seguidos.
  const message = clean(body?.message).replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n');
  if (!name) return { error: 'Escribe tu nombre' };
  if (name.length > CONTACT_LIMITS.name) return { error: `El nombre puede tener hasta ${CONTACT_LIMITS.name} caracteres` };
  if (!isEmail(email)) return { error: 'Escribe un email válido para poder responderte' };
  if (message.length < CONTACT_LIMITS.messageMin) return { error: `El mensaje necesita al menos ${CONTACT_LIMITS.messageMin} caracteres` };
  if (message.length > CONTACT_LIMITS.message) return { error: `El mensaje puede tener hasta ${CONTACT_LIMITS.message} caracteres` };
  return { value: { topic, name, email, message } };
};

// Email del equipo de ese tema, o null si no hay ninguno configurado (el mensaje igual queda en el panel).
export const recipientFor = (topic) => {
  const candidates = [process.env[CONTACT_TOPICS[topic]?.envKey], process.env.CONTACT_EMAIL, process.env.MAIL_FROM];
  return candidates.map(clean).find(isEmail) ?? null;
};

// Asunto y contenido del aviso al equipo (sin tocar la base): lo usa también scripts/preview-emails.js.
export const contactTeamEmail = ({ contact, base }) => {
  const topic = CONTACT_TOPICS[contact.topic];
  const { html, text } = renderEmail({
    preheader: `${contact.name} escribió desde el formulario de contacto.`,
    badge: { label: topic.label, tone: 'info' },
    title: 'Llegó un mensaje nuevo',
    greeting: `Hola, equipo de ${topic.team}:`,
    intro: [[{ strong: contact.name }, ` (${contact.email}) escribió desde el formulario de contacto.`]],
    facts: [
      { label: 'Tema', value: topic.label },
      { label: 'De', value: `${contact.name} <${contact.email}>` },
      { label: 'Cuenta', value: contact.user ? 'Enviado con la sesión iniciada.' : 'Enviado sin cuenta: el email no está verificado.' },
    ],
    quote: contact.message,
    body: ['Responde este email para escribirle. En el panel, pestaña Mensajes, márcalo como respondido.'],
    cta: base ? { label: 'Abrir los mensajes del panel', url: `${base}/admin?tab=mensajes` } : null,
    siteUrl: base,
  });
  return { subject: `${topic.label}: ${contact.name}`.slice(0, 150), html, text };
};

// Aviso al equipo. "Responder" en el cliente de correo le escribe directo a quien consultó (replyTo).
// Nunca se envía un email a la dirección que escribió la persona: el formulario no puede usarse
// para mandarle correo a un tercero desde la biblioteca.
export const notifyTeam = async (contact) => {
  const to = recipientFor(contact.topic);
  if (!to) return false;
  await mailer.send({
    to,
    name: CONTACT_TOPICS[contact.topic].team,
    replyTo: { email: contact.email, name: contact.name },
    ...contactTeamEmail({ contact, base: appUrl() }),
  });
  return true;
};
