import chai from 'chai';
import supertest from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import bookModel from '../src/dao/models/Book.js';
import readingListModel from '../src/dao/models/ReadingListItem.js';
import userModel from '../src/dao/models/User.js';
import { booksService } from '../src/services/index.js';
import { ALERT_GAP_HOURS, MAX_READING_LIST, sweepReadingListAlerts } from '../src/utils/readingList.js';
import { readingListEmail } from '../src/utils/libraryEmails.js';
import { mailer } from '../src/utils/mailer.js';
import { loginLimiter } from '../src/utils/loginLimiter.js';
import { loginAs } from './helpers/auth.js';

const { expect } = chai;
const requester = supertest(app);
const HOUR = 60 * 60 * 1000;
const originalSend = mailer.send;
let sent;

describe('Para leer después', function () {
  let mongoServer;

  before(async function () {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await readingListModel.init();
  });
  beforeEach(() => {
    sent = [];
    mailer.send = async (email) => { sent.push(email); };
    loginLimiter.clear();
  });
  afterEach(async function () {
    mailer.send = originalSend;
    await mongoose.connection.dropDatabase();
    await readingListModel.init();
  });
  after(async function () { await mongoose.disconnect(); await mongoServer.stop(); });

  let counter = 0;
  const createBook = (overrides = {}) => {
    counter += 1;
    return booksService.create({ title: `Libro ${counter}`, author: 'Julio Cortázar', publishedYear: 1963, ...overrides });
  };
  const save = (reader, book) => requester.post(`/api/reading-list/${book._id ?? book}`).set('Cookie', reader.cookie);
  const itemOf = (reader, book) => readingListModel.findOne({ user: reader.user._id, book: book._id }).lean();
  const lend = (book) => bookModel.updateOne({ _id: book._id }, { $set: { available: false } });
  const free = (book) => bookModel.updateOne({ _id: book._id }, { $set: { available: true, heldFor: null, heldUntil: null } });

  describe('guardar y quitar', function () {
    it('sin sesión la API responde 401 y la página lleva al ingreso', async function () {
      const book = await createBook();
      await requester.get('/api/reading-list').expect(401);
      await requester.post(`/api/reading-list/${book._id}`).expect(401);
      await requester.delete(`/api/reading-list/${book._id}`).expect(401);
      await requester.patch(`/api/reading-list/${book._id}`).send({ notify: false }).expect(401);
      const page = await requester.get('/para-leer').expect(302);
      expect(page.headers.location).to.include('/login');
    });

    it('guarda un libro con su disponibilidad, y guardarlo otra vez no lo duplica', async function () {
      const reader = await loginAs(requester, 'user');
      const book = await createBook();
      await lend(book);
      await save(reader, book).expect(201);
      await save(reader, book).expect(200);
      expect(await readingListModel.countDocuments({ user: reader.user._id })).to.equal(1);
      expect(await itemOf(reader, book)).to.include({ notify: true, seenAvailable: false });

      const { body } = await requester.get('/api/reading-list').set('Cookie', reader.cookie).expect(200);
      expect(body.payload).to.have.length(1);
      expect(body.payload[0]).to.include({ free: false, notify: true });
    });

    it('dos clics a la vez lo guardan una sola vez', async function () {
      const reader = await loginAs(requester, 'user');
      const book = await createBook();
      const statuses = (await Promise.all([save(reader, book), save(reader, book)])).map((res) => res.status).sort();
      expect(statuses).to.deep.equal([200, 201]);
      expect(await readingListModel.countDocuments()).to.equal(1);
    });

    it('no guarda libros inexistentes, ids inválidos ni operadores', async function () {
      const reader = await loginAs(requester, 'user');
      await save(reader, '6760a1b2c3d4e5f6a7b8c9d0').expect(404);
      await save(reader, 'no-es-un-id').expect(404);
      await save(reader, encodeURIComponent(JSON.stringify({ $ne: null }))).expect(404);
      expect(await readingListModel.countDocuments()).to.equal(0);
    });

    it(`deja guardar hasta ${MAX_READING_LIST} libros`, async function () {
      const reader = await loginAs(requester, 'user');
      const books = await bookModel.insertMany(Array.from({ length: MAX_READING_LIST + 1 }, (_, i) => ({ title: `Tope ${i}`, author: 'Autor', publishedYear: 2000 })));
      await readingListModel.insertMany(books.slice(0, MAX_READING_LIST).map((book) => ({ user: reader.user._id, book: book._id, seenAvailable: true })));
      const res = await save(reader, books.at(-1)).expect(409);
      expect(res.body.error).to.include(String(MAX_READING_LIST));
      await save(reader, books[0]).expect(200);
    });

    it('quita un libro, y quitar uno que no estaba responde igual', async function () {
      const reader = await loginAs(requester, 'user');
      const book = await createBook();
      await save(reader, book).expect(201);
      await requester.delete(`/api/reading-list/${book._id}`).set('Cookie', reader.cookie).expect(200);
      await requester.delete(`/api/reading-list/${book._id}`).set('Cookie', reader.cookie).expect(200);
      expect(await readingListModel.countDocuments()).to.equal(0);
    });

    it('cada lector ve y toca solo su lista', async function () {
      const ana = await loginAs(requester, 'user');
      const beto = await loginAs(requester, 'user');
      const book = await createBook({ title: 'Ficciones' });
      await save(ana, book).expect(201);
      expect((await requester.get('/api/reading-list').set('Cookie', beto.cookie).expect(200)).body.payload).to.have.length(0);
      await requester.delete(`/api/reading-list/${book._id}`).set('Cookie', beto.cookie).expect(200);
      await requester.patch(`/api/reading-list/${book._id}`).set('Cookie', beto.cookie).send({ notify: false }).expect(404);
      expect(await itemOf(ana, book)).to.include({ notify: true });
    });

    it('al borrar un libro sale de las listas, y una entrada huérfana se limpia al mirar la página', async function () {
      const admin = await loginAs(requester, 'admin');
      const reader = await loginAs(requester, 'user');
      const [deleted, orphan, kept] = await Promise.all([createBook(), createBook(), createBook({ title: 'Se queda' })]);
      for (const book of [deleted, orphan, kept]) await save(reader, book).expect(201);
      await requester.delete(`/api/books/${deleted._id}`).set('Cookie', admin.cookie).expect(200);
      expect(await readingListModel.countDocuments({ book: deleted._id })).to.equal(0);
      await bookModel.deleteOne({ _id: orphan._id });
      const page = await requester.get('/para-leer').set('Cookie', reader.cookie).expect(200);
      expect(page.text).to.include('Se queda');
      expect(await readingListModel.countDocuments({ user: reader.user._id })).to.equal(1);
    });

    it('el aviso acepta solo true o false y al prenderlo toma el libro como está', async function () {
      const reader = await loginAs(requester, 'user');
      const book = await createBook();
      await lend(book);
      await save(reader, book).expect(201);
      for (const notify of ['false', 0, null, { $ne: null }]) {
        await requester.patch(`/api/reading-list/${book._id}`).set('Cookie', reader.cookie).send({ notify }).expect(400);
      }
      await requester.patch(`/api/reading-list/${book._id}`).set('Cookie', reader.cookie).send({ notify: false }).expect(200);
      await free(book);
      expect(await sweepReadingListAlerts()).to.equal(0);
      await requester.patch(`/api/reading-list/${book._id}`).set('Cookie', reader.cookie).send({ notify: true }).expect(200);
      expect(await itemOf(reader, book)).to.include({ notify: true, seenAvailable: true });
      expect(await sweepReadingListAlerts()).to.equal(0);
      expect(sent).to.have.length(0);
    });
  });

  describe('avisos', function () {
    const savedWhileLent = async (overrides) => {
      const reader = await loginAs(requester, 'user');
      const book = await createBook(overrides);
      await lend(book);
      await save(reader, book).expect(201);
      return { reader, book };
    };

    it('avisa una vez cuando un libro prestado queda libre', async function () {
      const { reader, book } = await savedWhileLent({ title: 'Rayuela' });
      expect(await sweepReadingListAlerts()).to.equal(0);
      await free(book);
      expect(await sweepReadingListAlerts()).to.equal(1);
      expect(sent).to.have.length(1);
      expect(sent[0].to).to.equal(reader.user.email);
      expect(sent[0].subject).to.include('"Rayuela" ya se puede pedir');
      expect(sent[0].text).to.include('/para-leer');
      expect(await itemOf(reader, book)).to.include({ seenAvailable: true });
      expect(await sweepReadingListAlerts({ now: new Date(Date.now() + 24 * HOUR) })).to.equal(0);
    });

    it('un libro apartado para otro lector no cuenta como libre', async function () {
      const { book } = await savedWhileLent();
      const other = await loginAs(requester, 'user');
      await bookModel.updateOne({ _id: book._id }, { $set: { available: true, heldFor: other.user._id, heldUntil: new Date(Date.now() + 48 * HOUR) } });
      expect(await sweepReadingListAlerts()).to.equal(0);
      // Si el apartado vence sin que lo retire, queda libre y se avisa.
      await bookModel.updateOne({ _id: book._id }, { $set: { heldUntil: new Date(Date.now() - HOUR) } });
      expect(await sweepReadingListAlerts()).to.equal(1);
    });

    it('un libro guardado mientras estaba libre se avisa recién cuando vuelve a quedar libre', async function () {
      const reader = await loginAs(requester, 'user');
      const book = await createBook();
      await save(reader, book).expect(201);
      expect(await sweepReadingListAlerts()).to.equal(0);
      await lend(book);
      expect(await sweepReadingListAlerts()).to.equal(0);
      expect(await itemOf(reader, book)).to.include({ seenAvailable: false });
      await free(book);
      expect(await sweepReadingListAlerts()).to.equal(1);
    });

    it('junta los libros de un lector en un email', async function () {
      const reader = await loginAs(requester, 'user');
      const [a, b] = await Promise.all([createBook({ title: 'Ficciones' }), createBook({ title: 'El Aleph' })]);
      for (const book of [a, b]) { await lend(book); await save(reader, book).expect(201); }
      await Promise.all([free(a), free(b)]);
      expect(await sweepReadingListAlerts()).to.equal(1);
      expect(sent[0].subject).to.include('2 libros de tu lista');
      expect(sent[0].text).to.include('Ficciones').and.include('El Aleph');
    });

    it('con el aviso apagado o sin el email confirmado no escribe', async function () {
      const { reader, book } = await savedWhileLent();
      await requester.patch(`/api/reading-list/${book._id}`).set('Cookie', reader.cookie).send({ notify: false }).expect(200);
      const other = await savedWhileLent();
      await userModel.updateOne({ _id: other.reader.user._id }, { $set: { emailVerified: false } });
      await Promise.all([free(book), free(other.book)]);
      expect(await sweepReadingListAlerts()).to.equal(0);
      // El aviso del que no confirmó espera: sale cuando confirma.
      await userModel.updateOne({ _id: other.reader.user._id }, { $set: { emailVerified: true } });
      expect(await sweepReadingListAlerts()).to.equal(1);
    });

    it(`escribe como mucho una vez cada ${ALERT_GAP_HOURS} horas`, async function () {
      const reader = await loginAs(requester, 'user');
      const [a, b] = await Promise.all([createBook(), createBook()]);
      for (const book of [a, b]) { await lend(book); await save(reader, book).expect(201); }
      const start = new Date();
      await free(a);
      expect(await sweepReadingListAlerts({ now: start })).to.equal(1);
      await free(b);
      expect(await sweepReadingListAlerts({ now: new Date(start.getTime() + 2 * HOUR) })).to.equal(0);
      expect(await sweepReadingListAlerts({ now: new Date(start.getTime() + (ALERT_GAP_HOURS + 1) * HOUR) })).to.equal(1);
      expect(sent).to.have.length(2);
    });

    it('si el email falla, el aviso queda pendiente para la vuelta siguiente', async function () {
      const { reader, book } = await savedWhileLent();
      await free(book);
      mailer.send = async () => { throw new Error('Brevo caído'); };
      expect(await sweepReadingListAlerts()).to.equal(0);
      expect(await userModel.findById(reader.user._id).lean()).to.include({ readingListNotifiedAt: null });
      mailer.send = async (email) => { sent.push(email); };
      expect(await sweepReadingListAlerts()).to.equal(1);
    });

    it('dos barridos a la vez mandan un solo email', async function () {
      const { book } = await savedWhileLent();
      await free(book);
      const counts = await Promise.all([sweepReadingListAlerts(), sweepReadingListAlerts()]);
      expect(counts.reduce((x, y) => x + y, 0)).to.equal(1);
    });

    it('funciona con cuentas anteriores a la lista, sin el campo del último aviso', async function () {
      const { reader, book } = await savedWhileLent();
      await userModel.collection.updateOne({ _id: reader.user._id }, { $unset: { readingListNotifiedAt: '' } });
      await free(book);
      expect(await sweepReadingListAlerts()).to.equal(1);
    });

    it('el email escapa el título y lista como mucho diez libros', function () {
      const books = Array.from({ length: 12 }, (_, i) => ({ title: i === 0 ? '<script>x</script> Rayuela' : `Libro ${i}`, author: 'Autor' }));
      const email = readingListEmail({ user: { first_name: 'Ana' }, books, base: 'https://biblioteca.example' });
      expect(email.html).to.not.include('<script>x</script>');
      expect(email.html).to.include('&lt;script&gt;');
      expect(email.text).to.include('Y 2 más en tu lista').and.not.include('Libro 11');
    });
  });

  describe('vistas', function () {
    it('el catálogo marca los libros guardados, y sin sesión el marcador lleva al ingreso', async function () {
      const reader = await loginAs(requester, 'user');
      const [saved, other] = await Promise.all([createBook(), createBook()]);
      await save(reader, saved).expect(201);
      const page = (await requester.get('/catalogo').set('Cookie', reader.cookie).expect(200)).text;
      expect(page).to.match(new RegExp(`data-save-book="${saved._id}" aria-pressed="true"`));
      expect(page).to.match(new RegExp(`data-save-book="${other._id}" aria-pressed="false"`));
      const guest = (await requester.get('/catalogo').expect(200)).text;
      expect(guest).to.not.include('data-save-book=');
      expect(guest).to.include('Ingresa para guardar para leer después');
    });

    it('la página del libro muestra el botón y si ya está en la lista', async function () {
      const reader = await loginAs(requester, 'user');
      const book = await createBook();
      await lend(book);
      const before = (await requester.get(`/libros/${book._id}`).set('Cookie', reader.cookie).expect(200)).text;
      expect(before).to.include('Guardar para leer después').and.include('aria-pressed="false"');
      await save(reader, book).expect(201);
      const after = (await requester.get(`/libros/${book._id}`).set('Cookie', reader.cookie).expect(200)).text;
      expect(after).to.include('Está en tu lista. Te avisamos por email cuando se pueda pedir.');
    });

    it('la lista muestra cada libro con su acción y escapa el título', async function () {
      const reader = await loginAs(requester, 'user');
      const book = await createBook({ title: '<b>Rayuela</b>' });
      await lend(book);
      await save(reader, book).expect(201);
      const page = (await requester.get('/para-leer').set('Cookie', reader.cookie).expect(200)).text;
      expect(page).to.include('&lt;b&gt;Rayuela&lt;/b&gt;').and.not.include('<b>Rayuela</b>');
      expect(page).to.include('data-reserve').and.include(`data-reading-notify="${book._id}" checked`);
      expect(page).to.include('1</span> de 50 guardados');
    });

    it('vacía, invita a guardar, y avisa si falta confirmar el email', async function () {
      const reader = await loginAs(requester, 'user');
      await userModel.updateOne({ _id: reader.user._id }, { $set: { emailVerified: false } });
      const page = (await requester.get('/para-leer').set('Cookie', reader.cookie).expect(200)).text;
      expect(page).to.include('Tu lista está vacía').and.include('Confirma tu email para recibir los avisos');
    });
  });
});
