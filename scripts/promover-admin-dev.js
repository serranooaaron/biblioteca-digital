// Pasa la cuenta administradora actual a admin dev (ver src/data/adminDev.js).
// Uso: node scripts/promover-admin-dev.js [--email cuenta@ejemplo.com] [--aplicar]
// Sin --aplicar solo informa qué haría.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { promoteAdminDev } from '../src/data/adminDev.js';
import { dbOptions } from '../src/utils/db.js';

const envPath = fileURLToPath(new URL('../.env', import.meta.url));
dotenv.config({ path: envPath, quiet: true });
mongoose.set('strictQuery', true);
mongoose.set('sanitizeFilter', true);

if (!process.env.MONGO_URL) {
  console.error(existsSync(envPath) ? `Falta MONGO_URL en ${envPath}.` : `No se encontró ${envPath}.`);
  process.exit(1);
}

const args = process.argv.slice(2);
const apply = args.includes('--aplicar');
const emailIndex = args.indexOf('--email');
const email = emailIndex >= 0 ? args[emailIndex + 1] : undefined;

try {
  await mongoose.connect(process.env.MONGO_URL, dbOptions());
  console.log(`Base: ${mongoose.connection.name}${apply ? '' : ' (prueba: no se escribe nada)'}`);
  const outcome = await promoteAdminDev({ email, apply });
  const messages = {
    'ya existe': `Ya hay un admin dev (${outcome.email}): no se cambia nada.`,
    'se promovería': `${outcome.email} pasaría a admin dev. Repetí con --aplicar para hacerlo.`,
    promovida: `${outcome.email} ahora es admin dev.`,
    'cambió en el medio': `El rol de ${outcome.email} cambió mientras tanto: no se tocó.`,
    'hay varias': `Hay varias cuentas administradoras: elegí una con --email (${outcome.candidates?.join(', ')}).`,
    'no es administradora': `Esa cuenta no es administradora. Administradoras: ${outcome.candidates?.join(', ') || 'ninguna'}.`,
    'sin administradores': 'No hay cuentas administradoras para promover.',
  };
  console.log(messages[outcome.result]);
} catch (error) {
  console.error('Error:', error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
