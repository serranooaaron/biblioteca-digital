import chai from 'chai';
import supertest from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import loanModel from '../src/dao/models/Loan.js';
import { booksService, reservationsService } from '../src/services/index.js';
import { LOAN_DAYS, dueDateFrom, renewalBlock } from '../src/utils/loans.js';
import { loginAs } from './helpers/auth.js';

const { expect } = chai;
const requester = supertest(app);
const DAY = 24 * 60 * 60 * 1000;

describe('Renovar un préstamo', function () {
  let mongoServer;

  before(async function () {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  });

  afterEach(async function () { await mongoose.connection.dropDatabase(); });
  after(async function () { await mongoose.disconnect(); await mongoServer.stop(); });

  // Un lector pide un libro por la API, como en la página.
  const borrow = async (title = 'Rayuela') => {
    const reader = await loginAs(requester, 'user');
    const book = await booksService.create({ title, author: 'Julio Cortázar', publishedYear: 1963 });
    const { body } = await requester.post(`/api/loans/${book._id}`).set('Cookie', reader.cookie).expect(200);
    const loan = await loanModel.findById(body.payload).lean();
    return { reader, book, loan };
  };
  const renew = (loan, cookie) => requester.put(`/api/loans/${loan._id}/renew`).set('Cookie', cookie);

  it(`suma ${LOAN_DAYS} días desde el vencimiento actual y vuelve a programar el recordatorio`, async function () {
    const { reader, loan } = await borrow();
    await loanModel.updateOne({ _id: loan._id }, { reminderSentAt: new Date() });

    const res = await renew(loan, reader.cookie).expect(200);

    const renewed = await loanModel.findById(loan._id).lean();
    expect(renewed.dueDate.getTime()).to.equal(dueDateFrom(loan.dueDate).getTime());
    expect(Math.round((renewed.dueDate - loan.dueDate) / DAY)).to.equal(LOAN_DAYS);
    expect(renewed.renewals).to.equal(1);
    expect(renewed.renewedAt).to.be.an.instanceOf(Date);
    expect(renewed.reminderSentAt).to.equal(null);
    expect(new Date(res.body.payload.dueDate).getTime()).to.equal(renewed.dueDate.getTime());
  });

  it('se renueva una sola vez', async function () {
    const { reader, loan } = await borrow();
    await renew(loan, reader.cookie).expect(200);
    const second = await renew(loan, reader.cookie).expect(409);
    expect(second.body.error).to.include('Ya renovaste');
    expect((await loanModel.findById(loan._id).lean()).renewals).to.equal(1);
  });

  it('dos pedidos a la vez renuevan una sola vez', async function () {
    const { reader, loan } = await borrow();
    const results = await Promise.all([renew(loan, reader.cookie), renew(loan, reader.cookie)]);
    expect(results.map((res) => res.status).sort()).to.deep.equal([200, 409]);
    const renewed = await loanModel.findById(loan._id).lean();
    expect(renewed.renewals).to.equal(1);
    expect(Math.round((renewed.dueDate - loan.dueDate) / DAY)).to.equal(LOAN_DAYS);
  });

  it('no se renueva si otro lector reservó el libro', async function () {
    const { reader, book, loan } = await borrow();
    const other = await loginAs(requester, 'user');
    await reservationsService.create({ book: book._id, user: other.user._id });

    const res = await renew(loan, reader.cookie).expect(409);
    expect(res.body.error).to.equal('Hay un lector esperando este libro');
    expect((await loanModel.findById(loan._id).lean()).dueDate.getTime()).to.equal(loan.dueDate.getTime());
  });

  it('no se renueva un préstamo vencido; el día del vencimiento todavía se puede', async function () {
    const { reader, loan } = await borrow();
    await loanModel.updateOne({ _id: loan._id }, { dueDate: new Date(Date.now() - DAY) });
    const overdue = await renew(loan, reader.cookie).expect(409);
    expect(overdue.body.error).to.include('vencido');

    const today = new Date();
    today.setHours(23, 59, 59, 999);
    await loanModel.updateOne({ _id: loan._id }, { dueDate: today });
    await renew(loan, reader.cookie).expect(200);
  });

  it('un préstamo viejo sin fecha ni contador se renueva desde su vencimiento calculado', async function () {
    const { reader, loan } = await borrow();
    const createdAt = new Date(Date.now() - 5 * DAY);
    await loanModel.collection.updateOne({ _id: loan._id }, { $unset: { dueDate: '', renewals: '' }, $set: { createdAt } });

    await renew(loan, reader.cookie).expect(200);
    const renewed = await loanModel.findById(loan._id).lean();
    expect(renewed.dueDate.getTime()).to.equal(dueDateFrom(dueDateFrom(createdAt)).getTime());
    expect(renewed.renewals).to.equal(1);
  });

  it('pide sesión, solo el dueño o un administrador renueva, y responde 404 o 400 sin cambiar nada', async function () {
    const { reader, loan } = await borrow();
    const other = await loginAs(requester, 'user');
    await requester.put(`/api/loans/${loan._id}/renew`).expect(401);
    await renew(loan, other.cookie).expect(403);
    await requester.put('/api/loans/no-es-un-id/renew').set('Cookie', reader.cookie).expect(404);
    await requester.put(`/api/loans/${new mongoose.Types.ObjectId()}/renew`).set('Cookie', reader.cookie).expect(404);
    expect((await loanModel.findById(loan._id).lean()).renewals).to.equal(0);

    const admin = await loginAs(requester, 'admin');
    await renew(loan, admin.cookie).expect(200);

    const { reader: second, loan: returned } = await borrow('Bestiario');
    await requester.put(`/api/loans/${returned._id}/return`).set('Cookie', second.cookie).expect(200);
    await renew(returned, second.cookie).expect(400);
  });

  it('ignora lo que mande el cliente en el body', async function () {
    const { reader, loan } = await borrow();
    await requester.put(`/api/loans/${loan._id}/renew`).set('Cookie', reader.cookie)
      .send({ dueDate: '2099-01-01', renewals: -5, returned: true }).expect(200);
    const renewed = await loanModel.findById(loan._id).lean();
    expect(renewed.renewals).to.equal(1);
    expect(renewed.returned).to.equal(false);
    expect(renewed.dueDate.getTime()).to.equal(dueDateFrom(loan.dueDate).getTime());
  });

  it('la regla explica por qué no se renueva', function () {
    const due = dueDateFrom();
    expect(renewalBlock({ dueDate: due })).to.equal(null);
    expect(renewalBlock({ dueDate: due, returned: true })).to.equal('El libro ya fue devuelto');
    expect(renewalBlock({ dueDate: due, renewals: 1 })).to.include('Ya renovaste');
    expect(renewalBlock({ dueDate: due }, { waiting: 3 })).to.equal('Hay 3 lectores esperando este libro');
    expect(renewalBlock({ dueDate: new Date(Date.now() - 2 * DAY) })).to.include('vencido');
  });

  describe('Mis préstamos', function () {
    it('ofrece renovar con la fecha nueva, o dice por qué no se puede', async function () {
      const { reader, book, loan } = await borrow();
      const page = await requester.get('/mis-prestamos').set('Cookie', reader.cookie).expect(200);
      expect(page.text).to.include('data-renew');
      expect(page.text).to.include('Si lo renuevas, vence el');

      const other = await loginAs(requester, 'user');
      await reservationsService.create({ book: book._id, user: other.user._id });
      const waiting = await requester.get('/mis-prestamos').set('Cookie', reader.cookie).expect(200);
      expect(waiting.text).to.not.include('data-renew');
      expect(waiting.text).to.include('Hay un lector esperando este libro');

      await reservationsService.deleteMany({ book: book._id });
      await renew(loan, reader.cookie).expect(200);
      const renewed = await requester.get('/mis-prestamos').set('Cookie', reader.cookie).expect(200);
      expect(renewed.text).to.include('Renovado').and.include('Ya renovaste este préstamo');
      expect(renewed.text).to.not.include('data-renew');
    });

    it('el panel de préstamos marca los renovados', async function () {
      const { reader, loan } = await borrow();
      await renew(loan, reader.cookie).expect(200);
      const admin = await loginAs(requester, 'admin');
      const page = await requester.get('/admin?tab=prestamos').set('Cookie', admin.cookie).expect(200);
      expect(page.text).to.include('Renovado');
    });

    it('la ayuda explica la renovación con las cifras del sistema', async function () {
      const page = await requester.get('/ayuda').expect(200);
      expect(page.text).to.include('¿Puedo renovar un préstamo?');
      expect(page.text).to.include(`${LOAN_DAYS} días más`);
    });
  });
});
