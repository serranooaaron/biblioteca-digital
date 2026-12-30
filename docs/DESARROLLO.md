# Desarrollo de Biblioteca Digital

Qué tiene cada parte de la biblioteca, cómo funciona por dentro y por qué está hecha así. Lo más nuevo va primero.
Para instalar y ejecutar el proyecto, ver el [README](../README.md). Para ramas y pull requests, ver [CONTRIBUTING.md](../CONTRIBUTING.md).

---

## Mongoose 9.13.6, minimatch 11.0.13 y semver 7.8.6 (29/12/2026)

### Qué cambió

- `mongoose` pasó de `9.13.2` a `9.13.6`, fijada en `package.json`. El driver `mongodb` sigue en `7.9.1`.
- `minimatch`, dentro de `express-handlebars`, pasó de `11.0.9` a `11.0.13` en el bloque `overrides`. `glob` y `brace-expansion` no cambian.
- `semver`, que usa `jsonwebtoken`, pasó de `7.8.5` a `7.8.6` en `package-lock.json`.
- No cambia código de la biblioteca.

### Por qué

- **Mongoose:** aviso [GHSA-5cx5-32j5-vrmm](https://github.com/advisories/GHSA-5cx5-32j5-vrmm), corregido en `9.13.5`. Si una app pasa un objeto del visitante como opciones de una consulta, una clave `__proto__` podía colar opciones, por ejemplo para devolver campos marcados `select: false`. La biblioteca no llama a los métodos afectados (`setOptions`, `tailable` y `option`) con datos de un pedido.
- **minimatch:** aviso [GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w), corregido en `11.0.10`. `express-handlebars` la usa con las rutas de las plantillas, no con texto de los visitantes.
- **semver:** aviso [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6), un rango de versiones armado a propósito podía trabar el proceso. `jsonwebtoken` solo la usa para comparar la versión de Node con rangos fijos.
- **Por qué estas versiones:** todas tienen dos semanas o más publicadas. Mongoose `9.13.7` y `9.14` salieron hace menos de una semana.

### Límite conocido

`minimatch` `11.0.13` tiene otro aviso, [GHSA-p9q2-3w37-w9wr](https://github.com/advisories/GHSA-p9q2-3w37-w9wr): un patrón armado a propósito puede trabar el proceso. Se corrige en `11.0.25`, publicada el 25/12/2026 y que además pide versiones más nuevas de `brace-expansion` y `@isaacs/nonrecursive-glob-match`. Para explotarlo hay que elegir el patrón, y acá los patrones son fijos. Hasta subir esa versión, `npm audit --omit=dev` lo muestra como moderado.

### Tests

- Suite completa sobre `mongodb-memory-server`: 293 tests en verde, incluido `test/security.test.js` con los operadores rechazados por `sanitizeFilter`.

---

## El día de la biblioteca (30/12/2026)

### Qué cambió

El último día para devolver un libro vale hasta la medianoche de Argentina. Antes terminaba a las 21:00: quien devolvía a las 21:30 figuraba con un día de atraso y quedaba bloqueado. Lo mismo pasaba con el final de los bloqueos, de los apartados y de las solicitudes, y con los recordatorios.

### Piezas

| Pieza | Dónde | Qué hace |
|---|---|---|
| `endOfDay(desde, días)` | `src/utils/libraryDay.js` | Último instante del día que cae tantos días después |
| `daysBetween(desde, hasta)` | `src/utils/libraryDay.js` | Días de calendario entre dos momentos |
| `dayFormat(opciones)` | `src/utils/libraryDay.js` | Formato de fecha en español con el día de acá |

Las usan los préstamos y sus renovaciones (`loans.js`), los bloqueos (`penalties.js`), los apartados (`reservations.js`), las solicitudes (`loanRequests.js`), los recordatorios (`loanReminders.js`), los emails (`libraryEmails.js`), las vistas (`handlebars.js`) y los datos de ejemplo (`seeders.js`).

### Cómo funciona

1. El servidor de producción usa UTC, tres horas más que Argentina. `setHours` y `getDate` trabajan con la hora del servidor, así que "el final del día" caía a las 20:59 de acá.
2. `libraryDay.js` pide el día y la diferencia horaria a `Intl` con la zona `America/Argentina/Buenos_Aires`. El resultado es el mismo en cualquier servidor.
3. El final de un día es la medianoche siguiente menos un milisegundo.

### Por qué así

- **Un solo módulo:** la misma cuenta estaba repetida en cinco archivos y el formato de fecha en otros cinco. Corregir solo el vencimiento habría hecho que las páginas mostraran un día de más.
- **Zona escrita en el código y no en una variable del servidor (`TZ`):** el resultado no depende de cómo esté configurado Render ni la computadora de quien prueba.
- **`Intl` y no restar tres horas:** si Argentina vuelve a cambiar la hora en verano, no hay que tocar nada.

### Datos que ya estaban guardados

No hace falta migrarlos. Un vencimiento viejo (20:59 de acá) cae en el día correcto, y el atraso se cuenta por día. Los apartados, las solicitudes y los bloqueos que estaban vigentes terminan a las 20:59 de su último día, como cuando se crearon.

### Tests

`test/libraryDay.test.js` (8), con horarios fijos: devolución durante todo el último día, comienzo del atraso, préstamos guardados con el vencimiento anterior, plazos pedidos a la noche, fin de año y año bisiesto, fechas que se muestran, bloqueo y recordatorio. Para probar con la hora de producción: `TZ=UTC npm test`.

---

## Destino después de ingresar (29/12/2026)

### Qué cambió

Un enlace al ingreso con el destino escrito de cierta forma (`/login?next=/\sitio.com`) llevaba a otro sitio después de poner la contraseña. Ahora solo se vuelve a páginas propias; con cualquier otro destino se va a `/catalogo`.

### Piezas

| Pieza | Dónde | Qué hace |
|---|---|---|
| `safeNext` | `src/utils/nextPath.js` | Devuelve el destino si es una página de este sitio, o el de reemplazo |
| Ingreso y registro | `src/routes/views.router.js` | La usan para el formulario (`data-next`) y para redirigir a quien ya tiene la sesión iniciada |

### Cómo funciona

1. El destino tiene que ser un texto que empiece con `/`, sin barras invertidas ni caracteres de control.
2. Se resuelve con `URL`, que sigue las mismas reglas que el navegador, contra una dirección inventada. Si el origen cambió, el destino era de otro sitio.
3. Se devuelve el texto tal como llegó, con sus filtros y tildes.

### Por qué así

- **Mirar las primeras letras no alcanzaba:** antes se pedía que empezara con `/` y no con `//`. El navegador toma `\` como `/` y saltea tabulaciones y saltos de línea, así que `/\sitio.com` termina siendo `//sitio.com`, otro sitio.
- **Importa aunque no se robe nada en el momento:** el enlace empieza en nuestra dirección y la persona acaba de ingresar. Una copia de la página que diga "contraseña incorrecta" se la puede sacar.
- **Se rechaza en vez de corregir:** las páginas propias siempre llegan bien codificadas, así que un destino raro no es de un uso normal.

### Tests

`test/nextPath.test.js` (15): doce formas de apuntar a otro sitio, en el ingreso, en el registro y con la sesión iniciada; páginas propias con filtros y tildes; y destinos vacíos, repetidos o que no son texto.

---

## Bloqueo por atraso (23/12/2026)

### Qué cambió

- Quien devuelve un libro tarde no puede pedir ni reservar libros durante tantos días como días de atraso tuvo, con un máximo de 30. Mientras tenga un préstamo vencido sin devolver, tampoco.
- Al devolver tarde, el aviso dice cuántos días de atraso hubo y hasta cuándo dura el bloqueo. Mientras dura, todas las páginas muestran un aviso, y "Solicitar" y "Reservar" quedan deshabilitados con el motivo (también la acción de la tapa y una reserva lista en "Mis préstamos").
- En la pestaña Préstamos del panel, el personal ve los lectores bloqueados, con hasta cuándo y por qué, y puede levantar el bloqueo. Al registrar un préstamo en el mostrador, los bloqueados aparecen marcados y el préstamo se rechaza hasta levantar el bloqueo.

### Piezas

| Pieza | Dónde | Qué hace |
|---|---|---|
| `blockedUntil`, `blockedReason` | `src/dao/models/User.js` | Hasta cuándo dura el bloqueo y por qué |
| Reglas | `src/utils/penalties.js` | `lateDays`, `applyLateReturn`, `borrowBlock`, `activeBlock`, `liftBlock`, `blockedReaders` |
| Devolución | `returnLoan` en `src/controllers/loans.controller.js` | Aplica el bloqueo y lo informa en la respuesta |
| Controles | `createRequest`, `reserveBook` y el préstamo del mostrador | Rechazan con el motivo de `borrowBlock` |
| API | `DELETE /api/loans/blocks/:uid` | El personal levanta el bloqueo |
| Vistas | `layouts/main.handlebars`, `partials/bookActions.handlebars`, `partials/coverAction.handlebars`, `admin.handlebars` | Aviso, botones deshabilitados y lista del personal |

### Cómo funciona

1. **Días de atraso:** se cuentan por días de calendario con la misma regla del vencimiento (`loanStatus`). Devolverlo el día que vence no es atraso.
2. **Al devolver** (lo haga el lector o el personal): si hubo atraso, el bloqueo termina al final del día número `min(días, 30)` desde la devolución. El `updateOne` es condicional: si el lector ya tenía un bloqueo que termina después, no se acorta.
3. **Al pedir o reservar,** `borrowBlock` devuelve el motivo si hay un bloqueo vigente o un préstamo vencido sin devolver. La API responde 403 con ese texto; el préstamo del mostrador, 409.
4. **El bloqueo vence solo:** no hay que borrarlo, se compara con la fecha actual. El personal lo puede levantar antes.

### Por qué así

- **Días por días, con tope:** es proporcional y fácil de explicar. El tope evita que un olvido largo deje a alguien fuera por meses.
- **El préstamo vencido también bloquea:** si no, alguien con un libro atrasado podría seguir pidiendo; el bloqueo recién empezaría al devolverlo.
- **Lo que ya tiene no cambia:** el lector puede devolver y renovar lo que tiene en las manos (la renovación ya se negaba con el préstamo vencido).
- **Lo puede levantar el personal,** no solo un administrador: es quien atiende los préstamos y conoce el motivo del atraso.

### Tests

`test/penalties.test.js` (12): bloqueo por días de atraso y su mensaje, devolución a tiempo, tope de 30 días y bloqueo más largo que no se acorta, devolución registrada por el personal, rechazo al solicitar, reservar y en el mostrador, préstamo vencido sin devolver, bloqueo vencido, levantar el bloqueo (permisos y repetido), el aviso y los botones deshabilitados, la lista del panel, y el conteo de días.

---

## Para leer después (23/12/2026)

### Qué cambió

- Cada libro del catálogo tiene un marcador sobre la tapa, y la página del libro un botón "Guardar para leer después". Sin sesión, llevan al ingreso y vuelven a la misma página.
- "Para leer después" (`/para-leer`, en el menú de la cuenta) lista los libros guardados con lo que se puede hacer con cada uno (solicitar, reservar, salir de la lista), una casilla para el aviso y "Quitar de la lista".
- Con el aviso prendido, la biblioteca manda un email cuando un libro guardado que estaba ocupado (prestado, solicitado o apartado para otro lector) queda libre para pedirlo.

### Piezas

| Pieza | Dónde | Qué hace |
|---|---|---|
| Modelo `ReadingList` | `src/dao/models/ReadingListItem.js` | Lector, libro, `notify` y `seenAvailable` (lo que el lector ya sabe). Índice único `{ user, book }` |
| `readingListNotifiedAt` | `src/dao/models/User.js` | Último email de la lista |
| Reglas | `src/utils/readingList.js` | `addToList`, `removeFromList`, `setNotify`, `listOf`, `savedIdsOf`, `isFreeForAll`, `removeBookFromLists` y `sweepReadingListAlerts` |
| API | `src/routes/readingList.router.js` | `GET /api/reading-list`, `POST`/`DELETE`/`PATCH /api/reading-list/:bid`, todo con sesión. Swagger en `src/docs/readingList/` |
| Email | `readingListEmail` en `src/utils/libraryEmails.js` | Un email por lector con todos los libros que quedaron libres (hasta diez) |
| Vistas | `partials/saveButton.handlebars`, `readingList.handlebars` | Marcador (tapa) y botón (página del libro); la lista |
| Navegador | `src/public/js/app.js`, `src/public/js/readingList.js` | Guardar y quitar en cualquier página; aviso y quitar en la lista |

### Cómo funciona

1. **Libre para cualquiera** (`isFreeForAll`): el libro está disponible y no está apartado para nadie. Un libro apartado para el primero de la lista de espera no cuenta como libre para los demás.
2. **Guardar:** se anota si en ese momento estaba libre (`seenAvailable`). Guardar dos veces no cambia nada, y dos clics a la vez quedan en un solo documento por el índice único. El tope es de 50 libros.
3. **Avisos:** el barrido corre cada hora con los recordatorios de préstamos (`src/app.js`). Recorre las entradas con aviso:
   - libro libre y `seenAvailable: false`: hay que avisar;
   - libro ocupado y `seenAvailable: true`: solo se anota, así la vuelta se avisa.
4. **Un email por lector:** antes de mandarlo se reserva el envío con un `updateOne` condicional sobre `readingListNotifiedAt`, así dos barridos a la vez no mandan dos emails. Si sale, las entradas pasan a `seenAvailable: true`; si falla, se devuelve `readingListNotifiedAt` y el aviso sale en la vuelta siguiente.
5. **Prender el aviso de nuevo** toma el libro como está en ese momento: no se avisa lo que pasó con el aviso apagado.

### Por qué así

- **Barrido y no eventos:** un libro se libera por varios caminos (devolución, solicitud rechazada, vencida o cancelada, apartado que nadie retiró). Comparar con lo que el lector ya sabe los cubre a todos sin tocar cada uno.
- **No reemplaza a la reserva:** guardar no aparta el libro. Si el lector lo quiere apenas se devuelva, se anota en la lista de espera; la lista para leer después es para enterarse sin comprometerse. La ayuda lo explica.
- **Un email cada 12 horas como mucho** y solo con el email confirmado.
- **Al borrar un libro** se borran sus entradas; una que quedó huérfana por otro camino se limpia al abrir la lista.

### Accesibilidad y celular

- El marcador es un `<button>` con `aria-pressed` y nombre fijo ("Guardar para leer después: Rayuela"), de 44 × 44 px, por encima de la acción que aparece con el mouse sobre la tapa. No se deshabilita mientras espera, para no perder el foco del teclado.
- En la lista, cada casilla y cada "Quitar" nombran su libro para el lector de pantalla, y al quitar uno el foco pasa al siguiente.

### Tests

`test/readingList.test.js` (25): permisos sin sesión y entre lectores, guardar dos veces y a la vez, ids inválidos y operadores, tope, quitar, libros borrados, el aviso (solo `true` o `false`, prenderlo de nuevo), los emails (libro que queda libre, apartado para otro y apartado vencido, libro guardado libre que se ocupa y vuelve, varios en un email, aviso apagado, email sin confirmar, 12 horas, email que falla, dos barridos a la vez, cuentas sin el campo nuevo, escapado) y las vistas (marcadores en el catálogo, página del libro, la lista con escapado y vacía).

---

## Limpieza de bases en memoria abandonadas (15/12/2026)

### Qué cambió

- `npm run dev:memory` y `npm test` ya no dejan basura en el disco cuando se cortan a la mitad. Antes, cada corrida interrumpida dejaba una carpeta `mongo-mem-*` de unos 200 MB en la carpeta temporal del sistema; se habían juntado más de 6 GB.
- Al arrancar, `dev:memory` avisa cuántas bases abandonadas borró.

### Piezas

| Pieza | Dónde | Qué hace |
|---|---|---|
| `limpiarBasesAbandonadas()` | `scripts/mongo-memoria.js` | Recorre la carpeta temporal y borra las `mongo-mem-*` cuyo `mongod` ya no corre |
| `iniciarMongoEnMemoria()` | `scripts/mongo-memoria.js` | Limpia y después levanta la instancia nueva; la usa `dev-memory.js` |
| Limpieza antes de los tests | `test/setup.js` (cargado desde `.mocharc.json`) | Cada archivo de tests levanta su propia base: la limpieza corre una sola vez, antes de todos |
| Cierre único | `scripts/dev-memory.js` | Un segundo Ctrl+C no vuelve a ejecutar el cierre |

### Cómo funciona

1. `mongodb-memory-server` crea una carpeta temporal por instancia y la borra en `mongod.stop()`. Si el proceso de Node muere antes (Ctrl+C que npm corta sin esperar, una terminal cerrada, un `taskkill`), el `stop()` nunca corre y la carpeta queda.
2. Mientras corre, `mongod` escribe su PID en `mongod.lock` dentro de esa carpeta, y lo vacía al cerrarse bien.
3. Antes de levantar una base nueva, `limpiarBasesAbandonadas()` mira cada carpeta `mongo-mem-*`:
   - si el lock tiene un PID y ese proceso existe (`process.kill(pid, 0)`), la base está en uso y no se toca;
   - si el lock no se puede leer, también se deja (en Windows un archivo bloqueado es señal de que algo lo usa);
   - si no hay PID (lock vacío o inexistente) y la carpeta tiene más de 10 minutos, se borra; si es más nueva, puede estar arrancando y se deja.
4. Los errores al borrar se ignoran: lo que no se pudo borrar queda para la próxima vez.

### Por qué así

- **El cierre ordenado no alcanza:** los manejadores de `SIGINT` ya existían, pero en Windows no siempre llegan a correr. Limpiar al arrancar cubre todos los casos, también un proceso matado a la fuerza.
- **Por PID y no por antigüedad:** una corrida de tests de otra app (o la tienda en paralelo) puede tener su base abierta hace horas. Solo se borra lo que no tiene un proceso vivo detrás.
- **Sin dependencias nuevas:** son unas líneas con `node:fs`.

### Tests

`test/mongoMemoria.test.js` arma carpetas falsas en un directorio temporal propio: borra la de un PID que ya terminó y respeta la del proceso actual, borra las viejas sin PID y deja la que recién arranca, no toca carpetas con otro nombre y no falla si la carpeta no existe. Además se probó a mano matando con `taskkill /F` un proceso con su base levantada: la carpeta quedó y la limpieza siguiente la borró.

---

## Emails con el formato de la biblioteca (15/12/2026)

### Qué cambió

- Los nueve emails de la biblioteca salen con la identidad del sitio:
  - para los lectores: confirmar el email, crear una contraseña nueva, reserva lista, préstamo por vencer, préstamo vencido y la respuesta a una solicitud (aprobada, rechazada o vencida);
  - para el personal: el aviso de un mensaje nuevo del formulario de contacto.
- Cada uno tiene la franja en tinta con "Biblioteca *Digital*" en serif (el "Digital" en dorado), una línea dorada, una etiqueta de estado con color ("Reserva lista", "Vence pronto", "Préstamo vencido", "Solicitud no aprobada"), un título en serif, una caja con los datos para guardar (libro, vencimiento, motivo) y un botón verde para ir a "Mis préstamos", al libro o a los mensajes del panel.
- El aviso de contacto cita el mensaje con sus saltos de línea y lleva un botón directo a la pestaña Mensajes del panel. "Responder" en el cliente de correo le sigue escribiendo a quien consultó.
- `npm run emails:preview` escribe todos los emails con datos de ejemplo en `.emails/` (fuera del repo) para revisarlos en el navegador sin mandar nada.

### Piezas

| Archivo | Qué hace |
|---|---|
| `src/utils/emailLayout.js` | `renderEmail`: recibe el contenido como datos (etiqueta, título, saludo, párrafos, caja, cita, botón, aclaración) y devuelve `{ html, text }` |
| `src/utils/libraryEmails.js` | `holdReadyEmail`, `dueReminderEmail`, `requestDecisionEmail`: asunto y contenido sin tocar la base; los `send…` de siempre los envían |
| `src/utils/emailVerification.js`, `src/utils/passwordReset.js`, `src/utils/contact.js` | `verificationEmail`, `resetEmail`, `contactTeamEmail`, con el mismo patrón |
| `scripts/preview-emails.js` | Llama a los armados con datos de ejemplo y escribe `.html` y `.txt` |

### Cómo funciona

1. Cada email describe su contenido como datos y `renderEmail` arma con ellos el HTML y el texto plano: las dos versiones salen del mismo objeto y no pueden decir cosas distintas.
2. El HTML es una tabla de 600 px con los estilos en línea; en pantallas de menos de 620 px ocupa todo el ancho.
3. Los colores son los tokens de `src/public/css/styles.css`: papel `#f7f1e6`, tinta `#2e2620`, secundario `#665847`, verde `#2f6b5a` y dorado `#a8701c`; los del tema oscuro van en un `@media (prefers-color-scheme: dark)`.
4. Los envíos salen en el mismo momento que antes y con los mismos argumentos: los servicios de préstamos, reservas, solicitudes y contacto no cambiaron.

### Por qué

- **Tablas y estilos en línea:** Gmail y Outlook descartan buena parte del CSS de un `<style>`, y Outlook de escritorio no entiende flexbox ni grid.
- **Sin imágenes ni fuentes web:** el nombre de la biblioteca es texto y la serif es Georgia (la Fraunces del sitio no se puede cargar en un email de forma confiable). Muchos clientes bloquean las imágenes hasta que la persona las habilita.
- **Modo oscuro:** Apple Mail, Mail de iOS y Outlook aplican el `@media`; Outlook.com usa los selectores `[data-ogsc]`. Gmail invierte por su cuenta, por eso la franja ya es oscura y el botón es verde con texto claro.
- **Botón "a prueba de balas":** una celda con fondo y un link con relleno, que Outlook de escritorio dibuja como botón.
- **Contraste medido:** botón y etiqueta verde 5,9:1, etiqueta de espera 6,2:1, de alerta 6,3:1, franja 13,2:1, "Digital" dorado sobre la tinta 7,5:1, secundario 6,1:1 (5,1:1 en la caja); en oscuro, secundario 6,9:1 y links 8,6:1. Las etiquetas llevan además un ícono, así el color no es la única señal.
- **La voz de siempre:** los textos siguen en el tuteo de la biblioteca ("Solicítalo", "Puedes renovarlo").
- **Escapado:** títulos, autores, motivos, nombres y el mensaje de contacto pasan por `escapeHtml` en el HTML; el texto plano no se escapa porque no se interpreta.

### Tests

`test/emailLayout.test.js` (7 tests):
- los nueve emails salen en HTML con el formato, preparados para el modo oscuro, y con texto plano sin líneas vacías de más;
- ninguno carga imágenes, hojas de estilo ni scripts de afuera;
- cada aviso lleva su dato clave y su botón también en el texto plano (libro, vencimiento, motivo, link de confirmación, mensaje citado y link a la pestaña Mensajes);
- un estado de solicitud sin email no arma nada;
- un título, nombre, motivo o link con `<script>` sale escapado en el HTML;
- sin `APP_URL` el email sale sin botón ni link; un libro sin autor no deja huecos.

Los tests de cada email (`emailVerification`, `passwordReset`, `loanRequests`, `contact`) siguen pasando sin cambios: el texto plano conserva lo que verifican ("Motivo: …", "vence el", "sin cuenta").

Revisado en el navegador con la vista previa: los nueve emails a 320, 375 y 1280 px, en claro y en oscuro, sin elementos que se salgan.

---

## Solicitudes de préstamo y roles del personal (14/12/2026)

### Qué cambió

- **Préstamos:** el lector ya no se presta un libro solo: lo **solicita**. El libro queda apartado para él y el personal de la biblioteca aprueba la solicitud (se crea el préstamo) o la rechaza con un motivo opcional. Si nadie responde en 3 días, la solicitud vence. En los tres casos el lector recibe un email.
- **Roles:**

  | Rol | Puede |
  |---|---|
  | Lector (`user`) | Solicitar, reservar, renovar y devolver sus libros |
  | Ayudante de biblioteca (`ayudante`) | Responder solicitudes, registrar préstamos y devoluciones, renovar |
  | Administrador (`admin`) | Además: catálogo, reseñas, mensajes y pasar cuentas entre lector y ayudante |
  | Admin dev (`dev`) | Además: gestión de usuarios, dar o quitar cualquier rol (el único que nombra administradores) y borrar cuentas |

- **Panel:** pestañas según el rol. La nueva pestaña "Solicitudes" muestra las pendientes de la más vieja a la más nueva, con el lector, cuántos libros tiene y si hay lista de espera. El menú del personal muestra cuántas esperan respuesta.
- **Lector:** "Pedir" pasa a "Solicitar" en la tarjeta, la página del libro y la tapa. El libro solicitado muestra "Solicitado" y "Cancelar solicitud". "Mis préstamos" lista las solicitudes pendientes y las rechazadas o vencidas de los últimos 30 días, con el motivo.

### Piezas

| Archivo | Qué hace |
|---|---|
| `src/utils/roles.js` | Roles, quién es personal (`STAFF_ROLES`) o administrador (`ADMIN_ROLES`) y `canChangeRole` |
| `src/middlewares/auth.js` | `requireRole(...roles)` y sus atajos `requireStaff`, `requireAdmin`, `requireDev`; `isStaff`, `isAdmin`, `isDev` y `roleLabel` para las vistas |
| `src/dao/models/LoanRequest.js` | Solicitud: lector, libro, estado, vencimiento, quién respondió y el préstamo creado. Índice único parcial `{ book }` para las pendientes: un libro tiene como mucho una |
| `src/dao/models/Book.js` | `requestedBy`: el lector con la solicitud pendiente. `BookDTO` no lo expone: solo `requested: true` |
| `src/utils/loanRequests.js` | `createRequest`, `approveRequest`, `rejectRequest`, `cancelRequest`, `expireLoanRequests` y `startLoan` (compartido con el préstamo que registra el personal) |
| `src/routes/loanRequests.router.js` | `POST /api/loan-requests/:bid`, `GET /mine`, `DELETE /book/:bid` (lector); `GET /`, `PUT /:rid/approve`, `PUT /:rid/reject` (personal) |
| `src/data/adminDev.js` + `scripts/promover-admin-dev.js` | Pasa la cuenta administradora actual a admin dev, una vez |

### Cómo funciona

1. **Solicitar:**
   - Comprueba que el libro esté disponible (o apartado para ese lector) y el tope de 3 libros, contando préstamos y solicitudes pendientes.
   - Toma el libro con un `updateOne` condicional (`available: true`, `requestedBy: null` y sin apartado para otro). De dos lectores a la vez gana uno; el otro recibe 409 y puede reservarlo.
   - Crea la solicitud con vencimiento al final del día 3. Si la creación falla, devuelve el libro.
   - El índice único parcial es la segunda barrera.
2. **Responder:** cada respuesta pasa la solicitud de `pendiente` a otro estado con `findOneAndUpdate({ status: 'pendiente' })`. Aprobar y rechazar a la vez, o responder y vencer, aplica una sola.
   - **Aprobar** exige además que no esté vencida y crea el préstamo con `startLoan`: vence 14 días después de la aprobación.
   - **Rechazar y cancelar** liberan el libro con `assignHold`: queda apartado para el primero de la lista de espera, o disponible.
3. **Vencer:** `expireLoanRequests` corre en cada página (como los apartados vencidos), al solicitar o responder, y cada hora junto con los recordatorios.
4. **Emails:** salen después de la decisión. Si el envío falla, la decisión queda igual y el error va al log.
5. **Roles:** `canChangeRole(actor, rolActual, rolNuevo)` exige que los dos roles estén entre los que puede dar quien hace el cambio. El administrador solo da `user` y `ayudante`, así que no puede tocar a otro administrador ni al admin dev. Nadie cambia su propio rol, y los nombres solo los cambia el admin dev.

### Por qué así

- **Colección aparte y no un estado más del préstamo:** los préstamos (vencimiento, renovación, recordatorios, reseñas) siguen igual, y una solicitud rechazada no deja un "préstamo" que nunca existió.
- **El libro queda apartado:** se usa el mismo mecanismo que un libro prestado (`available: false`), así reservar, el catálogo y el panel ya lo entienden. `requestedBy` distingue "solicitado" de "prestado".
- **El préstamo corre desde la aprobación:** el lector no pierde días mientras espera.
- **Personal en tres niveles:** el ayudante no toca el catálogo ni los usuarios. Solo el admin dev crea administradores, así una cuenta de administrador comprometida no puede crear otras.
- **Cuentas en Atlas:** la cuenta administradora que ya existe se pasa a admin dev con `node scripts/promover-admin-dev.js --aplicar`:
  - sin `--aplicar` solo informa;
  - con varias cuentas administradoras pide `--email`;
  - si ya hay un admin dev, no hace nada.

  `npm run seed` crea la cuenta de `ADMIN_EMAIL` como admin dev.

### Límites conocidos

- No hay aviso por email al personal cuando llega una solicitud: la ven en el panel y en el contador del menú.
- Las solicitudes no se pueden editar: se cancelan y se vuelven a hacer.

### Tests

`test/loanRequests.test.js` (22):
- **Solicitar:**
  - aparta el libro hasta el día 3, sin préstamo todavía;
  - dos lectores a la vez (201/409) y reservar el libro solicitado por otro;
  - las solicitudes cuentan para el tope;
  - con el libro apartado, solo para quien le toca;
  - 401, 403 sin email confirmado y 404;
  - cancelar, solo el propio lector.
- **Responder:**
  - aprobar crea el préstamo de 14 días, con email;
  - aprobar y rechazar a la vez aplican una sola;
  - el rechazo valida el motivo, libera el libro para la lista de espera y manda el motivo por email;
  - el vencimiento manda email y bloquea la aprobación;
  - cualquier página vence las atrasadas;
  - solo el personal responde;
  - borrar la cuenta libera el libro.
- **Roles:**
  - el administrador solo entre lector y ayudante, sin tocar a otros administradores ni borrar;
  - el admin dev da cualquiera menos el propio;
  - el ayudante sin usuarios ni catálogo, con préstamos.
- **Vistas:**
  - "Solicitado" sin revelar quién;
  - "Mis préstamos" con la pendiente y la rechazada con el motivo escapado;
  - pestañas, contador y opciones de rol según cada rol.
- **Admin dev inicial:** prueba, aplicar una vez y elegir entre varias.

Los tests que necesitan un préstamo lo hacen como en la biblioteca, con `borrowAs` (`test/helpers/auth.js`): solicitud y aprobación de un ayudante.

---

## Tapas que llevan al libro (14/12/2026)

### Qué cambió

- En el catálogo, la tapa de cada libro lleva a su página, igual que el título.
- Con mouse, al pasar sobre la tapa, esta se oscurece y aparece la misma acción que tiene el botón de la tarjeta:
  - "Pedir prestado" si está disponible;
  - "Reservar" si está prestado;
  - el link a ingresar si no hay sesión.
- Las tapas del estante del inicio llevan a cada libro.

### Cómo funciona

- `src/views/catalog.handlebars` envuelve la tapa en un link al libro con `tabindex="-1"` y `aria-hidden="true"`. El título ya es ese mismo link: con teclado o lector de pantalla no hace falta una parada más que diga lo mismo.
- `src/views/partials/coverAction.handlebars` repite el botón principal de la tarjeta solo cuando se puede usar. No aparece si el libro es del lector, si falta confirmar el email o si ya llegó al tope de préstamos o reservas.
  - Lleva `data-book-actions`, así `bookActions.js` lo maneja igual que al de la tarjeta, sin código nuevo.
  - También va con `aria-hidden` y `tabindex="-1"`, porque el botón de la tarjeta hace lo mismo.
- `src/public/css/styles.css`:
  - la acción se muestra solo con `(hover: hover) and (pointer: fine)`;
  - en pantallas táctiles no existe: el hover queda "pegado" después del toque y taparía la tapa;
  - al tocar, la tapa se hunde un poco antes de abrir el libro, y la acción sigue en el botón de la tarjeta;
  - con movimiento reducido, la regla general ya apaga las transiciones.

### Tests

`test/bookData.test.js`:
- la tapa enlaza al libro fuera del orden del teclado;
- sin sesión ofrece ingresar;
- con sesión ofrece pedir el disponible y reservar el prestado;
- con el libro ya prestado al lector no ofrece nada;
- el estante del inicio enlaza a cada libro.

---

## Actualización a Mongoose 9.13.2 (14/12/2026)

### Qué cambió

- `mongoose` pasó de `9.12.3` a `9.13.2`, fijada en `package.json`. Con ella el driver `mongodb` pasa de `7.8.0` a `7.9.1` (Mongoose 9.13 declara `mongodb ~7.9`).
- No cambia código de la biblioteca: la conexión en `src/app.js` con `dbOptions()`, los modelos y los DAO siguen igual.

### Por qué

- Aviso [GHSA-c5cf-gf4q-92vj](https://github.com/advisories/GHSA-c5cf-gf4q-92vj) en el driver, de `6.7.0` a `7.8.x`: cuando un cliente usa autenticación `MONGODB-OIDC` con un callback propio (`OIDC_CALLBACK` u `OIDC_HUMAN_CALLBACK`) y la cadena de conexión trae `ENVIRONMENT`, el token se podía mandar a un host que no estaba en `ALLOWED_HOSTS`. Se corrige en `7.9.0`.
- La biblioteca no usa OIDC: se conecta con usuario y clave (SCRAM) por `mongodb+srv://`, y la cadena sale de la variable de entorno `MONGO_URL`, nunca de un dato del usuario. El riesgo real era nulo, pero el aviso aparecía en la auditoría de producción.
- Se eligió subir Mongoose y no forzar el driver con un `override`: `9.12.3` declara `mongodb ~7.8`, y forzar `7.9` dejaría una combinación que Mongoose no prueba. `9.13.2` tiene más de una semana publicada; `9.13.3` y `9.13.4` eran demasiado recientes. Queda alineada con `tienda-gamer`.
- Lo que trae 9.13 además del driver: la opción de esquema `defaultSort` (solo actúa si se configura), mejoras de rendimiento en arrays de subdocumentos y validación, y arreglos chicos en alias de esquemas y tipos.

### Tests

- Suite completa sobre `mongodb-memory-server`: 200 tests en verde (con los de renovación de préstamos), incluido `test/security.test.js` con los operadores rechazados por `sanitizeFilter`.

---

## Renovar un préstamo (14/12/2026)

### Qué cambió

- "Mis préstamos" muestra en cada libro prestado un botón **Renovar** con la fecha en que vencería después de renovar. Si no se puede renovar, en lugar del botón dice por qué.
- `PUT /api/loans/:lid/renew` (dueño del préstamo o administrador) suma 14 días desde el vencimiento actual.
- El préstamo guarda `renewals` (cuántas renovaciones) y `renewedAt` (la última). "Mis préstamos" y la pestaña Préstamos del panel marcan los renovados.
- La ayuda suma "¿Puedo renovar un préstamo?". La documentación de Swagger (`src/docs/loans/loans.yaml`) suma la ruta y los campos.

### La regla

`renewalBlock(loan, { waiting })` en `src/utils/loans.js` devuelve el motivo por el que no se puede renovar, o `null` si se puede. La usan la API y la página, así las dos dicen lo mismo:

1. El libro no se devolvió.
2. No se renovó antes (`MAX_RENEWALS = 1`).
3. El préstamo no está vencido. El día del vencimiento todavía se puede.
4. Nadie reservó el libro.

El vencimiento nuevo es `renewedDueDate(loan)`: `dueDateFrom` aplicado al vencimiento actual, o sea 14 días más, al terminar el día. Un libro puede quedar como mucho 28 días con el mismo lector.

### Cómo funciona

1. El controlador comprueba dueño o administrador, cuenta las reservas del libro y aplica la regla. Un libro devuelto responde 400; las otras tres razones, 409 con el motivo.
2. La renovación es un `findOneAndUpdate` condicional: el filtro pide `returned: false` y `renewals: { $not: { $gte: MAX_RENEWALS } }`. El `$not` también acepta los préstamos viejos, que no tienen el campo. Dos pedidos a la vez renuevan una vez y el segundo recibe 409.
3. La misma operación vuelve `reminderSentAt` a `null`. Así el recordatorio por email sale otra vez antes del vencimiento nuevo.
4. Del body no se lee nada: la fecha y el contador los pone el servidor.
5. "Mis préstamos" cuenta los lectores que esperan cada libro con una sola agregación sobre las reservas (usa el índice `{ book, createdAt }`).

### Por qué así

- **Desde el vencimiento y no desde hoy:** renovar el primer día no regala días, y renovar el último no los pierde. El total es siempre el mismo.
- **Sin renovación con alguien esperando:** si no, quien reservó podría esperar indefinidamente.
- **Sin renovación vencido:** renovar borraría el atraso, y el aviso de vencido es lo que hace que el libro vuelva.
- **Límite conocido:** si alguien reserva el libro justo entre el conteo y la renovación, la renovación igual se aplica. La ventana es de milisegundos, y quien reservó sigue primero en la lista para cuando vuelva el libro.

### Tests

`test/renewals.test.js` (12):
- **Renovación:** suma 14 días desde el vencimiento y vuelve a programar el recordatorio; una sola vez, también con dos pedidos a la vez; el body se ignora.
- **Bloqueos:** no con alguien esperando; no vencido, pero sí el día del vencimiento.
- **Datos viejos:** un préstamo sin `dueDate` ni `renewals` se renueva desde su vencimiento calculado.
- **Permisos:** 401, 403, 404 y 400; el administrador puede.
- **Mensajes:** la regla da el motivo de cada caso.
- **Vistas:** botón y motivos en "Mis préstamos", marca en el panel, la pregunta de la ayuda.

---

## Búsqueda sin distinguir acentos (10/12/2026)

### Qué cambió

- `src/utils/index.js` suma `accentInsensitiveRegex(texto)`, que arma el patrón de búsqueda a partir de lo que escribe el lector.
- La búsqueda del catálogo (`GET /catalogo?q=` en `src/routes/views.router.js`) y la de la API (`GET /api/books?q=` en `src/controllers/books.controller.js`) usan ese patrón en lugar de `escapeRegex` solo.

### Cómo funciona

1. Al texto buscado se le quitan las tildes y diéresis (`normalize('NFD')` y se borran las marcas `\p{M}`) y se pasa a minúscula: "García" queda "garcia".
2. Se escapa con `escapeRegex`, así un paréntesis o un `+` siguen siendo texto y no parte del patrón.
3. Cada `a`, `e`, `i`, `o`, `u`, `n` y `c` pasa a una clase con sus variantes en minúscula y mayúscula: `a` → `[aáàâäãAÁÀÂÄÃ]`, `n` → `[nñNÑ]`.
4. El patrón se usa como antes, con `$options: 'i'` y marcado con `mongoose.trusted()` porque el operador lo pone el servidor.

Así "garcia", "García" y "GARCÍA" encuentran "García Márquez", y "Sábato" encuentra un autor cargado como "Sabato". "anos" encuentra "años": la eñe también cuenta como n.

### Por qué así

- **Sin migración:** la otra opción era guardar en cada libro un campo normalizado para buscar, lo que obliga a completarlo en los libros de Atlas y mantenerlo en cada alta y edición. Con el patrón, los datos quedan como están.
- **Collation no sirve:** la intercalación de MongoDB con `strength: 1` ignora acentos en igualdades y orden, pero no se aplica a `$regex`, y la búsqueda es por parte del título o del autor.
- **Sin riesgo de ReDoS:** el patrón solo agrega clases de caracteres, sin cuantificadores ni grupos, y el texto sigue limitado a 80 caracteres.
- **Rendimiento:** una búsqueda por regex que no empieza con un prefijo fijo ya recorría la colección; con 32 libros no cambia nada. Si el catálogo crece a miles de títulos, el siguiente paso sería un índice de Atlas Search.

### Tests

- `test/books.router.test.js`: la API encuentra con y sin tilde, en mayúscula y con eñe, y un texto con caracteres de regex no rompe la búsqueda.
- `test/bookData.test.js`: el catálogo encuentra "Cortázar" al buscar "cortazar" y deja en el campo lo que escribió el lector.

---

## Catálogo con 32 libros (09/12/2026)

### Qué cambió

`src/data/books.js` suma 18 libros a los 14 del catálogo inicial, con ISBN, editorial, portada, obra y edición de Open Library y géneros. Cubren los géneros que tenían pocos títulos: policial, fantasía, poesía, infantil y más literatura latinoamericana.

### Cómo se armó

1. Los datos salen del mismo servicio que usa el panel (`openLibrary.search`), que prefiere la edición en español.
2. Cada portada se revisó a ojo. Cuando la edición elegida tenía una tapa que no servía (una encuadernación de biblioteca, una portadilla escaneada, un libro distinto), se eligió otra edición en español de la misma obra.
3. Se descartaron los libros que solo tenían tapa en inglés, para no mostrar un título en español sobre una tapa en otro idioma.
4. Si el ISBN de Open Library no pasa el dígito verificador (`normalizeIsbn`), el libro queda sin ISBN y sus links de compra buscan por título y autor.

### Cómo llega a producción

`npm run seed` crea los libros que faltan y completa los que ya existían sin datos de la edición, sin tocar disponibilidad, préstamos ni reseñas. Los 14 libros de producción coinciden en título y autor con el catálogo inicial, así que se completan y no se duplican.

### Tests

`test/bookData.test.js`: cada libro del catálogo inicial tiene ISBN válido (si lo tiene), entre 1 y 5 géneros de la lista, portada y claves de Open Library con el formato correcto, no se repite, y cada género tiene al menos un libro. El test del seed compara contra el largo del catálogo en lugar de un número fijo.

---

## Actualización a Mongoose 9.12.3 (09/12/2026)

### Qué cambió

- `mongoose` pasó de `^6.13.12` a `9.12.3` fijada en `package.json`, junto con el driver `mongodb` (`7.8.0`) y `sift` (`17.1.4`).
- Se fijó `@mongodb-js/saslprep` en `1.6.1` dentro de `overrides` en `package.json`.
- Se reemplazó `{ new: true }` por `{ returnDocument: 'after' }` en las actualizaciones que devuelven el documento modificado: `src/controllers/contact.controller.js`, `src/dao/Books.dao.js`, `src/dao/Loan.dao.js`, `src/dao/Reservations.dao.js`, `src/dao/Reviews.dao.js`, `src/dao/Users.dao.js` y `src/utils/emailVerification.js`.

### Por qué

- El driver anterior de MongoDB tenía una vulnerabilidad crítica, y las versiones previas de Mongoose 9 (hasta 9.12.1) presentaban dos avisos de severidad alta sobre filtros y proyecciones sanitizadas ([GHSA-25v4-hrwm-qj9f](https://github.com/advisories/GHSA-25v4-hrwm-qj9f) y [GHSA-xfcm-rmv3-crmq](https://github.com/advisories/GHSA-xfcm-rmv3-crmq)).
- Se fijó `9.12.3` para alinear la biblioteca con `tienda-gamer` en una versión ya probada y dejar la auditoría de producción sin fallas críticas ni altas. El override de `@mongodb-js/saslprep` en `1.6.1` evita tomar la versión `1.6.5` publicada dos días antes (regla de evitar paquetes recién publicados).
- El código ya usaba `mongoose.set('strictQuery', true)`, `mongoose.set('sanitizeFilter', true)`, `mongoose.trusted()` para operadores legítimos del servidor y `new mongoose.Types.ObjectId(...)`, por lo que el único cambio de API necesario en el salto de tres versiones mayores fue pasar de `new: true` a `returnDocument: 'after'`.

### Tests

- Suite completa sobre `mongodb-memory-server` (MongoDB `8.2.6`): 185 tests en verde, incluido el chequeo en `test/security.test.js` de que operadores en la raíz del filtro (`$_internalSchemaXor` y `$where`) son rechazados por `sanitizeFilter`.

---

## Avisos sin apilarse y sin aviso de tema (02/12/2026)

### Qué cambió

- `toast` en `src/public/js/app.js` muestra como mucho tres avisos (`MAX_TOASTS`): el más viejo deja lugar al nuevo. Un aviso igual a uno que ya está a la vista lo reemplaza y vuelve a contar su tiempo, en lugar de sumarse.
- Cambiar el tema ya no muestra "Tema oscuro activado" ni "Tema claro activado".

### Por qué

- Cada toque al botón de tema sumaba un aviso de cuatro segundos. Varios toques seguidos apilaban la columna de avisos hasta salirse de la pantalla, sobre todo en celular.
- El aviso no informaba nada nuevo: el cambio se ve en toda la página y el botón cambia de ícono y de etiqueta (que es lo que anuncia un lector de pantalla).
- El límite protege también al resto de los avisos (por ejemplo, reservar o pedir varios libros seguidos), no solo al del tema.

### Tests

`test/theme.test.js`: el manejador del botón de tema no muestra avisos y `toast` tiene el límite de tres. Además se probó en el navegador: cinco cambios de tema no dejan avisos y de nueve avisos quedan los tres más nuevos.

---

## Tema claro cálido y tema oscuro (01/12/2026)

### Qué se agregó

| Pieza | Archivo | Para qué |
|---|---|---|
| Tokens del claro cálido, del oscuro y derivados con `color-mix` | `src/public/css/styles.css` (`:root`, `@media (prefers-color-scheme: dark)`, `:root[data-theme="dark"]`) | Todos los colores de la app salen de variables |
| `theme.js` | `src/public/js/theme.js`, cargado en el `<head>` | Aplica el tema guardado antes del primer pintado |
| Botón de tema | `src/views/layouts/main.handlebars`, `src/public/js/app.js` | Alterna claro y oscuro, recuerda la elección y actualiza la barra del navegador |
| `color-scheme` y dos `theme-color` | `main.handlebars` | Los controles nativos (casillas, selects, barras de desplazamiento) siguen el tema |
| Pregunta frecuente | `src/data/faq.js` | "¿Puedo leer la biblioteca en modo oscuro?" |

### Cómo funciona

1. **Sin elección guardada**, la hoja de estilos sigue al sistema. `:root` tiene el claro y `@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) }` el oscuro.
2. **El botón** pone `data-theme="dark"` o `"light"` en `<html>` y lo guarda en `localStorage` (`biblioteca-tema`). `:root[data-theme="dark"]` repite el oscuro para quien lo elige aunque su sistema esté en claro, y `:not([data-theme="light"])` respeta a quien elige claro con el sistema en oscuro.
3. **Al cargar cualquier página**, `theme.js` lee la elección y la aplica. Es un script normal, sin `module` ni `defer`, y va antes de la hoja de estilos: el navegador lo ejecuta antes de pintar, así no se ve un destello del otro tema.
4. **Variables derivadas:** las suaves (`--accent-soft`, `--ok-soft`, `--gold-soft`, `--danger-soft`) y la sombra se calculan con `color-mix` sobre el color del tema activo, así un solo valor por tema alcanza.
5. **El ícono** muestra la luna en claro y el sol en oscuro, que es lo que se activa al tocarlo. La etiqueta del botón ("Cambiar a tema oscuro" o "claro") cambia con el tema y con la preferencia del sistema.

### Por qué

- **Un claro que no deslumbre:**
  - el fondo color papel emite un 78% de la luz de un blanco; el anterior emitía el 88%;
  - no hay blanco puro en ningún lado;
  - el texto es marrón muy oscuro (11,8 a 1 sobre el fondo) en lugar de negro.
  Un contraste extremo cansa a quienes tienen astigmatismo o sensibilidad a la luz. Este sigue por encima del nivel más exigente (7 a 1).
- **El oscuro también es cálido:** marrón casi negro en lugar de azul grafito, y texto crema en lugar de blanco, con los mismos criterios.
- **Colores sobre colores:** el blanco sobre rojo del aviso de vencido no funcionaba con el rojo claro que hace falta en oscuro. Cada relleno tiene su color de texto (`--on-accent`, `--on-danger`), y los avisos flotantes usan el par inverso (`--inverse-bg`, `--inverse-text`).
- **Un archivo y no un script dentro de la página:** la política de seguridad (`script-src 'self'`) no permite scripts escritos en el HTML.
- **Si `localStorage` no está disponible** (navegación privada estricta), el tema sigue al sistema y el botón funciona igual durante la visita.
- **En celulares de menos de 360 px** se oculta el nombre de la marca y queda el ícono: el botón de tema, la cuenta y el menú no entran junto al nombre. El link conserva su nombre accesible.
- **Medido, no estimado:** las 24 combinaciones de cada tema (texto, links, botones, badges, avisos, bordes de campos, foco y estrellas) pasan 4,5 a 1 para texto y 3 a 1 para bordes, foco e íconos. Lo comprueba un test.

### Tests

`test/theme.test.js` (6 tests):
- las 24 combinaciones de cada tema pasan el contraste mínimo;
- el claro no usa blanco ni negro puros y emite menos luz que un blanco;
- el oscuro por preferencia del sistema y el del botón tienen los mismos valores, y las mismas variables que el claro;
- no hay colores escritos a mano fuera de las variables, salvo las tapas generadas;
- todas las páginas cargan `theme.js` antes de la hoja de estilos y tienen el botón.

---

## Versiones fijadas de glob y minimatch (01/12/2026)

### Qué cambió

`package.json` suma un bloque `overrides` que fija las dependencias internas de `express-handlebars`:

| Paquete | Antes | Ahora | Publicada |
|---|---|---|---|
| `glob` | 14.0.x | 14.0.6 | 12/11/2026 |
| `minimatch` | 11.0.x | 11.0.9 | 16/11/2026 |
| `brace-expansion` | 5.0.12 | 5.0.12 | 14/09/2026 |

Las otras librerías que usan `glob` o `minimatch` (por ejemplo `mocha` o `swagger-jsdoc`) no cambian: el bloque solo aplica dentro de `express-handlebars`.

### Por qué

- **La alerta:** `npm audit` marcó una vulnerabilidad alta en `minimatch` (GHSA-cf2h-pxjq-68xw, compilación cuadrática con patrones largos, corregida en 11.0.7). También marcó dos medias de `minimatch` (GHSA-c859-jr93-m5j4 y GHSA-hqmv-qgp3-jx75, corregidas en 11.0.8) y una media de `glob` (GHSA-qxr8-q827-836c, corregida en 14.0.6).
- **El riesgo real era bajo:** `express-handlebars` usa estas librerías con las rutas de las plantillas que configura el servidor, no con texto de los visitantes. Pero la CI corre `npm audit` y bloquea cualquier cambio con una vulnerabilidad alta en producción, y eso es lo correcto.
- **Por qué fijar y no `npm audit fix`:** `npm audit fix` instalaba `minimatch` 11.0.10 y `glob` 14.0.7, publicadas uno y dos días antes. Las versiones fijadas corrigen las cuatro alertas y tienen más de dos semanas, lo que reduce el riesgo de instalar una versión comprometida recién publicada. `brace-expansion` queda en 5.0.12 por el mismo motivo: `minimatch` 11.0.9 acepta esa versión y la alternativa era de un día antes.

### Cuándo quitarlo

Cuando `express-handlebars` publique una versión que ya traiga `glob` 14.0.6 o más nuevo, se borra el bloque `overrides` y se vuelve a correr `npm install` y `npm audit`. Mientras esté, `npm` no sube esas tres versiones solo.

---

## Portadas, datos de la edición, géneros y links de compra (01/12/2026)

### Qué se agregó

| Pieza | Archivo | Para qué |
|---|---|---|
| Campos `isbn`, `publisher`, `coverId`, `openLibraryWork`, `openLibraryEdition`, `genres` e índice `{ genres }` | `src/dao/models/Book.js` | Datos de la edición que tiene la biblioteca |
| `GENRES`, `normalizeIsbn`, `readBookExtras`, `suggestGenres`, `coverUrl`, `openLibraryUrl`, `storeLinks` | `src/utils/bookCatalog.js` | Validación, géneros, portada y links a librerías |
| `openLibrary.search`, `toCandidate` | `src/services/openLibrary.js` | Búsqueda en Open Library por título y autor (con `fetch`, sin clave) |
| `GET /api/books/lookup` | `src/controllers/books.controller.js` | Solo administradores: el panel busca a través del servidor |
| "Datos de la edición" en el formulario del libro | `src/views/admin.handlebars`, `src/public/js/admin.js` | Buscar, elegir la edición, revisar ISBN, editorial, portada y géneros |
| Portada con respaldo | `src/views/partials/cover.handlebars`, `src/public/js/app.js` | La subida o la de Open Library; si no carga, la tapa generada |
| "Comprar este libro", edición y géneros | `src/views/book.handlebars` | Links a Buscalibre, Yenny - El Ateneo, Cúspide y Mercado Libre, y crédito a Open Library |
| Filtro por género | `/catalogo?genero=` en `src/routes/views.router.js`, `?genre=` en `GET /api/books` | Chips con la cantidad de libros de cada género |
| Datos de ejemplo | `src/data/books.js`, `seedBooks` | Los 14 libros con ISBN, editorial, portada y géneros elegidos a mano |
| Ayuda | `src/data/faq.js` | "¿Dónde puedo comprar un libro del catálogo?" y "¿De dónde salen las portadas y los géneros?" |

### Cómo funciona

1. **Buscar en el panel.**
   - "Buscar en Open Library" usa el título y el autor del formulario y llama a `GET /api/books/lookup`.
   - El servidor consulta `search.json` con `lang=es`, así cada obra trae su mejor edición en español, y se identifica con un User-Agent de la app.
   - `toCandidate` toma de la edición el ISBN-13 (o el 10), la editorial, el año y la portada. Si no hay edición, usa la portada de la obra.
   - También sugiere géneros con los temas de la obra y quita las ediciones repetidas.
   - El panel muestra hasta 5 resultados, armados con `textContent`. "Usar estos datos" completa el formulario y no toca el título: el administrador revisa y guarda.
2. **Guardar.**
   - `readBookExtras` lee solo los campos extra que vinieron: un campo vacío borra el dato.
   - El ISBN se guarda sin guiones y tiene que tener el dígito verificador correcto.
   - La portada es un entero; la obra y la edición tienen que tener el formato de Open Library (`/works/OL…W`, `/books/OL…M`); los géneros, ser de la lista y como mucho 5.
   - Sirve igual para el JSON del alta y para el formulario multipart de la edición. El formulario manda un campo `genres` vacío, así desmarcar todos los géneros los borra.
3. **Mostrar.**
   - `BookDTO` arma `coverSrc` y `coverLarge`: la portada subida si existe y, si no, `covers.openlibrary.org/b/id/<n>-M|L.jpg?default=false`.
   - Con `default=false` una portada inexistente responde 404. `app.js` cambia esa imagen, y cualquier portada que no carga, por la tapa generada que la vista dejó oculta al lado.
   - La portada de la página del libro carga sin esperar; las del catálogo, cuando se ven.
4. **Comprar.**
   - Buscalibre busca por ISBN si lo hay, y lleva a esa edición. Yenny - El Ateneo y Cúspide buscan por título y autor. Mercado Libre usa su listado con el título y el autor en minúsculas, sin tildes, separados por guiones.
   - Los links se abren en otra pestaña con `rel="noopener noreferrer"`.
   - Abajo va el crédito a Open Library con el link a la edición.
5. **Filtrar.**
   - Un `$unwind` y un `$group` cuentan los libros de cada género. El catálogo ofrece solo los géneros con libros, más el elegido.
   - Cada chip conserva la búsqueda, la disponibilidad y el orden.
   - Un género que no está en la lista se ignora.

### Por qué

- **Open Library y no Google Books:** no pide clave ni obliga a mostrar una marca, y trae ediciones en español con portada. Google Books exige mostrar su marca y enlazar a Google Books, y sin clave respondió "demasiados pedidos".
- **Portada por número y no por ISBN:** Open Library limita a 100 pedidos cada 5 minutos por IP las portadas pedidas por ISBN; las pedidas por número no tienen límite.
- **Portadas desde Open Library y no copiadas al servidor:** en Render los archivos subidos se pierden en cada deploy. Por eso también se agregó el respaldo: una portada subida que ya no existe muestra la tapa generada en lugar de una imagen rota.
- **ISBN para una librería, título y autor para las demás:** un libro tiene muchas ediciones con ISBN distintos. El ISBN lleva a la edición exacta en Buscalibre (comprobado con *Rayuela*); en las demás, buscar una edición que no tienen dejaría la página vacía.
- **Los géneros son una sugerencia:** los temas de Open Library son ruidosos (*1984* aparece con "short stories" y "fantasy"). El panel los marca y el administrador decide. En los libros de ejemplo se eligieron a mano.
- **La búsqueda pasa por el servidor:** la cabecera de seguridad no deja que el navegador hable con otros sitios (`connect-src 'self'`), y así solo un administrador puede usarla.

### Tests

`test/bookData.test.js` (19 tests):
- **Validación:** ISBN-10 e ISBN-13 con dígito verificador; campos que vinieron o no; datos inválidos, con operadores `$` y nombres heredados; sugerencia de géneros.
- **Links:** por ISBN o por título y autor; caracteres especiales sin parámetros de más.
- **Open Library:**
  - la edición en español y la portada de la obra como respaldo;
  - `lang=es` y un User-Agent sin datos personales;
  - sin ediciones repetidas;
  - un error claro si falla o no responde;
  - la búsqueda del panel, solo para administradores y con el título validado.
- **Guardar:** alta con datos validados e ignorando `ratingAvg` y `available`; un ISBN inválido no crea nada; edición multipart; un lector no puede editar.
- **Catálogo y página:**
  - filtro por género, géneros inventados y chips que conservan la búsqueda;
  - edición escapada, portada grande, links y crédito;
  - la portada subida tiene prioridad;
  - un libro sin datos se ve como antes.
- **Seed y ayuda:** completa los libros sin datos sin pisar los editados; las preguntas nuevas.

---

## Avisos por email: reserva lista y préstamo por vencer (01/12/2026)

### Qué se agregó

| Pieza | Archivo | Para qué |
|---|---|---|
| `sendHoldReadyEmail`, `sendDueReminderEmail` | `src/utils/libraryEmails.js` | Los dos emails, con el texto de la base escapado |
| Aviso al apartar un libro | `assignHold` en `src/utils/reservations.js` | Sale cada vez que un libro queda apartado para el primero de la lista |
| `releaseExpiredHolds` condicional | mismo archivo | Un apartado vencido se libera una sola vez aunque dos pedidos lo procesen juntos |
| `sendDueReminders`, `REMINDER_DAYS = 2` | `src/utils/loanReminders.js` | Un recordatorio por préstamo cuando faltan 2 días o menos, o si ya venció sin aviso |
| Campo `reminderSentAt` e índice `{ returned, reminderSentAt, dueDate }` | `src/dao/models/Loan.js` | Marca del recordatorio enviado y la consulta de la tarea |
| Tarea periódica | `src/app.js` | Corre apenas se conecta la base y después cada hora |
| Ayuda | `src/data/faq.js` | "¿Por cuánto tiempo me llevo un libro?" y "¿Qué pasa cuando me toca un libro reservado?" cuentan los avisos |

### Cómo funciona

1. **Reserva lista.**
   - `assignHold` aparta el libro para el primero de la lista: al devolverlo, cuando quien tenía el apartado sale de la lista, cuando vence un apartado o cuando se borra una cuenta.
   - Si quedó apartado para alguien, le envía el email con el título, el autor, la fecha límite y el link al libro.
   - El envío no se espera: la respuesta al lector o al administrador no se demora.
2. **Apartados vencidos.**
   - `releaseExpiredHolds` corre en cada página.
   - Para cada apartado vencido hace un `updateOne` condicionado a que el libro siga apartado para la misma persona y con la misma fecha. Solo si ese cambio ocurrió, borra la reserva de esa persona y aparta para la siguiente.
3. **Recordatorio de devolución.**
   - `sendDueReminders` busca hasta 100 préstamos activos sin `reminderSentAt` que vencen hasta el final del día dentro de 2 días. Los préstamos viejos sin `dueDate` se calculan desde la fecha en que se pidieron.
   - Para cada uno se marca primero con un `updateOne` condicional y después se envía.
   - Si el préstamo ya venció, el email dice que venció y pide devolverlo.
   - Si el envío falla, la marca se quita y la próxima corrida lo vuelve a intentar.
4. **Cuándo corre:** apenas se conecta la base y cada hora, con un temporizador `unref`.

### Por qué

- **Avisar al apartar y no al devolver:** el apartado puede llegar por cuatro caminos, y todos pasan por `assignHold`. Atar el email ahí cubre los cuatro con una sola línea.
- **Liberar los apartados vencidos de forma condicional:** como corre en cada página, dos pedidos al mismo tiempo podían liberar el mismo apartado. Antes eso no se notaba; con emails, la siguiente persona habría recibido el aviso dos veces.
- **Marcar antes de enviar:** si dos corridas se cruzan, solo una gana la marca. Quitarla cuando el envío falla evita que un error de Brevo deje a alguien sin aviso para siempre.
- **Avisar aunque ya haya vencido:** en el plan gratuito de Render el servicio se duerme sin visitas y la tarea no corre. Al despertar, quien no recibió el aviso a tiempo recibe el de "venció", no uno de "vence pronto" que ya no es cierto.
- **Esperar la conexión:** la app conecta la base sin `await`. En la base en memoria, que se desconecta después de cargar los datos de ejemplo, la primera consulta fallaba si no esperaba la conexión nueva.
- **Límite conocido:** la hora de vencimiento sigue el reloj del servidor. En Render es UTC, igual que el cálculo de vencimiento que ya existía.

### Tests

`test/notices.test.js` (12 tests):
- **Reserva lista:**
  - al devolver le avisa al primero de la lista, con el plazo y el link;
  - sin lista no avisa;
  - un apartado vencido pasa al siguiente y avisa una vez, aunque dos pedidos lo procesen juntos;
  - si quien tenía el apartado sale de la lista, avisa al siguiente;
  - si el email falla, el apartado queda igual;
  - el título va escapado.
- **Préstamo por vencer:**
  - avisa una vez a los que vencen en 2 días o menos, y no a los que vencen después ni a los devueltos;
  - "venció" si ya venció;
  - incluye los préstamos viejos sin `dueDate`;
  - dos corridas simultáneas envían uno;
  - si el envío falla, se reintenta.
- **Ayuda:** cuenta los dos avisos.

---

## Confirmar el email al registrarse (30/11/2026)

### Qué se agregó

| Pieza | Archivo | Para qué |
|---|---|---|
| Campo `emailVerified` | `src/dao/models/User.js` | `false` en las cuentas nuevas hasta abrir el link; las anteriores no lo tienen y cuentan como confirmadas |
| Colección `EmailVerifications` | `src/dao/models/EmailVerification.js` | Links pendientes: usuario, **hash** del token y vencimiento (MongoDB borra los vencidos) |
| `sendVerificationEmail`, `findValidVerification`, `confirmEmail`, `markEmailVerified`, `isEmailVerified` | `src/utils/emailVerification.js` | Link de un solo uso que vence a las 48 horas |
| `POST /api/sessions/verify` y `POST /api/sessions/verify/resend` | `src/controllers/sessions.controller.js` | Confirmar con el token del link, y pedir otro con la sesión iniciada (`verifyResendLimiter`: 3 por hora) |
| `requireVerifiedEmail` | `src/middlewares/auth.js` | Frena `POST /api/loans/:bid` (pedir) y `POST /api/reservations/:bid` (reservar) con 403 y `code: "EMAIL_NOT_VERIFIED"` |
| Página `/verificar` | `src/views/verify.handlebars`, `src/public/js/recover.js` | El botón "Confirmar mi email" |
| Aviso en todas las páginas | `src/views/layouts/main.handlebars`, `src/public/js/app.js` | "Confirma tu email…" con el botón "Reenviar email" |
| Estado en Mi perfil y botones | `profile.handlebars`, `partials/bookActions.handlebars` | "Sin confirmar" o "Email confirmado"; Pedir y Reservar deshabilitados con el motivo |
| Pregunta frecuente | `src/data/faq.js` | "¿Por qué tengo que confirmar mi email?" |

### Cómo funciona

1. **Registro.** La cuenta nace con `emailVerified: false` y la sesión iniciada. Después de responder, `sendVerificationEmail`:
   - borra los links anteriores;
   - guarda el SHA-256 de 32 bytes aleatorios con vencimiento a las 48 horas;
   - envía el link `APP_URL/verificar?token=…`.
2. **Mientras falta.**
   - `attachUser` lee `emailVerified` junto con el resto de la cuenta y deja `needsVerification` para las vistas.
   - Se puede navegar, ver el catálogo y usar Mi perfil.
   - Pedir y reservar responden 403 y sus botones aparecen deshabilitados.
   - El préstamo que registra un administrador en el panel no se frena: es un trámite en el mostrador.
3. **El link.**
   - `GET /verificar` no confirma nada: muestra el email de la cuenta y el botón.
   - El botón hace `POST /api/sessions/verify` con el token. `confirmEmail` lo consume con `findOneAndDelete` y marca la cuenta.
   - No hace falta tener la sesión iniciada: el link puede abrirse en otro dispositivo.
   - Un link usado, vencido o inventado muestra el error y, con sesión, el botón para pedir otro.
4. **Reenviar.** Con sesión y el email sin confirmar, manda un link nuevo y el anterior deja de servir. Con el email ya confirmado no envía nada.
5. **Recuperar la contraseña también confirma:** el link de "olvidé mi contraseña" llega al mismo email, así que abrirlo prueba lo mismo.

### Por qué

- **Frenar solo lo importante:** quien recién se registra puede mirar el catálogo enseguida. Pedir y reservar son lo que compromete un libro para los demás, y ahí sí hace falta saber que el email es real para poder escribirle.
- **Las cuentas viejas no se tocan:** el campo no tiene valor por defecto y solo `false` cuenta como "sin confirmar". Nadie que ya usaba la biblioteca queda bloqueado y no hace falta migrar datos.
- **Un botón y no confirmar al abrir el link:**
  - Algunos programas de correo y antivirus abren los links de los emails para revisarlos. Si un `GET` confirmara, la cuenta quedaría confirmada sin que nadie lo hiciera.
  - Además, ninguna ruta `GET` cambia datos, que es lo que hace seguro a `SameSite=Lax`.
- **Mismo diseño que "olvidé mi contraseña":**
  - token aleatorio, solo el hash en la base y TTL;
  - el link se arma con `APP_URL`, nunca con el encabezado `Host`;
  - `Referrer-Policy: no-referrer` en la página del link.
- **Los tests nunca envían emails:** `app.js` carga el `.env`, y un test de registro podría mandar un email real si el `.env` local tuviera la clave de Brevo. `mailer.send` no hace nada en los tests; los que necesitan ver el email lo reemplazan.
- **De paso:** el botón Reservar decía "Ya tienes 3 reservas" escrito a mano; ahora usa `MAX_RESERVATIONS`.

### Tests

`test/emailVerification.test.js` (17 tests):
- **Registro:** cuenta sin confirmar con link y solo el hash en la base; si el email falla, la cuenta se crea igual; `emailVerified` desde el formulario se ignora.
- **Qué frena:** sin confirmar no pide ni reserva, pero el administrador le presta; las cuentas viejas cuentan como confirmadas; el aviso y los botones deshabilitados.
- **El link:**
  - abrirlo no confirma y la página va con `no-referrer`;
  - confirmar sin sesión deja pedir libros y el link no sirve dos veces;
  - de dos confirmaciones simultáneas sirve una;
  - se rechazan links vencidos, inventados o con operadores `$`;
  - el reset de contraseña también confirma.
- **Reenviar:** pide sesión; el link nuevo invalida el anterior; con el email confirmado no envía; límite de 3.
- **Ayuda y API de usuarios:** la pregunta frecuente existe; la API de usuarios no deja marcarse como confirmado.

---

## Contacto con el equipo de la biblioteca (30/11/2026)

### Qué se agregó

| Pieza | Archivo | Para qué |
|---|---|---|
| Formulario "Escríbenos" | `src/views/help.handlebars`, `src/public/js/contact.js` | Al final de `/ayuda`. Dos temas: **Sugerir un libro** y **Consulta sobre un préstamo** |
| `POST /api/contact` | `src/controllers/contact.controller.js`, `src/routes/contact.router.js` | Valida, guarda el mensaje y avisa por email al equipo del tema |
| `PATCH /api/contact/:id` | mismos archivos | Solo administradores: marcar como respondido o volver a pendiente |
| Colección `ContactMessages` | `src/dao/models/ContactMessage.js` | Tema, nombre, email, mensaje, cuenta (si había sesión), estado y fecha de respuesta |
| Temas, límites, validación y aviso | `src/utils/contact.js` | `CONTACT_TOPICS`, `CONTACT_LIMITS`, `CONTACT_KEEP_DAYS`, `readContact`, `recipientFor`, `notifyTeam` |
| `replyTo` en el envío | `src/utils/mailer.js` | "Responder" en el correo del equipo le escribe directo a quien consultó |
| Pestaña **Mensajes** del panel | `src/views/admin.handlebars`, `src/routes/views.router.js`, `src/public/js/admin.js` | Lista de mensajes con el contador de pendientes en la pestaña |
| Accesos | catálogo, "Mis préstamos", pie de página, dos preguntas nuevas en `src/data/faq.js` | Llegar al formulario con el tema ya elegido |
| Variables nuevas (opcionales) | `.env.example` | `CONTACT_EMAIL`, `CONTACT_EMAIL_LIBROS`, `CONTACT_EMAIL_PRESTAMOS` |
| Documentación de la API | `src/docs/contact/contact.yaml` | Las dos rutas en `/docs` |

### Cómo funciona

1. **El formulario.**
   - Sin sesión pide nombre y email. Con sesión muestra el email de la cuenta y no lo pide.
   - El tema es un par de tarjetas con radios nativos. Cada una dice a quién le llega.
   - El mensaje va de 10 a 2000 caracteres y muestra cuántos lleva.
   - `contact.js` valida en el navegador, deshabilita el botón mientras envía y, al terminar, reemplaza el formulario por la confirmación y le pasa el foco.
2. **Llegar con el tema elegido.**
   - `/ayuda?tema=prestamo#contacto` llega desde "Mis préstamos".
   - Una búsqueda sin resultados del catálogo ofrece "Sugiere «…» al equipo de selección": `/ayuda?tema=libro&libro=<búsqueda>` deja el mensaje empezado.
   - Un tema inventado en la dirección se ignora y queda "Sugerir un libro".
3. **El servidor** (`POST /api/contact`):
   1. Cuenta el envío en `contactLimiter`, salga bien o no: 3 por email y conexión, y 5 por conexión, cada hora.
   2. `readContact` toma solo `topic`, `name`, `email` y `message`, recorta, normaliza los saltos de línea y valida cada uno. Con sesión, nombre y email salen de la cuenta, aunque el cuerpo traiga otros.
   3. Si el campo trampa `website` viene completo, responde 201 como si nada y no guarda ni envía.
   4. Guarda el mensaje como `pendiente`, con la cuenta si había sesión, y responde 201.
   5. **Después de responder**, `notifyTeam` envía el aviso. Si falla, queda en el log y el mensaje ya está en el panel.
4. **A quién le llega.** `recipientFor` prueba, en orden: la variable del tema (`CONTACT_EMAIL_LIBROS` o `CONTACT_EMAIL_PRESTAMOS`), `CONTACT_EMAIL` y `MAIL_FROM`. Sin ninguno válido, no se envía email y el mensaje queda solo en el panel. El aviso lleva `replyTo` con quien escribió y dice si lo envió con sesión o sin cuenta (email no verificado).
5. **El panel.**
   - En `/admin?tab=mensajes` se ven primero los pendientes y después los más nuevos (índice `{status, createdAt}`), hasta 100.
   - Cada tarjeta tiene "Responder por email", un `mailto:` con el asunto armado, y "Marcar como respondido".
   - El cambio de estado actualiza la tarjeta y los contadores sin recargar.
   - La pestaña muestra los pendientes desde cualquier sección del panel.
6. **Borrado automático.** Al marcarlo como respondido se guarda `answeredAt`; un índice TTL borra el mensaje a los 180 días. Si vuelve a pendiente, `answeredAt` pasa a `null` y deja de vencer.

### Por qué

- **Nunca se le envía un email a la dirección que escribió la persona.** Una copia de confirmación parece amable, pero convierte el formulario en una forma de mandarle correo a cualquiera desde la biblioteca, con texto elegido por el atacante. La confirmación se ve en pantalla.
- **Guardar y además avisar:** el email llega donde el equipo ya trabaja; el panel no pierde nada si Brevo falla o si todavía no hay una casilla configurada.
- **El email del formulario acepta solo caracteres habituales** (letras, números y `. _ % + -`). La dirección termina en un `mailto:` del panel, y un `?` o un `&` le agregarían destinatarios o cambiarían el asunto.
- **Con sesión, los datos salen de la cuenta:** nadie puede firmar un mensaje con el nombre de otro lector conectado; el panel marca "(sin cuenta)" cuando el email no está verificado.
- **Campo trampa en lugar de un CAPTCHA:** no le pide nada a las personas ni agrega un servicio externo. Se esconde fuera de la pantalla y fuera del orden de tabulación, no con `display: none`, que algunos robots detectan. Junto con el límite por conexión alcanza para un sitio de este tamaño.
- **Los datos de contacto no se guardan para siempre:** 180 días después de responder alcanzan para un seguimiento, y el TTL lo hace la base sin tareas programadas.
- **Base en memoria sin emails reales:** `npm run dev:memory` vacía `BREVO_API_KEY` antes de cargar la app, así una prueba local muestra el email en la consola aunque el `.env` tenga la clave.
- **De paso:**
  - "Mis préstamos" decía "de 3" escrito a mano: ahora usa `MAX_ACTIVE_LOANS`.
  - Las pestañas del panel desbordaban 1 px y mostraban una barra de desplazamiento.

### Tests

`test/contact.test.js` (24 tests):
- **Envío:** guardado con "responder a"; con sesión usa los datos de la cuenta; destinatario por tema con sus respaldos; sin destinatario igual se guarda; si el email falla igual se guarda; el email va escapado; nunca se escribe a quien envió.
- **Datos inválidos:** temas faltantes o inventados (`__proto__`, `hasOwnProperty`); nombre, email y mensaje fuera de límite; un `?` en el email; operadores `$`, arrays y números; campos extra (`status`, `user`, `answeredAt`, `_id`) ignorados.
- **Abuso:** el campo trampa no guarda ni envía; los límites por email y por conexión; los intentos inválidos también cuentan.
- **Panel:** solo un administrador cambia el estado; `answeredAt` se pone y se quita; estados e ids inválidos; el índice TTL de 180 días; la lista escapada con los pendientes primero y el link para responder; un lector recibe 403.
- **Formulario:** con y sin sesión; `?tema` y `?libro` escapados; la sugerencia desde el catálogo.

---

## Preguntas frecuentes (30/11/2026)

### Qué se agregó

- Página **`/ayuda`** con las preguntas agrupadas por tema (préstamos, reservas, reseñas, cuenta y seguridad), un buscador y enlaces directos a cada pregunta (`/ayuda#id`). Se llega desde "Ayuda" en el menú y desde el pie de página.
- Archivos: `src/data/faq.js`, `src/views/help.handlebars`, `src/public/js/faq.js`, ruta `/ayuda` en `src/routes/views.router.js`, estilos en `src/public/css/styles.css`.

### Cómo funciona

1. `buildFaq()` devuelve los temas con sus preguntas. Cada pregunta tiene un `id` estable, la pregunta, la respuesta en párrafos y palabras clave para el buscador. **Las cifras de las respuestas salen de las constantes del sistema**: `LOAN_DAYS`, `MAX_ACTIVE_LOANS`, `HOLD_DAYS`, `MAX_RESERVATIONS`, `COMMENT_MAX`, `RESET_MINUTES`, `LOGIN_MAX_ATTEMPTS`, `LOGIN_WINDOW_MINUTES`, `SESSION_HOURS` y las reglas de `passwordPolicy.js`.
2. La ruta arma, para cada pregunta, el texto que usa el buscador (tema, pregunta, respuesta y palabras clave), en minúsculas y sin tildes.
3. Cada pregunta es un `<details>`: se abre y se cierra con teclado y con el lector de pantalla, sin JavaScript. El resumen mide 48 px de alto.
4. `faq.js` filtra mientras se escribe:
   - normaliza tildes y mayúsculas, así "contrasena" encuentra "contraseña";
   - exige todas las palabras;
   - abre las coincidencias;
   - oculta los temas vacíos y anuncia la cantidad de resultados.
   Si la dirección trae `#id`, abre esa pregunta y le pasa el foco. Sin JavaScript se ven todas las preguntas.

### Por qué

- **Las respuestas no pueden contradecir al sistema:** si mañana el plazo cambia, una ayuda escrita a mano quedaría vieja sin que nadie lo note. Leyendo las constantes, la respuesta cambia con la regla. Hay un test que lo comprueba.
- El límite de 3 libros estaba escrito a mano en el controlador de préstamos, en "Mis préstamos", en el catálogo y en el texto del registro: ahora es `MAX_ACTIVE_LOANS` en `src/utils/loans.js` y todos lo leen de ahí.
- **`<details>` y no un acordeón propio:** es nativo, accesible y funciona sin JavaScript.
- **Una sola fuente:** las respuestas viven en `buildFaq()` y la página las arma desde ahí.

### Tests

`test/faq.test.js` (4 tests): ids únicos y respuestas completas; las cifras son las de las constantes; la página muestra todas las preguntas y está enlazada en el menú y en el pie; el registro usa el mismo límite de préstamos.

---

## Recuperar la contraseña por email (25/11/2026)

### Qué se agregó

| Pieza | Archivo | Para qué |
|---|---|---|
| Colección `PasswordResets` | `src/dao/models/PasswordReset.js` | Pedidos pendientes: usuario, **hash** del token y vencimiento (MongoDB borra los vencidos) |
| `sendResetEmail`, `findValidReset`, `consumeReset`, `clearResets` | `src/utils/passwordReset.js` | Token de un solo uso que vence a los 30 minutos y email con el link |
| `mailer.send`, `appUrl`, `escapeHtml` | `src/utils/mailer.js` | Envío con la API de Brevo (con `fetch`, sin SDK); el dominio del link sale de `APP_URL` |
| `POST /api/sessions/forgot` y `POST /api/sessions/reset` | `src/controllers/sessions.controller.js` | Pedir el link y crear la contraseña nueva |
| `forgotLimiter` | mismo archivo | 3 pedidos por email y conexión, y 10 por conexión, cada hora |
| Páginas `/recuperar` y `/restablecer` | `forgot.handlebars`, `reset.handlebars`, `src/public/js/recover.js` | Formularios, y el link "¿Olvidaste tu contraseña?" en el login |
| Variables nuevas | `.env.example` | `APP_URL`, `BREVO_API_KEY`, `MAIL_FROM`, `MAIL_FROM_NAME` |

### Cómo funciona

1. **El pedido.** En `/recuperar` se escribe el email.
   - El servidor valida el formato y cuenta el pedido en el límite, exista o no la cuenta.
   - **Responde siempre el mismo mensaje.**
   - Si la cuenta existe, el email se envía **después de responder** (sin `await`): ni el texto ni la demora revelan qué emails están registrados.
2. **El token.** `sendResetEmail` borra los pedidos anteriores de esa cuenta y genera 32 bytes aleatorios en `base64url`. En la base guarda **solo el SHA-256**, con vencimiento a los 30 minutos (índice TTL).
3. **El email.** El link es `${APP_URL}/restablecer?token=…`. En producción `APP_URL` es obligatoria: si falta, no se envía nada y se registra el error. El nombre de la cuenta se escapa en el HTML del email.
4. **El formulario.** `/restablecer` busca el pedido vigente por el hash del token.
   - Si existe, muestra el formulario con la lista de requisitos de la contraseña; si no, "El link venció o ya se usó" y un botón para pedir otro.
   - La página responde con `Referrer-Policy: no-referrer`, para que el token no viaje a otro sitio.
5. **La contraseña nueva.** `POST /api/sessions/reset`:
   - aplica la regla del registro;
   - recién con todo validado, **consume** el token con `findOneAndDelete`: de dos usos simultáneos del mismo link, gana uno;
   - guarda el hash nuevo y sube `sessionVersion`, lo que **cierra todas las sesiones**;
   - borra los demás pedidos y limpia el bloqueo de login de esa cuenta.
6. **Sin clave de Brevo.** En desarrollo el email se imprime en la consola del servidor, con el link para probar. En producción no se envía nada y queda el error en el log.

### Por qué

- **Recuperación sin el administrador:** quien olvida la contraseña la recupera solo, probando que es dueño del email. El administrador no tiene que conocer ni generar contraseñas ajenas.
- **Guardar el hash y no el token:** si alguien lee la base (un backup, un acceso indebido), no puede usar los links pendientes.
- **`APP_URL` y no el `Host` del pedido:** con el `Host` alguien podría pedir el link de otra persona con `Host: sitio-falso.com`. La víctima recibiría un email legítimo con un link al sitio falso, que le robaría el token. Hay un test con `Host` y `X-Forwarded-Host` falsos.
- **Misma respuesta exista o no la cuenta, y envío en segundo plano:** evita usar el formulario para averiguar qué emails tienen cuenta.
- **Validar antes de consumir el token:** una contraseña débil no gasta el link; la persona la corrige y vuelve a intentar.
- **Cerrar todas las sesiones:** si alguien estaba usando la cuenta, recuperar la contraseña lo deja afuera.
- **Brevo con `fetch`:** permite enviar desde un email verificado sin dominio propio, con 300 envíos por día gratis. Es una llamada HTTP, así que no suma una dependencia.

### Límites conocidos

- El límite de pedidos vive en la memoria del proceso, igual que el del login.
- Si Brevo falla, la persona no se entera (ve el mismo mensaje de siempre). El error queda en el log del servidor.
- Los emails pueden llegar a spam mientras el remitente no tenga un dominio propio verificado.

### Tests

En `test/passwordReset.test.js` (10 tests). Ninguno llama a Brevo: se reemplaza `mailer.send`.

- Pedido:
  - misma respuesta con y sin cuenta, y email solo a la que existe;
  - en la base queda el hash;
  - el link usa `APP_URL` aunque el `Host` sea falso.
- Validación del email y límite de pedidos.
- Restablecer:
  - con el link se cambia la contraseña y se cierran las sesiones;
  - el link no sirve dos veces;
  - pedir otro link anula el anterior;
  - un link vencido no sirve;
  - una contraseña débil no gasta el link.
- Ataques: tokens inventados u operadores, y dos usos simultáneos (gana uno).
- El email escapa el nombre.
- El login ofrece recuperar la contraseña.

---

## Mi perfil y cierre de las otras sesiones (25/11/2026)

### Qué se agregó

| Pieza | Archivo | Para qué |
|---|---|---|
| `sessionVersion` en el usuario | `src/dao/models/User.js` | Número que sube cada vez que cambia la contraseña |
| `sv` en el token | `src/utils/auth.js` (`signToken`) | Cada token guarda la versión de sesión que había al firmarse |
| `attachUser` asíncrono | `src/middlewares/auth.js` | Además de la firma, compara la versión del token con la del usuario; nombre y rol salen de la base |
| `changePassword(id, hash)` | `src/dao/Users.dao.js`, `src/repository/UserRepository.js` | Contraseña nueva y versión +1 en una sola operación |
| `PUT /api/sessions/profile` | `src/controllers/sessions.controller.js` | Cambiar nombre y apellido |
| `PUT /api/sessions/password` | mismo archivo | Cambiar la contraseña: pide la actual, aplica la regla del registro, cierra las otras sesiones |
| `passwordChangeLimiter` | mismo archivo | 5 intentos con la contraseña actual equivocada por cuenta y conexión cada 15 minutos |
| Página `/perfil` | `src/views/profile.handlebars`, `src/public/js/profile.js`, `styles.css` | Dos formularios (datos y contraseña) y el link "Mi perfil" en el menú de la cuenta |

### Cómo funciona

1. Al iniciar sesión, `signToken` guarda en el token `sv`, la versión de sesión del usuario: 0 para todos al principio.
2. En cada pedido con cookie, `attachUser` verifica la firma y busca al usuario por id, trayendo solo nombre, email, rol y versión.
   - Si la cuenta no existe o la versión no coincide, la sesión se descarta y se borra la cookie.
   - Un token sin `sv`, de antes de este cambio, cuenta como versión 0: sigue valiendo hasta que se cambie la contraseña.
3. **Cambiar la contraseña:**
   - pasa por el límite de intentos;
   - compara la actual con bcrypt;
   - aplica `passwordProblem` con email, nombre y apellido, la misma regla del registro;
   - rechaza repetir la actual.
   Después `changePassword` guarda el hash nuevo y suma 1 a `sessionVersion` en un solo `findByIdAndUpdate`. La respuesta trae una cookie nueva con la versión nueva: esta sesión sigue y todas las demás, incluido el token viejo de este mismo navegador, dejan de valer.
4. **Cambiar el nombre:** se recorta, se unifican los espacios y se limita a 50 caracteres. Como `attachUser` lee el nombre de la base, el menú lo muestra al instante en todas las sesiones, sin firmar un token nuevo. El email y el rol no se cambian desde acá.

### Por qué

- **Versión de sesión y no lista de tokens revocados:** con un número por usuario alcanza para cerrar todas las sesiones de una vez. No hay que guardar cada token ni limpiar una colección, y un solo cambio invalida todo lo anterior.
- **Una consulta por pedido:** es una búsqueda por `_id`, que es el índice principal, con proyección de cinco campos. A cambio, el rol y el nombre siempre están al día: quitarle el rol de administrador a alguien le corta el acceso al panel en ese momento, no cuando vence su token de 8 horas.
- **Pedir la contraseña actual:** con una sesión abierta en una computadora compartida, otra persona no puede cambiar la contraseña y dejar afuera al dueño. Por eso ese paso tiene su propio límite de intentos.
- **Respuesta 400 y no 401 si la actual es incorrecta:** el usuario sí tiene sesión. Un 401 sugeriría que tiene que volver a iniciarla.
- **Una sola operación para contraseña y versión:** si fueran dos escrituras y la segunda fallara, quedaría la contraseña nueva con las sesiones viejas abiertas.

### Límites conocidos

- Cerrar sesión (`/logout`) sigue borrando solo la cookie de ese navegador. Si alguien copió ese token, vale hasta que venza o hasta que se cambie la contraseña.
- No hay "cerrar todas mis sesiones" sin cambiar la contraseña; con `sessionVersion` sería un botón más.
- El límite de intentos vive en la memoria del proceso, igual que el del login.

### Tests

En `test/profile.test.js` (10 tests):

- La página pide sesión y escapa los datos.
- Cambio de nombre:
  - se ve al instante;
  - no permite cambiar email, rol ni contraseña;
  - rechaza vacíos, operadores y más de 50 caracteres.
- Sin sesión, 401.
- Cambio de contraseña:
  - cierra el otro dispositivo y el token viejo, pero no la sesión actual;
  - la contraseña vieja deja de servir;
  - con la actual equivocada responde 400, y después de 5 intentos, 429;
  - aplica la regla del registro y no acepta repetir la actual.
- Sesiones:
  - un token sin versión sigue valiendo;
  - quitarle el rol de administrador corta el acceso al panel al instante;
  - borrar la cuenta corta su sesión.

---

## Tests automáticos en GitHub y pull requests (18/11/2026)

### Qué se agregó

| Pieza | Archivo | Para qué |
|---|---|---|
| Workflow "Tests" | `.github/workflows/tests.yml` | Corre `npm ci`, `npm test` y `npm audit --omit=dev --audit-level=high` en cada pull request y en cada push a `main` |
| Plantilla de pull request | `.github/pull_request_template.md` | Cada PR cuenta qué cambia, cómo se probó, qué no se verificó y qué hacer después de unirlo |
| Guía de ramas | `CONTRIBUTING.md` | Una rama por cambio con prefijo según el tipo; cómo se une un PR |
| Insignia de estado | `README.md` | Muestra si los tests de `main` pasan |

### Cómo funciona

1. Cada cambio va en su propia rama y se sube como pull request contra `main`.
2. GitHub Actions corre el workflow en Ubuntu con Node 24, la misma versión mayor que usa Render.
   - Cada archivo de test levanta su propia MongoDB en memoria.
   - Con `npm test`, `getJwtSecret()` (en `src/utils/auth.js`) usa una clave solo de prueba. Por eso el workflow no necesita secretos del repositorio.
3. El PR se une a `main` solo con el chequeo en verde (regla de protección de la rama). Recién ahí Render publica.

### Por qué

- **Una máquina limpia:** `npm ci` instala exactamente lo que dice `package-lock.json`. Detecta lo que en la computadora de desarrollo anda por un archivo sin commitear o una dependencia instalada a mano. También detecta un `.env` local del que dependan los tests sin que se note.
- **Solo lectura:** con `permissions: contents: read` y `persist-credentials: false`, una acción o dependencia comprometida no tendría un token con permiso de escritura en el repo.
- **`concurrency`:** un push nuevo a la misma rama cancela la corrida vieja.
- **Caché del binario de MongoDB:** se guarda fuera de `node_modules`, porque `npm ci` borra esa carpeta.

### Límites conocidos

- Las acciones están fijadas por versión mayor (`@v4`), no por hash de commit.
- El escaneo de secretos (ggshield) corre en el hook de pre-commit local y en la integración de GitGuardian del repositorio, no dentro del workflow.
