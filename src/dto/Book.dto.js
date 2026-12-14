import path from 'path';
import { coverUrl, genreLabel } from '../utils/bookCatalog.js';

// Las portadas viejas se guardaban con la ruta del disco del servidor
// (ej. ".../src/utils/../public/img/123-tapa.jpg"). Se convierten a la URL pública /img/123-tapa.jpg.
const toPublicCover = (cover) => {
  if (!cover) return '';
  if (cover.startsWith('/img/') || /^https?:\/\//.test(cover)) return cover;
  if (/[\\/]public[\\/]img[\\/]/.test(cover)) return `/img/${path.basename(cover.replace(/\\/g, '/'))}`;
  return cover;
};

export default class BookDTO {
  // extras: campos ya validados por readBookExtras (ISBN, editorial, Open Library, géneros).
  static getBookInputFrom(book, extras = {}) {
    return {
      title: book.title || '',
      author: book.author || '',
      publishedYear: Number(book.publishedYear),
      cover: book.cover || '',
      available: true,
      ...extras,
    };
  }

  static getPublicFrom(book) {
    const plain = typeof book.toObject === 'function' ? book.toObject() : book;
    // No se expone para quién está apartado ni quién lo solicitó: solo si lo está y hasta cuándo.
    const { heldFor, heldUntil, requestedBy, ...rest } = plain;
    const held = Boolean(heldFor && heldUntil && new Date(heldUntil) > new Date());
    const cover = toPublicCover(plain.cover);
    return {
      ...rest,
      cover,
      // Portada a mostrar: la subida al panel y, si no hay, la de Open Library.
      coverSrc: cover || coverUrl(plain.coverId, 'M'),
      coverLarge: cover || coverUrl(plain.coverId, 'L'),
      genres: plain.genres ?? [],
      genreList: (plain.genres ?? []).map((id) => ({ id, label: genreLabel(id) })),
      held,
      heldUntil: held ? heldUntil : null,
      requested: Boolean(requestedBy) && !plain.available,
    };
  }
}
