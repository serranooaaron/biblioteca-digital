import chai from 'chai';
import supertest from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import contactMessageModel from '../src/dao/models/ContactMessage.js';
import { contactLimiter } from '../src/controllers/contact.controller.js';
import { loginLimiter } from '../src/utils/loginLimiter.js';
import { CONTACT_KEEP_DAYS } from '../src/utils/contact.js';
import { mailer } from '../src/utils/mailer.js';
import { loginAs } from './helpers/auth.js';

const { expect } = chai;
const requester = supertest(app);

// Los tests nunca llaman a Brevo: se reemplaza el envío y se guardan los emails.
const originalSend = mailer.send;
const ENV_KEYS = ['CONTACT_EMAIL', 'CONTACT_EMAIL_LIBROS', 'CONTACT_EMAIL_PRESTAMOS', 'MAIL_FROM'];
const savedEnv = {};
let sent;
const settle = () => new Promise((resolve) => setTimeout(resolve, 60));
const waitForEmails = async (count) => {
  for (let i = 0; i < 50 && sent.length < count; i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
};

const valid = (overrides = {}) => ({
  topic: 'libro',
  name: 'Ana Lectora',
  email: 'ana@example.com',
  message: 'Me gustaría que sumen Rayuela de Julio Cortázar.',
  ...overrides,
});

describe('Contacto', function () {
  let mongoServer;

  before(async function () {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await contactMessageModel.syncIndexes();
  });

  beforeEach(() => {
    sent = [];
    mailer.send = async (email) => { sent.push(email); };
    contactLimiter.clear();
    loginLimiter.clear();
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    process.env.CONTACT_EMAIL = 'equipo@biblioteca.example';
  });
  afterEach(async function () {
    mailer.send = originalSend;
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
    await contactMessageModel.deleteMany({});
    await mongoose.connection.collection('users').deleteMany({});
  });
  after(async function () { await mongoose.disconnect(); await mongoServer.stop(); });

  const send = (body, cookie) => {
    const request = requester.post('/api/contact');
    if (cookie) request.set('Cookie', cookie);
    return request.send(body);
  };

  describe('Enviar un mensaje', function () {
    it('guarda el mensaje pendiente y avisa al equipo con "responder a" quien escribió', async function () {
      const response = await send(valid({ email: ' Ana@Example.com ' })).expect(201);
      expect(response.body.message).to.include('ana@example.com');
      await waitForEmails(1);

      const [stored] = await contactMessageModel.find({}).lean();
      expect(stored).to.include({ topic: 'libro', name: 'Ana Lectora', email: 'ana@example.com', status: 'pendiente', user: null, answeredAt: null });
      expect(sent).to.have.length(1);
      expect(sent[0].to).to.equal('equipo@biblioteca.example');
      expect(sent[0].replyTo).to.deep.equal({ email: 'ana@example.com', name: 'Ana Lectora' });
      expect(sent[0].subject).to.equal('Sugerir un libro: Ana Lectora');
      expect(sent[0].text).to.include('Rayuela').and.include('sin cuenta');
    });

    it('con sesión, nombre y email salen de la cuenta aunque el formulario mande otros', async function () {
      const { user, cookie } = await loginAs(requester, 'user');
      await send(valid({ name: 'Otra Persona', email: 'otra@example.com' }), cookie).expect(201);
      await waitForEmails(1);

      const [stored] = await contactMessageModel.find({}).lean();
      expect(stored.email).to.equal(user.email);
      expect(stored.name).to.equal(`${user.first_name} ${user.last_name}`);
      expect(String(stored.user)).to.equal(String(user._id));
      expect(sent[0].replyTo.email).to.equal(user.email);
      expect(sent[0].text).to.include('sesión iniciada');
    });

    it('cada tema le llega a su equipo, con CONTACT_EMAIL y MAIL_FROM como respaldo', async function () {
      process.env.CONTACT_EMAIL_PRESTAMOS = 'prestamos@biblioteca.example';
      await send(valid({ topic: 'prestamo', message: '¿Puedo extender el plazo de mi préstamo?' })).expect(201);
      await send(valid({ email: 'beto@example.com' })).expect(201);
      delete process.env.CONTACT_EMAIL;
      process.env.MAIL_FROM = 'remitente@biblioteca.example';
      await send(valid({ email: 'caro@example.com' })).expect(201);
      await waitForEmails(3);

      expect(sent.map((email) => email.to)).to.have.members(['prestamos@biblioteca.example', 'equipo@biblioteca.example', 'remitente@biblioteca.example']);
      expect(sent.find((email) => email.to === 'prestamos@biblioteca.example').subject).to.match(/^Consulta sobre un préstamo/);
    });

    it('sin ningún email configurado, el mensaje igual queda guardado para el panel', async function () {
      delete process.env.CONTACT_EMAIL;
      await send(valid()).expect(201);
      await settle();
      expect(sent).to.have.length(0);
      expect(await contactMessageModel.countDocuments()).to.equal(1);
    });

    it('si el email falla, la persona recibe la confirmación y el mensaje queda guardado', async function () {
      const errors = [];
      const originalError = console.error;
      console.error = (message) => errors.push(message);
      mailer.send = async () => { throw new Error('Brevo caído'); };
      try {
        await send(valid()).expect(201);
        await settle();
      } finally {
        console.error = originalError;
      }
      expect(await contactMessageModel.countDocuments()).to.equal(1);
      expect(errors.join(' ')).to.include('Brevo caído');
    });

    it('el email al equipo lleva el mensaje escapado', async function () {
      await send(valid({ name: '<b>Ana</b>', message: '<script>alert(1)</script> quiero este libro' })).expect(201);
      await waitForEmails(1);
      expect(sent[0].html).to.include('&lt;script&gt;').and.not.include('<script>');
      expect(sent[0].html).to.include('&lt;b&gt;Ana&lt;/b&gt;');
    });

    it('nunca le envía un email a la dirección que escribió la persona', async function () {
      await send(valid({ email: 'victima@example.com' })).expect(201);
      await waitForEmails(1);
      expect(sent.every((email) => email.to !== 'victima@example.com')).to.equal(true);
    });
  });

  describe('Datos inválidos', function () {
    // Cada caso limpia el límite de envíos: acá se prueba la validación, no el límite.
    const rejects = async (body, error) => {
      contactLimiter.clear();
      const response = await send(body).expect(400);
      if (error) expect(response.body.error).to.include(error);
    };

    it('rechaza tema faltante o inventado', async function () {
      await rejects(valid({ topic: undefined }), 'Elige un tema');
      await rejects(valid({ topic: 'reclamo' }), 'Elige un tema');
      await rejects(valid({ topic: 'hasOwnProperty' }), 'Elige un tema');
      await rejects(valid({ topic: '__proto__' }), 'Elige un tema');
    });

    it('rechaza nombre vacío o largo, email inválido y mensajes muy cortos o muy largos', async function () {
      await rejects(valid({ name: '   ' }), 'nombre');
      await rejects(valid({ name: 'a'.repeat(81) }), '80');
      await rejects(valid({ email: 'no-es-un-email' }), 'email');
      // Un "?" o un "&" le agregarían destinatarios al link "Responder" del panel.
      await rejects(valid({ email: 'a?cc=otro@example.com' }), 'email');
      await rejects(valid({ email: `${'a'.repeat(250)}@example.com` }), 'email');
      await rejects(valid({ message: 'hola' }), 'al menos 10');
      await rejects(valid({ message: 'a'.repeat(10_000) }), 'hasta 2000');
      expect(await contactMessageModel.countDocuments()).to.equal(0);
    });

    it('rechaza operadores de Mongo y tipos incorrectos', async function () {
      await rejects(valid({ topic: { $ne: null } }));
      await rejects(valid({ email: { $gt: '' } }));
      await rejects(valid({ message: ['un', 'array', 'de', 'textos'] }));
      await rejects(valid({ name: 12345 }));
      expect(await contactMessageModel.countDocuments()).to.equal(0);
    });

    it('ignora los campos que no son del formulario', async function () {
      const other = new mongoose.Types.ObjectId();
      await send(valid({ status: 'respondido', answeredAt: new Date(0), user: other, _id: other })).expect(201);
      const [stored] = await contactMessageModel.find({}).lean();
      expect(stored.status).to.equal('pendiente');
      expect(stored.answeredAt).to.equal(null);
      expect(stored.user).to.equal(null);
      expect(String(stored._id)).to.not.equal(String(other));
    });
  });

  describe('Robots y abuso', function () {
    it('con el campo trampa completo responde como si nada, pero no guarda ni envía', async function () {
      const response = await send(valid({ website: 'https://spam.example' })).expect(201);
      expect(response.body.status).to.equal('success');
      await settle();
      expect(await contactMessageModel.countDocuments()).to.equal(0);
      expect(sent).to.have.length(0);
    });

    it('acepta 3 mensajes por email y conexión por hora y frena el 4.º', async function () {
      for (let i = 0; i < 3; i += 1) await send(valid()).expect(201);
      const blocked = await send(valid()).expect(429);
      expect(blocked.headers['retry-after']).to.match(/^\d+$/);
      expect(blocked.body.error).to.include('Ya enviaste varios mensajes');
      expect(await contactMessageModel.countDocuments()).to.equal(3);
    });

    it('acepta 5 mensajes por conexión por hora aunque cambie el email', async function () {
      for (let i = 0; i < 5; i += 1) await send(valid({ email: `persona${i}@example.com` })).expect(201);
      await send(valid({ email: 'persona9@example.com' })).expect(429);
    });

    it('los intentos inválidos también cuentan', async function () {
      for (let i = 0; i < 3; i += 1) await send(valid({ message: 'corto' })).expect(400);
      await send(valid()).expect(429);
      expect(await contactMessageModel.countDocuments()).to.equal(0);
    });
  });

  describe('Panel de administración', function () {
    const create = (fields = {}) => contactMessageModel.create({ ...valid(), ...fields });
    const patch = (id, body, cookie) => {
      const request = requester.patch(`/api/contact/${id}`);
      if (cookie) request.set('Cookie', cookie);
      return request.send(body);
    };

    it('solo un administrador cambia el estado', async function () {
      const message = await create();
      const { cookie: readerCookie } = await loginAs(requester, 'user');
      await patch(message._id, { status: 'respondido' }).expect(401);
      await patch(message._id, { status: 'respondido' }, readerCookie).expect(403);
      expect((await contactMessageModel.findById(message._id).lean()).status).to.equal('pendiente');
    });

    it('marcar como respondido guarda la fecha y volver a pendiente la quita', async function () {
      const message = await create();
      const { cookie } = await loginAs(requester, 'admin');
      await patch(message._id, { status: 'respondido' }, cookie).expect(200);
      let stored = await contactMessageModel.findById(message._id).lean();
      expect(stored.status).to.equal('respondido');
      expect(stored.answeredAt).to.be.instanceOf(Date);

      await patch(message._id, { status: 'pendiente' }, cookie).expect(200);
      stored = await contactMessageModel.findById(message._id).lean();
      expect(stored.status).to.equal('pendiente');
      expect(stored.answeredAt).to.equal(null);
    });

    it('rechaza estados inválidos, ids rotos y mensajes que no existen', async function () {
      const message = await create();
      const { cookie } = await loginAs(requester, 'admin');
      await patch(message._id, { status: 'borrado' }, cookie).expect(400);
      await patch(message._id, { status: { $ne: null } }, cookie).expect(400);
      await patch('no-es-un-id', { status: 'respondido' }, cookie).expect(404);
      await patch(new mongoose.Types.ObjectId(), { status: 'respondido' }, cookie).expect(404);
    });

    it('los respondidos se borran solos a los 180 días y los pendientes no vencen', async function () {
      const indexes = await contactMessageModel.collection.indexes();
      const ttl = indexes.find((index) => index.key.answeredAt === 1);
      expect(ttl.expireAfterSeconds).to.equal(CONTACT_KEEP_DAYS * 24 * 60 * 60);
      expect(CONTACT_KEEP_DAYS).to.equal(180);
    });

    it('la pestaña Mensajes lista primero los pendientes, escapados y con el link para responder', async function () {
      await create({ name: 'Respondida', status: 'respondido', answeredAt: new Date() });
      await create({ name: '<img src=x onerror=alert(1)>', message: 'Una consulta con <script>alert(1)</script>' });
      const { cookie } = await loginAs(requester, 'admin');

      const page = await requester.get('/admin?tab=mensajes').set('Cookie', cookie).expect(200);
      expect(page.text).to.include('&lt;img src').and.include('&lt;script&gt;alert(1)&lt;/script&gt;');
      expect(page.text).to.not.include('<img src');
      expect(page.text.indexOf('&lt;img src')).to.be.lessThan(page.text.indexOf('Respondida'));
      expect(page.text).to.include('href="mailto:ana@example.com?subject&#x3D;Re%3A%20Sugerir%20un%20libro');
      // El contador de pendientes se ve en la pestaña desde cualquier sección del panel.
      const books = await requester.get('/admin').set('Cookie', cookie).expect(200);
      expect(books.text).to.match(/Mensajes <small data-pending-badge ><span data-pending-number>1<\/span><span class="sr-only"> sin responder<\/span><\/small>/);
    });

    it('un lector no puede ver la pestaña', async function () {
      const { cookie } = await loginAs(requester, 'user');
      await requester.get('/admin?tab=mensajes').set('Cookie', cookie).expect(403);
    });
  });

  describe('Formulario en Ayuda', function () {
    it('sin sesión pide nombre y email; con sesión muestra el email de la cuenta', async function () {
      const page = await requester.get('/ayuda').expect(200);
      expect(page.text).to.include('id="contacto"').and.include('name="email"').and.include('name="website"');
      const { user, cookie } = await loginAs(requester, 'user');
      const logged = await requester.get('/ayuda').set('Cookie', cookie).expect(200);
      expect(logged.text).to.not.include('name="email"');
      expect(logged.text).to.include(`Te respondemos a <strong>${user.email}</strong>`);
    });

    it('?tema elige el tema y ?libro deja el mensaje empezado, escapado', async function () {
      const loans = await requester.get('/ayuda?tema=prestamo').expect(200);
      expect(loans.text).to.match(/value="prestamo" required checked/);
      expect(loans.text).to.not.match(/value="libro" required checked/);

      const suggest = await requester.get(`/ayuda?tema=libro&libro=${encodeURIComponent('<script>x</script>')}`).expect(200);
      expect(suggest.text).to.include('Me gustaría que sumen &quot;&lt;script&gt;x&lt;/script&gt;&quot;.');

      const invented = await requester.get('/ayuda?tema=otro').expect(200);
      expect(invented.text).to.match(/value="libro" required checked/);
    });

    it('una búsqueda sin resultados en el catálogo ofrece sugerir el libro', async function () {
      const page = await requester.get('/catalogo?q=Rayuela').expect(200);
      expect(page.text).to.include('href="/ayuda?tema=libro&amp;libro=Rayuela#contacto"');
    });
  });
});
