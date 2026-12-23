import chai from 'chai';
import supertest from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import loanModel from '../src/dao/models/Loan.js';
import loanRequestModel from '../src/dao/models/LoanRequest.js';
import userModel from '../src/dao/models/User.js';
import { booksService } from '../src/services/index.js';
import { MAX_BLOCK_DAYS, lateDays } from '../src/utils/penalties.js';
import { mailer } from '../src/utils/mailer.js';
import { loginLimiter } from '../src/utils/loginLimiter.js';
import { borrowAs, loginAs } from './helpers/auth.js';

const { expect } = chai;
const requester = supertest(app);
const DAY = 24 * 60 * 60 * 1000;
const originalSend = mailer.send;

describe('Bloqueo por atraso', function () {
  let mongoServer;

  before(async function () {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await loanRequestModel.init();
  });
  beforeEach(() => {
    mailer.send = async () => {};
    loginLimiter.clear();
  });
  afterEach(async function () {
    mailer.send = originalSend;
    await mongoose.connection.dropDatabase();
    await loanRequestModel.init();
  });
  after(async function () { await mongoose.disconnect(); await mongoServer.stop(); });

  let counter = 0;
  const createBook = (title) => {
    counter += 1;
    return booksService.create({ title: title ?? `Libro ${counter}`, author: 'Julio Cortázar', publishedYear: 1963 });
  };
  // Un préstamo del lector que venció hace `days` días.
  const lateLoan = async (reader, days, title) => {
    const book = await createBook(title);
    const res = await borrowAs(requester, reader, book._id);
    expect(res.status).to.equal(200);
    const loanId = res.body.payload;
    await loanModel.updateOne({ _id: loanId }, { $set: { dueDate: new Date(Date.now() - days * DAY) } });
    return { book, loanId };
  };
  const giveBack = (who, loanId) => requester.put(`/api/loans/${loanId}/return`).set('Cookie', who.cookie);
  const blockOf = async (reader) => (await userModel.findById(reader.user._id).lean()).blockedUntil;
  const daysUntil = (date) => Math.round((new Date(date).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / DAY);

  it('devolver tarde bloquea tantos días como el atraso, y lo dice', async function () {
    const reader = await loginAs(requester, 'user');
    const { loanId } = await lateLoan(reader, 4, 'Rayuela');
    const res = await giveBack(reader, loanId).expect(200);
    expect(res.body.payload.lateDays).to.equal(4);
    expect(res.body.message).to.equal(`Con 4 días de atraso: no se pueden pedir ni reservar libros hasta el ${new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long' }).format(await blockOf(reader))}`);
    const until = await blockOf(reader);
    expect(daysUntil(until)).to.equal(4);
    const stored = await userModel.findById(reader.user._id).lean();
    expect(stored.blockedReason).to.equal('Devolviste "Rayuela" con 4 días de atraso');
  });

  it('devolver a tiempo no bloquea', async function () {
    const reader = await loginAs(requester, 'user');
    const book = await createBook();
    const { body } = await borrowAs(requester, reader, book._id);
    const res = await giveBack(reader, body.payload).expect(200);
    expect(res.body.payload).to.equal(null);
    expect(await blockOf(reader)).to.equal(null);
  });

  it(`el bloqueo dura como mucho ${MAX_BLOCK_DAYS} días, y uno más largo no se acorta`, async function () {
    const reader = await loginAs(requester, 'user');
    // Los dos préstamos se piden antes de vencer: con uno vencido ya no podría pedir el otro.
    const [a, b] = await Promise.all([createBook(), createBook()]);
    const long = { loanId: (await borrowAs(requester, reader, a._id)).body.payload };
    const short = { loanId: (await borrowAs(requester, reader, b._id)).body.payload };
    await loanModel.updateOne({ _id: long.loanId }, { $set: { dueDate: new Date(Date.now() - 60 * DAY) } });
    await loanModel.updateOne({ _id: short.loanId }, { $set: { dueDate: new Date(Date.now() - 2 * DAY) } });
    await giveBack(reader, long.loanId).expect(200);
    expect(daysUntil(await blockOf(reader))).to.equal(MAX_BLOCK_DAYS);
    await giveBack(reader, short.loanId).expect(200);
    expect(daysUntil(await blockOf(reader))).to.equal(MAX_BLOCK_DAYS);
  });

  it('el personal que registra la devolución también aplica el bloqueo', async function () {
    const reader = await loginAs(requester, 'user');
    const staff = await loginAs(requester, 'ayudante');
    const { loanId } = await lateLoan(reader, 3);
    const res = await giveBack(staff, loanId).expect(200);
    expect(res.body.payload.lateDays).to.equal(3);
    expect(daysUntil(await blockOf(reader))).to.equal(3);
  });

  it('bloqueado no puede solicitar, reservar ni llevarse un libro del mostrador', async function () {
    const reader = await loginAs(requester, 'user');
    const staff = await loginAs(requester, 'ayudante');
    const { loanId } = await lateLoan(reader, 5);
    await giveBack(reader, loanId).expect(200);

    const free = await createBook('Ficciones');
    const req = await requester.post(`/api/loan-requests/${free._id}`).set('Cookie', reader.cookie).expect(403);
    expect(req.body.error).to.include('No puedes pedir ni reservar libros hasta el');

    const other = await loginAs(requester, 'user');
    const lent = await createBook('El Aleph');
    await borrowAs(requester, other, lent._id);
    await requester.post(`/api/reservations/${lent._id}`).set('Cookie', reader.cookie).expect(403);

    const desk = await requester.post(`/api/loans/${reader.user._id}/${free._id}`).set('Cookie', staff.cookie).expect(409);
    expect(desk.body.error).to.include('Este lector no puede llevarse libros ahora');
    expect(await loanRequestModel.countDocuments({ user: reader.user._id, status: 'pendiente' })).to.equal(0);
  });

  it('con un préstamo vencido sin devolver tampoco puede pedir otro', async function () {
    const reader = await loginAs(requester, 'user');
    await lateLoan(reader, 1);
    const free = await createBook();
    const res = await requester.post(`/api/loan-requests/${free._id}`).set('Cookie', reader.cookie).expect(403);
    expect(res.body.error).to.include('Tienes un préstamo vencido');
  });

  it('el bloqueo vencido ya no impide nada', async function () {
    const reader = await loginAs(requester, 'user');
    await userModel.updateOne({ _id: reader.user._id }, { $set: { blockedUntil: new Date(Date.now() - DAY), blockedReason: 'viejo' } });
    const free = await createBook();
    await requester.post(`/api/loan-requests/${free._id}`).set('Cookie', reader.cookie).expect(201);
  });

  it('el personal levanta el bloqueo; un lector no puede', async function () {
    const reader = await loginAs(requester, 'user');
    const staff = await loginAs(requester, 'ayudante');
    const { loanId } = await lateLoan(reader, 2);
    await giveBack(reader, loanId).expect(200);

    await requester.delete(`/api/loans/blocks/${reader.user._id}`).set('Cookie', reader.cookie).expect(403);
    await requester.delete(`/api/loans/blocks/${reader.user._id}`).expect(401);
    await requester.delete('/api/loans/blocks/no-es-un-id').set('Cookie', staff.cookie).expect(404);
    await requester.delete(`/api/loans/blocks/${reader.user._id}`).set('Cookie', staff.cookie).expect(200);
    await requester.delete(`/api/loans/blocks/${reader.user._id}`).set('Cookie', staff.cookie).expect(404);
    expect(await blockOf(reader)).to.equal(null);

    const free = await createBook();
    await requester.post(`/api/loan-requests/${free._id}`).set('Cookie', reader.cookie).expect(201);
  });

  it('el lector ve el aviso y los botones deshabilitados con el motivo', async function () {
    const reader = await loginAs(requester, 'user');
    const { loanId } = await lateLoan(reader, 2, '<b>Rayuela</b>');
    await giveBack(reader, loanId).expect(200);
    await createBook('Ficciones');
    const page = (await requester.get('/catalogo').set('Cookie', reader.cookie).expect(200)).text;
    expect(page).to.include('data-block-alert').and.include('No puedes pedir ni reservar libros hasta el');
    expect(page).to.include('&lt;b&gt;Rayuela&lt;/b&gt;').and.not.include('"<b>Rayuela</b>"');
    expect(page).to.match(/data-borrow\s+disabled title="No puedes pedir ni reservar libros hasta el/);
  });

  it('en Mis préstamos, una reserva lista tampoco se puede solicitar mientras dura el bloqueo', async function () {
    const reader = await loginAs(requester, 'user');
    const other = await loginAs(requester, 'user');
    // El otro lector tiene el libro; este se anota y, al devolverse, queda apartado para él.
    const book = await createBook('El Aleph');
    const { body } = await borrowAs(requester, other, book._id);
    await requester.post(`/api/reservations/${book._id}`).set('Cookie', reader.cookie).expect(201);
    await giveBack(other, body.payload).expect(200);

    const before = (await requester.get('/mis-prestamos').set('Cookie', reader.cookie).expect(200)).text;
    expect(before).to.match(/data-borrow\s*>Solicitar/);
    await userModel.updateOne({ _id: reader.user._id }, { $set: { blockedUntil: new Date(Date.now() + 3 * DAY), blockedReason: 'atraso' } });
    const after = (await requester.get('/mis-prestamos').set('Cookie', reader.cookie).expect(200)).text;
    expect(after).to.match(/data-borrow\s+disabled title="No puedes pedir ni reservar libros hasta el/);
  });

  it('el panel de préstamos lista a los bloqueados y los marca al registrar un préstamo', async function () {
    const reader = await loginAs(requester, 'user');
    const staff = await loginAs(requester, 'ayudante');
    const { loanId } = await lateLoan(reader, 2);
    await giveBack(reader, loanId).expect(200);
    const page = (await requester.get('/admin?tab=prestamos').set('Cookie', staff.cookie).expect(200)).text;
    expect(page).to.include('Lectores bloqueados').and.include(`data-lift-block="${reader.user._id}"`).and.include('(bloqueado)');
  });

  it('cuenta los días de atraso por días de calendario', function () {
    const due = new Date();
    due.setHours(23, 59, 59, 999);
    expect(lateDays({ dueDate: due }, new Date(due.getTime() - 1000))).to.equal(0);
    expect(lateDays({ dueDate: due }, new Date(due.getTime() + 2 * 60 * 1000))).to.equal(1);
    expect(lateDays({ dueDate: due }, new Date(due.getTime() + 3 * DAY))).to.equal(3);
  });
});
