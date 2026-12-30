import chai from 'chai';
import supertest from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import { usersService, booksService, loansService } from '../src/services/index.js';
import { borrowAs, loginAs } from './helpers/auth.js';
import { endOfDay } from '../src/utils/libraryDay.js';

const { expect } = chai;
const requester = supertest(app);

describe('Loans router integration tests', function () {
  let mongoServer;

  before(async function () {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  });

  afterEach(async function () { await mongoose.connection.dropDatabase(); });
  after(async function () { await mongoose.disconnect(); await mongoServer.stop(); });

  const createBook = (title = 'The Pragmatic Programmer') =>
    booksService.create({ title, author: 'Andrew Hunt', publishedYear: 1999 });

  it('GET /api/loans returns all loans (admin only)', async function () {
    const { cookie: adminCookie } = await loginAs(requester, 'admin');
    const { user, cookie: userCookie } = await loginAs(requester, 'user');
    const book = await createBook();
    await loansService.create({ user: user._id, book: book._id });
    const asAdmin = await requester.get('/api/loans').set('Cookie', adminCookie);
    const asUser = await requester.get('/api/loans').set('Cookie', userCookie);
    const anonymous = await requester.get('/api/loans');
    expect(asAdmin.status).to.equal(200);
    expect(asAdmin.body.payload).to.have.length(1);
    expect(asAdmin.body.payload[0].book.title).to.equal('The Pragmatic Programmer');
    expect(JSON.stringify(asAdmin.body)).to.not.include('password');
    expect(asUser.status).to.equal(403);
    expect(anonymous.status).to.equal(401);
  });

  it('GET /api/loans/:lid returns own loan, 403 for others and 404 if missing', async function () {
    const { user, cookie } = await loginAs(requester, 'user');
    const { cookie: otherCookie } = await loginAs(requester, 'user');
    const book = await createBook();
    const loan = await loansService.create({ user: user._id, book: book._id });
    const own = await requester.get(`/api/loans/${loan._id}`).set('Cookie', cookie);
    const other = await requester.get(`/api/loans/${loan._id}`).set('Cookie', otherCookie);
    const missing = await requester.get(`/api/loans/${new mongoose.Types.ObjectId()}`).set('Cookie', cookie);
    expect(own.status).to.equal(200);
    expect(own.body.payload._id.toString()).to.equal(loan._id.toString());
    expect(other.status).to.equal(403);
    expect(missing.status).to.equal(404);
  });

  it('un lector no se presta un libro solo: lo solicita y el personal lo aprueba', async function () {
    const reader = await loginAs(requester, 'user');
    const book = await createBook();
    const direct = await requester.post(`/api/loans/${book._id}`).set('Cookie', reader.cookie);
    expect(direct.status).to.equal(404);
    expect((await booksService.getBy({ _id: book._id })).available).to.equal(true);

    const response = await borrowAs(requester, reader, book._id);
    const updatedBook = await booksService.getBy({ _id: book._id });
    const updatedUser = await usersService.getUserById(reader.user._id);
    expect(response.status).to.equal(200);
    expect(updatedBook.available).to.equal(false);
    expect(String(updatedBook.borrower)).to.equal(String(reader.user._id));
    expect(updatedUser.books).to.have.length(1);
  });

  it('POST /api/loans/:uid/:bid registra un préstamo a nombre de un lector (solo el personal)', async function () {
    const { user, cookie: userCookie } = await loginAs(requester, 'user');
    const book = await createBook();
    const other = await createBook('Otro libro');
    const asUser = await requester.post(`/api/loans/${user._id}/${book._id}`).set('Cookie', userCookie);
    expect(asUser.status).to.equal(403);
    for (const [role, target] of [['ayudante', book], ['admin', other]]) {
      const { cookie } = await loginAs(requester, role);
      const response = await requester.post(`/api/loans/${user._id}/${target._id}`).set('Cookie', cookie);
      expect(response.status, role).to.equal(200);
    }
  });

  it('rejects a second loan of the same book', async function () {
    const reader = await loginAs(requester, 'user');
    const book = await createBook();
    await borrowAs(requester, reader, book._id);
    const response = await requester.post(`/api/loan-requests/${book._id}`).set('Cookie', reader.cookie);
    expect(response.status).to.equal(400);
    expect(response.body.error).to.include('no está disponible');
  });

  it('limits active loans per reader', async function () {
    const reader = await loginAs(requester, 'user');
    for (let i = 0; i < 3; i++) {
      const book = await createBook(`Libro ${i}`);
      await borrowAs(requester, reader, book._id);
    }
    const extra = await createBook('Libro extra');
    const response = await requester.post(`/api/loan-requests/${extra._id}`).set('Cookie', reader.cookie);
    expect(response.status).to.equal(400);
  });

  describe('Vencimiento de préstamos', function () {
    const daysFromNow = (days) => new Date(Date.now() + days * 24 * 60 * 60 * 1000);

    it('un préstamo nuevo vence en 14 días, al terminar el día', async function () {
      const reader = await loginAs(requester, 'user');
      const { cookie } = reader;
      const book = await createBook();
      await borrowAs(requester, reader, book._id);

      const [loan] = (await requester.get('/api/loans/mine').set('Cookie', cookie)).body.payload;

      expect(loan.daysLeft).to.equal(14);
      expect(loan.overdue).to.equal(false);
      expect(loan.dueDate).to.equal(endOfDay(new Date(), 14).toISOString());
    });

    it('marca como vencido un préstamo pasada su fecha', async function () {
      const { user, cookie } = await loginAs(requester, 'user');
      const book = await createBook();
      await loansService.create({ user: user._id, book: book._id, dueDate: daysFromNow(-3) });

      const [loan] = (await requester.get('/api/loans/mine').set('Cookie', cookie)).body.payload;

      expect(loan.overdue).to.equal(true);
      expect(loan.overdueDays).to.equal(3);
    });

    it('avisa cuando faltan pocos días y cuando vence hoy', async function () {
      const { user, cookie } = await loginAs(requester, 'user');
      await loansService.create({ user: user._id, book: (await createBook('Pronto'))._id, dueDate: daysFromNow(2) });
      await loansService.create({ user: user._id, book: (await createBook('Hoy'))._id, dueDate: new Date() });
      await loansService.create({ user: user._id, book: (await createBook('Lejos'))._id, dueDate: daysFromNow(10) });

      const loans = (await requester.get('/api/loans/mine').set('Cookie', cookie)).body.payload;
      const byTitle = Object.fromEntries(loans.map((loan) => [loan.book.title, loan]));

      expect(byTitle.Pronto).to.include({ dueSoon: true, dueToday: false, overdue: false });
      expect(byTitle.Hoy).to.include({ dueSoon: false, dueToday: true, overdue: false });
      expect(byTitle.Lejos).to.include({ dueSoon: false, dueToday: false, overdue: false });
    });

    it('calcula el vencimiento de préstamos viejos sin fecha guardada', async function () {
      const { user, cookie } = await loginAs(requester, 'user');
      const book = await createBook();
      const loan = await loansService.create({ user: user._id, book: book._id });
      await mongoose.connection.collection('loans').updateOne({ _id: loan._id }, { $set: { createdAt: daysFromNow(-20) } });

      const [result] = (await requester.get('/api/loans/mine').set('Cookie', cookie)).body.payload;

      expect(result.overdue).to.equal(true);
      expect(result.overdueDays).to.equal(6);
    });

    it('un préstamo devuelto no figura como vencido', async function () {
      const { user, cookie } = await loginAs(requester, 'user');
      const book = await createBook();
      await loansService.create({ user: user._id, book: book._id, dueDate: daysFromNow(-3), returned: true });

      const [loan] = (await requester.get('/api/loans/mine').set('Cookie', cookie)).body.payload;

      expect(loan.overdue).to.equal(false);
    });

    it('GET /api/loans?overdue=true lista solo los vencidos', async function () {
      const { cookie: adminCookie } = await loginAs(requester, 'admin');
      const { user } = await loginAs(requester, 'user');
      await loansService.create({ user: user._id, book: (await createBook('Vencido'))._id, dueDate: daysFromNow(-1) });
      await loansService.create({ user: user._id, book: (await createBook('Al día'))._id, dueDate: daysFromNow(5) });

      const response = await requester.get('/api/loans').query({ overdue: 'true' }).set('Cookie', adminCookie);

      expect(response.body.payload.map((loan) => loan.book.title)).to.deep.equal(['Vencido']);
    });

    it('avisa de los préstamos vencidos en las páginas del lector', async function () {
      const { user, cookie } = await loginAs(requester, 'user');
      const { cookie: otherCookie } = await loginAs(requester, 'user');
      const book = await createBook();
      await loansService.create({ user: user._id, book: book._id, dueDate: daysFromNow(-2) });

      const withOverdue = await requester.get('/catalogo').set('Cookie', cookie);
      const loansPage = await requester.get('/mis-prestamos').set('Cookie', cookie);
      const withoutOverdue = await requester.get('/catalogo').set('Cookie', otherCookie);

      expect(withOverdue.text).to.include('data-overdue-alert');
      expect(loansPage.text).to.include('Vencido hace 2 días');
      expect(withoutOverdue.text).to.not.include('data-overdue-alert');
    });
  });

  it('does not delete a user who still has borrowed books', async function () {
    const { cookie: adminCookie } = await loginAs(requester, 'dev');
    const reader = await loginAs(requester, 'user');
    const { user } = reader;
    const book = await createBook();
    await borrowAs(requester, reader, book._id);
    const response = await requester.delete(`/api/users/${user._id}`).set('Cookie', adminCookie);
    expect(response.status).to.equal(409);
    expect(await usersService.getUserById(user._id)).to.not.equal(null);
  });

  it('PUT /api/loans/:lid/return gives the book back', async function () {
    const reader = await loginAs(requester, 'user');
    const { user, cookie } = reader;
    const { cookie: otherCookie } = await loginAs(requester, 'user');
    const book = await createBook();
    await borrowAs(requester, reader, book._id);
    const [loan] = (await requester.get('/api/loans/mine').set('Cookie', cookie)).body.payload;

    const byOther = await requester.put(`/api/loans/${loan._id}/return`).set('Cookie', otherCookie);
    const response = await requester.put(`/api/loans/${loan._id}/return`).set('Cookie', cookie);
    const again = await requester.put(`/api/loans/${loan._id}/return`).set('Cookie', cookie);
    const updatedBook = await booksService.getBy({ _id: book._id });
    const updatedUser = await usersService.getUserById(user._id);

    expect(byOther.status).to.equal(403);
    expect(response.status).to.equal(200);
    expect(again.status).to.equal(400);
    expect(updatedBook.available).to.equal(true);
    expect(updatedUser.books).to.have.length(0);
  });
});
