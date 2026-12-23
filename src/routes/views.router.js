import { Router } from 'express';
import mongoose from 'mongoose';
import { booksService, loansService, reservationsService, reviewsService, usersService } from '../services/index.js';
import { getMyReview, getReviewsPage, hasBorrowed, toPublicReview } from '../controllers/reviews.controller.js';
import { COMMENT_MAX } from '../dao/models/Review.js';
import { requireAuth, requireStaff } from '../middlewares/auth.js';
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
import { REQUEST_DAYS, expireLoanRequests, pendingRequestsOf } from '../utils/loanRequests.js';
import loanRequestModel, { REQUEST_REASON_MAX } from '../dao/models/LoanRequest.js';
import { ROLES, assignableRoles, isAdminRole, isStaff } from '../utils/roles.js';
import { MAX_READING_LIST, isFreeForAll, listOf, savedIdsOf } from '../utils/readingList.js';

import { MAX_BLOCK_DAYS, activeBlock, blockedReaders } from '../utils/penalties.js';
import userModel from '../dao/models/User.js';

const router = Router();

// Datos comunes a todas las vistas: ruta actual (para marcar el menú), préstamos vencidos del lector
// y reservas que ya puede retirar.
router.use(asyncHandler(async (req, res, next) => {
  res.locals.currentPath = req.path;
  res.locals.maxLoans = MAX_ACTIVE_LOANS;
  res.locals.maxReservations = MAX_RESERVATIONS;
  res.locals.overdueCount = 0;
  res.locals.readyHolds = [];
  res.locals.pendingRequests = 0;
  res.locals.block = null;
  res.locals.borrowBlocked = null;
  await Promise.all([releaseExpiredHolds(), expireLoanRequests()]);
  // El personal ve en el menú cuántas solicitudes esperan respuesta.
  if (isStaff(req.user?.role)) res.locals.pendingRequests = await loanRequestModel.countDocuments({ status: 'pendiente' });
  if (req.user) {
    const [active, ready, me] = await Promise.all([
      loansService.getAll({ user: req.user.id, returned: false }).select('dueDate createdAt returned').lean(),
      booksService.getAll({ heldFor: req.user.id, available: true }).select('title heldUntil').lean(),
      userModel.findById(req.user.id).select('blockedUntil blockedReason').lean(),
    ]);
    res.locals.overdueCount = active.filter((loan) => loanStatus(loan).overdue).length;
    res.locals.readyHolds = ready;
    // Bloqueo por atraso (o un préstamo vencido): "Solicitar" y "Reservar" se muestran deshabilitados con el motivo.
    res.locals.block = activeBlock(me);
    if (res.locals.block) res.locals.borrowBlocked = `No puedes pedir ni reservar libros hasta el ${new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long' }).format(new Date(res.locals.block.until))}`;
    else if (res.locals.overdueCount) res.locals.borrowBlocked = 'Tienes un préstamo vencido: devuélvelo para pedir o reservar otro libro';
  }
  next();
}));

// Lo que el lector logueado tiene prestado y reservado, para decidir qué botón mostrar en cada libro.
const readerContext = async (req) => {
  const context = { userId: req.user?.id, myBookIds: new Set(), myReservations: new Map(), myRequests: new Map(), waiting: await reservationsService.waitingByBook() };
  if (req.user) {
    const [me, myReservations, myRequests, savedIds] = await Promise.all([
      usersService.getUserById(req.user.id),
      reservationsOf(req.user.id),
      pendingRequestsOf(req.user.id),
      savedIdsOf(req.user.id),
    ]);
    context.savedIds = savedIds;
    me?.books.forEach((entry) => context.myBookIds.add(String(entry._id)));
    context.myReservations = myReservations;
    context.myRequests = new Map(myRequests.map((request) => [String(request.book), request]));
  }
  return context;
};

// Límites que le quedan al lector: se usan para deshabilitar "Solicitar" y "Reservar" con su
// explicación. Las solicitudes que esperan el OK cuentan como libros en sus manos.
const readerLimits = (req, context) => ({
  loansLeft: req.user ? Math.max(0, MAX_ACTIVE_LOANS - context.myBookIds.size - context.myRequests.size) : null,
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

// Para leer después: los libros guardados con su estado, lo que se puede hacer con cada uno
// (solicitar o reservar) y el aviso de cada uno.
router.get('/para-leer', requireAuth, asyncHandler(async (req, res) => {
  const [items, context] = await Promise.all([listOf(req.user.id), readerContext(req)]);
  res.render('readingList', {
    title: 'Para leer después',
    items: items.map((item) => ({
      notify: item.notify,
      free: isFreeForAll(item.book),
      book: { ...BookDTO.getPublicFrom(item.book), ...bookState(item.book, context) },
    })),
    maxItems: MAX_READING_LIST,
    emailVerified: !res.locals.needsVerification,
    ...readerLimits(req, context),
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

  // Solicitudes: las que esperan el OK, y las últimas respuestas que no fueron un préstamo
  // (rechazadas con su motivo, vencidas o canceladas) de los últimos 30 días.
  const requestRows = await loanRequestModel.find({
    user: req.user.id,
    $or: [{ status: 'pendiente' }, { status: mongoose.trusted({ $in: ['rechazada', 'vencida', 'cancelada'] }), decidedAt: mongoose.trusted({ $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) }) }],
  }).sort({ createdAt: -1 }).limit(10).populate('book').lean();
  const requests = requestRows.filter((request) => request.book).map((request) => ({
    ...request,
    book: BookDTO.getPublicFrom(request.book),
    pending: request.status === 'pendiente',
    statusLabel: { pendiente: 'Espera el OK', rechazada: 'Rechazada', vencida: 'Venció sin respuesta', cancelada: 'Cancelada' }[request.status],
  }));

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
    requests,
    pendingCount: requests.filter((request) => request.pending).length,
    requestDays: REQUEST_DAYS,
    history: withBook.filter((loan) => loan.returned),
    loanDays: LOAN_DAYS,
    maxRenewals: MAX_RENEWALS,
    holdDays: HOLD_DAYS,
    maxReservations: MAX_RESERVATIONS,
    loansLeft: Math.max(0, MAX_ACTIVE_LOANS - active.length - requests.filter((request) => request.pending).length),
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

// Pestañas del panel según el rol: el ayudante atiende solicitudes y préstamos; el administrador
// y el admin dev ven todo.
const ADMIN_TABS = ['libros', 'solicitudes', 'prestamos', 'usuarios', 'mensajes'];
const STAFF_TABS = ['solicitudes', 'prestamos'];
const tabsFor = (role) => (isAdminRole(role) ? ADMIN_TABS : STAFF_TABS);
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

router.get('/admin', requireStaff, asyncHandler(async (req, res) => {
  const tabs = tabsFor(req.user.role);
  const tab = tabs.includes(req.query.tab) ? req.query.tab : tabs[0];
  const [books, activeLoans, users, waiting, pendingMessages, messages, requests] = await Promise.all([
    booksService.getAll({}).sort({ title: 1 }).lean(),
    loansService.getAll({ returned: false }).sort({ createdAt: -1 }).populate('user', 'first_name last_name email').populate('book', 'title author').lean(),
    usersService.getAll({}).sort({ last_name: 1, first_name: 1 }).lean(),
    reservationsService.waitingByBook(),
    isAdminRole(req.user.role) ? contactMessageModel.countDocuments({ status: 'pendiente' }) : 0,
    tab === 'mensajes' ? contactMessages() : [],
    // Solicitudes que esperan el OK, de la más vieja a la más nueva: la que más espera, primero.
    loanRequestModel.find({ status: 'pendiente' }).sort({ createdAt: 1 }).limit(100)
      .populate('user', 'first_name last_name email books').populate('book', 'title author publishedYear cover coverId').lean(),
  ]);
  const roleOptions = assignableRoles(req.user.role);
  // Lectores bloqueados por atraso: se listan en Préstamos y se marcan al registrar un préstamo.
  const blocked = tab === 'prestamos' ? await blockedReaders() : [];
  const blockedIds = new Set(blocked.map((user) => String(user._id)));
  const blockDate = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long' });

  const currentLoans = activeLoans
    .filter((loan) => loan.user && loan.book)
    .map((loan) => ({ ...loan, ...loanStatus(loan) }))
    .sort(byDueDate);

  res.render('admin', {
    title: 'Administración',
    genres: GENRES.map(({ id, label }) => ({ id, label })),
    maxGenres: MAX_GENRES,
    tab,
    tabs: Object.fromEntries(tabs.map((id) => [id, true])),
    isRequests: tab === 'solicitudes',
    requests: requests.filter((request) => request.user && request.book).map((request) => ({
      ...request,
      book: BookDTO.getPublicFrom(request.book),
      loansNow: request.user.books?.length ?? 0,
      waiting: waiting[String(request.book._id)] || 0,
    })),
    reasonMax: REQUEST_REASON_MAX,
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
    blocked: blocked.map((user) => ({ ...user, untilLabel: blockDate.format(new Date(user.blockedUntil)) })),
    maxBlockDays: MAX_BLOCK_DAYS,
    // Cada fila ofrece solo los roles que quien mira puede dar; si no puede tocar a esa cuenta, el
    // selector queda deshabilitado (un administrador no cambia a otro administrador ni al admin dev).
    users: users.map((user) => {
      const isMe = String(user._id) === req.user.id;
      const editable = !isMe && roleOptions.includes(user.role);
      return {
        ...UserDTO.getPublicFrom(user),
        isMe,
        blocked: blockedIds.has(String(user._id)),
        roleLabel: ROLES[user.role],
        roleEditable: editable,
        roleChoices: (editable ? roleOptions : [user.role]).map((id) => ({ id, label: ROLES[id], selected: id === user.role })),
      };
    }),
    canDeleteUsers: req.user.role === 'dev',
    stats: {
      books: books.length,
      // Prestados de verdad: un libro solicitado tampoco está disponible, pero todavía no se prestó.
      loaned: books.filter((book) => !book.available && !book.requestedBy).length,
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
