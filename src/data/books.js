// Catálogo inicial: lo usan `npm run seed` (Atlas) y el modo de desarrollo en memoria.
// ISBN, editorial, portada y obra/edición salen de Open Library (01/12/2026); los géneros se
// eligieron a mano. Sin portada, se muestra una tapa generada a partir del título y el autor.
const books = [
  { title: 'Clean Code', author: 'Robert C. Martin', publishedYear: 2008, isbn: '9780132350884', publisher: 'Prentice Hall', coverId: 15126503, openLibraryWork: '/works/OL17618370W', openLibraryEdition: '/books/OL26222911M', genres: ['programacion'] },
  { title: 'The Pragmatic Programmer', author: 'Andrew Hunt y David Thomas', publishedYear: 1999, isbn: '9780201616224', publisher: 'Addison-Wesley', coverId: 15136784, openLibraryWork: '/works/OL5748544W', openLibraryEdition: '/books/OL7408140M', genres: ['programacion'] },
  { title: 'Refactoring', author: 'Martin Fowler', publishedYear: 1999, isbn: '9780201485677', publisher: 'Addison-Wesley Professional', coverId: 7087623, openLibraryWork: '/works/OL16551230W', openLibraryEdition: '/books/OL25241157M', genres: ['programacion'] },
  { title: 'Design Patterns', author: 'Erich Gamma y otros', publishedYear: 1994, isbn: '9780201633610', publisher: 'Addison-Wesley Professional', coverId: 10827044, openLibraryWork: '/works/OL6030812W', openLibraryEdition: '/books/OL7408317M', genres: ['programacion'] },
  { title: 'Eloquent JavaScript', author: 'Marijn Haverbeke', publishedYear: 2011, coverId: 12995869, openLibraryWork: '/works/OL15444205W', openLibraryEdition: '/books/OL40274783M', genres: ['programacion'] },
  { title: 'Python Crash Course', author: 'Eric Matthes', publishedYear: 2015, isbn: '9781593277406', publisher: 'No Starch Press', coverId: 8245395, openLibraryWork: '/works/OL17920482W', openLibraryEdition: '/books/OL34011705M', genres: ['programacion'] },
  { title: 'Cien años de soledad', author: 'Gabriel García Márquez', publishedYear: 1967, isbn: '9786070714863', publisher: 'Diana', coverId: 12808734, openLibraryWork: '/works/OL274505W', openLibraryEdition: '/books/OL38570141M', genres: ['novela', 'literatura-latinoamericana', 'clasicos'] },
  { title: 'Rayuela', author: 'Julio Cortázar', publishedYear: 1963, isbn: '9789681902001', publisher: 'Alfaguara', coverId: 15103307, openLibraryWork: '/works/OL14860424W', openLibraryEdition: '/books/OL47684105M', genres: ['novela', 'literatura-latinoamericana', 'clasicos'] },
  { title: 'Ficciones', author: 'Jorge Luis Borges', publishedYear: 1944, isbn: '9789500428446', publisher: 'Emecé', coverId: 14553265, openLibraryWork: '/works/OL110971W', openLibraryEdition: '/books/OL47800257M', genres: ['cuentos', 'literatura-latinoamericana', 'clasicos'] },
  { title: 'El Aleph', author: 'Jorge Luis Borges', publishedYear: 1949, isbn: '9788495594112', publisher: 'Sol 90', coverId: 14826417, openLibraryWork: '/works/OL110969W', openLibraryEdition: '/books/OL37789016M', genres: ['cuentos', 'literatura-latinoamericana', 'clasicos'] },
  { title: 'Dune', author: 'Frank Herbert', publishedYear: 1965, isbn: '9788466363402', publisher: 'Penguin Random House Grupo Editorial', coverId: 15278237, openLibraryWork: '/works/OL893414W', openLibraryEdition: '/books/OL50732450M', genres: ['novela', 'ciencia-ficcion'] },
  { title: '1984', author: 'George Orwell', publishedYear: 1949, isbn: '9788419260154', publisher: 'Nova', coverId: 15256133, openLibraryWork: '/works/OL1168083W', openLibraryEdition: '/books/OL48275650M', genres: ['novela', 'ciencia-ficcion', 'distopia', 'clasicos'] },
  { title: 'Fahrenheit 451', author: 'Ray Bradbury', publishedYear: 1953, isbn: '9788401421105', publisher: 'Plaza & Janés', coverId: 10720584, openLibraryWork: '/works/OL103123W', openLibraryEdition: '/books/OL32062901M', genres: ['novela', 'ciencia-ficcion', 'distopia'] },
  { title: 'El principito', author: 'Antoine de Saint-Exupéry', publishedYear: 1943, isbn: '9788418797453', publisher: 'Salamandra Infantil y Juvenil', coverId: 15108349, openLibraryWork: '/works/OL34766796W', openLibraryEdition: '/books/OL47134281M', genres: ['infantil', 'clasicos'] },
];

export default books;
