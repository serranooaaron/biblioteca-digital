// El día de la biblioteca es el de Argentina, tenga la hora que tenga el servidor. En producción
// el servidor usa UTC, tres horas más: con la hora del sistema, el último día para devolver un
// libro terminaba a las 21:00. Todo lo que cuente días o muestre una fecha pasa por acá.
export const TIME_ZONE = 'America/Argentina/Buenos_Aires';
const DAY_MS = 24 * 60 * 60 * 1000;

const dayParts = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric' });
const offsetName = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, timeZoneName: 'longOffset' });

// Número de día del calendario de acá: dos momentos del mismo día dan el mismo número.
const dayNumber = (date) => {
  const { year, month, day } = Object.fromEntries(dayParts.formatToParts(new Date(date)).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(year, month - 1, day) / DAY_MS;
};

// Diferencia con UTC en ese momento, en milisegundos ("GMT-03:00" son tres horas menos).
const offsetAt = (date) => {
  const name = offsetName.formatToParts(date).find(({ type }) => type === 'timeZoneName').value;
  const [, sign, hours, minutes] = name.match(/([+-])(\d{2}):(\d{2})/) ?? [null, '+', 0, 0];
  return (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * 60 * 1000;
};

// Días de calendario entre dos momentos (negativo si `to` es anterior).
export const daysBetween = (from, to) => dayNumber(to) - dayNumber(from);

// Último instante del día que cae `days` días después de `from`: "hasta el 12" incluye todo el 12.
export const endOfDay = (from = new Date(), days = 0) => {
  const nextMidnight = new Date((dayNumber(from) + days + 1) * DAY_MS);
  return new Date(nextMidnight.getTime() - offsetAt(nextMidnight) - 1);
};

// Formato de fecha en español y con el día de acá.
export const dayFormat = (options) => {
  const formatter = new Intl.DateTimeFormat('es-AR', { ...options, timeZone: TIME_ZONE });
  return (value) => formatter.format(new Date(value));
};
