import chai from 'chai';
import supertest from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import { booksService, usersService } from '../src/services/index.js';
import userModel from '../src/dao/models/User.js';
import emailVerificationModel from '../src/dao/models/EmailVerification.js';
import { forgotLimiter, verifyResendLimiter } from '../src/controllers/sessions.controller.js';
import { loginLimiter, registerLimiter } from '../src/utils/loginLimiter.js';
import { VERIFY_HOURS } from '../src/utils/emailVerification.js';
import { mailer } from '../src/utils/mailer.js';
import { loginAs, randomPassword } from './helpers/auth.js';

const { expect } = chai;
const requester = supertest(app);

// Los tests nunca llaman a Brevo: se reemplaza el envío y se guardan los emails.
const originalSend = mailer.send;
let sent;
const waitForEmails = async (count) => {
  for (let i = 0; i < 50 && sent.length < count; i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
};
const tokenFrom = (email) => email.text.match(/verificar\?token=([A-Za-z0-9_-]+)/)[1];
let counter = 0;

// Registra una cuenta nueva por la API (como un lector real) y devuelve su cookie y el link del email.
const register = async () => {
  counter += 1;
  const data = { first_name: 'Nueva', last_name: 'Lectora', email: `nueva${counter}-${Date.now()}@example.com`, password: randomPassword() };
  const response = await requester.post('/api/sessions/register').send(data).expect(201);
  await waitForEmails(sent.length + 1);
  const cookie = response.headers['set-cookie'][0].split(';')[0];
  return { ...data, cookie, id: response.body.payload, email: data.email, token: tokenFrom(sent.at(-1)) };
};
const createBook = (title = 'Rayuela') => booksService.create({ title, author: 'Julio Cortázar', publishedYear: 1963 });
const verify = (token) => requester.post('/api/sessions/verify').send({ token });

describe('Confirmar el email', function () {
  let mongoServer;

  before(async function () {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  });
  beforeEach(() => {
    sent = [];
    mailer.send = async (email) => { sent.push(email); };
    loginLimiter.clear();
    registerLimiter.clear();
    verifyResendLimiter.clear();
    forgotLimiter.clear();
    process.env.APP_URL = 'https://biblioteca.example';
  });
  afterEach(async function () {
    mailer.send = originalSend;
    delete process.env.APP_URL;
    await mongoose.connection.dropDatabase();
  });
  after(async function () { await mongoose.disconnect(); await mongoServer.stop(); });

  describe('Registro', function () {
    it('la cuenta nueva queda sin confirmar y recibe el link; en la base queda solo el hash', async function () {
      const account = await register();
      const user = await userModel.findById(account.id).lean();
      expect(user.emailVerified).to.equal(false);
      expect(sent).to.have.length(1);
      expect(sent[0].to).to.equal(account.email);
      expect(sent[0].text).to.include('https://biblioteca.example/verificar?token=').and.include(`${VERIFY_HOURS} horas`);
      const stored = await emailVerificationModel.findOne({ user: account.id }).lean();
      expect(stored.tokenHash).to.match(/^[a-f0-9]{64}$/).and.not.equal(account.token);
    });

    it('si el email falla, la cuenta se crea igual', async function () {
      mailer.send = async () => { throw new Error('Brevo caído'); };
      const errors = [];
      const originalError = console.error;
      console.error = (message) => errors.push(message);
      try {
        await requester.post('/api/sessions/register').send({ first_name: 'Ana', last_name: 'Sosa', email: 'ana@example.com', password: randomPassword() }).expect(201);
        // El email sale después de responder: se espera el aviso, sin apostar a cuánto tarda.
        for (let waited = 0; !errors.length && waited < 3000; waited += 20) await new Promise((resolve) => setTimeout(resolve, 20));
      } finally {
        console.error = originalError;
      }
      expect(await userModel.exists({ email: 'ana@example.com' })).to.not.equal(null);
      expect(errors.join(' ')).to.include('Brevo caído');
    });

    it('el registro no acepta emailVerified desde el formulario', async function () {
      await requester.post('/api/sessions/register').send({ first_name: 'Ana', last_name: 'Sosa', email: 'trampa@example.com', password: randomPassword(), emailVerified: true }).expect(201);
      expect((await userModel.findOne({ email: 'trampa@example.com' }).lean()).emailVerified).to.equal(false);
    });
  });

  describe('Qué frena', function () {
    it('sin confirmar no puede solicitar ni reservar, pero el personal sí puede prestarle', async function () {
      const account = await register();
      const available = await createBook();
      const loaned = await createBook('Ficciones');
      const { user: other } = await loginAs(requester, 'user');
      await booksService.update(loaned._id, { available: false, borrower: other._id });

      const borrow = await requester.post(`/api/loan-requests/${available._id}`).set('Cookie', account.cookie).expect(403);
      expect(borrow.body.code).to.equal('EMAIL_NOT_VERIFIED');
      expect(borrow.body.error).to.include(account.email);
      await requester.post(`/api/reservations/${loaned._id}`).set('Cookie', account.cookie).expect(403);

      const { cookie: adminCookie } = await loginAs(requester, 'admin');
      await requester.post(`/api/loans/${account.id}/${available._id}`).set('Cookie', adminCookie).expect(200);
    });

    it('las cuentas anteriores a la verificación cuentan como confirmadas', async function () {
      const { user, cookie } = await loginAs(requester, 'user');
      expect((await userModel.findById(user._id).lean()).emailVerified).to.equal(undefined);
      const book = await createBook();
      await requester.post(`/api/loan-requests/${book._id}`).set('Cookie', cookie).expect(201);
      const page = await requester.get('/catalogo').set('Cookie', cookie).expect(200);
      expect(page.text).to.not.include('data-verify-alert');
    });

    it('sin confirmar ve el aviso en todas las páginas y los botones deshabilitados', async function () {
      const account = await register();
      await createBook();
      const page = await requester.get('/catalogo').set('Cookie', account.cookie).expect(200);
      expect(page.text).to.include('data-verify-alert').and.include(account.email);
      expect(page.text).to.match(/data-borrow disabled title="Confirma tu email para solicitar libros"/);
      const profile = await requester.get('/perfil').set('Cookie', account.cookie).expect(200);
      expect(profile.text).to.include('Sin confirmar');
    });
  });

  describe('Confirmar con el link', function () {
    it('la página del link muestra el botón y no envía el token a otros sitios', async function () {
      const account = await register();
      const page = await requester.get(`/verificar?token=${account.token}`).expect(200);
      expect(page.headers['referrer-policy']).to.equal('no-referrer');
      expect(page.text).to.include('data-verify-form').and.include(account.email);
      // Abrir el link no confirma: hace falta el botón (un programa de correo puede abrirlo solo).
      expect((await userModel.findById(account.id).lean()).emailVerified).to.equal(false);
    });

    it('confirma sin sesión, deja pedir libros y el link no sirve dos veces', async function () {
      const account = await register();
      const response = await verify(account.token).expect(200);
      expect(response.body.message).to.include('confirmado');
      expect((await userModel.findById(account.id).lean()).emailVerified).to.equal(true);
      expect(await emailVerificationModel.countDocuments({ user: account.id })).to.equal(0);

      const book = await createBook();
      await requester.post(`/api/loan-requests/${book._id}`).set('Cookie', account.cookie).expect(201);
      await verify(account.token).expect(400);
      const page = await requester.get(`/verificar?token=${account.token}`).expect(200);
      expect(page.text).to.include('El link venció o ya se usó');
    });

    it('de dos confirmaciones simultáneas con el mismo link, sirve una', async function () {
      const account = await register();
      const results = await Promise.all([verify(account.token), verify(account.token)]);
      expect(results.map((result) => result.status).sort()).to.deep.equal([200, 400]);
    });

    it('rechaza links vencidos, inventados o que no son texto', async function () {
      const account = await register();
      await emailVerificationModel.updateOne({ user: account.id }, { expiresAt: new Date(Date.now() - 1000) });
      await verify(account.token).expect(400);
      await verify('a'.repeat(43)).expect(400);
      await verify({ $ne: null }).expect(400);
      await verify(['x']).expect(400);
      await verify('../../etc/passwd').expect(400);
      expect((await userModel.findById(account.id).lean()).emailVerified).to.equal(false);
    });

    it('recuperar la contraseña con el link del email también confirma la cuenta', async function () {
      const account = await register();
      await requester.post('/api/sessions/forgot').send({ email: account.email }).expect(200);
      await waitForEmails(2);
      const resetToken = sent[1].text.match(/restablecer\?token=([A-Za-z0-9_-]+)/)[1];
      await requester.post('/api/sessions/reset').send({ token: resetToken, newPassword: randomPassword() }).expect(200);
      const user = await userModel.findById(account.id).lean();
      expect(user.emailVerified).to.equal(true);
      expect(await emailVerificationModel.countDocuments({ user: account.id })).to.equal(0);
    });
  });

  describe('Reenviar el link', function () {
    const resend = (cookie) => {
      const request = requester.post('/api/sessions/verify/resend');
      if (cookie) request.set('Cookie', cookie);
      return request;
    };

    it('pide sesión', async function () {
      await resend().expect(401);
    });

    it('envía un link nuevo y el anterior deja de servir', async function () {
      const account = await register();
      const response = await resend(account.cookie).expect(200);
      expect(response.body.message).to.include(account.email);
      expect(sent).to.have.length(2);
      const fresh = tokenFrom(sent[1]);
      expect(fresh).to.not.equal(account.token);
      await verify(account.token).expect(400);
      await verify(fresh).expect(200);
    });

    it('con el email ya confirmado no envía nada', async function () {
      const { cookie } = await loginAs(requester, 'user');
      const response = await resend(cookie).expect(200);
      expect(response.body.message).to.include('ya está confirmado');
      expect(sent).to.have.length(0);
    });

    it('frena después de 3 reenvíos por hora', async function () {
      const account = await register();
      for (let i = 0; i < 3; i += 1) await resend(account.cookie).expect(200);
      const blocked = await resend(account.cookie).expect(429);
      expect(blocked.headers['retry-after']).to.match(/^\d+$/);
      expect(sent).to.have.length(4);
    });
  });

  it('la ayuda explica por qué hay que confirmar el email', async function () {
    const page = await requester.get('/ayuda').expect(200);
    expect(page.text).to.include('id="confirmar-email"').and.include(`${VERIFY_HOURS} horas`);
  });

  it('el usuario de la cuenta no puede marcarse como confirmado por la API de usuarios', async function () {
    const account = await register();
    await requester.put(`/api/users/${account.id}`).set('Cookie', account.cookie).send({ emailVerified: true });
    expect((await usersService.getUserById(account.id)).emailVerified).to.equal(false);
  });
});
