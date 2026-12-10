import bcrypt from 'bcrypt';
import {fileURLToPath} from 'url';
import { dirname } from 'path';

export const createHash = async(password) =>{
    const salts = await bcrypt.genSalt(12);
    return bcrypt.hash(password,salts);
}

export const passwordValidation = async(user,password) => bcrypt.compare(password,user.password);

// Escapa texto del usuario para usarlo en un $regex de MongoDB sin que se interprete como patrón (evita ReDoS).
export const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Cada letra base acepta sus variantes con tilde, diéresis o eñe, en minúscula y mayúscula.
const ACCENT_CLASSES = {
  a: 'aáàâäãAÁÀÂÄÃ',
  e: 'eéèêëEÉÈÊË',
  i: 'iíìîïIÍÌÎÏ',
  o: 'oóòôöõOÓÒÔÖÕ',
  u: 'uúùûüUÚÙÛÜ',
  n: 'nñNÑ',
  c: 'cçCÇ',
};

// Patrón para buscar sin distinguir acentos: "garcia", "García" y "GARCÍA" encuentran "García".
// Primero se quitan las marcas del texto buscado y se escapa; después cada vocal, n o c pasa a
// una clase de caracteres. Solo agrega clases, sin cuantificadores, así que no abre la puerta a ReDoS.
export const accentInsensitiveRegex = (value) => escapeRegex(
  String(value).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(),
).replace(/[aeiounc]/g, (letter) => `[${ACCENT_CLASSES[letter]}]`);

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export default __dirname;