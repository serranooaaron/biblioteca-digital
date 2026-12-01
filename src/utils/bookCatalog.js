// Datos extra de un libro: ISBN, editorial, portada y obra de Open Library, géneros, y los
// links para comprarlo. La lista de géneros es cerrada: el filtro del catálogo y el panel
// usan las mismas claves.

export const GENRES = [
  { id: 'novela', label: 'Novela', match: ['fiction', 'novel'] },
  { id: 'cuentos', label: 'Cuentos', match: ['short stories', 'short story'] },
  { id: 'literatura-latinoamericana', label: 'Literatura latinoamericana', match: ['argentine', 'colombian', 'mexican', 'chilean', 'uruguayan', 'peruvian', 'latin american', 'spanish american'] },
  { id: 'ciencia-ficcion', label: 'Ciencia ficción', match: ['science fiction'] },
  { id: 'fantasia', label: 'Fantasía', match: ['fantasy', 'fantastic'] },
  { id: 'distopia', label: 'Distopía', match: ['dystopia', 'dystopias', 'totalitarianism'] },
  { id: 'policial', label: 'Policial y misterio', match: ['detective', 'mystery', 'crime'] },
  { id: 'clasicos', label: 'Clásicos', match: ['classic'] },
  { id: 'infantil', label: 'Infantil y juvenil', match: ['juvenile', 'children'] },
  { id: 'poesia', label: 'Poesía', match: ['poetry', 'poems'] },
  { id: 'programacion', label: 'Programación', match: ['computer programming', 'programming', 'software', 'javascript', 'python', 'object-oriented'] },
];
export const GENRE_IDS = GENRES.map((genre) => genre.id);
export const MAX_GENRES = 5;
export const genreLabel = (id) => GENRES.find((genre) => genre.id === id)?.label ?? id;

// Géneros sugeridos a partir de los temas de Open Library (en inglés). Es una sugerencia:
// el administrador la revisa en el panel antes de guardar.
export const suggestGenres = (subjects = []) => {
  const text = subjects.map((subject) => String(subject).toLowerCase());
  return GENRES
    .filter((genre) => genre.match.some((word) => text.some((subject) => subject.includes(word))))
    .map((genre) => genre.id)
    .slice(0, MAX_GENRES);
};

// ISBN-10 o ISBN-13 con dígito verificador válido; se guarda sin guiones ni espacios.
export const normalizeIsbn = (value) => {
  const isbn = String(value ?? '').replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{13}$/.test(isbn)) {
    const sum = [...isbn].reduce((acc, digit, i) => acc + Number(digit) * (i % 2 ? 3 : 1), 0);
    return sum % 10 === 0 ? isbn : null;
  }
  if (/^\d{9}[\dX]$/.test(isbn)) {
    const sum = [...isbn].reduce((acc, digit, i) => acc + (digit === 'X' ? 10 : Number(digit)) * (10 - i), 0);
    return sum % 11 === 0 ? isbn : null;
  }
  return null;
};

const WORK_KEY = /^\/works\/OL\d+W$/;
const EDITION_KEY = /^\/books\/OL\d+M$/;
const PUBLISHER_MAX = 120;

// Lista de valores de un formulario: el JSON manda un array y un FormData puede mandar el
// mismo campo varias veces (multer lo convierte en array) o una sola vez (texto).
// El formulario del panel manda además un campo vacío, así desmarcar todos los géneros los borra.
const listOf = (value) => (Array.isArray(value) ? value : value === undefined ? [] : [value]).filter((item) => item !== '');

// Lee los campos extra del cuerpo. Solo toca los que vinieron: un campo vacío borra el dato.
// Devuelve { value } con los campos a guardar, o { error } con el primero inválido.
export const readBookExtras = (body = {}) => {
  const value = {};
  const has = (key) => Object.hasOwn(body, key);

  if (has('isbn')) {
    if (body.isbn === '' || body.isbn === null) value.isbn = null;
    else {
      const isbn = typeof body.isbn === 'string' ? normalizeIsbn(body.isbn) : null;
      if (!isbn) return { error: 'El ISBN no es válido: revisa los 10 o 13 dígitos' };
      value.isbn = isbn;
    }
  }
  if (has('publisher')) {
    if (typeof body.publisher !== 'string') return { error: 'Editorial inválida' };
    const publisher = body.publisher.trim().replace(/\s+/g, ' ');
    if (publisher.length > PUBLISHER_MAX) return { error: `La editorial puede tener hasta ${PUBLISHER_MAX} caracteres` };
    value.publisher = publisher || null;
  }
  if (has('coverId')) {
    if (body.coverId === '' || body.coverId === null) value.coverId = null;
    else {
      const coverId = Number(body.coverId);
      if (!Number.isInteger(coverId) || coverId <= 0 || coverId > 1e10) return { error: 'Portada de Open Library inválida' };
      value.coverId = coverId;
    }
  }
  for (const [key, format] of [['openLibraryWork', WORK_KEY], ['openLibraryEdition', EDITION_KEY]]) {
    if (!has(key)) continue;
    if (body[key] === '' || body[key] === null) value[key] = null;
    else if (typeof body[key] !== 'string' || !format.test(body[key])) return { error: 'Referencia de Open Library inválida' };
    else value[key] = body[key];
  }
  if (has('genres')) {
    const genres = [...new Set(listOf(body.genres))];
    if (genres.some((genre) => typeof genre !== 'string' || !GENRE_IDS.includes(genre))) return { error: 'Género inválido' };
    if (genres.length > MAX_GENRES) return { error: `Elige hasta ${MAX_GENRES} géneros` };
    value.genres = genres;
  }
  return { value };
};

// Portada de Open Library por número: esas direcciones no tienen límite de pedidos (por ISBN sí).
// default=false: si la portada no existe responde 404 y la página muestra la tapa generada.
export const coverUrl = (coverId, size = 'M') => (coverId ? `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg?default=false` : null);

// Link de cortesía a la ficha del libro en Open Library, como pide su API.
export const openLibraryUrl = (book) => {
  const key = book.openLibraryEdition || book.openLibraryWork;
  return key ? `https://openlibrary.org${key}` : null;
};

// Librerías donde comprar el libro. Buscalibre busca por ISBN (lleva a esa edición); las demás
// por título y autor, porque un mismo libro tiene muchas ediciones con ISBN distintos.
export const storeLinks = (book) => {
  const words = `${book.title} ${book.author}`.trim();
  const slug = words.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const q = encodeURIComponent(words);
  return [
    { name: 'Buscalibre', url: `https://www.buscalibre.com.ar/libros/search?q=${book.isbn ? book.isbn : q}`, byIsbn: Boolean(book.isbn) },
    { name: 'Yenny - El Ateneo', url: `https://www.yenny-elateneo.com/search/?q=${q}` },
    { name: 'Cúspide', url: `https://cuspide.com/?s=${q}&post_type=product` },
    { name: 'Mercado Libre', url: `https://listado.mercadolibre.com.ar/${slug}` },
  ];
};
