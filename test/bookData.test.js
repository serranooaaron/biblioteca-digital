import chai from 'chai';
import supertest from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import { booksService } from '../src/services/index.js';
import bookModel from '../src/dao/models/Book.js';
import { seedBooks } from '../src/data/seeders.js';
import seedCatalog from '../src/data/books.js';
import { buildFaq } from '../src/data/faq.js';
import { GENRE_IDS, MAX_GENRES, normalizeIsbn, readBookExtras, storeLinks, suggestGenres } from '../src/utils/bookCatalog.js';
import { LookupError, openLibrary, toCandidate } from '../src/services/openLibrary.js';
import { loginLimiter } from '../src/utils/loginLimiter.js';
import { loginAs } from './helpers/auth.js';

const { expect } = chai;
const requester = supertest(app);

// Una obra tal como la devuelve la búsqueda de Open Library (recortada).
const olWork = (overrides = {}) => ({
  key: '/works/OL14860424W',
  title: 'Rayuela',
  author_name: ['Julio Cortázar'],
  first_publish_year: 1963,
  cover_i: 1047466,
  subject: ['Argentine fiction', 'Fiction', 'Man-woman relationships'],
  editions: { docs: [{ key: '/books/OL47684105M', title: 'Rayuela', cover_i: 15103307, language: ['spa'], publisher: ['Alfaguara'], publish_date: ['2000'], isbn: ['9681902009', '9789681902001'] }] },
  ...overrides,
});

describe('Datos de los libros', function () {
  let mongoServer;
  const originalSearch = openLibrary.search;
  const originalFetch = globalThis.fetch;

  before(async function () {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  });
  beforeEach(() => loginLimiter.clear());
  afterEach(async function () {
    openLibrary.search = originalSearch;
    globalThis.fetch = originalFetch;
    await mongoose.connection.dropDatabase();
  });
  after(async function () { await mongoose.disconnect(); await mongoServer.stop(); });

  describe('Validación', function () {
    it('acepta ISBN-10 e ISBN-13 con dígito verificador válido, con o sin guiones', function () {
      expect(normalizeIsbn('978-968-190-200-1')).to.equal('9789681902001');
      expect(normalizeIsbn('9681902009')).to.equal('9681902009');
      expect(normalizeIsbn('080442957x')).to.equal('080442957X');
      expect(normalizeIsbn('9789681902002')).to.equal(null);
      expect(normalizeIsbn('12345')).to.equal(null);
      expect(normalizeIsbn('97896819020AB')).to.equal(null);
    });

    it('solo toca los campos que vinieron, y un campo vacío borra el dato', function () {
      expect(readBookExtras({ title: 'x' }).value).to.deep.equal({});
      expect(readBookExtras({ isbn: '', publisher: '  ', coverId: '', openLibraryWork: '', genres: [''] }).value).to.deep.equal({
        isbn: null, publisher: null, coverId: null, openLibraryWork: null, genres: [],
      });
      expect(readBookExtras({ genres: ['', 'novela', 'novela', 'cuentos'] }).value.genres).to.deep.equal(['novela', 'cuentos']);
      expect(readBookExtras({ genres: 'novela' }).value.genres).to.deep.equal(['novela']);
    });

    it('rechaza ISBN, portadas, referencias y géneros inválidos', function () {
      expect(readBookExtras({ isbn: '9789681902002' }).error).to.include('ISBN');
      expect(readBookExtras({ isbn: { $ne: null } }).error).to.include('ISBN');
      expect(readBookExtras({ coverId: '-3' }).error).to.include('Portada');
      expect(readBookExtras({ coverId: '1.5' }).error).to.include('Portada');
      expect(readBookExtras({ openLibraryWork: 'https://evil.example/works/OL1W' }).error).to.include('Open Library');
      expect(readBookExtras({ openLibraryEdition: '/works/OL1W' }).error).to.include('Open Library');
      expect(readBookExtras({ genres: ['terror'] }).error).to.equal('Género inválido');
      expect(readBookExtras({ genres: ['hasOwnProperty'] }).error).to.equal('Género inválido');
      expect(readBookExtras({ genres: [{ $ne: null }] }).error).to.equal('Género inválido');
      expect(readBookExtras({ genres: ['novela', 'cuentos', 'poesia', 'clasicos', 'fantasia', 'policial'] }).error).to.include('hasta 5');
      expect(readBookExtras({ publisher: 'x'.repeat(121) }).error).to.include('120');
    });

    it('sugiere géneros a partir de los temas de Open Library', function () {
      expect(suggestGenres(['Argentine fiction', 'Fiction'])).to.deep.equal(['novela', 'literatura-latinoamericana']);
      expect(suggestGenres(['Computer programming'])).to.deep.equal(['programacion']);
      expect(suggestGenres(['Dystopias', 'Science fiction'])).to.include.members(['distopia', 'ciencia-ficcion']);
      expect(suggestGenres()).to.deep.equal([]);
    });
  });

  describe('Links a librerías', function () {
    it('Buscalibre busca por ISBN si lo hay; las demás por título y autor', function () {
      const [buscalibre, yenny, cuspide, mercadoLibre] = storeLinks({ title: 'Rayuela', author: 'Julio Cortázar', isbn: '9789681902001' });
      expect(buscalibre.url).to.equal('https://www.buscalibre.com.ar/libros/search?q=9789681902001');
      expect(buscalibre.byIsbn).to.equal(true);
      expect(yenny.url).to.equal('https://www.yenny-elateneo.com/search/?q=Rayuela%20Julio%20Cort%C3%A1zar');
      expect(cuspide.url).to.equal('https://cuspide.com/?s=Rayuela%20Julio%20Cort%C3%A1zar&post_type=product');
      expect(mercadoLibre.url).to.equal('https://listado.mercadolibre.com.ar/rayuela-julio-cortazar');
      const [withoutIsbn] = storeLinks({ title: 'Rayuela', author: 'Julio Cortázar' });
      expect(withoutIsbn.url).to.equal('https://www.buscalibre.com.ar/libros/search?q=Rayuela%20Julio%20Cort%C3%A1zar');
    });

    it('los caracteres especiales del título no rompen ni agregan parámetros', function () {
      const links = storeLinks({ title: 'A&B?x=1 #2', author: '<Autor>' });
      for (const link of links) {
        const url = new URL(link.url);
        expect(url.searchParams.has('x')).to.equal(false);
        expect(url.hash).to.equal('');
      }
      expect(links[3].url).to.equal('https://listado.mercadolibre.com.ar/a-b-x-1-2-autor');
    });
  });

  describe('Open Library', function () {
    it('toma la edición en español con su ISBN-13, editorial y portada', function () {
      expect(toCandidate(olWork())).to.deep.equal({
        title: 'Rayuela', authors: ['Julio Cortázar'], firstYear: 1963,
        openLibraryWork: '/works/OL14860424W', openLibraryEdition: '/books/OL47684105M',
        coverId: 15103307, isbn: '9789681902001', publisher: 'Alfaguara', editionYear: 2000, spanish: true,
        genres: ['novela', 'literatura-latinoamericana'],
      });
      // Sin edición, usa la portada de la obra.
      expect(toCandidate(olWork({ editions: undefined }))).to.include({ coverId: 1047466, isbn: null, openLibraryEdition: null });
    });

    it('consulta con lang=es e identifica la app, sin datos personales, y no repite ediciones', async function () {
      let request;
      globalThis.fetch = async (url, options) => {
        request = { url: new URL(url), options };
        return new Response(JSON.stringify({ docs: [olWork(), olWork({ key: '/works/OL2W' })] }), { status: 200 });
      };
      const results = await openLibrary.search({ title: 'Rayuela', author: 'Cortázar' });
      expect(results).to.have.length(1);
      expect(request.url.origin).to.equal('https://openlibrary.org');
      expect(request.url.searchParams.get('lang')).to.equal('es');
      expect(request.url.searchParams.get('author')).to.equal('Cortázar');
      expect(request.options.headers['User-Agent']).to.match(/^BibliotecaDigital\//).and.not.include('@');
    });

    it('si Open Library falla o no responde, devuelve un error claro', async function () {
      globalThis.fetch = async () => new Response('', { status: 503 });
      let error = await openLibrary.search({ title: 'x' }).catch((err) => err);
      expect(error).to.be.instanceOf(LookupError);
      expect(error.message).to.include('503');
      globalThis.fetch = async () => { throw new Error('timeout'); };
      error = await openLibrary.search({ title: 'x' }).catch((err) => err);
      expect(error).to.be.instanceOf(LookupError);
      expect(error.message).to.include('no respondió');
    });

    it('la búsqueda del panel es solo para administradores y valida el título', async function () {
      openLibrary.search = async ({ title, author }) => [{ title, authors: [author] }];
      await requester.get('/api/books/lookup?title=Rayuela').expect(401);
      const { cookie: reader } = await loginAs(requester, 'user');
      await requester.get('/api/books/lookup?title=Rayuela').set('Cookie', reader).expect(403);
      const { cookie } = await loginAs(requester, 'admin');
      await requester.get('/api/books/lookup?title=%20%20').set('Cookie', cookie).expect(400);
      await requester.get('/api/books/lookup?title[$ne]=x').set('Cookie', cookie).expect(400);
      const ok = await requester.get(`/api/books/lookup?title=${'R'.repeat(300)}&author=Cortázar`).set('Cookie', cookie).expect(200);
      expect(ok.body.payload[0].title).to.have.length(150);

      openLibrary.search = async () => { throw new LookupError('Open Library no respondió. Prueba de nuevo en un momento.'); };
      const down = await requester.get('/api/books/lookup?title=Rayuela').set('Cookie', cookie).expect(502);
      expect(down.body.error).to.include('Open Library no respondió');
    });
  });

  describe('Guardar desde el panel', function () {
    it('crea un libro con ISBN, editorial, portada y géneros validados', async function () {
      const { cookie } = await loginAs(requester, 'admin');
      const res = await requester.post('/api/books').set('Cookie', cookie).send({
        title: 'Rayuela', author: 'Julio Cortázar', publishedYear: 1963,
        isbn: '978-968-190-200-1', publisher: 'Alfaguara', coverId: '15103307',
        openLibraryWork: '/works/OL14860424W', openLibraryEdition: '/books/OL47684105M', genres: ['novela', 'clasicos'],
        ratingAvg: 5, available: false,
      }).expect(200);
      const stored = await bookModel.findById(res.body.payload._id).lean();
      expect(stored).to.include({ isbn: '9789681902001', publisher: 'Alfaguara', coverId: 15103307, ratingAvg: 0, available: true });
      expect(stored.genres).to.deep.equal(['novela', 'clasicos']);
      expect(res.body.payload.coverSrc).to.equal('https://covers.openlibrary.org/b/id/15103307-M.jpg?default=false');
    });

    it('rechaza un ISBN inválido sin crear el libro', async function () {
      const { cookie } = await loginAs(requester, 'admin');
      const res = await requester.post('/api/books').set('Cookie', cookie).send({ title: 'X', author: 'Y', publishedYear: 2000, isbn: '123' }).expect(400);
      expect(res.body.error).to.include('ISBN');
      expect(await bookModel.countDocuments()).to.equal(0);
    });

    it('al editar (formulario multipart) cambia los géneros, quita la portada y conserva lo demás', async function () {
      const book = await booksService.create({ title: 'Dune', author: 'Frank Herbert', publishedYear: 1965, isbn: '9788466363402', coverId: 15278237, genres: ['novela'] });
      const { cookie } = await loginAs(requester, 'admin');
      await requester.put(`/api/books/${book._id}`).set('Cookie', cookie)
        .field('title', 'Dune').field('author', 'Frank Herbert').field('publishedYear', '1965')
        .field('genres', '').field('genres', 'novela').field('genres', 'ciencia-ficcion')
        .field('coverId', '')
        .expect(200);
      const stored = await bookModel.findById(book._id).lean();
      expect(stored.genres).to.deep.equal(['novela', 'ciencia-ficcion']);
      expect(stored.coverId).to.equal(null);
      expect(stored.isbn).to.equal('9788466363402');

      await requester.put(`/api/books/${book._id}`).set('Cookie', cookie).field('genres', '').expect(200);
      expect((await bookModel.findById(book._id).lean()).genres).to.deep.equal([]);
    });

    it('un lector no puede cambiar los datos de un libro', async function () {
      const book = await booksService.create({ title: 'Dune', author: 'Frank Herbert', publishedYear: 1965 });
      const { cookie } = await loginAs(requester, 'user');
      await requester.put(`/api/books/${book._id}`).set('Cookie', cookie).send({ isbn: '9788466363402' }).expect(403);
    });
  });

  describe('Catálogo y página del libro', function () {
    const create = (overrides) => booksService.create({ publishedYear: 1950, ...overrides });

    it('filtra por género, ignora géneros inventados y ofrece solo los que tienen libros', async function () {
      await create({ title: '1984', author: 'George Orwell', genres: ['novela', 'distopia'] });
      await create({ title: 'Ficciones', author: 'Jorge Luis Borges', genres: ['cuentos'] });

      const dystopia = await requester.get('/catalogo?genero=distopia&q=19').expect(200);
      expect(dystopia.text).to.include('1984').and.not.include('Ficciones');
      expect(dystopia.text).to.match(/aria-current="page">Distopía <span>1<\/span>/);
      // "Todos los géneros" conserva la búsqueda.
      expect(dystopia.text).to.include('href="/catalogo?q&#x3D;19"');

      const invented = await requester.get('/catalogo?genero=terror').expect(200);
      expect(invented.text).to.include('1984').and.include('Ficciones');
      expect(invented.text).to.not.include('Poesía');

      const api = await requester.get('/api/books?genre=cuentos').expect(200);
      expect(api.body.payload.map((book) => book.title)).to.deep.equal(['Ficciones']);
    });

    it('la tapa lleva al libro y, con mouse, ofrece la misma acción que el botón de la tarjeta', async function () {
      const free = await create({ title: 'Rayuela', author: 'Julio Cortázar' });
      const lent = await create({ title: 'Ficciones', author: 'Jorge Luis Borges', available: false });

      const anonymous = await requester.get('/catalogo').expect(200);
      expect(anonymous.text).to.include(`<a class="book-card__cover-link" href="/libros/${free._id}" tabindex="-1" aria-hidden="true">`);
      expect(anonymous.text).to.match(/cover-action__btn" href="\/login\?next=[^"]*" tabindex="-1">Solicitar préstamo</);

      const { cookie } = await loginAs(requester, 'user');
      const reader = await requester.get('/catalogo').set('Cookie', cookie).expect(200);
      const actions = [...reader.text.matchAll(/class="cover-action" data-book-actions data-book-id="([a-f0-9]+)"[\s\S]*?(data-borrow|data-reserve)>/g)]
        .map(([, id, action]) => [id, action]);
      expect(actions).to.deep.include.members([[String(free._id), 'data-borrow'], [String(lent._id), 'data-reserve']]);
      // Fuera del teclado y de los lectores de pantalla: el botón de la tarjeta hace lo mismo.
      expect(reader.text).to.match(/class="cover-action"[^>]*aria-hidden="true"/);

      await requester.post(`/api/loan-requests/${free._id}`).set('Cookie', cookie).expect(201);
      const mine = await requester.get('/catalogo').set('Cookie', cookie).expect(200);
      expect(mine.text).to.not.include(`data-book-id="${free._id}" data-book-title="Rayuela" aria-hidden="true"`);
    });

    it('las tapas del estante del inicio llevan a cada libro', async function () {
      const book = await create({ title: 'Rayuela', author: 'Julio Cortázar' });
      const home = await requester.get('/').expect(200);
      expect(home.text).to.include(`<a class="hero__book" href="/libros/${book._id}" tabindex="-1">`);
    });

    it('el catálogo busca sin distinguir acentos y conserva lo que escribió el lector', async function () {
      await create({ title: 'Rayuela', author: 'Julio Cortázar' });
      await create({ title: 'Ficciones', author: 'Jorge Luis Borges' });

      const page = await requester.get('/catalogo?q=cortazar').expect(200);
      expect(page.text).to.include('Rayuela').and.not.include('Ficciones');
      expect(page.text).to.include('value="cortazar"');
    });

    it('la página del libro muestra la edición, los géneros, la portada grande y los links a librerías', async function () {
      const book = await create({
        title: 'Rayuela', author: 'Julio Cortázar', isbn: '9789681902001', publisher: '<b>Alfaguara</b>',
        coverId: 15103307, openLibraryEdition: '/books/OL47684105M', genres: ['novela'],
      });
      const page = await requester.get(`/libros/${book._id}`).expect(200);
      expect(page.text).to.include('src="https://covers.openlibrary.org/b/id/15103307-L.jpg?default&#x3D;false"');
      expect(page.text).to.include('loading="eager"');
      expect(page.text).to.include('&lt;b&gt;Alfaguara&lt;/b&gt; · ISBN 9789681902001').and.not.include('<b>Alfaguara');
      expect(page.text).to.include('href="/catalogo?genero=novela"');
      expect(page.text).to.include('Esta edición, por ISBN');
      expect(page.text.match(/target="_blank" rel="noopener noreferrer"/g)).to.have.length(5);
      expect(page.text).to.include('href="https://openlibrary.org/books/OL47684105M"');
      // La tapa generada queda lista por si la portada no carga.
      expect(page.text).to.match(/hidden data-cover-fallback/);
    });

    it('una portada subida tiene prioridad y un libro sin datos se sigue viendo como antes', async function () {
      const uploaded = await create({ title: 'Con tapa', author: 'Autora', cover: '/img/tapa.jpg', coverId: 15103307 });
      const plain = await create({ title: 'Sin datos', author: 'Autor' });
      const withCover = await requester.get(`/libros/${uploaded._id}`).expect(200);
      expect(withCover.text).to.include('src="/img/tapa.jpg"').and.not.include('covers.openlibrary.org');
      const bare = await requester.get(`/libros/${plain._id}`).expect(200);
      expect(bare.text).to.not.include('data-cover-img').and.not.include('Edición de la biblioteca').and.not.include('Open Library');
      expect(bare.text).to.include('Comprar este libro').and.include('Buscar por título y autor');
    });
  });

  describe('Seed y ayuda', function () {
    it('el seed completa los libros que ya existían sin datos y no pisa los que se editaron', async function () {
      await bookModel.create({ title: 'Rayuela', author: 'Julio Cortázar', publishedYear: 1963 });
      await bookModel.create({ title: 'Dune', author: 'Frank Herbert', publishedYear: 1965, isbn: '9788466363402', publisher: 'Mi edición' });
      await seedBooks();
      const rayuela = await bookModel.findOne({ title: 'Rayuela' }).lean();
      const dune = await bookModel.findOne({ title: 'Dune' }).lean();
      expect(rayuela).to.include({ isbn: '9789681902001', publisher: 'Alfaguara', coverId: 15103307 });
      expect(dune.publisher).to.equal('Mi edición');
      expect(await bookModel.countDocuments()).to.equal(seedCatalog.length);
    });

    it('cada libro del catálogo inicial tiene datos válidos y no se repite', function () {
      const keys = new Set();
      for (const book of seedCatalog) {
        const key = `${book.title} | ${book.author}`;
        expect(keys.has(key), key).to.equal(false);
        keys.add(key);
        if (book.isbn) expect(normalizeIsbn(book.isbn), key).to.equal(book.isbn);
        expect(book.genres.length, key).to.be.within(1, MAX_GENRES);
        for (const genre of book.genres) expect(GENRE_IDS, key).to.include(genre);
        expect(book.coverId, key).to.be.a('number');
        expect(book.openLibraryWork, key).to.match(/^\/works\/OL\d+W$/);
        expect(book.openLibraryEdition, key).to.match(/^\/books\/OL\d+M$/);
      }
      // Cada género de la lista tiene al menos un libro para que el filtro no quede vacío.
      for (const genre of GENRE_IDS) expect(seedCatalog.some((book) => book.genres.includes(genre)), genre).to.equal(true);
    });

    it('la ayuda explica dónde comprar y de dónde salen las portadas', function () {
      const ids = buildFaq().flatMap((section) => section.items.map((item) => item.id));
      expect(ids).to.include.members(['comprar-libro', 'portadas']);
    });
  });
});
