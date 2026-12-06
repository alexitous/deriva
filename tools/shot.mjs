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
await ev(() => { document.documentElement.classList.add('shot'); lab.teleport(3, 0, 2.5); lab.look(Math.PI / 4, -0.08); lab.step(1 / 60, 3); });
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
check('no atraviesa la pared sur', s.pos[2] < 3 && s.pos[2] > 2.3, `z=${s.pos[2].toFixed(2)}`);
s = await ev(() => { lab.reset(); lab.look(0, 0); lab.move(0, 1); lab.step(1 / 60, 600, false); return lab.state(); });
check('recorre el pasillo y no atraviesa el fondo', s.pos[2] > -15 && s.pos[2] < -14.5 && cerca(s.pos[0], 0, 0.1), JSON.stringify(s.pos.map((v) => +v.toFixed(2))));
s = await ev(() => { lab.reset(); lab.teleport(0, 0, -8); lab.look(-Math.PI / 2, 0); lab.move(0, 1); lab.step(1 / 60, 120, false); return lab.state(); });
check('no atraviesa la pared del pasillo', s.pos[0] > 0.8 && s.pos[0] < 1.25, `x=${s.pos[0].toFixed(2)}`);
await ev(() => { lab.move(0, 0); lab.reset(); });


// 7. Salto: sale del suelo y vuelve a él.
await ev(() => { document.documentElement.classList.remove('shot'); lab.reset(); lab.step(1 / 60, 30, false); });
s = await ev(() => { lab.jump(); lab.step(1 / 60, 15, false); return lab.state(); });
check('salta: se separa del suelo', s.pos[1] > 0.3 && !s.enSuelo, `y=${s.pos[1].toFixed(2)}`);
s = await ev(() => { lab.step(1 / 60, 90, false); return lab.state(); });
check('salta: vuelve al suelo', cerca(s.pos[1], 0, 0.05) && s.enSuelo, `y=${s.pos[1].toFixed(3)}`);

// 8. Correr es más rápido que andar (y acelera con suavidad, no de golpe).
s = await ev(() => { lab.reset(); lab.move(0, 1); lab.step(1 / 60, 3, false); return lab.state(); });
check('acelera con suavidad', s.vel > 0 && s.vel < 2, `vel=${s.vel.toFixed(2)}`);
const andar = await ev(() => { lab.step(1 / 60, 60, false); return lab.state(); });
const correr = await ev(() => { lab.reset(); lab.run(true); lab.move(0, 1); lab.step(1 / 60, 60, false); return lab.state(); });
check('andar alcanza ~3,6 m/s', cerca(andar.vel, 3.6, 0.3), `vel=${andar.vel.toFixed(2)}`);
check('correr es más rápido que andar', correr.corriendo && correr.vel > andar.vel + 1.5, `${correr.vel.toFixed(2)} vs ${andar.vel.toFixed(2)}`);
s = await ev(() => { lab.move(0, 0); lab.run(false); lab.step(1 / 60, 3, false); return lab.state(); });
check('frena con suavidad', s.vel > 0.5, `vel=${s.vel.toFixed(2)}`);
s = await ev(() => { lab.step(1 / 60, 60, false); return lab.state(); });
check('se detiene', s.vel < 0.01, `vel=${s.vel.toFixed(3)}`);

// 9. Agacharse baja los ojos y al soltar se levanta.
await ev(() => { lab.reset(); lab.step(1 / 60, 30, false); });
const de_pie = await ev(() => lab.state());
s = await ev(() => { lab.crouch(true); lab.step(1 / 60, 40, false); return lab.state(); });
check('agachado baja los ojos a ~1,0 m', s.agachado && cerca(s.ojos[1], 1.0, 0.05) && de_pie.ojos[1] - s.ojos[1] > 0.5, `ojos=${s.ojos[1].toFixed(2)} (de pie ${de_pie.ojos[1].toFixed(2)})`);
const agach = await ev(() => { lab.move(0, 1); lab.step(1 / 60, 60, false); return lab.state(); });
check('agachado va más lento', agach.vel < 2.2, `vel=${agach.vel.toFixed(2)}`);
s = await ev(() => { lab.move(0, 0); lab.crouch(false); lab.step(1 / 60, 60, false); return lab.state(); });
check('se levanta al soltar', !s.agachado && cerca(s.ojos[1], 1.65, 0.05), `ojos=${s.ojos[1].toFixed(2)}`);

// 10. Joystick táctil simulado: arriba mueve hacia delante; al máximo corre.
await ev(() => { lab.reset(); lab.step(1 / 60, 10, false); });
s = await ev(() => { lab.touch('down', 1, 100, 300); lab.touch('move', 1, 100, 270); lab.step(1 / 60, 60, false); return lab.state(); });
check('joystick a medias mueve hacia delante', s.pos[2] < iz - 1 && !s.corriendo && s.vel > 1.5 && s.vel < 5, `z=${s.pos[2].toFixed(2)} vel=${s.vel.toFixed(2)}`);
s = await ev(() => { lab.touch('move', 1, 100, 235); lab.step(1 / 60, 60, false); return lab.state(); });
check('joystick al máximo corre', s.corriendo && s.vel > 5, `vel=${s.vel.toFixed(2)}`);
s = await ev(() => { lab.touch('up', 1, 100, 235); lab.step(1 / 60, 90, false); return lab.state(); });
check('soltar el joystick detiene', s.vel < 0.01 && s.mover.z === 0, `vel=${s.vel.toFixed(3)}`);
s = await ev(() => { lab.reset(); lab.touch('down', 1, 100, 300); lab.touch('move', 1, 160, 300); lab.look(0, 0); lab.step(1 / 60, 30, false); return lab.state(); });
check('joystick a la derecha mueve a la derecha', s.pos[0] > ix + 0.5, `x=${s.pos[0].toFixed(2)}`);
s = await ev(() => { lab.touch('cancel', 1, 160, 300); lab.step(1 / 60, 1, false); return lab.state(); });
check('pointercancel suelta el joystick', s.mover.x === 0 && s.mover.z === 0);

// 11. Arrastre a la derecha gira la vista; el resto de la pantalla no mueve al jugador.
s = await ev(() => { lab.reset(); lab.touch('down', 2, 600, 200); lab.touch('move', 2, 700, 160); lab.touch('up', 2, 700, 160); lab.step(1 / 60, 2, false); return lab.state(); });
check('arrastre a la derecha gira a la derecha', s.yaw < -0.3, `yaw=${s.yaw.toFixed(2)}`);
check('arrastre hacia arriba mira arriba', s.pitch > 0.1, `pitch=${s.pitch.toFixed(2)}`);
check('arrastrar la vista no mueve al jugador', s.mover.x === 0 && s.mover.z === 0 && s.vel < 0.01);
s = await ev(() => { lab.touch('down', 2, 600, 200); lab.touch('move', 2, 600, 5000); lab.touch('up', 2, 600, 5000); lab.step(1 / 60, 2, false); return lab.state(); });
check('el pitch queda limitado a ±89°', cerca(s.pitch, -89 * Math.PI / 180, 1e-6), `pitch=${s.pitch.toFixed(2)}`);

// 12. Dos dedos a la vez: joystick (izquierda) y vista (derecha).
s = await ev(() => {
  lab.reset(); lab.look(0, 0);
  lab.touch('down', 1, 100, 300); lab.touch('down', 2, 600, 200);
  lab.touch('move', 1, 100, 250); lab.touch('move', 2, 650, 200);
  lab.step(1 / 60, 40, false);
  return lab.state();
});
check('dos dedos: mueve y gira a la vez', s.pos[2] < iz - 0.8 && s.yaw < -0.1, `z=${s.pos[2].toFixed(2)} yaw=${s.yaw.toFixed(2)}`);
s = await ev(() => { lab.touch('up', 2, 650, 200); lab.step(1 / 60, 30, false); return lab.state(); });
check('al soltar un dedo el otro sigue', s.mover.z > 0.5 && s.vel > 1);
const y0 = s.yaw;
s = await ev(() => { lab.touch('move', 2, 700, 200); lab.touch('up', 1, 100, 250); return lab.state(); });
check('un dedo ya levantado no gira la vista', s.yaw === y0 && s.mover.z === 0);
await ev(() => { lab.touch('cancel', 1, 0, 0); lab.touch('cancel', 2, 0, 0); });

// 13. Toques reales (CDP, varios dedos) llegan al lienzo y mueven al jugador.
await ev(() => lab.reset());
const cdp = await page.context().newCDPSession(page);
const pt = (id, x, y) => ({ id, x, y, radiusX: 5, radiusY: 5, force: 1 });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(1, 100, 300), pt(2, 600, 200)] });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(1, 100, 250), pt(2, 680, 200)] });
s = await ev(() => { lab.step(1 / 60, 30, false); return lab.state(); });
check('toques reales de dos dedos: mueve y gira', s.pos[2] < iz - 0.5 && s.yaw < -0.1, `z=${s.pos[2].toFixed(2)} yaw=${s.yaw.toFixed(2)}`);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
s = await ev(() => { lab.step(1 / 60, 90, false); return lab.state(); });
check('toques reales: al soltar se detiene', s.vel < 0.01);

// 14. Botones DOM de saltar y agachar con puntero real.
await ev(() => { lab.reset(); lab.step(1 / 60, 30, false); });
const caja = (sel) => page.locator(sel).boundingBox();
const bs = await caja('#tactil .boton.saltar');
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(5, bs.x + bs.width / 2, bs.y + bs.height / 2)] });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
s = await ev(() => { lab.step(1 / 60, 15, false); return lab.state(); });
check('botón saltar (táctil real)', s.pos[1] > 0.3, `y=${s.pos[1].toFixed(2)}`);
await ev(() => lab.step(1 / 60, 90, false));
const ba = await caja('#tactil .boton.agachar');
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(6, ba.x + ba.width / 2, ba.y + ba.height / 2)] });
s = await ev(() => { lab.step(1 / 60, 40, false); return lab.state(); });
check('botón agachar (táctil real)', s.agachado && cerca(s.ojos[1], 1.0, 0.05), `ojos=${s.ojos[1].toFixed(2)}`);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
s = await ev(() => { lab.step(1 / 60, 40, false); return lab.state(); });
check('soltar el botón agachar se levanta', !s.agachado);

// 15. Teclado: espacio salta, Mayús corre, Ctrl agacha.
await ev(() => { lab.reset(); lab.step(1 / 60, 30, false); });
await page.keyboard.press('Space');
s = await ev(() => { lab.step(1 / 60, 15, false); return lab.state(); });
check('espacio salta', s.pos[1] > 0.3, `y=${s.pos[1].toFixed(2)}`);
await ev(() => lab.step(1 / 60, 90, false));
await page.keyboard.down('Shift'); await page.keyboard.down('KeyW');
s = await ev(() => { lab.step(1 / 60, 40, false); return lab.state(); });
check('Mayús + W corre', s.corriendo && s.vel > 5, `vel=${s.vel.toFixed(2)}`);
await page.keyboard.up('Shift'); await page.keyboard.up('KeyW');
await ev(() => lab.reset());
await page.keyboard.down('KeyC');
s = await ev(() => { lab.step(1 / 60, 40, false); return lab.state(); });
check('C agacha', s.agachado, `ojos=${s.ojos[1].toFixed(2)}`);
await page.keyboard.up('KeyC');
await ev(() => { lab.step(1 / 60, 40, false); });

// 16. Sensibilidad y balanceo: se guardan en localStorage.
await page.click('#ajustes-boton');
await page.locator('#ajustes input[data-ajuste=tactil]').evaluate((el) => { el.value = '2'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.locator('#ajustes input[data-ajuste=balanceo]').evaluate((el) => { el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); });
const guardado = await ev(() => JSON.parse(localStorage.getItem('deriva.ajustes')));
check('sensibilidad táctil y balanceo guardados', guardado.sensibilidad.tactil === 2 && guardado.sensibilidad.raton === 1 && guardado.balanceo === false, JSON.stringify(guardado));
s = await ev(() => { lab.reset(); lab.look(0, 0); lab.touch('down', 2, 600, 200); lab.touch('move', 2, 650, 200); lab.touch('up', 2, 650, 200); lab.step(1 / 60, 2, false); return lab.state(); });
const yawDoble = s.yaw;
await page.locator('#ajustes input[data-ajuste=tactil]').evaluate((el) => { el.value = '1'; el.dispatchEvent(new Event('input', { bubbles: true })); });
s = await ev(() => { lab.look(0, 0); lab.touch('down', 2, 600, 200); lab.touch('move', 2, 650, 200); lab.touch('up', 2, 650, 200); lab.step(1 / 60, 2, false); return lab.state(); });
check('la sensibilidad cambia la velocidad de giro', cerca(yawDoble / s.yaw, 2, 0.05), `${yawDoble.toFixed(3)} vs ${s.yaw.toFixed(3)}`);
await page.click('#ajustes-boton');
await page.locator('#ajustes input[data-ajuste=balanceo]').evaluate((el) => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
s = await ev(() => { lab.reset(); lab.move(0, 1); lab.step(1 / 60, 20, false); const a = lab.state().ojos[1]; let mn = a, mx = a; for (let i = 0; i < 40; i++) { lab.step(1 / 60, 1, false); const y = lab.state().ojos[1]; mn = Math.min(mn, y); mx = Math.max(mx, y); } lab.move(0, 0); return { amp: mx - mn }; });
check('con balanceo la cámara oscila al andar', s.amp > 0.02 && s.amp < 0.12, `amp=${s.amp.toFixed(3)}`);
await ev(() => { document.querySelector('#ajustes-boton').click(); });
await page.locator('#ajustes input[data-ajuste=balanceo]').evaluate((el) => { el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); });
s = await ev(() => { lab.reset(); lab.move(0, 1); lab.step(1 / 60, 20, false); const a = lab.state().ojos[1]; let mn = a, mx = a; for (let i = 0; i < 40; i++) { lab.step(1 / 60, 1, false); const y = lab.state().ojos[1]; mn = Math.min(mn, y); mx = Math.max(mx, y); } lab.move(0, 0); return { amp: mx - mn }; });
check('sin balanceo la cámara oscila mucho menos (<2 cm)', s.amp < 0.02, `amp=${s.amp.toFixed(4)}`);
await ev(() => document.querySelector('#ajustes-boton').click());

// 17. Captura con los controles táctiles visibles (joystick en uso) y aviso en vertical.
await ev(() => { document.documentElement.classList.remove('shot'); lab.reset(); lab.look(0.3, -0.05); lab.step(1 / 60, 20, false); lab.touch('down', 1, 120, 280); lab.touch('move', 1, 150, 245); lab.step(1 / 60, 3); });
await shot('controles');
await ev(() => { lab.touch('cancel', 1, 0, 0); });
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(300);
const aviso = await ev(() => getComputedStyle(document.getElementById('girar')).display);
check('aviso de girar el teléfono en vertical', aviso === 'flex');
await shot('vertical');
await page.setViewportSize({ width: 844, height: 390 });
await page.waitForTimeout(300);
const avisoH = await ev(() => getComputedStyle(document.getElementById('girar')).display);
check('sin aviso en horizontal', avisoH === 'none');
await ev(() => { lab.move(0, 0); lab.reset(); });

// 18. Sin errores de consola.
check('sin errores de consola', errores.length === 0, errores.join(' | '));

await browser.close();
srv.close();
console.log(fallos ? `\n${fallos} comprobaciones fallidas` : '\nTodo correcto');
process.exit(fallos ? 1 : 0);
