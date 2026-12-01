// Búsqueda de libros en Open Library (https://openlibrary.org/dev/docs/api/search), con el fetch
// de Node y sin SDK ni clave. La usa el panel para completar ISBN, editorial, portada y géneros.
// lang=es hace que cada obra traiga su mejor edición en español.
import { suggestGenres } from '../utils/bookCatalog.js';

const API = 'https://openlibrary.org/search.json';
const TIMEOUT_MS = 8000;
const RESULTS = 5;
// Open Library pide identificar la aplicación en el User-Agent.
const USER_AGENT = 'BibliotecaDigital/1.0 (proyecto de portafolio)';
const FIELDS = [
  'key', 'title', 'author_name', 'first_publish_year', 'cover_i', 'subject',
  'editions', 'editions.key', 'editions.title', 'editions.isbn', 'editions.language', 'editions.cover_i', 'editions.publisher', 'editions.publish_date',
].join(',');

export class LookupError extends Error {
  constructor(message) {
    super(message);
    this.status = 502;
  }
}

// Prefiere el ISBN-13 y, si no hay, el ISBN-10.
const pickIsbn = (isbns = []) => isbns.find((isbn) => /^\d{13}$/.test(isbn)) ?? isbns.find((isbn) => /^\d{9}[\dX]$/i.test(isbn)) ?? null;
const yearOf = (dates = []) => Number(String(dates[0] ?? '').match(/\d{4}/)?.[0]) || null;

// Convierte una obra de Open Library en lo que muestra y guarda el panel.
export const toCandidate = (work) => {
  const edition = work.editions?.docs?.[0] ?? null;
  return {
    title: edition?.title || work.title,
    authors: work.author_name ?? [],
    firstYear: work.first_publish_year ?? null,
    openLibraryWork: work.key ?? null,
    openLibraryEdition: edition?.key ?? null,
    coverId: edition?.cover_i ?? work.cover_i ?? null,
    isbn: pickIsbn(edition?.isbn),
    publisher: edition?.publisher?.[0] ?? null,
    editionYear: yearOf(edition?.publish_date),
    spanish: Boolean(edition?.language?.includes('spa')),
    genres: suggestGenres(work.subject),
  };
};

const search = async ({ title, author }) => {
  const params = new URLSearchParams({ title, limit: String(RESULTS), fields: FIELDS, lang: 'es' });
  if (author) params.set('author', author);
  let response;
  try {
    response = await fetch(`${API}?${params}`, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new LookupError('Open Library no respondió. Prueba de nuevo en un momento.');
  }
  if (!response.ok) throw new LookupError(`Open Library respondió ${response.status}. Prueba de nuevo en un momento.`);
  const data = await response.json().catch(() => ({}));
  // A veces dos obras comparten la misma edición: se muestra una sola vez.
  const seen = new Set();
  return (data.docs ?? []).map(toCandidate).filter((candidate) => {
    const key = candidate.openLibraryEdition ?? candidate.openLibraryWork;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, RESULTS);
};

// En un objeto para que los tests puedan reemplazar la búsqueda sin salir a internet.
export const openLibrary = { search };
