// Formato común de todos los emails de la biblioteca: arma el HTML y el texto plano con los mismos
// datos, así las dos versiones nunca dicen cosas distintas.
//
// El HTML está hecho para clientes de correo, no para navegadores: tablas de 600 px con los
// estilos en línea (Gmail y Outlook descartan buena parte del CSS), sin imágenes (el nombre de la
// biblioteca es texto y se ve aunque el cliente las bloquee) y con los colores de
// src/public/css/styles.css: papel, tinta, verde y dorado, con títulos en serif.
// El modo oscuro lo activan Apple Mail, Mail de iOS y Outlook con prefers-color-scheme; Gmail
// invierte por su cuenta, por eso la franja de arriba ya es oscura (tinta) y el botón es verde con
// texto claro, que se lee en los dos casos.
import { escapeHtml } from './mailer.js';

// Tokens de la biblioteca (tema claro y oscuro de styles.css).
const C = {
  bg: '#ede4d3', surface: '#f7f1e6', surface2: '#e6dcc8', border: '#d8ccb6',
  text: '#2e2620', muted: '#665847', accent: '#2f6b5a', onAccent: '#fbf8f2',
  gold: '#a8701c', goldLight: '#e0b062', goldInk: '#6e4710', warnSurface: '#f1dfb8', danger: '#a8321f',
  dark: { bg: '#1a1613', surface: '#25201b', surface2: '#2e2822', border: '#3a322a', text: '#ede4d6', muted: '#b5a894', accent: '#8cc9b4' },
};

// Color de la etiqueta de estado. Cada una trae su propio fondo: se lee igual en claro y en oscuro.
const BADGES = {
  ok: { bg: C.accent, fg: C.onAccent, icon: '✓' },
  wait: { bg: C.warnSurface, fg: C.goldInk, icon: '◷' },
  alert: { bg: C.danger, fg: C.onAccent, icon: '!' },
  info: { bg: C.text, fg: C.surface, icon: '→' },
};

const FONT = "'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const SERIF = "Georgia,'Times New Roman',serif";

// Un párrafo es un texto o una lista de partes; { strong: '...' } va en negrita.
const toParts = (paragraph) => (Array.isArray(paragraph) ? paragraph : [paragraph]).filter((part) => part !== null && part !== undefined && part !== '');
const partHtml = (part) => (typeof part === 'object'
  ? `<strong class="em-text" style="color:${C.text}">${escapeHtml(part.strong)}</strong>`
  : escapeHtml(part));
const partText = (part) => (typeof part === 'object' ? String(part.strong) : String(part));
const paragraphText = (paragraph) => toParts(paragraph).map(partText).join('');
const paragraphHtml = (paragraph) => toParts(paragraph).map(partHtml).join('');

const CSS = `
body,.em-body{margin:0;padding:0;background:${C.bg};-webkit-text-size-adjust:100%}
table{border-collapse:collapse}
a{color:${C.accent}}
@media (max-width:620px){
  .em-card{width:100%!important;border-radius:0!important;border-left:0!important;border-right:0!important}
  .em-outer{padding:0!important}
  .em-pad{padding-left:20px!important;padding-right:20px!important}
  .em-title{font-size:24px!important}
}
@media (prefers-color-scheme:dark){
  body,.em-body,.em-bg{background:${C.dark.bg}!important}
  .em-card{background:${C.dark.surface}!important;border-color:${C.dark.border}!important}
  .em-text{color:${C.dark.text}!important}
  .em-muted{color:${C.dark.muted}!important}
  .em-line{border-color:${C.dark.border}!important}
  .em-box{background:${C.dark.surface2}!important}
  .em-link{color:${C.dark.accent}!important}
  .em-quote{border-color:${C.dark.accent}!important}
}
[data-ogsc] .em-card{background:${C.dark.surface}!important}
[data-ogsc] .em-text{color:${C.dark.text}!important}
[data-ogsc] .em-muted{color:${C.dark.muted}!important}
[data-ogsc] .em-link{color:${C.dark.accent}!important}
`;

const row = (inner, { pad = '16px 32px 0', extra = '', cls = 'em-pad' } = {}) =>
  `<tr><td class="${cls}" style="padding:${pad};${extra}">${inner}</td></tr>`;

// Caja destacada con los datos para guardar: libro, vencimiento, motivo.
const boxHtml = (facts) => {
  const lines = facts.map((fact, i) => `${i ? '<div style="height:12px;line-height:12px;font-size:0">&nbsp;</div>' : ''}`
    + `<span class="em-muted" style="color:${C.muted};font-size:13px">${escapeHtml(fact.label)}</span><br>`
    + `<strong class="em-text" style="color:${C.text};font-size:17px;word-break:break-word;overflow-wrap:anywhere">${escapeHtml(fact.value)}</strong>`).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="em-box" style="background:${C.surface2};border-radius:10px">`
    + `<tr><td style="padding:16px 18px;font:400 14px/1.5 ${FONT}">${lines}</td></tr></table>`;
};

// Mensaje citado (lo que escribió alguien en el formulario de contacto), con los saltos de línea.
const quoteHtml = (quote) => `<div class="em-text em-quote" style="white-space:pre-line;border-left:3px solid ${C.accent};padding:4px 0 4px 14px;margin:0;font:400 15px/1.6 ${FONT};color:${C.text};word-break:break-word;overflow-wrap:anywhere">${escapeHtml(quote)}</div>`;

// Botón que se ve igual en Outlook de escritorio: celda con fondo y link con relleno.
const buttonHtml = (cta) => '<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>'
  + `<td style="background:${C.accent};border-radius:10px">`
  + `<a href="${escapeHtml(cta.url)}" target="_blank" style="display:inline-block;padding:14px 28px;font:700 16px/1 ${FONT};color:${C.onAccent};text-decoration:none;border-radius:10px">${escapeHtml(cta.label)} &rarr;</a>`
  + '</td></tr></table>';

/**
 * Arma un email con el formato de la biblioteca.
 * @param {object} mail
 * @param {string} mail.preheader  texto que la bandeja muestra debajo del asunto
 * @param {{label: string, tone: 'ok'|'wait'|'alert'|'info'}} [mail.badge]
 * @param {string} mail.title
 * @param {string} [mail.greeting]  'Hola, Ana:'
 * @param {Array} [mail.intro]  párrafos antes de la caja
 * @param {Array<{label: string, value: string}>} [mail.facts]  caja destacada
 * @param {string} [mail.quote]  mensaje citado
 * @param {Array} [mail.body]  párrafos después de la caja
 * @param {{label: string, url: string}} [mail.cta]
 * @param {string} [mail.note]  aclaración chica al pie
 * @param {string|null} [mail.siteUrl]  dirección del sitio para el pie
 * @returns {{html: string, text: string}}
 */
export const renderEmail = ({ preheader = '', badge = null, title, greeting = '', intro = [], facts = [], quote = '', body = [], cta = null, note = '', siteUrl = null }) => {
  // ----- Texto plano: los mismos datos, en orden de lectura.
  const text = [
    greeting,
    '',
    ...intro.map(paragraphText).flatMap((line) => [line, '']),
    ...facts.map((fact) => `${fact.label}: ${fact.value}`),
    ...(facts.length ? [''] : []),
    ...(quote ? [quote, ''] : []),
    ...body.map(paragraphText).flatMap((line) => [line, '']),
    ...(cta ? [`${cta.label}: ${cta.url}`, ''] : []),
    note,
    '',
    siteUrl ? `Biblioteca Digital · ${siteUrl}` : 'Biblioteca Digital',
  ]
    // Sin líneas vacías repetidas ni al principio.
    .filter((line, i, all) => line !== '' || (i > 0 && all[i - 1] !== ''))
    .join('\n')
    .trim();

  // ----- HTML
  const tone = badge ? BADGES[badge.tone] ?? BADGES.info : null;
  const parts = [];

  parts.push(row(
    (tone ? `<span style="display:inline-block;background:${tone.bg};color:${tone.fg};font:700 12px/1 ${FONT};letter-spacing:.06em;text-transform:uppercase;padding:7px 12px;border-radius:999px">${tone.icon} ${escapeHtml(badge.label)}</span>` : '')
    + `<h1 class="em-text em-title" style="margin:${tone ? 16 : 0}px 0 8px;font:700 28px/1.2 ${SERIF};color:${C.text}">${escapeHtml(title)}</h1>`
    + (greeting ? `<p class="em-text" style="margin:16px 0 0;font:600 16px/1.5 ${FONT};color:${C.text}">${escapeHtml(greeting)}</p>` : '')
    + intro.map((paragraph) => `<p class="em-muted" style="margin:8px 0 0;font:400 16px/1.5 ${FONT};color:${C.muted}">${paragraphHtml(paragraph)}</p>`).join(''),
    { pad: '32px 32px 0' },
  ));
  if (facts.length) parts.push(row(boxHtml(facts), { pad: '20px 32px 0' }));
  if (quote) parts.push(row(quoteHtml(quote), { pad: '20px 32px 0' }));
  if (body.length) {
    parts.push(row(body.map((paragraph) => `<p class="em-text" style="margin:0 0 10px;font:400 15px/1.55 ${FONT};color:${C.text}">${paragraphHtml(paragraph)}</p>`).join(''), { pad: '20px 32px 0' }));
  }
  if (cta) parts.push(row(buttonHtml(cta), { pad: '16px 32px 0' }));

  const footer = (note ? `${escapeHtml(note)}<br>` : '')
    + (siteUrl ? `<a class="em-link" href="${escapeHtml(siteUrl)}" target="_blank" style="color:${C.accent}">Biblioteca Digital</a> · Si tienes dudas, escríbenos desde la página de Ayuda.` : 'Biblioteca Digital · Si tienes dudas, escríbenos desde la página de Ayuda.');
  parts.push('<tr><td class="em-pad" style="padding:32px 32px 0"></td></tr>');
  parts.push(row(`<span class="em-muted" style="color:${C.muted}">${footer}</span>`, {
    pad: '20px 32px 24px',
    extra: `border-top:1px solid ${C.border};font:400 12px/1.6 ${FONT}`,
    cls: 'em-pad em-line',
  }));

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(title)}</title>
<style>${CSS}</style>
</head>
<body class="em-body" style="margin:0;padding:0;background:${C.bg}">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="em-bg" style="background:${C.bg}">
<tr><td class="em-outer" align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="em-card" style="width:600px;max-width:600px;background:${C.surface};border:1px solid ${C.border};border-radius:16px;overflow:hidden">
<tr><td class="em-pad" style="background:${C.text};padding:20px 32px"><span style="font:700 22px/1 ${SERIF};color:${C.surface}">Biblioteca <em style="color:${C.goldLight}">Digital</em></span></td></tr>
<tr><td style="height:4px;line-height:4px;font-size:0;background:${C.gold}">&nbsp;</td></tr>
${parts.join('\n')}
</table>
</td></tr>
</table>
</body>
</html>`;

  return { html, text };
};
