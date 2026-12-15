// Levanta la biblioteca con una base MongoDB en memoria: sirve para desarrollar y probar
// sin tocar la base real de Atlas. Los datos se borran al cerrar el proceso.
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { iniciarMongoEnMemoria } from './mongo-memoria.js';

// Cuentas de prueba: existen solo en la base en memoria, nunca en Atlas.
// La contraseña se genera en cada arranque y se muestra por consola.
const randomPassword = () => crypto.randomBytes(9).toString('base64url');

// Una cuenta por rol (ver src/utils/roles.js).
const DEV_ACCOUNTS = [
  { email: 'admin@biblioteca.test', password: randomPassword(), role: 'dev', first_name: 'Admin', last_name: 'Demo' },
  { email: 'encargado@biblioteca.test', password: randomPassword(), role: 'admin', first_name: 'Encargado', last_name: 'Demo' },
  { email: 'ayudante@biblioteca.test', password: randomPassword(), role: 'ayudante', first_name: 'Ayudante', last_name: 'Demo' },
  { email: 'lector@biblioteca.test', password: randomPassword(), role: 'user', first_name: 'Lector', last_name: 'Demo' },
];

// Préstamos de ejemplo del lector, para ver cada estado del vencimiento: vencido y por vencer.
const DEMO_LOANS = [
  { title: 'Rayuela', daysLeft: -3 },
  { title: 'Dune', daysLeft: 2 },
];

const { mongod, borradas } = await iniciarMongoEnMemoria();
if (borradas) console.log(`🧹 Se borraron ${borradas} bases en memoria que habían quedado de corridas anteriores.`);
process.env.MONGO_URL = mongod.getUri();
process.env.JWT_SECRET ||= crypto.randomBytes(32).toString('hex');
// Con la base en memoria los emails salen por consola: una prueba local nunca le escribe a
// nadie, aunque el .env tenga la clave de Brevo (dotenv no pisa una variable ya definida).
process.env.BREVO_API_KEY = '';

// Reseñas de ejemplo de libros que el lector ya devolvió.
const DEMO_REVIEWS = [
  { title: 'Cien años de soledad', rating: 5, comment: 'Lo terminé en una semana. Macondo se queda con uno.' },
  { title: '1984', rating: 4, comment: 'Inquietante y muy actual.' },
];

const { seedBooks, seedLoan, seedLoanRequest, seedReservation, seedReview, seedUser } = await import('../src/data/seeders.js');
const { dbOptions } = await import('../src/utils/db.js');
await mongoose.connect(process.env.MONGO_URL, dbOptions());
await seedBooks();
const [admin, , , reader] = await Promise.all(DEV_ACCOUNTS.map(seedUser));
for (const loan of DEMO_LOANS) await seedLoan({ user: reader, ...loan });
// Solicitud que espera el OK: aparece en el panel para aprobarla o rechazarla.
await seedLoanRequest({ user: reader, title: 'Ficciones' });
for (const review of DEMO_REVIEWS) await seedReview({ user: reader, ...review });
// Lista de espera de ejemplo: el admin tiene "El Aleph" y el lector lo espera.
await seedLoan({ user: admin, title: 'El Aleph', daysLeft: 6 });
await seedReservation({ user: reader, title: 'El Aleph' });
await mongoose.disconnect();

console.log('🧪 MongoDB en memoria listo. Cuentas de prueba:');
for (const { email, password, role } of DEV_ACCOUNTS) console.log(`   ${role.padEnd(8)}  ${email} / ${password}`);

await import('../src/app.js');

let cerrando = false;
const shutdown = async () => {
  // Un segundo Ctrl+C no vuelve a cerrar lo que ya se está cerrando.
  if (cerrando) return;
  cerrando = true;
  await mongoose.disconnect();
  await mongod.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
