import crypto from 'node:crypto';
import { usersService } from '../../src/services/index.js';
import { createHash } from '../../src/utils/index.js';

// Contraseñas generadas en cada corrida: en el código no queda ninguna fija.
// Cumplen la regla (mayúscula, minúscula, número y símbolo) y usan un alfabeto sin vocales
// ni números que se lean como letras: nunca forman por casualidad una palabra débil o un nombre.
const ALPHABET = 'ghjkmnpqrvwxyz2689';
// Nunca repite el carácter anterior: cuatro iguales seguidos cuentan como contraseña débil.
export const randomPassword = () => {
  let tail = '';
  for (const byte of crypto.randomBytes(16)) {
    const options = ALPHABET.replace(tail.at(-1) ?? '', '');
    tail += options[byte % options.length];
  }
  return `Kq9#${tail}`;
};

let counter = 0;

// Crea un usuario con el rol indicado, inicia sesión y devuelve la cookie para usar en los requests.
export const loginAs = async (requester, role = 'user') => {
  counter += 1;
  const password = randomPassword();
  const user = await usersService.create({
    first_name: role === 'admin' ? 'Admin' : 'Lector',
    last_name: 'Test',
    email: `${role}${counter}-${Date.now()}@example.com`,
    password: await createHash(password),
    role,
  });
  const response = await requester.post('/api/sessions/login').send({ email: user.email, password });
  const cookie = response.headers['set-cookie'][0].split(';')[0];
  return { user, cookie, password };
};

// Préstamo como en la biblioteca: el lector lo solicita y un ayudante lo aprueba. Devuelve la
// respuesta de la solicitud si falla, o { status: 200, body: { payload: idDelPréstamo } }.
export const borrowAs = async (requester, reader, bookId) => {
  const requested = await requester.post(`/api/loan-requests/${bookId}`).set('Cookie', reader.cookie);
  if (requested.status !== 201) return requested;
  const staff = await loginAs(requester, 'ayudante');
  const approved = await requester.put(`/api/loan-requests/${requested.body.payload._id}/approve`).set('Cookie', staff.cookie);
  return { status: approved.status, body: { ...approved.body, payload: approved.body.payload?.loan } };
};
