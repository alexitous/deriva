// Verificación: sirve dist/, abre Chromium sin GPU con ?capture, maneja window.lab,
// comprueba estados y guarda capturas en shots/. Sale con código != 0 si algo falla.
import { chromium } from 'playwright-core';
import http from 'http';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve('dist');
const OUT = path.resolve('shots');
fs.mkdirSync(OUT, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.webp': 'image/webp', '.glb': 'model/gltf-binary' };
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

// 2. El nivel bakeado carga entero: mallas, materiales con sus texturas, lightmap y sondas.
const nv = await ev(() => lab.nivel());
const nMat = Object.keys(nivel.materiales).length;
check('nivel cargado', nv.cargado && nv.mallas > 0, `mallas=${nv.mallas} tris=${nv.triangulos}`);
check('cada malla tiene su material de estacion.json', nv.sinMaterial.length === 0, nv.sinMaterial.join(', '));
check('todos los materiales del JSON construidos', nv.materiales.length === nMat, `${nv.materiales.length}/${nMat}`);
const incompletos = nv.materiales.filter((m) => !(m.color && m.normal && m.lightmap && m.reflejos)).map((m) => m.nombre);
check('materiales con color, normal, lightmap y reflejos', incompletos.length === 0, incompletos.join(', '));
const emisivos = Object.entries(nivel.materiales).filter(([, m]) => m.emisivo.some((v) => v > 0)).map(([n]) => n);
check('emisivos según el JSON', emisivos.every((n) => nv.materiales.find((m) => m.nombre === n)?.emisivo), emisivos.join(','));
check('lightmap presente', nv.lightmap);
check('sondas de reflexión cargadas', nv.sondas === (nivel.sondas?.length ?? 0) && nv.sondas > 0, `sondas=${nv.sondas}`);
check('sin texturas que falten', nv.fallidas.length === 0 && nv.texturas === 2 * nMat + 1, `texturas=${nv.texturas} fallidas=${nv.fallidas.join(', ')}`);

// 3. Presupuesto de dibujo en el móvil (844 × 390) desde los puntos de las capturas, en alto y con linterna.
// Cámaras de los renders de referencia de Blender (tools/nivel/estacion.py → camaras): ojo y punto mirado.
const CAMARAS = {
  sala: [[2.6, 1.65, 2.4], [-1.0, 1.3, -1.6]],
  pasillo: [[0.3, 1.65, -3.6], [0.0, 1.35, -15.0]],
  sala_inversa: [[-0.6, 1.65, -6.0], [0.6, 1.2, 2.5]],
};
const apuntar = ([o, m]) => {
  const dx = m[0] - o[0], dy = m[1] - o[1], dz = m[2] - o[2];
  return { pie: [o[0], o[1] - 1.65, o[2]], yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
};
const colocar = (pg, cam) => pg.evaluate((c) => { lab.teleport(...c.pie); lab.look(c.yaw, c.pitch); lab.step(1 / 60, 1); return lab.state(); }, apuntar(cam));
let peor = { drawCalls: 0, triangulos: 0 };
for (const lint of [false, true]) {
  await ev((l) => lab.linterna(l), lint);
  for (const cam of Object.values(CAMARAS)) {
    s = await colocar(page, cam);
    if (s.drawCalls > peor.drawCalls) peor = s;
  }
}
await ev(() => lab.linterna(false));
check('presupuesto: llamadas de dibujo < 100 (peor caso, con linterna y posprocesado)', peor.drawCalls > 0 && peor.drawCalls < 100, `calls=${peor.drawCalls} (escena ${peor.drawCallsEscena})`);
check('presupuesto: triángulos < 300000', peor.triangulos > 0 && peor.triangulos < 300000, `tris=${peor.triangulos}`);

// 4. Capturas a la altura de los ojos desde los puntos de los renders de referencia, con la misma
// óptica (1280 × 720, 75° horizontales), en otra página para no tocar el viewport del móvil.
const ref = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
ref.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errores.push(`ref ${m.type()}: ${m.text()}`); });
ref.on('pageerror', (e) => errores.push('ref ' + String(e)));
ref.on('requestfailed', (r) => errores.push('ref petición fallida: ' + r.url()));
await ref.goto(URL0 + '?capture&shot&fov=75', { waitUntil: 'commit', timeout: 90000 });
await ref.waitForFunction('window.lab && window.lab.ready', null, { timeout: 120000 });
const shotRef = (nombre) => ref.screenshot({ path: path.join(OUT, nombre + '.png'), timeout: 120000 });
for (const [nombre, cam] of Object.entries(CAMARAS)) {
  s = await colocar(ref, cam);
  check(`captura ${nombre}: dentro del presupuesto`, s.drawCalls < 100 && s.triangulos < 300000, `calls=${s.drawCalls} tris=${s.triangulos}`);
  await shotRef(nombre);
}
// Linterna: fondo del pasillo (la baliza roja y el foco sobre la puerta).
s = await ref.evaluate(() => { lab.linterna(true); lab.teleport(0, 0, -11); lab.look(0.12, -0.1); lab.step(1 / 60, 1); return lab.state(); });
check('linterna encendida (una luz más con sombras)', s.linterna && s.drawCalls < 100, `calls=${s.drawCalls}`);
await shotRef('linterna');
const sinLinterna = await ref.evaluate(() => { lab.linterna(false); lab.step(1 / 60, 1); return lab.state(); });
check('la linterna se apaga y quita su pasada de sombras', !sinLinterna.linterna && sinLinterna.drawCalls < s.drawCalls, `${sinLinterna.drawCalls} < ${s.drawCalls}`);
// Calidad baja: sin posprocesado ni sombras, con menos llamadas.
const alto = await colocar(ref, CAMARAS.sala);
s = await ref.evaluate(() => { const n = lab.calidad('bajo'); lab.step(1 / 60, 1); return { n, ...lab.state() }; });
check('lab.calidad("bajo")', s.n === 'bajo' && s.calidad === 'bajo' && s.drawCalls < alto.drawCalls, `calls ${s.drawCalls} (alto ${alto.drawCalls})`);
await shotRef('calidad_baja');
s = await ref.evaluate(() => { lab.calidad('medio'); lab.step(1 / 60, 1); return lab.state(); });
check('lab.calidad("medio")', s.calidad === 'medio' && s.escalon === 3, `escalon=${s.escalon}`);
await ref.evaluate(() => { lab.calidad('alto'); lab.step(1 / 60, 1); });
await ref.close();
// La calidad también se elige por URL.
const pc = await browser.newPage({ viewport: { width: 640, height: 360 } });
pc.on('pageerror', (e) => errores.push('calidad ' + String(e)));
await pc.goto(URL0 + '?capture&shot&calidad=bajo', { waitUntil: 'commit', timeout: 90000 });
await pc.waitForFunction('window.lab && window.lab.ready', null, { timeout: 120000 });
s = await pc.evaluate(() => { lab.step(1 / 60, 1); return lab.state(); });
check('?calidad=bajo', s.calidad === 'bajo', s.calidad);
await pc.close();
await ev(() => document.documentElement.classList.remove('shot'));

// 5. Se mantiene sobre el suelo 5 s, también si cae desde arriba.
s = await ev(() => { lab.reset(); lab.step(1 / 60, 300, false); return lab.state(); });
check('no se cae por el suelo en 5 s', cerca(s.pos[1], 0, 0.05) && s.enSuelo, `y=${s.pos[1].toFixed(3)}`);
s = await ev(() => { lab.teleport(0, 1, 0); lab.step(1 / 60, 120, false); return lab.state(); });
check('cae desde 1 m y aterriza', cerca(s.pos[1], 0, 0.05) && s.enSuelo, `y=${s.pos[1].toFixed(3)}`);

// 6. Avanza al pulsar adelante (entrada programática: yaw 0 mira a -Z).
s = await ev(() => { lab.reset(); lab.move(0, 1); lab.step(1 / 60, 30, false); lab.move(0, 0); return lab.state(); });
check('avanza con adelante (lab.move)', s.pos[2] < iz - 1.5 && cerca(s.pos[0], ix, 0.05), JSON.stringify(s.pos.map((v) => +v.toFixed(2))));

// 7. Avanza al pulsar W en el teclado real.
await ev(() => lab.reset());
await page.keyboard.down('KeyW');
await ev(() => lab.step(1 / 60, 30, false));
await page.keyboard.up('KeyW');
s = await ev(() => lab.state());
check('avanza con la tecla W', s.pos[2] < iz - 1.5, `z=${s.pos[2].toFixed(2)}`);

// 8. No atraviesa paredes: oeste de la sala (x = -4), sur (z = 3) y fondo del pasillo (z = -15).
s = await ev(() => { lab.reset(); lab.look(Math.PI / 2, 0); lab.move(0, 1); lab.step(1 / 60, 240, false); return lab.state(); });
check('no atraviesa la pared oeste', s.pos[0] > -4 && s.pos[0] < -3.5, `x=${s.pos[0].toFixed(2)}`);
s = await ev(() => { lab.reset(); lab.look(Math.PI, 0); lab.move(0, 1); lab.step(1 / 60, 120, false); return lab.state(); });
check('no atraviesa la pared sur', s.pos[2] < 3 && s.pos[2] > 2.3, `z=${s.pos[2].toFixed(2)}`);
s = await ev(() => { lab.reset(); lab.look(0, 0); lab.move(0, 1); lab.step(1 / 60, 600, false); return lab.state(); });
check('recorre el pasillo y no atraviesa el fondo', s.pos[2] > -15 && s.pos[2] < -14.5 && cerca(s.pos[0], 0, 0.1), JSON.stringify(s.pos.map((v) => +v.toFixed(2))));
s = await ev(() => { lab.reset(); lab.teleport(0, 0, -8); lab.look(-Math.PI / 2, 0); lab.move(0, 1); lab.step(1 / 60, 120, false); return lab.state(); });
check('no atraviesa la pared del pasillo', s.pos[0] > 0.8 && s.pos[0] < 1.25, `x=${s.pos[0].toFixed(2)}`);
await ev(() => { lab.move(0, 0); lab.reset(); });


// 9. Salto: sale del suelo y vuelve a él.
await ev(() => { document.documentElement.classList.remove('shot'); lab.reset(); lab.step(1 / 60, 30, false); });
s = await ev(() => { lab.jump(); lab.step(1 / 60, 15, false); return lab.state(); });
check('salta: se separa del suelo', s.pos[1] > 0.3 && !s.enSuelo, `y=${s.pos[1].toFixed(2)}`);
s = await ev(() => { lab.step(1 / 60, 90, false); return lab.state(); });
check('salta: vuelve al suelo', cerca(s.pos[1], 0, 0.05) && s.enSuelo, `y=${s.pos[1].toFixed(3)}`);

// 10. Correr es más rápido que andar (y acelera con suavidad, no de golpe).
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

// 11. Agacharse baja los ojos y al soltar se levanta.
await ev(() => { lab.reset(); lab.step(1 / 60, 30, false); });
const de_pie = await ev(() => lab.state());
s = await ev(() => { lab.crouch(true); lab.step(1 / 60, 40, false); return lab.state(); });
check('agachado baja los ojos a ~1,0 m', s.agachado && cerca(s.ojos[1], 1.0, 0.05) && de_pie.ojos[1] - s.ojos[1] > 0.5, `ojos=${s.ojos[1].toFixed(2)} (de pie ${de_pie.ojos[1].toFixed(2)})`);
const agach = await ev(() => { lab.move(0, 1); lab.step(1 / 60, 60, false); return lab.state(); });
check('agachado va más lento', agach.vel < 2.2, `vel=${agach.vel.toFixed(2)}`);
s = await ev(() => { lab.move(0, 0); lab.crouch(false); lab.step(1 / 60, 60, false); return lab.state(); });
check('se levanta al soltar', !s.agachado && cerca(s.ojos[1], 1.65, 0.05), `ojos=${s.ojos[1].toFixed(2)}`);

// 12. Joystick táctil simulado: arriba mueve hacia delante; al máximo corre.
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

// 13. Arrastre a la derecha gira la vista; el resto de la pantalla no mueve al jugador.
s = await ev(() => { lab.reset(); lab.touch('down', 2, 600, 200); lab.touch('move', 2, 700, 160); lab.touch('up', 2, 700, 160); lab.step(1 / 60, 2, false); return lab.state(); });
check('arrastre a la derecha gira a la derecha', s.yaw < -0.3, `yaw=${s.yaw.toFixed(2)}`);
check('arrastre hacia arriba mira arriba', s.pitch > 0.1, `pitch=${s.pitch.toFixed(2)}`);
check('arrastrar la vista no mueve al jugador', s.mover.x === 0 && s.mover.z === 0 && s.vel < 0.01);
s = await ev(() => { lab.touch('down', 2, 600, 200); lab.touch('move', 2, 600, 5000); lab.touch('up', 2, 600, 5000); lab.step(1 / 60, 2, false); return lab.state(); });
check('el pitch queda limitado a ±89°', cerca(s.pitch, -89 * Math.PI / 180, 1e-6), `pitch=${s.pitch.toFixed(2)}`);

// 14. Dos dedos a la vez: joystick (izquierda) y vista (derecha).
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

// 15. Toques reales (CDP, varios dedos) llegan al lienzo y mueven al jugador.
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

// 16. Botones DOM de saltar y agachar con puntero real.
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

// 17. Teclado: espacio salta, Mayús corre, Ctrl agacha.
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

// 18. Sensibilidad y balanceo: se guardan en localStorage.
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

// 19. Captura con los controles táctiles visibles (joystick en uso) y aviso en vertical.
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

// 20. Sin errores de consola.
check('sin errores de consola', errores.length === 0, errores.join(' | '));


// ───────────────────────── Combate (H1.5) ─────────────────────────
// La partida solo arranca cuando se pide: todo lo anterior es paseo sin drones.
const errAntes = errores.length;
const P = () => ev(() => lab.partida());
let pa = await ev(() => { lab.reset(); lab.step(1 / 60, 2); return lab.partida(); });
check('combate: tras reset no hay partida ni drones (paseo)', pa.fase === 'paseo' && pa.drones === 0 && !pa.hud, `fase=${pa.fase}`);

// C1. Disparar gasta munición y la recarga la repone. Se empieza con el fusil Cerbero y la pistola.
pa = await ev(() => { lab.reset(); const r = lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.step(1 / 60, 40, false); return { ...lab.partida(), r }; });
check('combate: empieza con el fusil (45) y la pistola', pa.arma === 'fusil' && pa.cargador === 45 && pa.armas.join() === 'pistola,fusil' && pa.fase === 'jugando', `${pa.arma} ${pa.cargador} [${pa.armas}]`);
pa = await ev(() => { lab.disparar(true); lab.step(1 / 60, 30, false); lab.disparar(false); lab.step(1 / 60, 1, false); return lab.partida(); });
const gastadas = 45 - pa.cargador;
check('combate: disparar gasta munición', gastadas >= 4 && gastadas <= 6, `cargador=${pa.cargador}`);
pa = await ev(() => { lab.recargar(); lab.step(1 / 60, 10, false); return lab.partida(); });
check('combate: R recarga (estado recargando)', pa.recargando);
pa = await ev(() => { lab.step(1 / 60, 150, false); return lab.partida(); });
check('combate: la recarga repone el cargador desde la reserva', pa.cargador === 45 && pa.reserva === 135 - gastadas && !pa.recargando, `cargador=${pa.cargador} reserva=${pa.reserva}`);
pa = await ev(() => { lab.arma(1); lab.step(1 / 60, 30, false); return lab.partida(); });
check('combate: tecla de arma 1 saca la pistola', pa.arma === 'pistola' && pa.reserva === -1, pa.arma);
await page.keyboard.press('Digit2');
pa = await ev(() => { lab.step(1 / 60, 40, false); return lab.partida(); });
check('combate: tecla 2 (teclado real) vuelve al fusil', pa.arma === 'fusil', pa.arma);

// C2. Un dron aparecido delante muere a tiros y da créditos.
const apuntarYDisparar = (pasos) => ev((n) => {
  lab.disparar(true);
  for (let i = 0; i < n; i++) {
    const d = lab.partida().lista[0];
    if (!d) break;
    lab.apuntarA(...d.centro);
    lab.step(1 / 60, 1, false);
  }
  lab.disparar(false);
  lab.step(1 / 60, 1, false);
  return lab.partida();
}, pasos);
pa = await ev(() => { lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.step(1 / 60, 40, false); lab.aparecer('reptador', 0, 0, -4); return lab.partida(); });
check('combate: lab.aparecer pone un reptador', pa.enemigosVivos === 1 && pa.lista[0].tipo === 'reptador', JSON.stringify(pa.lista[0]?.centro));
pa = await apuntarYDisparar(120);
check('combate: el dron muere a tiros y da créditos', pa.enemigosVivos === 0 && pa.creditos > 0 && pa.puntuacion > 0, `vivos=${pa.enemigosVivos} creditos=${pa.creditos} puntos=${pa.puntuacion}`);

// C3. Un dron que llega al jugador le quita vida (sin invulnerabilidad).
pa = await ev(() => { lab.reset(); lab.empezar({ sinOleadas: true }); lab.aparecer('reptador', 0, 0, -2); lab.step(1 / 60, 240, false); return lab.partida(); });
check('combate: un reptador que llega al jugador le quita vida', pa.vida < pa.vidaMax && pa.vida > 0, `vida=${pa.vida}`);
pa = await ev(() => { lab.invulnerable(true); const v = lab.partida().vida; lab.step(1 / 60, 240, false); return { v, ...lab.partida() }; });
check('combate: invulnerable no pierde vida', pa.vida >= pa.v, `${pa.v} → ${pa.vida}`);

// C4. Con vida 0 sale la pantalla de derrota; reintentar reinicia todo.
pa = await ev(() => {
  lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(false);
  for (const [x, z] of [[0, -1.5], [1, -1.5], [-1, -1.5], [0.8, 0.5], [-0.8, 0.5], [0, -2.5]]) lab.aparecer('reptador', x, 0, z);
  lab.disparar(true);
  for (let i = 0; i < 60 * 40 && lab.partida().fase !== 'fin'; i++) lab.step(1 / 60, 1, false);
  lab.disparar(false);
  lab.step(1 / 60, 1);
  return lab.partida();
});
const finVisible = await page.locator('#pantalla-fin').isVisible();
check('combate: con vida 0 sale la pantalla de derrota', pa.fase === 'fin' && pa.vida === 0 && pa.pantalla === 'fin' && finVisible && pa.resultado && !pa.resultado.victoria, `fase=${pa.fase} vida=${pa.vida} pantalla=${pa.pantalla}`);
const textoFin = await page.locator('#pantalla-fin').innerText();
check('combate: la derrota muestra puntuación y mejor marca', /PUNTUACIÓN/.test(textoFin) && /MEJOR MARCA/.test(textoFin), textoFin.replace(/\s+/g, ' '));
await shot('derrota');
await page.locator('#reintentar').tap();
pa = await ev(() => { lab.step(1 / 60, 1); return lab.partida(); });
check('combate: reintentar reinicia todo', pa.fase === 'jugando' && pa.vida === 100 && pa.drones === 0 && pa.creditos === 0 && pa.puntuacion === 0 && pa.cargador === 45 && pa.reserva === 135 && pa.pantalla === null && pa.hud,
  `fase=${pa.fase} vida=${pa.vida} drones=${pa.drones} cr=${pa.creditos} cargador=${pa.cargador}`);
s = await ev(() => lab.state());
check('combate: reintentar devuelve al jugador al inicio', cerca(s.pos[0], ix, 0.05) && cerca(s.pos[2], iz, 0.05), JSON.stringify(s.pos));
pa = await ev(() => { lab.step(1 / 60, 60 * 12, false); return lab.partida(); });
check('combate: tras reintentar llegan las oleadas', pa.faseOleadas === 'oleada' && pa.oleada === 1, `${pa.faseOleadas} ${pa.oleada}`);

// C5. Botón táctil de disparo: dispara y arrastrar sobre él gira la vista.
await ev(() => { lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.step(1 / 60, 40, false); });
const bd = await caja('#tactil .boton.disparo');
check('combate: botón de disparo grande abajo a la derecha', bd && bd.width >= 80 && bd.x + bd.width > 844 - 60 && bd.y + bd.height > 390 - 60, JSON.stringify(bd));
const cx = bd.x + bd.width / 2, cy = bd.y + bd.height / 2;
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(7, cx, cy)] });
pa = await ev(() => { lab.step(1 / 60, 20, false); return lab.partida(); });
check('combate: el botón táctil de disparo dispara', pa.cargador < 45, `cargador=${pa.cargador}`);
const yawAntes = (await ev(() => lab.state())).yaw;
await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(7, cx - 40, cy)] });
s = await ev(() => { lab.step(1 / 60, 2, false); return lab.state(); });
check('combate: arrastrar sobre el botón de disparo gira la vista', s.yaw > yawAntes + 0.05, `${yawAntes.toFixed(2)} → ${s.yaw.toFixed(2)}`);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
const c0 = (await ev(() => { lab.step(1 / 60, 2, false); return lab.partida(); })).cargador;
pa = await ev(() => { lab.step(1 / 60, 20, false); return lab.partida(); });
check('combate: al soltar el botón deja de disparar', pa.cargador === c0, `${c0} → ${pa.cargador}`);
const br = await caja('#tactil .boton.recargar');
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(8, br.x + br.width / 2, br.y + br.height / 2)] });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
pa = await ev(() => { lab.step(1 / 60, 2, false); return lab.partida(); });
check('combate: botón táctil de recargar', pa.recargando);
const bw = await caja('#tactil .boton.arma');
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(9, bw.x + bw.width / 2, bw.y + bw.height / 2)] });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
pa = await ev(() => { lab.step(1 / 60, 2, false); return lab.partida(); });
check('combate: botón táctil de cambiar de arma', pa.arma === 'pistola', pa.arma);

// C6. Disparo automático (táctil, activado por defecto): solo dispara con un dron en la mira.
pa = await ev(() => { lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.look(0, 0); lab.step(1 / 60, 60, false); return lab.partida(); });
check('combate: disparo automático activado por defecto en táctil', pa.disparoAutomatico);
check('combate: sin dron en la mira no dispara solo', pa.cargador === 45, `cargador=${pa.cargador}`);
pa = await ev(() => { lab.aparecer('escupidor', 2.5, 0, -1.5); lab.look(Math.PI / 2, 0); lab.step(1 / 60, 30, false); return lab.partida(); });
check('combate: con el dron fuera de la mira tampoco', pa.cargador === 45 && pa.enemigosVivos === 1, `cargador=${pa.cargador}`);
pa = await ev(() => { for (let i = 0; i < 20; i++) { const d = lab.partida().lista[0]; if (!d) break; lab.apuntarA(...d.centro); lab.step(1 / 60, 1, false); } return lab.partida(); });
check('combate: con un dron en la mira dispara solo', pa.cargador < 45, `cargador=${pa.cargador} objetivo=${pa.objetivo}`);
check('combate: la ayuda de puntería frena el giro sobre el dron', pa.objetivo === null || pa.friccion < 1, `friccion=${pa.friccion}`);
await page.click('#ajustes-boton');
await page.locator('#ajustes input[data-ajuste=disparoAuto]').evaluate((el) => { el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); });
await ev(() => document.querySelector('#ajustes-boton').click());
pa = await ev(() => {
  lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.step(1 / 60, 40, false); lab.aparecer('escupidor', 0, 0, -6);
  for (let i = 0; i < 30; i++) { const d = lab.partida().lista[0]; if (!d) break; lab.apuntarA(...d.centro); lab.step(1 / 60, 1, false); }
  return { ...lab.partida(), guardado: JSON.parse(localStorage.getItem('deriva.ajustes')).disparoAuto };
});
check('combate: desactivar el disparo automático se guarda y deja de disparar solo', !pa.disparoAutomatico && pa.cargador === 45 && pa.guardado === false, `cargador=${pa.cargador} guardado=${pa.guardado}`);
await ev(() => document.querySelector('#ajustes-boton').click());
await page.locator('#ajustes input[data-ajuste=disparoAuto]').evaluate((el) => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
await ev(() => document.querySelector('#ajustes-boton').click());

// C7. Presupuesto con 15 drones en pantalla (y linterna), y captura del combate con HUD.
pa = await ev(() => {
  lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true);
  lab.teleport(0.3, 0, 2.5); lab.look(0, -0.06);
  lab.step(1 / 60, 1); lab.step(1 / 60, 170, false); // el HUD ve el inicio y su aviso se apaga
  const tipos = ['reptador', 'reptador', 'escupidor', 'reptador', 'coloso'];
  let n = 0;
  for (let i = 0; i < 15; i++) {
    const z = -1.5 - Math.floor(i / 5) * 2.6 - (i % 2) * 0.6;
    const x = -2.6 + (i % 5) * 1.3;
    if (lab.aparecer(i === 7 ? 'coloso' : tipos[i % 4], x, 0, z)) n++;
  }
  return { n, ...lab.partida() };
});
check('combate: 15 drones a la vez', pa.n === 15 && pa.drones === 15, `aparecidos=${pa.n} drones=${pa.drones}`);
let peorC = 0;
for (const lint of [false, true]) {
  s = await ev((l) => { lab.linterna(l); lab.teleport(0.3, 0, 2.5); lab.look(0, -0.06); lab.step(1 / 60, 1); return lab.state(); }, lint);
  peorC = Math.max(peorC, s.drawCalls);
}
await ev(() => lab.linterna(false));
check('combate: presupuesto de llamadas con 15 drones < 100', peorC > 0 && peorC < 100, `calls=${peorC} (sin drones ${peor.drawCalls})`);
pa = await ev(() => {
  lab.step(1 / 60, 40, false); // terminan de aparecer y empiezan a moverse
  const d = lab.partida().lista.find((x) => x.tipo === 'escupidor') ?? lab.partida().lista[0];
  lab.apuntarA(d.centro[0] + 0.05, d.centro[1], d.centro[2]);
  lab.disparar(true); lab.step(1 / 60, 7); lab.step(1 / 60, 1); lab.disparar(false);
  return lab.partida();
});
check('combate: HUD visible durante la partida', pa.hud && await page.locator('#hud').isVisible());
await shot('combate');
check('combate: sin errores de consola', errores.length === errAntes, errores.slice(errAntes).join(' | '));
await ev(() => { lab.disparar(false); lab.reset(); });

await browser.close();
srv.close();
console.log(fallos ? `\n${fallos} comprobaciones fallidas` : '\nTodo correcto');
process.exit(fallos ? 1 : 0);
