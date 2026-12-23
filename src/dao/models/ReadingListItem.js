import mongoose from 'mongoose';

// Un libro en la lista "Para leer después" de un lector. seenAvailable es lo que el lector ya
// sabe: si el libro se podía pedir cuando lo guardó o cuando le avisamos por última vez. Así el
// aviso sale solo cuando un libro ocupado queda libre.
const schema = new mongoose.Schema({
  user: { type: mongoose.SchemaTypes.ObjectId, ref: 'Users', required: true },
  book: { type: mongoose.SchemaTypes.ObjectId, ref: 'Books', required: true },
  notify: { type: Boolean, default: true },
  seenAvailable: { type: Boolean, required: true },
}, { timestamps: true });

// Un libro una vez por lector; la lista se lee del más nuevo al más viejo.
schema.index({ user: 1, book: 1 }, { unique: true });
schema.index({ user: 1, createdAt: -1 });
// Al borrar un libro se borran sus entradas; el barrido de avisos recorre solo las que avisan.
schema.index({ book: 1 });
schema.index({ notify: 1 }, { partialFilterExpression: { notify: true } });

export default mongoose.model('ReadingList', schema);
