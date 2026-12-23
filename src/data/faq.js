// Preguntas frecuentes de la biblioteca. Las cifras (días de préstamo, libros a la vez,
// reservas, plazos) salen de las mismas constantes que usa el sistema: si una regla cambia,
// la respuesta cambia con ella y nunca lo contradice. La usa la página /ayuda.
import { LOAN_DAYS, MAX_ACTIVE_LOANS, MAX_RENEWALS } from '../utils/loans.js';
import { MAX_BLOCK_DAYS } from '../utils/penalties.js';
import { HOLD_DAYS, MAX_RESERVATIONS } from '../utils/reservations.js';
import { COMMENT_MAX } from '../dao/models/Review.js';
import { RESET_MINUTES } from '../utils/passwordReset.js';
import { LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MINUTES } from '../utils/loginLimiter.js';
import { SESSION_HOURS } from '../utils/auth.js';
import { passwordChecks } from '../public/js/passwordPolicy.js';
import { CONTACT_TOPICS } from '../utils/contact.js';
import { VERIFY_HOURS } from '../utils/emailVerification.js';
import { REMINDER_DAYS } from '../utils/loanReminders.js';
import { REQUEST_DAYS } from '../utils/loanRequests.js';

const days = (count) => `${count} ${count === 1 ? 'día' : 'días'}`;
const books = (count) => `${count} ${count === 1 ? 'libro' : 'libros'}`;

// Cada pregunta: id estable (para enlazar #id), pregunta, respuesta en párrafos y palabras clave
// que no están en el texto pero alguien podría buscar.
export const buildFaq = () => [
  {
    id: 'prestamos',
    title: 'Préstamos',
    items: [
      {
        id: 'como-pedir',
        q: '¿Cómo pido un libro prestado?',
        a: [
          'Busca el libro en el Catálogo y toca "Solicitar" (en la tarjeta, en su página o, con el mouse, sobre la tapa). Necesitas una cuenta e iniciar sesión.',
          `La biblioteca revisa tu solicitud y te avisa por email cuando la aprueba: desde ahí corre el préstamo. Mientras tanto el libro queda apartado para ti. Si nadie responde en ${days(REQUEST_DAYS)}, la solicitud vence y el libro se libera.`,
          'Si el libro está prestado, puedes reservarlo y te avisamos cuando esté disponible.',
        ],
        keywords: 'pedir prestamo prestar retirar solicitar solicitud aprobar aprobacion ok',
      },
      {
        id: 'cancelar-solicitud',
        q: '¿Puedo cancelar una solicitud?',
        a: ['Sí, mientras espera respuesta: toca "Cancelar solicitud" en "Mis préstamos" o en la página del libro. El libro queda libre para otro lector.'],
        keywords: 'cancelar solicitud arrepentir',
      },
      {
        id: 'cuantos-libros',
        q: '¿Cuántos libros puedo tener a la vez?',
        a: [`Hasta ${books(MAX_ACTIVE_LOANS)} al mismo tiempo, contando los que solicitaste y esperan el OK. Al devolver uno, puedes solicitar otro.`],
        keywords: 'limite maximo cantidad',
      },
      {
        id: 'plazo',
        q: '¿Por cuánto tiempo me llevo un libro?',
        a: [
          `${days(LOAN_DAYS)}: el préstamo vence al terminar el día ${LOAN_DAYS}, sin importar la hora en que lo pediste. La fecha de devolución figura en "Mis préstamos".`,
          `Te enviamos un recordatorio por email cuando faltan ${days(REMINDER_DAYS)} o menos para el vencimiento.`,
        ],
        keywords: 'plazo vencimiento fecha devolucion dias',
      },
      {
        id: 'renovar',
        q: '¿Puedo renovar un préstamo?',
        a: [
          `Sí, ${MAX_RENEWALS === 1 ? 'una vez' : `${MAX_RENEWALS} veces`} por préstamo: en "Mis préstamos" toca "Renovar" y el préstamo suma ${days(LOAN_DAYS)} más desde la fecha en que vencía.`,
          'No se puede renovar si el préstamo ya está vencido o si otro lector reservó el libro: en ese caso "Mis préstamos" te dice por qué.',
        ],
        keywords: 'renovar renovacion extender prorrogar mas tiempo plazo',
      },
      {
        id: 'devolver',
        q: '¿Cómo devuelvo un libro?',
        a: ['En "Mis préstamos" toca "Devolver" en el libro. Si alguien lo había reservado, queda guardado para esa persona.'],
        keywords: 'devolver devolucion entregar',
      },
      {
        id: 'vencido',
        q: '¿Qué pasa si me paso de la fecha?',
        a: [
          'El préstamo figura como vencido y verás un aviso en todas las páginas hasta que lo devuelvas. Mientras tanto no puedes pedir ni reservar otros libros. Devuélvelo cuanto antes: otros lectores pueden estar esperándolo.',
          `Al devolverlo tarde, quedas sin poder pedir ni reservar libros durante tantos días como el atraso (hasta ${MAX_BLOCK_DAYS}). Si el atraso tuvo un motivo, escríbenos: la biblioteca puede levantar el bloqueo.`,
        ],
        keywords: 'vencido atrasado tarde multa bloqueo sancion suspension',
      },
    ],
  },
  {
    id: 'reservas',
    title: 'Reservas',
    items: [
      {
        id: 'reservar',
        q: '¿Puedo reservar un libro que está prestado?',
        a: [
          `Sí: en la página del libro toca "Reservar" y entras en la lista de espera. Puedes tener hasta ${MAX_RESERVATIONS} reservas a la vez y en "Mis préstamos" ves tu lugar en cada lista.`,
        ],
        keywords: 'reserva lista espera ocupado',
      },
      {
        id: 'reserva-lista',
        q: '¿Qué pasa cuando me toca un libro reservado?',
        a: [
          `Cuando el libro se devuelve, queda guardado para la primera persona de la lista durante ${days(HOLD_DAYS)}. Te avisamos por email y verás el aviso "Tu reserva está lista"; si no lo pides en ese plazo, pasa a la siguiente persona.`,
        ],
        keywords: 'reserva lista disponible retirar plazo',
      },
      {
        id: 'cancelar-reserva',
        q: '¿Puedo cancelar una reserva?',
        a: ['Sí, desde "Mis préstamos" o desde la página del libro. Tu lugar en la lista pasa a la siguiente persona.'],
        keywords: 'cancelar anular reserva',
      },
      {
        id: 'para-leer',
        q: '¿Puedo guardar libros para leerlos más adelante?',
        a: [
          'Sí. Toca el marcador de la tapa en el catálogo, o "Guardar para leer después" en la página del libro. Tu lista está en el menú de tu cuenta, en "Para leer después".',
          'Si un libro de tu lista está prestado o apartado, te avisamos por email cuando quede libre para pedirlo (como mucho un email cada 12 horas). Guardarlo no lo reserva: si lo quieres apenas se devuelva, anótate también en su lista de espera.',
        ],
        keywords: 'guardar lista deseos marcador despues aviso favorito',
      },
    ],
  },
  {
    id: 'resenas',
    title: 'Reseñas',
    items: [
      {
        id: 'quien-resena',
        q: '¿Quién puede dejar una reseña?',
        a: ['Quien pidió prestado el libro al menos una vez. Así las reseñas son de lectores reales.'],
        keywords: 'resena opinion comentario estrellas puntaje',
      },
      {
        id: 'como-resenar',
        q: '¿Cómo es una reseña?',
        a: [
          `Un puntaje de 1 a 5 estrellas y, si quieres, un comentario de hasta ${COMMENT_MAX} caracteres. Puedes tener una reseña por libro, editarla o borrarla cuando quieras.`,
        ],
        keywords: 'editar borrar resena estrellas',
      },
    ],
  },
  {
    id: 'cuenta',
    title: 'Cuenta y seguridad',
    items: [
      {
        id: 'contrasena-olvidada',
        q: 'Olvidé mi contraseña',
        a: [
          `En Ingresar toca "¿Olvidaste tu contraseña?" y escribe tu email: te enviamos un link para crear una nueva. El link sirve una sola vez y vence en ${RESET_MINUTES} minutos.`,
          'Al crear la contraseña nueva se cierran todas las sesiones abiertas de tu cuenta.',
        ],
        keywords: 'recuperar olvide clave restablecer email link',
      },
      {
        id: 'confirmar-email',
        q: '¿Por qué tengo que confirmar mi email?',
        a: [
          `Al crear la cuenta te enviamos un link: ábrelo y toca "Confirmar mi email". Hasta entonces puedes ver el catálogo, pero no solicitar ni reservar libros. Así sabemos que la casilla es tuya y podemos responderte.`,
          `El link vence en ${VERIFY_HOURS} horas. Si no te llegó o venció, toca "Reenviar email" en el aviso de arriba de la página.`,
        ],
        keywords: 'confirmar verificar email correo link registro no llego',
      },
      {
        id: 'cambiar-datos',
        q: '¿Cómo cambio mi nombre o mi contraseña?',
        a: ['En el menú de tu cuenta entra a "Mi perfil". Para cambiar la contraseña te pedimos la actual; al cambiarla se cierran tus sesiones en otros dispositivos.'],
        keywords: 'perfil nombre cambiar contrasena datos',
      },
      {
        id: 'reglas-contrasena',
        q: '¿Qué tiene que tener la contraseña?',
        a: [`${passwordChecks('').map((rule, i) => (i ? rule.label[0].toLowerCase() + rule.label.slice(1) : rule.label)).join(', ')}.`],
        keywords: 'clave requisitos segura mayuscula simbolo',
      },
      {
        id: 'cuenta-bloqueada',
        q: 'No puedo ingresar: dice que hay demasiados intentos',
        a: [
          `Después de ${LOGIN_MAX_ATTEMPTS} intentos fallidos con la misma cuenta hay que esperar ${LOGIN_WINDOW_MINUTES} minutos. Si no recuerdas la contraseña, recupérala con el link del email.`,
        ],
        keywords: 'bloqueado intentos esperar login',
      },
      {
        id: 'tema',
        q: '¿Puedo leer la biblioteca en modo oscuro?',
        a: [
          'Sí: toca el botón de la luna (o del sol) arriba a la derecha. La primera vez se usa el tema de tu dispositivo, y después recordamos lo que elegiste en este navegador.',
          'El tema claro usa un fondo color papel y texto marrón oscuro en lugar de blanco y negro, para que la pantalla canse menos la vista.',
        ],
        keywords: 'oscuro claro tema noche luz vista brillo pantalla accesibilidad',
      },
      {
        id: 'sesion',
        q: '¿Cuánto dura la sesión?',
        a: [`${SESSION_HOURS} horas. Después vuelves a ingresar con tu email y contraseña.`],
        keywords: 'sesion cerrar salir',
      },
    ],
  },
  {
    id: 'contacto',
    title: 'Sugerencias y consultas',
    items: [
      {
        id: 'sugerir-libro',
        q: '¿Puedo sugerir un libro para el catálogo?',
        a: [
          `Sí: al final de esta página, en "Escríbenos", elige "${CONTACT_TOPICS.libro.label}" y cuéntanos título y autor. Le llega al equipo que elige los libros y te responde por email.`,
          'Si buscas un libro en el Catálogo y no aparece, la misma búsqueda te ofrece sugerirlo.',
        ],
        keywords: 'sugerencia sugerir pedir nuevo libro falta catalogo contacto',
      },
      {
        id: 'comprar-libro',
        q: '¿Dónde puedo comprar un libro del catálogo?',
        a: [
          'En la página de cada libro, en "Comprar este libro", hay links a Buscalibre, Yenny - El Ateneo, Cúspide y Mercado Libre. Si conocemos el ISBN de la edición, Buscalibre lleva directo a ese libro; las demás buscan por título y autor.',
          'La biblioteca no vende libros ni cobra por esos links: el precio, el stock y la edición los define cada librería.',
        ],
        keywords: 'comprar compra libreria precio buscalibre yenny ateneo cuspide mercado libre',
      },
      {
        id: 'portadas',
        q: '¿De dónde salen las portadas y los géneros?',
        a: ['De Open Library, la biblioteca abierta de Internet Archive: ahí están la portada y los datos de cada edición. Si un libro no tiene portada, mostramos una tapa con su título.'],
        keywords: 'portada tapa imagen genero open library datos',
      },
      {
        id: 'consulta-prestamo',
        q: '¿A quién le consulto por un préstamo o una reserva?',
        a: [
          `Al responsable de préstamos: al final de esta página elige "${CONTACT_TOPICS.prestamo.label}". También llegas desde "Mis préstamos". Te responde por email.`,
        ],
        keywords: 'contacto consulta responsable email mail escribir reclamo',
      },
    ],
  },
];
