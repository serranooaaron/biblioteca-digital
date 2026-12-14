import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  title: { type: String, required: true },
  author: { type: String, required: true },
  publishedYear: { type: Number, required: true },
  available: { type: Boolean, default: true },
  borrower: { type: mongoose.SchemaTypes.ObjectId, ref: 'Users' },
  cover: String,
  // Datos de la edición que tiene la biblioteca, completados a mano o desde Open Library.
  isbn: { type: String, default: null },
  publisher: { type: String, default: null },
  // Portada de Open Library (número de portada) y obra/edición, para el link de cortesía.
  // Una portada subida desde el panel (cover) tiene prioridad sobre esta.
  coverId: { type: Number, default: null },
  openLibraryWork: { type: String, default: null },
  openLibraryEdition: { type: String, default: null },
  genres: { type: [String], default: [] },
  // Se recalculan con cada reseña, así el catálogo no agrega todas las reseñas en cada listado.
  ratingAvg: { type: Number, default: 0 },
  ratingCount: { type: Number, default: 0 },
  // Al devolverse un libro con lista de espera queda apartado para el primero de la lista hasta esta fecha.
  heldFor: { type: mongoose.SchemaTypes.ObjectId, ref: 'Users', default: null },
  heldUntil: { type: Date, default: null },
  // Lector con una solicitud de préstamo pendiente: mientras espera el OK, el libro no está
  // disponible para nadie más (se puede reservar, como uno prestado).
  requestedBy: { type: mongoose.SchemaTypes.ObjectId, ref: 'Users', default: null },
});

// Para encontrar rápido los apartados vencidos y los que esperan a un lector.
schema.index({ heldUntil: 1 }, { sparse: true });
schema.index({ heldFor: 1 }, { sparse: true });
// Filtro del catálogo por género.
schema.index({ genres: 1 });

export default mongoose.model('Books', schema);
