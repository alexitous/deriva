// Verificación: sirve dist/, abre Chromium sin GPU con ?capture, maneja window.lab,
// comprueba estados y guarda capturas en shots/. Sale con código != 0 si algo falla.
import { chromium } from 'playwright-core';
import http from 'http';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve('dist');
const OUT = path.resolve('shots');
fs.mkdirSync(OUT, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json' };
const srv = http.createServer((q, r) => {
  let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  if (f.endsWith(path.sep) || f === ROOT) f = path.join(ROOT, 'index.html');
  fs.readFile(f, (e, d) => {
    if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream' });
    r.end(d);
  });
}).listen(0);
await new Promise((ok) => srv.once('listening', ok));
const URL0 = `http://localhost:${srv.address().port}/`;

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/root/.hermes/tools/chromium-1248/chrome-linux64/chrome',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const errores = [];
let fallos = 0;
const check = (nombre, ok, extra = '') => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${nombre} ${extra}`);
  if (!ok) fallos++;
};

const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errores.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => errores.push(String(e)));
page.on('requestfailed', (r) => errores.push('petición fallida: ' + r.url()));
await page.goto(URL0 + '?capture', { waitUntil: 'commit', timeout: 90000 });
await page.waitForFunction('window.lab && window.lab.ready', null, { timeout: 120000 });

const ev = (fn, arg) => page.evaluate(fn, arg);
const shot = (nombre) => page.screenshot({ path: path.join(OUT, nombre + '.png'), timeout: 120000 });
const cerca = (a, b, tol) => Math.abs(a - b) <= tol;

// 1. Arranque en `inicio`.
const nivel = JSON.parse(fs.readFileSync('src/nivel/estacion.json', 'utf8'));
let s = await ev(() => { lab.reset(); lab.step(1 / 60, 2); return lab.state(); });
const [ix, iy, iz] = nivel.inicio.pos;
check('empieza en inicio', cerca(s.pos[0], ix, 0.05) && cerca(s.pos[1], iy, 0.1) && cerca(s.pos[2], iz, 0.05), JSON.stringify(s.pos));
check('yaw inicial', cerca(s.yaw, nivel.inicio.yaw, 1e-6));

// 2. Capturas (sala y pasillo) y presupuesto de dibujo.
await ev(() => { lab.teleport(3, 0, 2.5); lab.look(Math.PI / 4, -0.08); lab.step(1 / 60, 3); });
await shot('sala');
s = await ev(() => lab.state());
check('presupuesto: llamadas de dibujo < 100', s.drawCalls > 0 && s.drawCalls < 100, `calls=${s.drawCalls}`);
check('presupuesto: triángulos < 300000', s.triangulos > 0 && s.triangulos < 300000, `tris=${s.triangulos}`);
await ev(() => { lab.teleport(0, 0, -4); lab.look(0, 0); lab.step(1 / 60, 3); });
await shot('pasillo');

// 3. Se mantiene sobre el suelo 5 s, también si cae desde arriba.
s = await ev(() => { lab.reset(); lab.step(1 / 60, 300, false); return lab.state(); });
check('no se cae por el suelo en 5 s', cerca(s.pos[1], 0, 0.05) && s.enSuelo, `y=${s.pos[1].toFixed(3)}`);
s = await ev(() => { lab.teleport(0, 1, 0); lab.step(1 / 60, 120, false); return lab.state(); });
check('cae desde 1 m y aterriza', cerca(s.pos[1], 0, 0.05) && s.enSuelo, `y=${s.pos[1].toFixed(3)}`);

// 4. Avanza al pulsar adelante (entrada programática: yaw 0 mira a -Z).
s = await ev(() => { lab.reset(); lab.move(0, 1); lab.step(1 / 60, 30, false); lab.move(0, 0); return lab.state(); });
check('avanza con adelante (lab.move)', s.pos[2] < iz - 1.5 && cerca(s.pos[0], ix, 0.05), JSON.stringify(s.pos.map((v) => +v.toFixed(2))));

// 5. Avanza al pulsar W en el teclado real.
await ev(() => lab.reset());
await page.keyboard.down('KeyW');
await ev(() => lab.step(1 / 60, 30, false));
await page.keyboard.up('KeyW');
s = await ev(() => lab.state());
check('avanza con la tecla W', s.pos[2] < iz - 1.5, `z=${s.pos[2].toFixed(2)}`);

// 6. No atraviesa paredes: oeste de la sala (x = -4), sur (z = 3) y fondo del pasillo (z = -15).
s = await ev(() => { lab.reset(); lab.look(Math.PI / 2, 0); lab.move(0, 1); lab.step(1 / 60, 240, false); return lab.state(); });
check('no atraviesa la pared oeste', s.pos[0] > -4 && s.pos[0] < -3.5, `x=${s.pos[0].toFixed(2)}`);
s = await ev(() => { lab.reset(); lab.look(Math.PI, 0); lab.move(0, 1); lab.step(1 / 60, 120, false); return lab.state(); });
check('no atraviesa la pared sur', s.pos[2] < 3 && s.pos[2] > 2.5, `z=${s.pos[2].toFixed(2)}`);
s = await ev(() => { lab.reset(); lab.look(0, 0); lab.move(0, 1); lab.step(1 / 60, 600, false); return lab.state(); });
check('recorre el pasillo y no atraviesa el fondo', s.pos[2] > -15 && s.pos[2] < -14.5 && cerca(s.pos[0], 0, 0.1), JSON.stringify(s.pos.map((v) => +v.toFixed(2))));
s = await ev(() => { lab.reset(); lab.teleport(0, 0, -8); lab.look(-Math.PI / 2, 0); lab.move(0, 1); lab.step(1 / 60, 120, false); return lab.state(); });
check('no atraviesa la pared del pasillo', s.pos[0] > 0.8 && s.pos[0] < 1.25, `x=${s.pos[0].toFixed(2)}`);
await ev(() => { lab.move(0, 0); lab.reset(); });

// 7. Sin errores de consola.
check('sin errores de consola', errores.length === 0, errores.join(' | '));

await browser.close();
srv.close();
console.log(fallos ? `\n${fallos} comprobaciones fallidas` : '\nTodo correcto');
process.exit(fallos ? 1 : 0);
