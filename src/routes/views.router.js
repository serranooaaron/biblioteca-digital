import { Router } from 'express';
import mongoose from 'mongoose';
import { booksService, loansService, reservationsService, reviewsService, usersService } from '../services/index.js';
import { getMyReview, getReviewsPage, hasBorrowed, toPublicReview } from '../controllers/reviews.controller.js';
import { COMMENT_MAX } from '../dao/models/Review.js';
import { requireAdmin, requireAuth } from '../middlewares/auth.js';
import UserDTO from '../dto/User.dto.js';
import BookDTO from '../dto/Book.dto.js';
import asyncHandler from '../utils/asyncHandler.js';
import { accentInsensitiveRegex } from '../utils/index.js';
import { LOAN_DAYS, MAX_ACTIVE_LOANS, MAX_RENEWALS, loanStatus, renewalBlock, renewedDueDate } from '../utils/loans.js';
import { buildFaq } from '../data/faq.js';
import { CONTACT_KEEP_DAYS, CONTACT_LIMITS, CONTACT_TOPICS } from '../utils/contact.js';
import { GENRES, GENRE_IDS, MAX_GENRES, openLibraryUrl, storeLinks } from '../utils/bookCatalog.js';
import bookModel from '../dao/models/Book.js';
import contactMessageModel from '../dao/models/ContactMessage.js';
import reservationModel from '../dao/models/Reservation.js';
import { passwordChecks } from '../public/js/passwordPolicy.js';
import { findValidReset } from '../utils/passwordReset.js';
import { VERIFY_HOURS, findValidVerification } from '../utils/emailVerification.js';
import { HOLD_DAYS, MAX_RESERVATIONS, bookState, isHeldFor, releaseExpiredHolds, reservationsOf } from '../utils/reservations.js';

const router = Router();

// Datos comunes a todas las vistas: ruta actual (para marcar el menú), préstamos vencidos del lector
// y reservas que ya puede retirar.
router.use(asyncHandler(async (req, res, next) => {
  res.locals.currentPath = req.path;
  res.locals.maxLoans = MAX_ACTIVE_LOANS;
  res.locals.maxReservations = MAX_RESERVATIONS;
  res.locals.overdueCount = 0;
  res.locals.readyHolds = [];
  await releaseExpiredHolds();
  if (req.user) {
    const [active, ready] = await Promise.all([
      loansService.getAll({ user: req.user.id, returned: false }).select('dueDate createdAt returned').lean(),
      booksService.getAll({ heldFor: req.user.id, available: true }).select('title heldUntil').lean(),
    ]);
    res.locals.overdueCount = active.filter((loan) => loanStatus(loan).overdue).length;
    res.locals.readyHolds = ready;
  }
  next();
}));

// Lo que el lector logueado tiene prestado y reservado, para decidir qué botón mostrar en cada libro.
const readerContext = async (req) => {
  const context = { userId: req.user?.id, myBookIds: new Set(), myReservations: new Map(), waiting: await reservationsService.waitingByBook() };
  if (req.user) {
    const [me, myReservations] = await Promise.all([usersService.getUserById(req.user.id), reservationsOf(req.user.id)]);
    me?.books.forEach((entry) => context.myBookIds.add(String(entry._id)));
    context.myReservations = myReservations;
  }
  return context;
};

// Límites que le quedan al lector: se usan para deshabilitar "Pedir" y "Reservar" con su explicación.
const readerLimits = (req, context) => ({
  loansLeft: req.user ? Math.max(0, MAX_ACTIVE_LOANS - context.myBookIds.size) : null,
  reservationsLeft: req.user ? Math.max(0, MAX_RESERVATIONS - context.myReservations.size) : null,
});

router.get('/', asyncHandler(async (req, res) => {
  const books = await booksService.getAll({});
  const catalog = books.map(BookDTO.getPublicFrom);
  res.render('home', {
    title: 'Inicio',
    total: catalog.length,
    available: catalog.filter((book) => book.available).length,
    latest: catalog.slice(-4).reverse(),
  });
}));

const SORTS = {
  title: { title: 1 },
  author: { author: 1, title: 1 },
  newest: { publishedYear: -1 },
  oldest: { publishedYear: 1 },
};

router.get('/catalogo', asyncHandler(async (req, res) => {
  const q = req.query.q ? String(req.query.q).trim().slice(0, 80) : '';
  const status = ['available', 'loaned'].includes(req.query.status) ? req.query.status : '';
  const sort = SORTS[req.query.sort] ? req.query.sort : 'title';
  const genre = GENRE_IDS.includes(req.query.genero) ? req.query.genero : '';

  const filter = {};
  if (q) {
    // Operador puesto a propósito por el servidor: se marca como confiable para sanitizeFilter.
    const pattern = mongoose.trusted({ $regex: accentInsensitiveRegex(q), $options: 'i' });
    filter.$or = [{ title: pattern }, { author: pattern }];
  }
  if (status) filter.available = status === 'available';
  if (genre) filter.genres = genre;

  // Géneros con libros en el catálogo, para no ofrecer filtros que dejan la página vacía.
  const [books, context, genreCounts] = await Promise.all([
    booksService.getAll(filter).sort(SORTS[sort]).lean(),
    readerContext(req),
    bookModel.aggregate([{ $unwind: '$genres' }, { $group: { _id: '$genres', count: { $sum: 1 } } }]),
  ]);
  const counts = Object.fromEntries(genreCounts.map((row) => [row._id, row.count]));
  // Cada chip conserva la búsqueda, la disponibilidad y el orden elegidos.
  const genreLink = (id) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (status) params.set('status', status);
    if (sort !== 'title') params.set('sort', sort);
    if (id) params.set('genero', id);
    const query = params.toString();
    return `/catalogo${query ? `?${query}` : ''}`;
  };

  res.render('catalog', {
    title: 'Catálogo',
    books: books.map((book) => ({ ...BookDTO.getPublicFrom(book), ...bookState(book, context) })),
    q,
    status,
    sort,
    genre,
    genreChips: GENRES.filter(({ id }) => counts[id] || id === genre).map(({ id, label }) => ({
      id, label, count: counts[id] || 0, active: id === genre, href: genreLink(id === genre ? '' : id),
    })),
    allGenresHref: genreLink(''),
    hasFilters: Boolean(q || status || sort !== 'title' || genre),
    loginNext: encodeURIComponent(req.originalUrl),
    ...readerLimits(req, context),
  });
}));

router.get('/libros/:bid', asyncHandler(async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.bid)) return next();
  const book = await booksService.getBy({ _id: req.params.bid }).lean();
  if (!book) return next();

  const [{ reviews, page, totalPages, total }, byRating, mine, context] = await Promise.all([
    getReviewsPage(book._id, { page: req.query.pagina }),
    reviewsService.countByRating(book._id),
    req.user ? getMyReview(book._id, req.user.id) : null,
    readerContext(req),
  ]);
  const myReview = mine ? toPublicReview(mine, req.user.id) : null;
  const canReview = req.user ? Boolean(myReview) || (await hasBorrowed(req.user.id, book._id)) : false;
  const counts = [5, 4, 3, 2, 1].map((stars) => {
    const count = byRating[stars] || 0;
    return { stars, count, percent: total ? Math.round((count / total) * 100) : 0 };
  });
  const pageLink = (number) => `/libros/${book._id}${number > 1 ? `?pagina=${number}` : ''}#reviews-title`;

  res.render('book', {
    title: book.title,
    book: { ...BookDTO.getPublicFrom(book), ...bookState(book, context) },
    stores: storeLinks(book),
    openLibraryUrl: openLibraryUrl(book),
    ...readerLimits(req, context),
    holdDays: HOLD_DAYS,
    reviews: reviews.map((review) => toPublicReview(review, req.user?.id)),
    totalReviews: total,
    pagination: totalPages > 1 ? {
      page,
      totalPages,
      prev: page > 1 ? pageLink(page - 1) : null,
      next: page < totalPages ? pageLink(page + 1) : null,
    } : null,
    myReview,
    canReview,
    counts,
    commentMax: COMMENT_MAX,
    loginNext: encodeURIComponent(req.originalUrl),
  });
}));

// Los que vencen antes van primero: lo más urgente queda arriba.
const byDueDate = (a, b) => new Date(a.dueDate) - new Date(b.dueDate);

router.get('/mis-prestamos', requireAuth, asyncHandler(async (req, res) => {
  const loans = await loansService.getAll({ user: req.user.id }).sort({ createdAt: -1 }).populate('book').lean();
  const withBook = loans
    .filter((loan) => loan.book)
    .map((loan) => ({ ...loan, ...loanStatus(loan), book: BookDTO.getPublicFrom(loan.book) }));
  // Cuántos lectores esperan cada libro en manos del lector: con alguien esperando no se renueva.
  const activeLoans = withBook.filter((loan) => !loan.returned);
  const waitingRows = activeLoans.length
    ? await reservationModel.aggregate([
      { $match: { book: mongoose.trusted({ $in: activeLoans.map((loan) => loan.book._id) }) } },
      { $group: { _id: '$book', count: { $sum: 1 } } },
    ])
    : [];
  const waitingBy = new Map(waitingRows.map((row) => [String(row._id), row.count]));
  const active = activeLoans
    .map((loan) => {
      const blocked = renewalBlock(loan, { waiting: waitingBy.get(String(loan.book._id)) ?? 0 });
      return { ...loan, renewBlocked: blocked, renewUntil: blocked ? null : renewedDueDate(loan) };
    })
    .sort(byDueDate);

  // Reservas: primero las que ya se pueden retirar, después por lugar en la lista.
  const positions = await reservationsOf(req.user.id);
  const reserved = await reservationsService.getAll({ user: req.user.id }).populate('book').lean();
  const reservations = reserved
    .filter((reservation) => reservation.book)
    .map((reservation) => {
      const ready = isHeldFor(reservation.book, req.user.id);
      return {
        book: BookDTO.getPublicFrom(reservation.book),
        createdAt: reservation.createdAt,
        position: positions.get(String(reservation.book._id))?.position ?? 1,
        ready,
        readyUntil: ready ? reservation.book.heldUntil : null,
      };
    })
    .sort((a, b) => Number(b.ready) - Number(a.ready) || a.position - b.position);

  res.render('loans', {
    title: 'Mis préstamos',
    active,
    reservations,
    history: withBook.filter((loan) => loan.returned),
    loanDays: LOAN_DAYS,
    maxRenewals: MAX_RENEWALS,
    holdDays: HOLD_DAYS,
    maxReservations: MAX_RESERVATIONS,
    loansLeft: Math.max(0, MAX_ACTIVE_LOANS - active.length),
  });
}));

// Mi perfil: nombre y contraseña. Los datos salen de la sesión, que ya los trae de la base.
router.get('/perfil', requireAuth, (req, res) => {
  res.render('profile', {
    title: 'Mi perfil',
    profile: req.user,
    passwordRules: passwordChecks('').map(({ id, label }) => ({ id, label })),
  });
});

const ADMIN_TABS = ['libros', 'prestamos', 'usuarios', 'mensajes'];
const MESSAGES_SHOWN = 100;

// Mensajes del contacto: pendientes primero ("pendiente" < "respondido") y los más nuevos arriba.
// El link "Responder" abre el cliente de correo con el asunto armado.
const contactMessages = async () => {
  const messages = await contactMessageModel.find({}).sort({ status: 1, createdAt: -1 }).limit(MESSAGES_SHOWN).lean();
  return messages.map((message) => {
    const topic = CONTACT_TOPICS[message.topic];
    return {
      ...message,
      topicLabel: topic?.label ?? message.topic,
      pending: message.status === 'pendiente',
      replyHref: `mailto:${message.email}?subject=${encodeURIComponent(`Re: ${topic?.label ?? 'tu consulta'} · Biblioteca Digital`)}`,
    };
  });
};

router.get('/admin', requireAdmin, asyncHandler(async (req, res) => {
  const tab = ADMIN_TABS.includes(req.query.tab) ? req.query.tab : 'libros';
  const [books, activeLoans, users, waiting, pendingMessages, messages] = await Promise.all([
    booksService.getAll({}).sort({ title: 1 }).lean(),
    loansService.getAll({ returned: false }).sort({ createdAt: -1 }).populate('user', 'first_name last_name email').populate('book', 'title author').lean(),
    usersService.getAll({}).sort({ last_name: 1, first_name: 1 }).lean(),
    reservationsService.waitingByBook(),
    contactMessageModel.countDocuments({ status: 'pendiente' }),
    tab === 'mensajes' ? contactMessages() : [],
  ]);

  const currentLoans = activeLoans
    .filter((loan) => loan.user && loan.book)
    .map((loan) => ({ ...loan, ...loanStatus(loan) }))
    .sort(byDueDate);

  res.render('admin', {
    title: 'Administración',
    genres: GENRES.map(({ id, label }) => ({ id, label })),
    maxGenres: MAX_GENRES,
    tab,
    isBooks: tab === 'libros',
    isLoans: tab === 'prestamos',
    isUsers: tab === 'usuarios',
    isMessages: tab === 'mensajes',
    pendingMessages,
    messages,
    messagesLimit: MESSAGES_SHOWN,
    books: books.map((book) => ({ ...BookDTO.getPublicFrom(book), waiting: waiting[String(book._id)] || 0 })),
    // Los apartados no se ofrecen para prestar a mano: esperan al lector de la lista.
    availableBooks: books.filter((book) => book.available && !BookDTO.getPublicFrom(book).held),
    activeLoans: currentLoans,
    users: users.map((user) => ({ ...UserDTO.getPublicFrom(user), isMe: String(user._id) === req.user.id })),
    stats: {
      books: books.length,
      loaned: books.filter((book) => !book.available).length,
      overdue: currentLoans.filter((loan) => loan.overdue).length,
      users: users.length,
    },
  });
}));

// Solo se aceptan rutas internas como destino tras el login (evita redirecciones abiertas a otros sitios).
const safeNext = (value) =>
  typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : '/catalogo';

const authPage = (view, title) => (req, res) => {
  const next = safeNext(req.query.next);
  if (req.user) return res.redirect(next);
  // El registro muestra la lista de requisitos de la contraseña desde el primer momento.
  return res.render(view, { title, next, maxLoans: MAX_ACTIVE_LOANS, passwordRules: passwordChecks('').map(({ id, label }) => ({ id, label })) });
};

router.get('/login', authPage('login', 'Ingresar'));
router.get('/register', authPage('register', 'Crear cuenta'));

// Preguntas frecuentes. El texto para el buscador se arma acá, sin tildes ni mayúsculas.
const searchable = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
router.get('/ayuda', (req, res) => {
  const sections = buildFaq().map((section) => ({
    ...section,
    items: section.items.map((item) => ({ ...item, searchText: searchable(`${section.title} ${item.q} ${item.a.join(' ')} ${item.keywords ?? ''}`) })),
  }));
  // Contacto: ?tema=libro|prestamo elige el tema y ?libro=... (desde una búsqueda sin
  // resultados del catálogo) deja el mensaje empezado.
  const chosen = Object.hasOwn(CONTACT_TOPICS, req.query.tema) ? req.query.tema : 'libro';
  const book = typeof req.query.libro === 'string' ? req.query.libro.trim().slice(0, 80) : '';
  const topics = Object.entries(CONTACT_TOPICS).map(([value, topic]) => ({
    value,
    label: topic.label,
    hint: topic.hint,
    selected: value === chosen,
  }));
  res.render('help', {
    title: 'Preguntas frecuentes',
    sections,
    topics,
    limits: CONTACT_LIMITS,
    keepDays: CONTACT_KEEP_DAYS,
    draft: book && chosen === 'libro' ? `Me gustaría que sumen "${book}".` : '',
  });
});

// Link del email de confirmación. La página muestra el botón que confirma (un POST): abrir el
// link no alcanza, así un programa de correo que lo revisa no lo consume por su cuenta.
// no-referrer: el token está en la URL y no tiene que viajar a ningún otro sitio.
router.get('/verificar', asyncHandler(async (req, res) => {
  res.set('Referrer-Policy', 'no-referrer');
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  const pending = await findValidVerification(token);
  const owner = pending ? await usersService.getUserById(pending.user) : null;
  res.render('verify', {
    title: 'Confirmar email',
    valid: Boolean(owner),
    token,
    email: owner?.email,
    verifyHours: VERIFY_HOURS,
  });
}));

// Olvidé mi contraseña: pedir el link por email.
router.get('/recuperar', (req, res) => res.render('forgot', { title: 'Recuperar contraseña' }));

// Link del email: si el token sigue vigente, formulario para la contraseña nueva.
// no-referrer: el token está en la URL y no tiene que viajar a ningún otro sitio.
router.get('/restablecer', asyncHandler(async (req, res) => {
  res.set('Referrer-Policy', 'no-referrer');
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  const pending = await findValidReset(token);
  const owner = pending ? await usersService.getUserById(pending.user) : null;
  res.render('reset', {
    title: 'Crear contraseña nueva',
    valid: Boolean(owner),
    token,
    person: owner ? { email: owner.email, first_name: owner.first_name, last_name: owner.last_name } : null,
    passwordRules: passwordChecks('').map(({ id, label }) => ({ id, label })),
  });
}));

export default router;
