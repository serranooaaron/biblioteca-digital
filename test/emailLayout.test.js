import { expect } from 'chai';
import { renderEmail } from '../src/utils/emailLayout.js';
import { dueReminderEmail, holdReadyEmail, requestDecisionEmail } from '../src/utils/libraryEmails.js';
import { verificationEmail } from '../src/utils/emailVerification.js';
import { resetEmail } from '../src/utils/passwordReset.js';
import { contactTeamEmail } from '../src/utils/contact.js';

const base = 'https://biblioteca.example';
const user = { first_name: 'Ana', last_name: 'Lectora', email: 'ana@example.com' };
const book = { _id: '6760a1b2c3d4e5f6a7b8c9d0', title: 'Rayuela', author: 'Julio Cortázar' };
const dueDate = new Date('2026-12-29T15:00:00Z');

// Todos los emails que manda la biblioteca, armados con datos de ejemplo.
const allEmails = () => ({
  verificacion: verificationEmail({ user, base, link: `${base}/verificar?token=abc` }),
  recuperacion: resetEmail({ user, base, link: `${base}/restablecer?token=abc` }),
  reserva: holdReadyEmail({ user, book, heldUntil: dueDate, base }),
  porVencer: dueReminderEmail({ user, book, dueDate, overdue: false, base }),
  vencido: dueReminderEmail({ user, book, dueDate, overdue: true, base }),
  aprobada: requestDecisionEmail({ user, book, status: 'aprobada', dueDate, base }),
  rechazada: requestDecisionEmail({ user, book, status: 'rechazada', reason: 'Está en reparación', base }),
  vencida: requestDecisionEmail({ user, book, status: 'vencida', base }),
  contacto: contactTeamEmail({ contact: { topic: 'prestamo', name: 'Ana Lectora', email: 'ana@example.com', user: 'id', message: 'Hola,\n¿puedo renovar?' }, base }),
});

describe('Formato de los emails', () => {
  it('todos los emails salen con el formato de la biblioteca, en HTML y en texto plano', () => {
    for (const [name, email] of Object.entries(allEmails())) {
      expect(email.subject, name).to.be.a('string').and.not.equal('');
      expect(email.html, name).to.match(/^<!DOCTYPE html>/).and.include('Biblioteca <em').and.include('lang="es"');
      // Preparado para el modo oscuro de los clientes que lo soportan.
      expect(email.html, name).to.include('name="color-scheme" content="light dark"').and.include('prefers-color-scheme:dark');
      expect(email.text, name).to.include('Hola,').and.not.include('<p');
      expect(email.text, name).to.not.match(/\n\n\n/);
    }
  });

  it('no carga nada de afuera: sin imágenes, hojas de estilo ni scripts', () => {
    for (const [name, email] of Object.entries(allEmails())) {
      expect(email.html, name).to.not.match(/<img|<link|<script|src=|url\(/i);
    }
  });

  it('cada aviso lleva su dato clave y su botón, también en el texto plano', () => {
    const emails = allEmails();
    expect(emails.reserva.text).to.include('Libro: Rayuela, de Julio Cortázar').and.include(`Solicitar el libro: ${base}/libros/${book._id}`);
    expect(emails.porVencer.text).to.include('Vence el: ').and.include(`Ver mis préstamos: ${base}/mis-prestamos`);
    expect(emails.vencido.html).to.include('Préstamo vencido');
    expect(emails.rechazada.text).to.include('Motivo: Está en reparación');
    expect(emails.vencida.subject).to.include('Venció tu solicitud');
    expect(emails.verificacion.text).to.include(`Confirmar mi email: ${base}/verificar?token=abc`);
    expect(emails.contacto.text).to.include('Hola,\n¿puedo renovar?').and.include('sesión iniciada').and.include(`${base}/admin?tab=mensajes`);
  });

  it('un estado de solicitud sin email no arma nada', () => {
    expect(requestDecisionEmail({ user, book, status: 'pendiente', base })).to.equal(null);
  });

  it('los datos de la base van escapados en el HTML y tal cual en el texto', () => {
    const hostile = '<script>alert("x")</script>';
    const { html, text } = renderEmail({
      title: hostile,
      greeting: `Hola, ${hostile}:`,
      intro: [['Libro ', { strong: hostile }]],
      facts: [{ label: 'Dato', value: hostile }],
      quote: hostile,
      body: [hostile],
      cta: { label: 'Ver', url: `${base}/x?a="><script>` },
    });
    expect(html).to.not.include('<script>');
    expect(html).to.include('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    expect(html).to.include('href="https://biblioteca.example/x?a=&quot;&gt;&lt;script&gt;"');
    expect(text).to.include(`Hola, ${hostile}:`);
  });

  it('sin APP_URL el email sale igual, sin botón ni link al sitio', () => {
    const { html, text } = holdReadyEmail({ user, book, heldUntil: dueDate, base: null });
    expect(html).to.include('Tu libro te está esperando');
    expect(html).to.not.include('href=');
    expect(text).to.not.include('Solicitar el libro');
  });

  it('un libro sin autor no deja huecos en el texto', () => {
    const { text } = holdReadyEmail({ user, book: { ...book, author: '' }, heldUntil: dueDate, base });
    expect(text).to.include('Libro: Rayuela\n').and.not.include(' de .').and.not.include('undefined');
  });
});
