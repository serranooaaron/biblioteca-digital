// El día de la biblioteca es el de Argentina, tenga la hora que tenga el servidor (en producción
// es UTC, tres horas más). Las fechas de estos tests son instantes fijos: dan lo mismo en
// cualquier zona horaria y a cualquier hora.
import chai from 'chai';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import userModel from '../src/dao/models/User.js';
import loanModel from '../src/dao/models/Loan.js';
import bookModel from '../src/dao/models/Book.js';
import helpers from '../src/utils/handlebars.js';
import { mailer } from '../src/utils/mailer.js';
import { sendDueReminders } from '../src/utils/loanReminders.js';
import { requestExpiresFrom } from '../src/utils/loanRequests.js';
import { dueDateFrom, loanStatus, renewalBlock, renewedDueDate } from '../src/utils/loans.js';
import { applyLateReturn, borrowBlock, formatBlockDate, lateDays } from '../src/utils/penalties.js';
import { holdUntilFrom } from '../src/utils/reservations.js';
import { randomPassword } from './helpers/auth.js';

const { expect } = chai;
// Hora de Argentina escrita como se lee en un reloj de acá.
const at = (day, time) => new Date(`${day}T${time}-03:00`);
const endOf = (day) => at(day, '23:59:59.999').toISOString();

describe('Día de la biblioteca (hora de Argentina)', function () {
  const loan = { dueDate: at('2026-12-10', '23:59:59.999'), returned: false };

  it('el último día vale entero: a las 21:30 y a las 23:59 todavía se devuelve a tiempo', function () {
    for (const time of ['00:00:00', '12:00:00', '20:59:59', '21:00:00', '21:30:00', '23:59:59']) {
      const now = at('2026-12-10', time);
      expect(loanStatus(loan, now), time).to.include({ daysLeft: 0, dueToday: true, overdue: false });
      expect(lateDays(loan, now), time).to.equal(0);
      expect(renewalBlock(loan, {}, now), time).to.equal(null);
    }
  });

  it('el atraso empieza a medianoche y suma un día por día', function () {
    expect(loanStatus(loan, at('2026-12-11', '00:00:00'))).to.include({ overdue: true, overdueDays: 1 });
    expect(lateDays(loan, at('2026-12-11', '21:30:00'))).to.equal(1);
    expect(lateDays(loan, at('2026-12-12', '00:30:00'))).to.equal(2);
  });

  it('un préstamo guardado con el vencimiento anterior sigue venciendo el mismo día', function () {
    // Antes se guardaba el final del día en UTC, que son las 20:59 de Argentina.
    const old = { dueDate: new Date('2026-12-10T23:59:59.999Z'), returned: false };
    expect(loanStatus(old, at('2026-12-10', '23:30:00'))).to.include({ dueToday: true, overdue: false });
    expect(loanStatus(old, at('2026-12-11', '00:30:00'))).to.include({ overdue: true, overdueDays: 1 });
    expect(renewedDueDate(old).toISOString()).to.equal(endOf('2026-12-24'));
  });

  it('los plazos se cuentan desde el día de acá, también si se pide a la noche', function () {
    for (const time of ['00:10:00', '15:00:00', '22:30:00']) {
      const start = at('2026-12-29', time);
      expect(dueDateFrom(start).toISOString(), time).to.equal(endOf('2027-01-12'));
      expect(requestExpiresFrom(start).toISOString(), time).to.equal(endOf('2027-01-01'));
      expect(holdUntilFrom(start).toISOString(), time).to.equal(endOf('2027-01-01'));
    }
    // Año bisiesto: del 20 de febrero al 5 de marzo.
    expect(dueDateFrom(at('2028-02-20', '22:30:00')).toISOString()).to.equal(endOf('2028-03-05'));
  });

  it('las páginas y los mensajes muestran ese mismo día', function () {
    const due = dueDateFrom(at('2026-12-29', '22:30:00'));
    expect(helpers.date(due)).to.match(/^12 (de )?ene\.? (de )?2027$/);
    expect(formatBlockDate(due)).to.equal('12 de enero');
  });

  describe('con la base', function () {
    let mongoServer;
    const originalSend = mailer.send;
    let sent;

    before(async function () {
      mongoServer = await MongoMemoryServer.create();
      await mongoose.connect(mongoServer.getUri());
    });
    beforeEach(() => { sent = []; mailer.send = async (email) => { sent.push(email); }; });
    afterEach(async function () { mailer.send = originalSend; await mongoose.connection.dropDatabase(); });
    after(async function () { await mongoose.disconnect(); await mongoServer.stop(); });

    let counter = 0;
    const createUser = () => {
      counter += 1;
      return userModel.create({ first_name: 'Ana', last_name: 'Sosa', email: `dia${counter}@example.com`, password: randomPassword() });
    };

    it('devolver a las 21:30 del último día no bloquea, y tampoco impide pedir otro libro', async function () {
      const user = await createUser();
      const book = await bookModel.create({ title: 'Rayuela', author: 'Julio Cortázar', publishedYear: 1963 });
      // Como está guardado en los préstamos que ya existen: el final del día en UTC.
      const existing = await loanModel.create({ user: user._id, book: book._id, dueDate: new Date('2026-12-10T23:59:59.999Z') });
      const now = at('2026-12-10', '21:30:00');
      expect(await borrowBlock(user._id, now)).to.equal(null);
      expect(await applyLateReturn({ userId: user._id, loan: existing, bookTitle: 'Rayuela', returnedAt: now })).to.equal(null);
      expect((await userModel.findById(user._id).lean()).blockedUntil ?? null).to.equal(null);
    });

    it('el bloqueo termina a la medianoche de acá', async function () {
      const user = await createUser();
      const late = await applyLateReturn({ userId: user._id, loan, bookTitle: 'Rayuela', returnedAt: at('2026-12-12', '22:00:00') });
      expect(late.days).to.equal(2);
      expect(late.until.toISOString()).to.equal(endOf('2026-12-14'));
      expect(await borrowBlock(user._id, at('2026-12-14', '23:30:00'))).to.include('hasta el 14 de diciembre');
      expect(await borrowBlock(user._id, at('2026-12-15', '00:00:00'))).to.equal(null);
    });

    it('el recordatorio sale dos días antes y nombra el día correcto', async function () {
      const user = await createUser();
      const book = await bookModel.create({ title: 'Ficciones', author: 'Jorge Luis Borges', publishedYear: 1944 });
      await loanModel.create({ user: user._id, book: book._id, dueDate: loan.dueDate });
      expect(await sendDueReminders(at('2026-12-07', '22:30:00'))).to.equal(0);
      expect(await sendDueReminders(at('2026-12-08', '00:30:00'))).to.equal(1);
      expect(sent[0].text).to.include('10 de diciembre de 2026').and.not.include('11 de diciembre');
    });
  });
});
