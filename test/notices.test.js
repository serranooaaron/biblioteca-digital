import chai from 'chai';
import supertest from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import { booksService, loansService, reservationsService } from '../src/services/index.js';
import loanModel from '../src/dao/models/Loan.js';
import { releaseExpiredHolds } from '../src/utils/reservations.js';
import { REMINDER_DAYS, sendDueReminders } from '../src/utils/loanReminders.js';
import { buildFaq } from '../src/data/faq.js';
import { mailer } from '../src/utils/mailer.js';
import { loginLimiter } from '../src/utils/loginLimiter.js';
import { loginAs } from './helpers/auth.js';

const { expect } = chai;
const requester = supertest(app);
const DAY = 24 * 60 * 60 * 1000;

// Los tests nunca llaman a Brevo: se reemplaza el envío y se guardan los emails.
const originalSend = mailer.send;
let sent;
const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

const createBook = (title = 'Rayuela', author = 'Julio Cortázar') => booksService.create({ title, author, publishedYear: 1963 });
// El préstamo lo registra un ayudante: así no se suma el email de solicitud aprobada a los que se miden.
const borrow = async (reader, book) => {
  const staff = await loginAs(requester, 'ayudante');
  return requester.post(`/api/loans/${reader.user._id}/${book._id}`).set('Cookie', staff.cookie).expect(200);
};
const reserve = (cookie, book) => requester.post(`/api/reservations/${book._id}`).set('Cookie', cookie).expect(201);
const giveBack = async (cookie, book) => {
  const loan = await loansService.getBy({ book: book._id, returned: false });
  return requester.put(`/api/loans/${loan._id}/return`).set('Cookie', cookie).expect(200);
};

describe('Avisos por email', function () {
  let mongoServer;

  before(async function () {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  });
  beforeEach(() => {
    sent = [];
    mailer.send = async (email) => { sent.push(email); };
    loginLimiter.clear();
    process.env.APP_URL = 'https://biblioteca.example';
  });
  afterEach(async function () {
    mailer.send = originalSend;
    delete process.env.APP_URL;
    await mongoose.connection.dropDatabase();
  });
  after(async function () { await mongoose.disconnect(); await mongoServer.stop(); });

  describe('Reserva lista', function () {
    it('al devolverse el libro, el primero de la lista recibe el aviso con el plazo y el link', async function () {
      const book = await createBook();
      const holder = await loginAs(requester, 'user');
      const first = await loginAs(requester, 'user');
      const second = await loginAs(requester, 'user');
      await borrow(holder, book);
      await reserve(first.cookie, book);
      await reserve(second.cookie, book);

      await giveBack(holder.cookie, book);
      await settle();

      expect(sent).to.have.length(1);
      expect(sent[0].to).to.equal(first.user.email);
      expect(sent[0].subject).to.equal('Tu reserva de "Rayuela" está lista · Biblioteca Digital');
      expect(sent[0].text).to.include('Julio Cortázar').and.include('Solicítalo antes del').and.include(`https://biblioteca.example/libros/${book._id}`);
    });

    it('sin nadie en la lista no avisa a nadie', async function () {
      const book = await createBook();
      const holder = await loginAs(requester, 'user');
      await borrow(holder, book);
      await giveBack(holder.cookie, book);
      await settle();
      expect(sent).to.have.length(0);
    });

    it('si el apartado vence, pasa al siguiente y le avisa una sola vez aunque dos pedidos lo procesen juntos', async function () {
      const book = await createBook();
      const first = await loginAs(requester, 'user');
      const second = await loginAs(requester, 'user');
      const holder = await loginAs(requester, 'user');
      await borrow(holder, book);
      await reserve(first.cookie, book);
      await reserve(second.cookie, book);
      await giveBack(holder.cookie, book);
      await settle();
      sent = [];

      await booksService.update(book._id, { heldUntil: new Date(Date.now() - 1000) });
      const results = await Promise.all([releaseExpiredHolds(), releaseExpiredHolds()]);
      await settle();

      expect(results.reduce((a, b) => a + b, 0)).to.equal(1);
      expect(sent).to.have.length(1);
      expect(sent[0].to).to.equal(second.user.email);
      const stored = await booksService.getBy({ _id: book._id }).lean();
      expect(String(stored.heldFor)).to.equal(String(second.user._id));
      expect(await reservationsService.count({ book: book._id, user: first.user._id })).to.equal(0);
    });

    it('si quien tenía el apartado sale de la lista, avisa al siguiente', async function () {
      const book = await createBook();
      const holder = await loginAs(requester, 'user');
      const first = await loginAs(requester, 'user');
      const second = await loginAs(requester, 'user');
      await borrow(holder, book);
      await reserve(first.cookie, book);
      await reserve(second.cookie, book);
      await giveBack(holder.cookie, book);
      await settle();
      sent = [];

      await requester.delete(`/api/reservations/${book._id}`).set('Cookie', first.cookie).expect(200);
      await settle();
      expect(sent.map((email) => email.to)).to.deep.equal([second.user.email]);
    });

    it('si el email falla, la devolución y el apartado quedan igual', async function () {
      mailer.send = async () => { throw new Error('Brevo caído'); };
      const errors = [];
      const originalError = console.error;
      console.error = (message) => errors.push(message);
      try {
        const book = await createBook();
        const holder = await loginAs(requester, 'user');
        const first = await loginAs(requester, 'user');
        await borrow(holder, book);
        await reserve(first.cookie, book);
        await giveBack(holder.cookie, book);
        await settle();
        const stored = await booksService.getBy({ _id: book._id }).lean();
        expect(String(stored.heldFor)).to.equal(String(first.user._id));
      } finally {
        console.error = originalError;
      }
      expect(errors.join(' ')).to.include('Brevo caído');
    });

    it('el título del libro va escapado en el email', async function () {
      const book = await createBook('<img src=x onerror=alert(1)>', 'Autora');
      const holder = await loginAs(requester, 'user');
      const first = await loginAs(requester, 'user');
      await borrow(holder, book);
      await reserve(first.cookie, book);
      await giveBack(holder.cookie, book);
      await settle();
      expect(sent[0].html).to.include('&lt;img src=x onerror=alert(1)&gt;').and.not.include('<img');
    });
  });

  describe('Préstamo por vencer', function () {
    const loanDueIn = async (user, book, days, overrides = {}) => loanModel.create({
      user: user._id, book: book._id, dueDate: new Date(Date.now() + days * DAY), ...overrides,
    });

    it(`avisa una vez cuando faltan ${REMINDER_DAYS} días o menos, y no a los que faltan más o ya devolvieron`, async function () {
      const { user } = await loginAs(requester, 'user');
      const soon = await loanDueIn(user, await createBook('Dune', 'Frank Herbert'), 1);
      await loanDueIn(user, await createBook('Ficciones', 'Borges'), 6);
      await loanDueIn(user, await createBook('El Aleph', 'Borges'), 1, { returned: true });

      expect(await sendDueReminders()).to.equal(1);
      expect(sent).to.have.length(1);
      expect(sent[0].to).to.equal(user.email);
      expect(sent[0].subject).to.equal('El préstamo de "Dune" vence pronto · Biblioteca Digital');
      expect(sent[0].text).to.include('https://biblioteca.example/mis-prestamos');
      expect((await loanModel.findById(soon._id).lean()).reminderSentAt).to.be.instanceOf(Date);

      expect(await sendDueReminders()).to.equal(0);
      expect(sent).to.have.length(1);
    });

    it('si el préstamo ya venció sin aviso (el servicio estaba dormido), el email dice que venció', async function () {
      const { user } = await loginAs(requester, 'user');
      await loanDueIn(user, await createBook('1984', 'George Orwell'), -3);
      await sendDueReminders();
      expect(sent[0].subject).to.equal('Venció el préstamo de "1984" · Biblioteca Digital');
      expect(sent[0].text).to.include('Devuélvelo cuanto antes');
    });

    it('incluye los préstamos viejos sin fecha de vencimiento guardada', async function () {
      const { user } = await loginAs(requester, 'user');
      const book = await createBook('Emma', 'Jane Austen');
      const { insertedId } = await loanModel.collection.insertOne({
        user: user._id, book: book._id, returned: false, createdAt: new Date(Date.now() - 13 * DAY), updatedAt: new Date(),
      });
      await sendDueReminders();
      expect(sent).to.have.length(1);
      expect((await loanModel.findById(insertedId).lean()).reminderSentAt).to.be.instanceOf(Date);
    });

    it('dos corridas simultáneas envían un solo recordatorio', async function () {
      const { user } = await loginAs(requester, 'user');
      await loanDueIn(user, await createBook(), 1);
      const results = await Promise.all([sendDueReminders(), sendDueReminders()]);
      expect(results.reduce((a, b) => a + b, 0)).to.equal(1);
      expect(sent).to.have.length(1);
    });

    it('si el email falla, la próxima corrida lo intenta de nuevo', async function () {
      const { user } = await loginAs(requester, 'user');
      const loan = await loanDueIn(user, await createBook(), 1);
      mailer.send = async () => { throw new Error('Brevo caído'); };
      const originalError = console.error;
      console.error = () => {};
      try {
        expect(await sendDueReminders()).to.equal(0);
      } finally {
        console.error = originalError;
      }
      expect((await loanModel.findById(loan._id).lean()).reminderSentAt).to.equal(null);

      mailer.send = async (email) => { sent.push(email); };
      expect(await sendDueReminders()).to.equal(1);
    });
  });

  it('la ayuda cuenta los dos avisos', function () {
    const text = JSON.stringify(buildFaq());
    expect(text).to.include(`cuando faltan ${REMINDER_DAYS} días o menos`);
    expect(text).to.include('Te avisamos por email');
  });
});
