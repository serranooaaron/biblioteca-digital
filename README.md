# Biblioteca Digital

[![Tests](https://github.com/serranooaaron/biblioteca-digital/actions/workflows/tests.yml/badge.svg)](https://github.com/serranooaaron/biblioteca-digital/actions/workflows/tests.yml)

Aplicación web para una biblioteca: catálogo de libros, cuentas de lectores, préstamos, reservas y reseñas, con un panel para administrar todo.

Parte de la entrega final de Programación Backend III (Coderhouse, comisión 86245; el primer commit de este repo es esa entrega) y le suma interfaz web, roles y correcciones de seguridad.

## Stack

- Node.js 24 + Express 4
- Express-Handlebars (vistas) + JavaScript sin frameworks en el navegador
- MongoDB + Mongoose 6
- JWT + bcrypt + cookies `httpOnly`
- Multer para portadas
- Swagger / OpenAPI
- Mocha + Chai + Supertest (tests con MongoDB en memoria)
- Docker

## Funcionalidades

**Lectores**
- Catálogo con búsqueda por título o autor, filtro por disponibilidad y orden
- Solicitar un libro desde su tarjeta, su página o la tapa (hasta 3 libros a la vez, contando las solicitudes). El libro queda apartado hasta que la biblioteca responde; si nadie lo hace en 3 días, la solicitud vence. El lector recibe la respuesta por email
- Cada préstamo dura 14 días y se puede renovar una vez si nadie lo reservó, con aviso cuando está por vencer y cuando ya venció
- Bloqueo por atraso: quien devuelve tarde no puede pedir ni reservar durante tantos días como el atraso (hasta 30), ni mientras tenga un préstamo vencido; el personal puede levantarlo
- “Mis préstamos”: libros en su poder ordenados por vencimiento, devolución e historial
- Para leer después: el lector guarda libros y recibe un email cuando uno que estaba ocupado queda libre para pedirlo
- Reservas: si un libro está prestado, el lector se anota en la lista de espera (hasta 3 reservas). Al devolverse queda apartado 3 días para el primero de la lista, con un aviso en todas las páginas
- Página de cada libro con reseñas de 1 a 5 estrellas, solo de quienes lo tuvieron prestado

**Personal de la biblioteca** (`/admin`), según el rol:
- **Ayudante de biblioteca:** solicitudes (aprobar o rechazar con un motivo) y préstamos activos (vencimientos, registrar un préstamo a nombre de un lector y su devolución)
- **Administrador:** además, libros (alta con portada opcional, edición y borrado, apartados y lista de espera), moderación de reseñas, mensajes de contacto y dar o quitar el rol Ayudante
- **Admin dev:** además, gestión de usuarios: dar o quitar cualquier rol (es el único que nombra administradores) y borrar cuentas

Los libros sin portada se muestran con una tapa generada a partir del título.

## Seguridad

- Contraseñas con bcrypt, mínimo 8 caracteres; los usuarios se devuelven siempre sin contraseña
- Sesión con JWT en cookie `httpOnly` + `SameSite=Lax` (`Secure` en producción)
- Rutas protegidas por rol (lector, ayudante, administrador, admin dev): libros con lectura pública y escritura de administradores; solicitudes y préstamos de terceros para el personal; borrar cuentas y dar el rol Administrador, solo el admin dev
- Cada lector solo ve y devuelve sus propios préstamos
- Portadas: solo JPG/PNG/WEBP de hasta 2 MB, con nombre generado por el servidor
- Búsquedas con texto escapado en `$regex` (evita ReDoS)
- Mismo mensaje para email inexistente o contraseña incorrecta
- Límite de intentos: 5 logins fallidos por cuenta y conexión cada 15 minutos, y hasta 10 registros por conexión por hora
- Operadores de MongoDB enviados por el cliente se toman como texto (`sanitizeFilter`)
- Cabeceras de seguridad: política de contenido, protección contra clickjacking y HSTS en producción
- Errores async capturados: respuestas 400/401/403/404 en lugar de caídas o 500
- Redirección tras el login solo a rutas internas

## Ejecución local

```bash
npm install
```

**Sin base de datos (recomendado para probar):** levanta MongoDB en memoria con el catálogo, una cuenta de prueba por rol, préstamos de ejemplo en cada estado y una solicitud esperando respuesta (las contraseñas se generan en cada arranque y aparecen en la consola). Los datos se borran al cerrar.

```bash
npm run dev:memory
```

**Con MongoDB Atlas:** copia `.env.example` a `.env`, completa las variables y carga el catálogo inicial.

```bash
npm run seed
```

```bash
npm run dev
```

La app queda en http://localhost:8081 y la documentación de la API en http://localhost:8081/docs.

## Variables de entorno

| Variable | Descripción |
|---|---|
| `MONGO_URL` | Cadena de conexión de MongoDB; puede ser la que copia Atlas, sin nombre de base |
| `DB_NAME` | Opcional: nombre de la base (por defecto `biblioteca-digital`). Así varias apps pueden compartir el mismo clúster sin mezclar datos |
| `JWT_SECRET` | Clave larga y aleatoria para firmar los tokens (obligatoria) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Opcional: cuenta del admin dev que crea `npm run seed` |
| `PORT` | Puerto (por defecto 8081) |
| `NODE_ENV` | `production` activa la cookie `Secure` y HSTS |
| `TRUST_PROXY` | Saltos de proxy delante de la app (en Render, `1`) para que el límite de intentos vea la IP real |

## Tests

```bash
npm test
```

## Docker

```bash
docker build -t biblioteca-digital .
```

```bash
docker run --rm -p 8081:8081 --env-file .env biblioteca-digital
```

## Deploy en Render

El repo trae un [`render.yaml`](render.yaml): en Render, **New > Blueprint** y elegir este repositorio.

1. En MongoDB Atlas, crear un usuario con rol `readWrite` solo sobre la base `biblioteca-digital` y copiar la cadena `mongodb+srv://`.
2. Varias apps pueden usar el mismo clúster: cada una guarda en su propia base (`biblioteca-digital` en esta).
3. En Render, cargar `MONGO_URL` con esa cadena (el resto de las variables las define el Blueprint; `JWT_SECRET` se genera solo).
4. Render usa `/api/health` para saber cuándo la versión nueva está lista.

A tener en cuenta:
- En el plan gratuito el servicio se duerme tras 15 minutos sin visitas: la primera carga tarda unos segundos.
- Render no tiene IP fija en ese plan, así que Atlas queda abierto a `0.0.0.0/0`; lo compensa un usuario de mínimo privilegio con contraseña larga.
- El disco de Render se borra en cada deploy: las portadas subidas desde el panel no se conservan entre deploys.

## Vistas

| Ruta | Descripción |
|---|---|
| `/` | Inicio |
| `/catalogo` | Catálogo con búsqueda y filtros |
| `/libros/:bid` | Página del libro con reseñas, pedido y reserva |
| `/mis-prestamos` | Préstamos y reservas del lector (requiere sesión) |
| `/para-leer` | Libros guardados para leer después y sus avisos (requiere sesión) |
| `/login`, `/register` | Ingreso y registro |
| `/admin` | Panel de solicitudes, préstamos, libros, usuarios y mensajes (las pestañas dependen del rol) |

## API

| Método | Ruta | Acceso |
|---|---|---|
| `POST` | `/api/sessions/register` · `/login` · `/logout` | Público |
| `GET` | `/api/sessions/current` | Con sesión |
| `GET` | `/api/books` (`?q=`, `?available=`) | Público |
| `POST` `PUT` `DELETE` | `/api/books`, `/api/books/withcover`, `/api/books/:bid` | Administrador |
| `GET` | `/api/loans/mine` | Con sesión |
| `POST` | `/api/loan-requests/:bid` (solicitar un libro) | Con sesión y email confirmado |
| `GET` · `DELETE` | `/api/loan-requests/mine` · `/api/loan-requests/book/:bid` (cancelar) | Con sesión |
| `GET` · `PUT` | `/api/loan-requests` · `/api/loan-requests/:rid/approve` · `/:rid/reject` | Personal |
| `PUT` | `/api/loans/:lid/return` · `/api/loans/:lid/renew` | Dueño o personal |
| `GET` | `/api/loans/:lid` | Dueño o personal |
| `DELETE` | `/api/loans/blocks/:uid` (levantar el bloqueo por atraso) | Personal |
| `GET` | `/api/loans` (`?active=`, `?overdue=`) · `POST /api/loans/:uid/:bid` | Personal |
| `GET` `PUT` | `/api/users`, `/api/users/:uid` | Administrador (roles lector/ayudante) · admin dev (todos) |
| `DELETE` | `/api/users/:uid` | Admin dev |
| `GET` | `/api/books/:bid/reviews` (`?page=`, `?limit=`) | Público |
| `PUT` `DELETE` | `/api/books/:bid/reviews`, `/api/books/:bid/reviews/:rid` | Lector que lo tuvo prestado · autor o administrador |
| `GET` | `/api/reservations/mine` | Con sesión |
| `POST` `DELETE` | `/api/reservations/:bid` (anotarse o salir de la lista) | Con sesión |
| `GET` | `/api/reading-list` | Con sesión |
| `POST` `DELETE` `PATCH` | `/api/reading-list/:bid` (guardar, quitar, `{ notify }` para el aviso) | Con sesión |
| `GET` | `/api/health` | Público |

La especificación OpenAPI está en [src/docs](src/docs).
