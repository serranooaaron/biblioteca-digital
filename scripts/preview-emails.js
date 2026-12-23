// Escribe todos los emails de la biblioteca con datos de ejemplo, para ver cómo quedan sin
// mandarlos ni tocar la base: `npm run emails:preview` y abrir .emails/index.html.
// Cada email queda en dos archivos: el HTML que recibe el cliente de correo y el texto plano.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dueReminderEmail, holdReadyEmail, readingListEmail, requestDecisionEmail } from '../src/utils/libraryEmails.js';
import { verificationEmail } from '../src/utils/emailVerification.js';
import { resetEmail } from '../src/utils/passwordReset.js';
import { contactTeamEmail } from '../src/utils/contact.js';
import { escapeHtml } from '../src/utils/mailer.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.resolve(process.argv[2] || path.join(root, '.emails'));
const base = 'https://biblioteca.example';
const user = { first_name: 'Lucía', last_name: 'Méndez', email: 'lucia@example.com' };
const book = { _id: '6760a1b2c3d4e5f6a7b8c9d0', title: 'Cien años de soledad', author: 'Gabriel García Márquez' };
const dueDate = new Date('2026-12-29T15:00:00Z');

const emails = {
  'verificacion': verificationEmail({ user, base, link: `${base}/verificar?token=ejemplo` }),
  'recuperar-contrasena': resetEmail({ user, base, link: `${base}/restablecer?token=ejemplo` }),
  'reserva-lista': holdReadyEmail({ user, book, heldUntil: new Date('2026-12-18T15:00:00Z'), base }),
  'para-leer-uno': readingListEmail({ user, books: [book], base }),
  'para-leer-varios': readingListEmail({ user, books: [book, { title: 'El Aleph', author: 'Jorge Luis Borges' }, { title: 'Rayuela', author: 'Julio Cortázar' }], base }),
  'prestamo-por-vencer': dueReminderEmail({ user, book, dueDate, overdue: false, base }),
  'prestamo-vencido': dueReminderEmail({ user, book, dueDate, overdue: true, base }),
  'solicitud-aprobada': requestDecisionEmail({ user, book, status: 'aprobada', dueDate, base }),
  'solicitud-rechazada': requestDecisionEmail({ user, book, status: 'rechazada', reason: 'El ejemplar está en reparación hasta fin de mes', base }),
  'solicitud-vencida': requestDecisionEmail({ user, book, status: 'vencida', base }),
  'contacto-equipo': contactTeamEmail({ contact: { topic: 'libro', name: 'Ana Lectora', email: 'ana@example.com', user: null, message: 'Hola, ¿podrían sumar "Rayuela" de Cortázar?\nLa busqué en el catálogo y no aparece.' }, base }),
};

fs.mkdirSync(outDir, { recursive: true });
for (const [name, email] of Object.entries(emails)) {
  fs.writeFileSync(path.join(outDir, `${name}.html`), email.html);
  fs.writeFileSync(path.join(outDir, `${name}.txt`), `Asunto: ${email.subject}\n\n${email.text}\n`);
}
const links = Object.entries(emails).map(([name, email]) =>
  `<li><a href="${name}.html">${escapeHtml(email.subject)}</a> · <a href="${name}.txt">texto plano</a></li>`).join('');
fs.writeFileSync(path.join(outDir, 'index.html'), `<!DOCTYPE html><html lang="es"><meta charset="utf-8"><title>Emails de la biblioteca</title><body style="font-family:system-ui;padding:24px"><h1>Emails de la biblioteca</h1><ul>${links}</ul></body></html>`);
console.log(`${Object.keys(emails).length} emails en ${outDir}`);
