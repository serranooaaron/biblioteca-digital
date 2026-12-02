import chai from 'chai';
import supertest from 'supertest';
import mongoose from 'mongoose';
import { readFileSync } from 'node:fs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';

const { expect } = chai;
const requester = supertest(app);
const css = readFileSync(new URL('../src/public/css/styles.css', import.meta.url), 'utf8');

// Variables de color de un bloque del CSS (#rrggbb).
const tokensOf = (selector) => {
  const start = css.indexOf(selector);
  const block = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map(([, name, hex]) => [name, hex.toLowerCase()]));
};
const light = tokensOf(':root {');
const dark = tokensOf(':root[data-theme="dark"] {');

// Contraste WCAG entre dos colores, y un color mezclado sobre otro (como color-mix con transparente).
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex) => {
  const [r, g, b] = channels(hex).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};
const mix = (color, base, amount) => `#${channels(color).map((v, i) => Math.round(v * amount + channels(base)[i] * (1 - amount)).toString(16).padStart(2, '0')).join('')}`;

// Texto: 4.5:1. Bordes de campos, foco y estrellas: 3:1 (WCAG 1.4.3 y 1.4.11).
const pairs = (t) => [
  ['texto sobre fondo', t.ink, t.bg, 4.5],
  ['texto sobre tarjeta', t.ink, t.surface, 4.5],
  ['texto sobre papel', t.ink, t.paper, 4.5],
  ['secundario sobre fondo', t.muted, t.bg, 4.5],
  ['secundario sobre tarjeta', t.muted, t.surface, 4.5],
  ['secundario sobre superficie 2', t.muted, t['surface-2'], 4.5],
  ['link sobre fondo', t.accent, t.bg, 4.5],
  ['link sobre tarjeta', t.accent, t.surface, 4.5],
  ['botón principal', t['on-accent'], t.accent, 4.5],
  ['botón principal (hover)', t['on-accent'], t['accent-hover'], 4.5],
  ['peligro sobre tarjeta', t.danger, t.surface, 4.5],
  ['aviso de vencido', t['on-danger'], t.danger, 4.5],
  ['badge disponible', t.ok, mix(t.ok, t.surface, 0.12), 4.5],
  ['badge apartado', t['gold-ink'], mix(t.gold, t.surface, 0.16), 4.5],
  ['badge peligro', t.danger, mix(t.danger, t.surface, 0.1), 4.5],
  ['aviso de email', t['gold-ink'], t['warn-surface'], 4.5],
  ['aviso flotante', t['inverse-text'], t['inverse-bg'], 4.5],
  ['borde de campo sobre tarjeta', t['border-strong'], t.surface, 3],
  ['borde de campo sobre fondo', t['border-strong'], t.bg, 3],
  ['foco sobre fondo', t.focus, t.bg, 3],
  ['estrella llena', t.gold, t.paper, 3],
  ['estrella vacía', t['star-off'], t.paper, 3],
];

describe('Temas claro y oscuro', function () {
  for (const [name, theme] of [['claro', light], ['oscuro', dark]]) {
    it(`el tema ${name} cumple el contraste mínimo en cada combinación`, function () {
      for (const [label, fg, bg, min] of pairs(theme)) {
        expect(fg, `${label}: falta la variable`).to.match(/^#/);
        expect(contrast(fg, bg), `${label} (${fg} sobre ${bg})`).to.be.at.least(min);
      }
    });
  }

  it('el claro cálido no usa blanco puro ni negro puro y emite menos luz que un blanco', function () {
    expect(Object.values(light)).to.not.include.members(['#ffffff', '#000000']);
    expect(luminance(light.bg)).to.be.below(0.8);
  });

  it('el oscuro se aplica por preferencia del sistema (salvo elección de claro) y por el botón, con los mismos valores', function () {
    const mediaStart = css.indexOf(':root:not([data-theme="light"]) {');
    expect(mediaStart, 'bloque de preferencia del sistema').to.be.above(0);
    const fromSystem = Object.fromEntries([...css.slice(mediaStart, css.indexOf('}', mediaStart)).matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map(([, n, h]) => [n, h.toLowerCase()]));
    expect(fromSystem).to.deep.equal(dark);
    expect(Object.keys(dark)).to.have.members(Object.keys(light));
  });

  it('cambiar el tema no muestra avisos y los avisos no se apilan fuera de la pantalla', function () {
    const appJs = readFileSync(new URL('../src/public/js/app.js', import.meta.url), 'utf8');
    const themeHandler = appJs.slice(appJs.indexOf("themeToggle?.addEventListener('click'"), appJs.indexOf('systemDark.addEventListener'));
    expect(themeHandler).to.not.include('toast(');
    expect(appJs).to.include('const MAX_TOASTS = 3;');
    expect(appJs).to.include('while (container.children.length > MAX_TOASTS)');
  });

  it('fuera de las variables no hay colores escritos a mano (salvo las tapas generadas)', function () {
    const withoutTokens = css
      .replace(/:root \{[\s\S]*?\n\}/, '')
      .replace(/@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="light"\]\) \{[\s\S]*?\n {2}\}\n\}/, '')
      .replace(/:root\[data-theme="dark"\] \{[\s\S]*?\n\}/, '')
      .replace(/\.cover--generated \{[\s\S]*?\n\}/, '')
      .replace(/^\.cover__author \{[^}]*\}/m, '');
    expect(withoutTokens.match(/#[0-9a-f]{3,8}\b|rgb\(\d/gi)).to.equal(null);
  });

  describe('Página', function () {
    let mongoServer;
    before(async function () {
      mongoServer = await MongoMemoryServer.create();
      await mongoose.connect(mongoServer.getUri());
    });
    after(async function () { await mongoose.disconnect(); await mongoServer.stop(); });

    it('aplica el tema guardado antes de pintar y ofrece el botón de tema en todas las páginas', async function () {
      for (const path of ['/', '/catalogo', '/ayuda', '/login']) {
        const page = await requester.get(path).expect(200);
        const head = page.text.slice(0, page.text.indexOf('</head>'));
        // Script normal (sin module ni defer) antes de la hoja de estilos.
        expect(head.indexOf('<script src="/js/theme.js"></script>'), path).to.be.above(0).and.below(head.indexOf('/css/styles.css'));
        expect(head).to.include('<meta name="color-scheme" content="light dark" />');
        expect(page.text, path).to.include('data-theme-toggle');
      }
      const script = await requester.get('/js/theme.js').expect(200);
      expect(script.text).to.include("localStorage.getItem('biblioteca-tema')").and.include('catch');
    });
  });
});
