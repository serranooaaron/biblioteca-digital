import express from 'express';
import mongoose from 'mongoose';
import cookieParser from 'cookie-parser';
import swaggerJSDoc from 'swagger-jsdoc';
import swaggerUIExpress from 'swagger-ui-express';
import dotenv from 'dotenv';
import multer from 'multer';
import { engine } from 'express-handlebars';

import usersRouter from './routes/users.router.js';
import booksRouter from './routes/books.router.js';
import chatRouter from './routes/chat.router.js';
import contactRouter from './routes/contact.router.js';
import loansRouter from './routes/loans.router.js';
import loanRequestsRouter from './routes/loanRequests.router.js';
import reservationsRouter from './routes/reservations.router.js';
import readingListRouter from './routes/readingList.router.js';
import sessionsRouter from './routes/sessions.router.js';
import viewsRouter from './routes/views.router.js';
import helpers from './utils/handlebars.js';
import { attachUser } from './middlewares/auth.js';
import securityHeaders from './middlewares/securityHeaders.js';
import { getJwtSecret } from './utils/auth.js';
import { dbOptions } from './utils/db.js';
import { sendDueReminders } from './utils/loanReminders.js';
import { expireLoanRequests } from './utils/loanRequests.js';
import { sweepReadingListAlerts } from './utils/readingList.js';
import __dirname from './utils/index.js';

dotenv.config({ quiet: true });
mongoose.set('strictQuery', true);
// Un objeto con operadores ($ne, $gt...) que llegue desde el cliente dentro de un filtro se toma como valor literal.
mongoose.set('sanitizeFilter', true);

const app = express();
const PORT = process.env.PORT || 8081;
const isTest = process.env.NODE_ENV === 'test' || process.env.npm_lifecycle_event === 'test';

const swaggerOptions = {
  definition: {
    openapi: '3.0.1',
    info: {
      title: 'Biblioteca Digital API',
      description: 'API para gestionar un catálogo digital, usuarios y préstamos',
      version: '1.0.0',
    },
  },
  apis: ['src/docs/**/*.yaml'],
};

// Antes que cualquier ruta, así también cubren la documentación y los archivos públicos.
app.use(securityHeaders);

const specs = swaggerJSDoc(swaggerOptions);
app.use('/docs', swaggerUIExpress.serve, swaggerUIExpress.setup(specs));

app.disable('x-powered-by');
// Detrás del proxy de la plataforma (Render), req.ip sería siempre la IP del proxy:
// TRUST_PROXY indica cuántos saltos de proxy creer para leer la IP real del visitante.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
// Archivos públicos: estilos, scripts del navegador y portadas subidas (/img/<archivo>).
app.use(express.static(`${__dirname}/../public`));
app.use(attachUser);

app.engine('handlebars', engine({ helpers }));
app.set('view engine', 'handlebars');
app.set('views', `${__dirname}/../views`);

// Chequeo de salud para la plataforma de deploy: liviano y sin datos internos.
app.get('/api/health', (req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).send({ status: ready ? 'ok' : 'unavailable' });
});

app.use('/api/chat', chatRouter);
app.use('/api/users', usersRouter);
app.use('/api/books', booksRouter);
app.use('/api/loans', loansRouter);
app.use('/api/loan-requests', loanRequestsRouter);
app.use('/api/reservations', reservationsRouter);
app.use('/api/reading-list', readingListRouter);
app.use('/api/sessions', sessionsRouter);
app.use('/api/contact', contactRouter);

app.use('/api', (req, res) => res.status(404).send({ status: 'error', error: 'Ruta no encontrada' }));
app.use('/', viewsRouter);
app.use((req, res) => res.status(404).render('error', { title: 'No encontrado', code: 404, message: 'La página que buscas no existe.' }));

// Manejador de errores: ids inválidos, archivos rechazados y cualquier error inesperado.
// Las rutas de la API responden JSON; las vistas, una página de error.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  let status = 500;
  let message = 'Error interno del servidor';
  if (err instanceof multer.MulterError) {
    status = 400;
    message = err.code === 'LIMIT_FILE_SIZE' ? 'La portada no puede superar 2 MB' : 'Archivo inválido';
  } else if (err.status === 400) {
    status = 400;
    message = err.message;
  } else if (err.name === 'CastError') {
    status = 404;
    message = 'Recurso no encontrado';
  } else if (err.name === 'ValidationError') {
    status = 400;
    message = 'Datos inválidos';
  } else if (!isTest) {
    console.error(err);
  }
  if (req.originalUrl.startsWith('/api/')) return res.status(status).send({ status: 'error', error: message });
  return res.status(status).render('error', { title: 'Error', code: status, message });
});

if (!isTest) {
  getJwtSecret(); // Falla al arrancar si falta JWT_SECRET, en lugar de fallar en el primer login.
  const connected = mongoose.connect(process.env.MONGO_URL || 'mongodb://localhost:27017', dbOptions());
  const server = app.listen(PORT, () => console.log(`Listening on ${PORT}`));

  // Recordatorios de devolución: apenas se conecta la base y después cada hora.
  // unref: el temporizador no impide apagar el proceso.
  // Las solicitudes de préstamo sin respuesta vencen en el mismo ciclo (y también al abrir cualquier página).
  const remind = () => {
    sendDueReminders().catch((error) => console.error(`Recordatorios de préstamos: ${error.message}`));
    expireLoanRequests().catch((error) => console.error(`Vencimiento de solicitudes: ${error.message}`));
    // Libros de "Para leer después" que quedaron libres: un email por lector, como mucho cada 12 horas.
    sweepReadingListAlerts().catch((error) => console.error(`Avisos de la lista para leer: ${error.message}`));
  };
  connected.then(() => {
    remind();
    setInterval(remind, 60 * 60 * 1000).unref();
  });

  // Apagado ordenado: en un contenedor, Node ignora estas señales si nadie las atiende
  // y la plataforma termina matando el proceso a la fuerza.
  const shutdown = () => {
    server.close(async () => {
      await mongoose.disconnect();
      process.exit(0);
    });
    server.closeIdleConnections();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

export default app;
