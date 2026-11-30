import chai from 'chai';
import supertest from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import { buildFaq } from '../src/data/faq.js';
import { LOAN_DAYS, MAX_ACTIVE_LOANS } from '../src/utils/loans.js';
import { HOLD_DAYS, MAX_RESERVATIONS } from '../src/utils/reservations.js';

const { expect } = chai;
const requester = supertest(app);

describe('Preguntas frecuentes', function () {
  let mongoServer;
  before(async function () {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  });
  after(async function () { await mongoose.disconnect(); await mongoServer.stop(); });

  it('cada pregunta tiene id único, pregunta y respuesta', function () {
    const items = buildFaq().flatMap((section) => section.items);
    const ids = items.map((item) => item.id);
    expect(new Set(ids).size).to.equal(ids.length);
    for (const item of items) {
      expect(item.id, item.q).to.match(/^[a-z0-9-]+$/);
      expect(item.a, item.id).to.be.an('array').and.not.empty;
    }
  });

  it('las cifras salen de las reglas del sistema', function () {
    const text = JSON.stringify(buildFaq());
    expect(text).to.include(`Hasta ${MAX_ACTIVE_LOANS} libros`);
    expect(text).to.include(`${LOAN_DAYS} días`);
    expect(text).to.include(`hasta ${MAX_RESERVATIONS} reservas`);
    expect(text).to.include(`durante ${HOLD_DAYS} días`);
    expect(text).to.include('Al menos 10 caracteres, una letra');
  });

  it('la página /ayuda muestra todas las preguntas y está enlazada en el menú y el pie', async function () {
    const page = await requester.get('/ayuda').expect(200);
    for (const section of buildFaq()) {
      for (const item of section.items) expect(page.text).to.include(`id="${item.id}"`);
    }
    expect(page.text).to.include('data-faq-search');
    const home = await requester.get('/').expect(200);
    expect(home.text.match(/href="\/ayuda"/g)).to.have.length(2);
  });

  it('el registro usa el mismo límite de préstamos', async function () {
    const register = await requester.get('/register').expect(200);
    expect(register.text).to.include(`hasta ${MAX_ACTIVE_LOANS} libros prestados`);
  });
});
