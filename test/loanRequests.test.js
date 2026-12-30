import chai from 'chai';
import supertest from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import bookModel from '../src/dao/models/Book.js';
import loanModel from '../src/dao/models/Loan.js';
import loanRequestModel from '../src/dao/models/LoanRequest.js';
import userModel from '../src/dao/models/User.js';
import { booksService, reservationsService } from '../src/services/index.js';
import { REQUEST_DAYS, expireLoanRequests } from '../src/utils/loanRequests.js';
import { LOAN_DAYS } from '../src/utils/loans.js';
import { promoteAdminDev } from '../src/data/adminDev.js';
import { mailer } from '../src/utils/mailer.js';
import { loginLimiter } from '../src/utils/loginLimiter.js';
import { borrowAs, loginAs } from './helpers/auth.js';

const { expect } = chai;
const requester = supertest(app);
const originalSend = mailer.send;
let sent;
const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

describe('Solicitudes de préstamo y roles', function () {
  let mongoServer;

  before(async function () {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await loanRequestModel.init();
  });
  beforeEach(() => {
    sent = [];
    mailer.send = async (email) => { sent.push(email); };
    loginLimiter.clear();
  });
  afterEach(async function () {
    mailer.send = originalSend;
    await mongoose.connection.dropDatabase();
    await loanRequestModel.init();
  });
  after(async function () { await mongoose.disconnect(); await mongoServer.stop(); });

  const createBook = (title = 'Rayuela') => booksService.create({ title, author: 'Julio Cortázar', publishedYear: 1963 });
  const request = (reader, book) => requester.post(`/api/loan-requests/${book._id}`).set('Cookie', reader.cookie);
  const pendingOf = (book) => loanRequestModel.findOne({ book: book._id, status: 'pendiente' }).lean();
  const decide = (staff, id, action, body) => requester.put(`/api/loan-requests/${id}/${action}`).set('Cookie', staff.cookie).send(body);

  describe('Solicitar', function () {
    it('aparta el libro para el lector y espera el OK hasta el final del día 3', async function () {
      const reader = await loginAs(requester, 'user');
      const book = await createBook();

      const res = await request(reader, book).expect(201);

      const stored = await bookModel.findById(book._id).lean();
      expect(stored.available).to.equal(false);
      expect(String(stored.requestedBy)).to.equal(String(reader.user._id));
      const pending = await pendingOf(book);
      expect(String(pending._id)).to.equal(String(res.body.payload._id));
      const expected = new Date();
      expected.setDate(expected.getDate() + REQUEST_DAYS);
      expected.setHours(23, 59, 59, 999);
      expect(pending.expiresAt.getTime()).to.equal(expected.getTime());
      // Todavía no hay préstamo: lo crea la aprobación.
      expect(await loanModel.countDocuments()).to.equal(0);
    });

    it('dos lectores a la vez: uno lo solicita y el otro puede reservarlo', async function () {
      const [first, second] = await Promise.all([loginAs(requester, 'user'), loginAs(requester, 'user')]);
      const book = await createBook();

      const results = await Promise.all([request(first, book), request(second, book)]);
      expect(results.map((res) => res.status).sort()).to.deep.equal([201, 409]);
      expect(await loanRequestModel.countDocuments({ status: 'pendiente' })).to.equal(1);

      const loser = results[0].status === 409 ? first : second;
      await requester.post(`/api/reservations/${book._id}`).set('Cookie', loser.cookie).expect(201);
      const winner = loser === first ? second : first;
      const own = await requester.post(`/api/reservations/${book._id}`).set('Cookie', winner.cookie).expect(400);
      expect(own.body.error).to.include('Ya solicitaste');
    });

    it('las solicitudes pendientes cuentan para el tope de 3 libros', async function () {
      const reader = await loginAs(requester, 'user');
      await borrowAs(requester, reader, (await createBook('Uno'))._id);
      await borrowAs(requester, reader, (await createBook('Dos'))._id);
      await request(reader, await createBook('Tres')).expect(201);
      const extra = await request(reader, await createBook('Cuatro')).expect(400);
      expect(extra.body.error).to.include('contando las solicitudes');
    });

    it('un libro apartado para otro lector no se puede solicitar; para uno mismo, sí', async function () {
      const [holder, waiting, other] = await Promise.all([loginAs(requester, 'user'), loginAs(requester, 'user'), loginAs(requester, 'user')]);
      const book = await createBook();
      const { body } = await borrowAs(requester, holder, book._id);
      await requester.post(`/api/reservations/${book._id}`).set('Cookie', waiting.cookie).expect(201);
      await requester.put(`/api/loans/${body.payload}/return`).set('Cookie', holder.cookie).expect(200);

      await request(other, book).expect(409);
      await request(waiting, book).expect(201);
      expect(await reservationsService.count({ book: book._id })).to.equal(0);
      expect((await bookModel.findById(book._id).lean()).heldFor).to.equal(null);
    });

    it('sin sesión 401, sin email confirmado 403 y un id inválido 404', async function () {
      const book = await createBook();
      await requester.post(`/api/loan-requests/${book._id}`).expect(401);
      const reader = await loginAs(requester, 'user');
      await userModel.updateOne({ _id: reader.user._id }, { emailVerified: false });
      const blocked = await request(reader, book).expect(403);
      expect(blocked.body.code).to.equal('EMAIL_NOT_VERIFIED');
      await userModel.updateOne({ _id: reader.user._id }, { emailVerified: true });
      await requester.post('/api/loan-requests/no-es-un-id').set('Cookie', reader.cookie).expect(404);
      await requester.post(`/api/loan-requests/${new mongoose.Types.ObjectId()}`).set('Cookie', reader.cookie).expect(404);
    });

    it('el lector cancela su solicitud y el libro queda libre; otro no puede cancelarla', async function () {
      const [reader, other] = await Promise.all([loginAs(requester, 'user'), loginAs(requester, 'user')]);
      const book = await createBook();
      await request(reader, book).expect(201);

      await requester.delete(`/api/loan-requests/book/${book._id}`).set('Cookie', other.cookie).expect(404);
      await requester.delete(`/api/loan-requests/book/${book._id}`).set('Cookie', reader.cookie).expect(200);

      expect((await bookModel.findById(book._id).lean()).available).to.equal(true);
      expect((await loanRequestModel.findOne({ book: book._id }).lean()).status).to.equal('cancelada');
      await request(other, book).expect(201);
    });
  });

  describe('Responder', function () {
    it('un ayudante aprueba: se crea el préstamo de 14 días y el lector recibe un email', async function () {
      const reader = await loginAs(requester, 'user');
      const staff = await loginAs(requester, 'ayudante');
      const book = await createBook();
      const { body } = await request(reader, book).expect(201);

      const res = await decide(staff, body.payload._id, 'approve').expect(200);
      await settle();

      const loan = await loanModel.findById(res.body.payload.loan).lean();
      expect(String(loan.user)).to.equal(String(reader.user._id));
      // Por días de calendario: contar horas da un día de más si el préstamo se aprueba a la mañana.
      const dueDay = new Date();
      dueDay.setDate(dueDay.getDate() + LOAN_DAYS);
      expect(loan.dueDate.toDateString()).to.equal(dueDay.toDateString());
      const stored = await bookModel.findById(book._id).lean();
      expect(String(stored.borrower)).to.equal(String(reader.user._id));
      expect(stored.requestedBy).to.equal(null);
      const closed = await loanRequestModel.findById(body.payload._id).lean();
      expect(closed).to.include({ status: 'aprobada' });
      expect(String(closed.decidedBy)).to.equal(String(staff.user._id));
      expect(String(closed.loan)).to.equal(String(loan._id));
      expect(sent).to.have.length(1);
      expect(sent[0].subject).to.include('Aprobamos tu préstamo de "Rayuela"');
      expect(sent[0].text).to.include('vence el');
    });

    it('aprobar y rechazar a la vez aplica una sola respuesta', async function () {
      const reader = await loginAs(requester, 'user');
      const [one, two] = await Promise.all([loginAs(requester, 'ayudante'), loginAs(requester, 'admin')]);
      const book = await createBook();
      const { body } = await request(reader, book).expect(201);

      const results = await Promise.all([decide(one, body.payload._id, 'approve'), decide(two, body.payload._id, 'reject')]);
      expect(results.map((res) => res.status).sort()).to.deep.equal([200, 409]);
      const status = (await loanRequestModel.findById(body.payload._id).lean()).status;
      expect(await loanModel.countDocuments()).to.equal(status === 'aprobada' ? 1 : 0);
      await decide(one, body.payload._id, 'approve').expect(409);
    });

    it('rechazar libera el libro para el primero de la lista y le manda el motivo al lector', async function () {
      const [reader, waiting] = await Promise.all([loginAs(requester, 'user'), loginAs(requester, 'user')]);
      const staff = await loginAs(requester, 'ayudante');
      const book = await createBook();
      const { body } = await request(reader, book).expect(201);
      await requester.post(`/api/reservations/${book._id}`).set('Cookie', waiting.cookie).expect(201);

      await decide(staff, body.payload._id, 'reject', { reason: { $ne: null } }).expect(400);
      await decide(staff, body.payload._id, 'reject', { reason: 'x'.repeat(301) }).expect(400);
      await decide(staff, body.payload._id, 'reject', { reason: '  Ese ejemplar está en reparación  ' }).expect(200);
      await settle();

      const stored = await bookModel.findById(book._id).lean();
      expect(stored.requestedBy).to.equal(null);
      expect(String(stored.heldFor)).to.equal(String(waiting.user._id));
      expect((await loanRequestModel.findById(body.payload._id).lean()).reason).to.equal('Ese ejemplar está en reparación');
      const rejected = sent.find((email) => email.to === reader.user.email);
      expect(rejected.text).to.include('Motivo: Ese ejemplar está en reparación');
    });

    it('una solicitud sin respuesta vence: el libro se libera, el lector recibe un email y ya no se puede aprobar', async function () {
      const reader = await loginAs(requester, 'user');
      const staff = await loginAs(requester, 'ayudante');
      const book = await createBook();
      const { body } = await request(reader, book).expect(201);
      await loanRequestModel.updateOne({ _id: body.payload._id }, { expiresAt: new Date(Date.now() - 1000) });

      await decide(staff, body.payload._id, 'approve').expect(409);
      await settle();
      expect((await loanRequestModel.findById(body.payload._id).lean()).status).to.equal('vencida');
      expect((await bookModel.findById(book._id).lean()).available).to.equal(true);
      expect(sent[0].subject).to.include('Venció tu solicitud');
      expect(await expireLoanRequests()).to.equal(0);
    });

    it('cualquier página vence las solicitudes atrasadas', async function () {
      const reader = await loginAs(requester, 'user');
      const book = await createBook();
      const { body } = await request(reader, book).expect(201);
      await loanRequestModel.updateOne({ _id: body.payload._id }, { expiresAt: new Date(Date.now() - 1000) });
      await requester.get('/catalogo').expect(200);
      expect((await loanRequestModel.findById(body.payload._id).lean()).status).to.equal('vencida');
    });

    it('solo el personal ve y responde solicitudes', async function () {
      const reader = await loginAs(requester, 'user');
      const book = await createBook();
      const { body } = await request(reader, book).expect(201);
      await requester.get('/api/loan-requests').expect(401);
      await requester.get('/api/loan-requests').set('Cookie', reader.cookie).expect(403);
      await decide(reader, body.payload._id, 'approve').expect(403);
      const staff = await loginAs(requester, 'ayudante');
      const list = await requester.get('/api/loan-requests').set('Cookie', staff.cookie).expect(200);
      expect(list.body.payload[0].user.email).to.equal(reader.user.email);
      expect(JSON.stringify(list.body)).to.not.include('password');
      await decide(staff, 'no-es-un-id', 'approve').expect(404);
    });

    it('borrar la cuenta de un lector cancela su solicitud y libera el libro', async function () {
      const reader = await loginAs(requester, 'user');
      const dev = await loginAs(requester, 'dev');
      const book = await createBook();
      await request(reader, book).expect(201);
      await requester.delete(`/api/users/${reader.user._id}`).set('Cookie', dev.cookie).expect(200);
      expect((await bookModel.findById(book._id).lean()).available).to.equal(true);
      expect(await loanRequestModel.countDocuments({ status: 'pendiente' })).to.equal(0);
    });
  });

  describe('Roles', function () {
    const setRole = (actor, target, role) => requester.put(`/api/users/${target.user._id}`).set('Cookie', actor.cookie).send({ role });

    it('el administrador pasa cuentas entre lector y ayudante, y nada más', async function () {
      const admin = await loginAs(requester, 'admin');
      const [reader, otherAdmin, dev] = await Promise.all([loginAs(requester, 'user'), loginAs(requester, 'admin'), loginAs(requester, 'dev')]);

      await setRole(admin, reader, 'ayudante').expect(200);
      expect((await userModel.findById(reader.user._id).lean()).role).to.equal('ayudante');
      await setRole(admin, reader, 'user').expect(200);
      const promote = await setRole(admin, reader, 'admin').expect(403);
      expect(promote.body.error).to.include('Solo el admin dev');
      await setRole(admin, otherAdmin, 'user').expect(403);
      await setRole(admin, dev, 'user').expect(403);
      await setRole(admin, admin, 'user').expect(400);
      await requester.put(`/api/users/${reader.user._id}`).set('Cookie', admin.cookie).send({ first_name: 'Otro' }).expect(403);
      await requester.delete(`/api/users/${reader.user._id}`).set('Cookie', admin.cookie).expect(403);
    });

    it('el admin dev da y quita cualquier rol, pero no el suyo', async function () {
      const dev = await loginAs(requester, 'dev');
      const reader = await loginAs(requester, 'user');
      await setRole(dev, reader, 'admin').expect(200);
      await setRole(dev, reader, 'dev').expect(200);
      await setRole(dev, reader, 'user').expect(200);
      await setRole(dev, reader, 'superusuario').expect(400);
      await requester.put(`/api/users/${reader.user._id}`).set('Cookie', dev.cookie).send({ role: ['admin'] }).expect(400);
      await setRole(dev, dev, 'user').expect(400);
    });

    it('ayudantes y lectores no gestionan usuarios', async function () {
      const [staff, reader] = await Promise.all([loginAs(requester, 'ayudante'), loginAs(requester, 'user')]);
      await requester.get('/api/users').set('Cookie', staff.cookie).expect(403);
      await setRole(staff, reader, 'ayudante').expect(403);
      await setRole(reader, reader, 'admin').expect(403);
    });

    it('el ayudante atiende solicitudes y préstamos, pero no el catálogo', async function () {
      const staff = await loginAs(requester, 'ayudante');
      const reader = await loginAs(requester, 'user');
      const book = await createBook();
      await requester.post('/api/books').set('Cookie', staff.cookie).send({ title: 'X', author: 'Y', publishedYear: 2000 }).expect(403);
      await requester.get('/api/loans').set('Cookie', staff.cookie).expect(200);
      await requester.post(`/api/loans/${reader.user._id}/${book._id}`).set('Cookie', staff.cookie).expect(200);
    });
  });

  describe('Vistas', function () {
    it('el catálogo muestra "Solicitado" y ofrece cancelar solo a quien lo pidió', async function () {
      const [reader, other] = await Promise.all([loginAs(requester, 'user'), loginAs(requester, 'user')]);
      const book = await createBook();
      await request(reader, book).expect(201);

      const mine = await requester.get(`/libros/${book._id}`).set('Cookie', reader.cookie).expect(200);
      expect(mine.text).to.include('data-cancel-request').and.include('Espera el OK de la biblioteca');
      const theirs = await requester.get(`/libros/${book._id}`).set('Cookie', other.cookie).expect(200);
      expect(theirs.text).to.include('Solicitado').and.include('data-reserve').and.not.include('data-cancel-request');
      // Para los demás no se revela quién lo solicitó.
      const api = await requester.get('/api/books').set('Cookie', other.cookie).expect(200);
      const listed = api.body.payload.find((item) => item.title === 'Rayuela');
      expect(listed).to.include({ requested: true, available: false });
      expect(JSON.stringify(api.body)).to.not.include(String(reader.user._id));
    });

    it('Mis préstamos lista la solicitud pendiente y la rechazada con su motivo', async function () {
      const reader = await loginAs(requester, 'user');
      const staff = await loginAs(requester, 'ayudante');
      const pendingBook = await createBook('Bestiario');
      const rejectedBook = await createBook('Ficciones');
      await request(reader, pendingBook).expect(201);
      const { body } = await request(reader, rejectedBook).expect(201);
      await decide(staff, body.payload._id, 'reject', { reason: '<b>Sin stock</b>' }).expect(200);

      const page = await requester.get('/mis-prestamos').set('Cookie', reader.cookie).expect(200);
      expect(page.text).to.include('Solicitudes').and.include('Espera el OK').and.include('data-cancel-request');
      expect(page.text).to.include('Rechazada').and.include('Motivo: &lt;b&gt;Sin stock&lt;/b&gt;');
      expect(page.text).to.include('1 solicitud esperando el OK');
    });

    it('el panel muestra a cada rol sus pestañas y al personal las solicitudes por responder', async function () {
      const reader = await loginAs(requester, 'user');
      const book = await createBook();
      await request(reader, book).expect(201);

      const staff = await loginAs(requester, 'ayudante');
      const asStaff = await requester.get('/admin?tab=libros').set('Cookie', staff.cookie).expect(200);
      expect(asStaff.text).to.include('data-approve').and.include(reader.user.email);
      expect(asStaff.text).to.not.include('href="/admin?tab=libros"').and.not.include('href="/admin?tab=usuarios"');
      expect(asStaff.text).to.match(/class="nav-count">1/);

      const admin = await loginAs(requester, 'admin');
      const users = await requester.get('/admin?tab=usuarios').set('Cookie', admin.cookie).expect(200);
      expect(users.text).to.include('href="/admin?tab=libros"').and.not.include('data-delete-user');
      expect(users.text).to.include('<option value="ayudante"').and.not.include('<option value="dev"');

      const dev = await loginAs(requester, 'dev');
      const devUsers = await requester.get('/admin?tab=usuarios').set('Cookie', dev.cookie).expect(200);
      expect(devUsers.text).to.include('data-delete-user').and.include('<option value="dev"');

      await requester.get('/admin').set('Cookie', reader.cookie).expect(403);
      const home = await requester.get('/').set('Cookie', reader.cookie).expect(200);
      expect(home.text).to.not.include('href="/admin"');
    });
  });

  describe('Admin dev inicial', function () {
    it('pasa la única cuenta administradora a admin dev, solo con --aplicar y una sola vez', async function () {
      const admin = await loginAs(requester, 'admin');
      expect(await promoteAdminDev()).to.deep.equal({ result: 'se promovería', email: admin.user.email });
      expect((await userModel.findById(admin.user._id).lean()).role).to.equal('admin');

      expect((await promoteAdminDev({ apply: true })).result).to.equal('promovida');
      expect((await userModel.findById(admin.user._id).lean()).role).to.equal('dev');
      expect((await promoteAdminDev({ apply: true })).result).to.equal('ya existe');
    });

    it('con varias cuentas administradoras pide elegir una', async function () {
      const [one, two] = await Promise.all([loginAs(requester, 'admin'), loginAs(requester, 'admin')]);
      const many = await promoteAdminDev({ apply: true });
      expect(many.result).to.equal('hay varias');
      expect(many.candidates).to.have.members([one.user.email, two.user.email]);
      expect((await promoteAdminDev({ email: two.user.email.toUpperCase(), apply: true })).result).to.equal('promovida');
      expect((await userModel.findById(one.user._id).lean()).role).to.equal('admin');
      expect((await promoteAdminDev({ email: 'nadie@example.com' })).result).to.equal('ya existe');
    });
  });
});
