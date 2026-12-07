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
const shot = (nombre) => page.screenshot({ path: path.join(OUT, nombre + '.png'), timeout: 400000 });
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
const shotRef = (nombre) => ref.screenshot({ path: path.join(OUT, nombre + '.png'), timeout: 400000 });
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

// ───────────────────────── Arma en primera persona (H1.2b) ─────────────────────────
// Página propia a 844 × 390 con `?shot` (sin interfaz) para que las capturas muestren solo el arma.
const errArma = errores.length;
const arm = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1 });
arm.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errores.push(`arma ${m.type()}: ${m.text()}`); });
arm.on('pageerror', (e) => errores.push('arma ' + String(e)));
arm.on('requestfailed', (r) => errores.push('arma petición fallida: ' + r.url()));
await arm.goto(URL0 + '?capture&shot', { waitUntil: 'commit', timeout: 90000 });
await arm.waitForFunction('window.lab && window.lab.ready', null, { timeout: 120000 });
await arm.waitForFunction('lab.armaVista().cargado || lab.armaVista().error', null, { timeout: 120000 });
const shotArma = (nombre) => arm.screenshot({ path: path.join(OUT, nombre + '.png'), timeout: 400000 });
const AV = (fn, arg) => arm.evaluate(fn, arg);
let av = await AV(() => lab.armaVista());
check('arma: el fusil carga con sus texturas', av.cargado && !av.error, `tris=${av.triangulos} descarga=${(av.bytes / 1e6).toFixed(2)} MB ${av.error ?? ''}`);

// A1. Encuadre: abajo a la derecha, cortado solo por los bordes derecho e inferior.
const enCuadro = (p) => p.x0 > 0.45 && p.x0 < 0.8 && p.y0 > 0.1 && p.y0 < 0.6 && p.x1 > 0.95 && p.y1 > 0.95;
av = await AV(() => { lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.teleport(0.3, 0, -2.5); lab.look(0, -0.05); lab.step(1 / 60, 60); return { ...lab.armaVista(), st: lab.state(), pa: lab.partida() }; });
const fmt = (p) => `x ${p.x0.toFixed(2)}-${p.x1.toFixed(2)} y ${p.y0.toFixed(2)}-${p.y1.toFixed(2)}`;
check('arma: aparece dentro del encuadre, abajo a la derecha', av.visible && av.fase === 'normal' && enCuadro(av.pantalla), fmt(av.pantalla));
check('arma: el contador muestra la munición del cargador', av.contador === String(av.pa.cargador), `«${av.contador}» cargador=${av.pa.cargador}`);
check('arma: presupuesto con el arma (< 100 llamadas, < 300.000 triángulos)', av.st.drawCalls < 100 && av.st.triangulos < 300000,
  `total ${av.st.drawCalls} llamadas / ${av.st.triangulos} tri; arma ${av.llamadas} llamadas / ${av.triangulosDibujados} tri`);
await shotArma('arma');
// H1.10: el arma se ilumina como el nivel: misma exposición y tone mapping que la escena (sin
// multiplicador propio) y reflejos de las mismas sondas; la difusa, del cubo ambiente del sitio, que en
// el punto de captura de cada sonda debe dar la irradiancia que mide su panorama.
check('arma: misma exposición que la escena y reflejos de las sondas del nivel', av.exposicion === 1 && av.entornoNivel,
  `exposición ×${av.exposicion} sondas del nivel=${av.entornoNivel} sonda=${av.sonda}`);
check('arma: la luz estimada del sitio coincide con la de las sondas (cociente 0,6-1,6)', av.calibracion.length > 0 && av.calibracion.every((c) => c > 0.6 && c < 1.6),
  `estimada/sonda=${av.calibracion.map((c) => c.toFixed(2)).join(', ')} (${av.rayos} rayos, ${av.msLuz.toFixed(0)} ms)`);
for (const [w, h] of [[1280, 720], [1600, 600], [1024, 768]]) {
  await arm.setViewportSize({ width: w, height: h });
  // el evento resize llega después: se espera a que el lienzo tenga el tamaño nuevo
  await arm.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [w, h]);
  await arm.waitForTimeout(1000);
  // con swiftshader el evento resize a veces llega antes de que cambie el diseño: se repite a mano
  const p = await AV(() => { dispatchEvent(new Event('resize')); lab.step(1 / 60, 2); const c = document.getElementById('lienzo'); return { ...lab.armaVista().pantalla, lienzo: `${c.width}×${c.height}` }; });
  // más ancha que 16:9 la boca se acerca al centro; más estrecha, el arma baja
  const asp = w / h, forma = asp > 1.8 ? p.x0 > 0.55 : asp < 1.75 ? p.y0 > 0.35 : Math.abs(p.x0 - 0.51) < 0.03 && Math.abs(p.y0 - 0.29) < 0.03;
  check(`arma: encuadre correcto en ${w} × ${h}`, enCuadro(p) && forma, `${fmt(p)} lienzo ${p.lienzo}`);
}
await arm.setViewportSize({ width: 844, height: 390 });
await arm.waitForFunction(() => innerWidth === 844 && innerHeight === 390);
await arm.waitForTimeout(1000);
await AV(() => { dispatchEvent(new Event('resize')); lab.step(1 / 60, 1); });
// La primera captura tras cambiar el tamaño de la ventana sale negra con swiftshader: se tira una.
await arm.screenshot({ timeout: 400000 });

// A2. Disparo: retroceso, fogonazo (dos fotogramas), luz y pulso del núcleo.
av = await AV(() => { lab.step(1 / 60, 30); lab.disparar(true); lab.step(1 / 60, 1); return lab.armaVista(); });
check('arma: disparar produce retroceso', av.retroceso.pos > 0.005 && av.retroceso.giro > 0.005, `pos=${av.retroceso.pos.toFixed(3)} m giro=${av.retroceso.giro.toFixed(3)} rad`);
check('arma: fogonazo, luz del fogonazo y pulso del núcleo', av.fogonazo && av.luzFogonazo > 0 && av.pulso > 1.5 && av.gatillo > 0.5, `luz=${av.luzFogonazo} pulso=${av.pulso.toFixed(2)} gatillo=${av.gatillo.toFixed(2)}`);
await shotArma('arma_disparo');
let fz = await AV(() => { lab.disparar(false); lab.step(1 / 60, 1); const a = lab.armaVista().fogonazo; lab.step(1 / 60, 1); return [a, lab.armaVista().fogonazo]; });
check('arma: el fogonazo dura dos fotogramas', fz[0] && !fz[1], JSON.stringify(fz));
fz = await AV(() => {
  const pico = (n, mantener) => { let m = 0; lab.disparar(true); for (let i = 0; i < n; i++) { lab.step(1 / 60, 1); if (!mantener) lab.disparar(false); m = Math.max(m, lab.armaVista().retroceso.giro); } lab.disparar(false); return m; };
  lab.step(1 / 60, 90);
  const uno = pico(30, false);
  lab.step(1 / 60, 90);
  const rafaga = pico(40, true);
  lab.step(1 / 60, 120);
  const r0 = lab.armaVista().contadorRepintados;
  lab.step(1 / 60, 30);
  return { uno, rafaga, repintados: lab.armaVista().contadorRepintados - r0, contador: lab.armaVista().contador, cargador: lab.partida().cargador, giro: lab.armaVista().retroceso.giro };
});
check('arma: el retroceso se acumula en ráfaga y vuelve a su sitio', fz.rafaga > fz.uno * 1.3 && fz.giro < 0.003, `uno=${fz.uno.toFixed(3)} ráfaga=${fz.rafaga.toFixed(3)} reposo=${fz.giro.toFixed(4)}`);
check('arma: el contador sigue la munición y no se repinta en cada fotograma', fz.contador === String(fz.cargador) && fz.repintados === 0, `«${fz.contador}» cargador=${fz.cargador} repintados=${fz.repintados}`);

// A3. Recarga: el cargador sale y vuelve a su sitio, sincronizada con la simulación.
av = await AV(() => { lab.recargar(); lab.step(1 / 60, 40); return { ...lab.armaVista(), pa: lab.partida() }; });
check('arma: recargar saca el cargador', av.fase === 'recarga' && av.pa.recargando && av.cargador > 0.1, `fase=${av.fase} p=${av.progreso.toFixed(2)} cargador=${av.cargador.toFixed(3)} m`);
await shotArma('arma_recarga');
av = await AV(() => { lab.step(1 / 60, 8); const a = lab.armaVista(); lab.step(1 / 60, 30); const b = lab.armaVista(); lab.step(1 / 60, 50); return [a, b, { ...lab.armaVista(), pa: lab.partida() }]; });
check('arma: mete el cargador nuevo y tira de la palanca', av[0].cargadorVisible === false || av[1].palanca > 0.3 || av[1].cargador > 0, `p=${av[0].progreso.toFixed(2)} visible=${av[0].cargadorVisible} palanca=${av[1].palanca.toFixed(2)}`);
const fin = av[2];
check('arma: tras la recarga el cargador vuelve a su sitio', fin.fase === 'normal' && fin.cargador < 1e-6 && fin.cargadorVisible && fin.contador === String(fin.pa.cargador) && fin.pa.cargador === 45,
  `fase=${fin.fase} cargador=${fin.cargador} «${fin.contador}»`);

// A4. Poca munición: contador rojo.
av = await AV(() => { lab.disparar(true); for (let i = 0; i < 400 && lab.partida().cargador > 8; i++) lab.step(1 / 60, 1, false); lab.disparar(false); lab.step(1 / 60, 1); return { ...lab.armaVista(), pa: lab.partida() }; });
check('arma: con poca munición el contador se pone rojo', av.contadorRojo && av.contador === String(av.pa.cargador).padStart(2, '0'), `«${av.contador}» rojo=${av.contadorRojo}`);

// A5. Cambio de arma: baja y sube; la pistola (sin modelo) muestra el fusil.
// (como en el juego, un fotograma dibujado por paso: el evento de cambio no lleva hora)
av = await AV(() => { lab.arma(1); for (let i = 0; i < 10; i++) lab.step(1 / 60, 1); return lab.armaVista(); });
check('arma: el cambio de arma baja el arma', av.fase === 'cambio' && av.pose.y < -0.05, `fase=${av.fase} y=${av.pose.y.toFixed(3)}`);
av = await AV(() => { lab.step(1 / 60, 40); return lab.armaVista(); });
check('arma: con la pistola se sigue viendo un arma (el fusil)', av.arma === 'pistola' && av.fase === 'normal' && av.visible && enCuadro(av.pantalla), `${av.arma} ${fmt(av.pantalla)}`);
await AV(() => { lab.arma(2); lab.step(1 / 60, 60); });

// A6. Pared delante: el arma se recoge.
av = await AV(() => { lab.teleport(-0.9, 0, -6); lab.look(Math.PI / 2, 0); lab.step(1 / 60, 40); return lab.armaVista(); });
check('arma: pegada a la pared se recoge', av.pared > 0.3, `pared=${av.pared.toFixed(2)} a ${av.distanciaPared?.toFixed(2)} m`);

// A7. Luz de la zona: zona más oscura del pasillo (más oscura que la del centro) y roja junto a la baliza.
// Se recorre hasta 2,5 m de la puerta del fondo: más cerca el arma se recoge contra ella.
const luces = await AV(() => {
  const r = [];
  for (let z = -3.5; z >= -13; z -= 0.5) { lab.teleport(0, 0, z); lab.look(0, -0.05); lab.step(1 / 60, 1); lab.step(1 / 60, 60, false); lab.step(1 / 60, 1); r.push([z, lab.armaVista().luz, lab.armaVista().tinte]); }
  return r;
});
const masOscura = luces.reduce((a, b) => (b[1] < a[1] ? b : a));
const masClara = luces.reduce((a, b) => (b[1] > a[1] ? b : a));
av = await AV((z) => { lab.teleport(0, 0, z); lab.look(0, -0.05); lab.step(1 / 60, 90); return lab.armaVista(); }, masOscura[0]);
check('arma: se oscurece en la penumbra del pasillo', masOscura[1] < masClara[1] * 0.7, `z=${masOscura[0]} luz=${masOscura[1].toFixed(2)} (z=${masClara[0]}: ${masClara[1].toFixed(2)})`);
const roja = luces[luces.length - 1][2];
check('arma: se tiñe de rojo junto a la baliza', roja[0] > roja[1] * 1.2, `tinte=${roja.map((x) => x.toFixed(2)).join(',')}`);
await shotArma('arma_oscuro');

// A7b (H1.10). Luz del arma en la sala bajo una luminaria, junto a la baliza y en el rincón más oscuro,
// con y sin linterna (montada en el arma: solo la ilumina con su rebote en lo que alumbra).
const SITIOS_ARMA = { sala: [0.45, 0, 0.5, 0.25, -0.1], baliza: [0, 0, -12.6, 0, -0.05], rincon: [-3.55, 0, 2.6, -2.4, -0.1] };
const luzArma = (sitio, lin) => AV(({ s, lin }) => {
  lab.linterna(lin); lab.teleport(s[0], s[1], s[2]); lab.look(s[3], s[4]);
  lab.step(1 / 60, 1); lab.step(1 / 60, 30, false); lab.step(1 / 60, 1);
  return lab.armaVista();
}, { s: SITIOS_ARMA[sitio], lin });
const enSala = await luzArma('sala', false);
await shotArma('arma_sala');
const enBaliza = await luzArma('baliza', false);
await shotArma('arma_baliza');
const enRincon = await luzArma('rincon', false);
await shotArma('arma_rincon');
const conLinterna = await luzArma('rincon', true);
await shotArma('arma_linterna');
await AV(() => lab.linterna(false));
check('arma: bajo la luminaria recibe mucha más luz que en el rincón más oscuro (> ×20)', enSala.luz > enRincon.luz * 20,
  `irradiancia media sala=${enSala.luz.toFixed(3)} rincón=${enRincon.luz.toFixed(4)}`);
check('arma: junto a la baliza la luz que recibe es roja', enBaliza.tinte[0] > enBaliza.tinte[1] * 1.5,
  `rgb=${enBaliza.tinte.map((x) => x.toFixed(2)).join(',')}`);
check('arma: la linterna la ilumina con su rebote en el rincón', conLinterna.luz > enRincon.luz,
  `rincón ${enRincon.luz.toFixed(4)} → con linterna ${conLinterna.luz.toFixed(4)}`);

// A8. Calidad baja: sin luz de fogonazo ni reflejos de sonda; el arma sigue ahí.
av = await AV(() => { lab.calidad('bajo'); lab.teleport(0.3, 0, -2.5); lab.look(0, -0.05); lab.step(1 / 60, 30); lab.disparar(true); lab.step(1 / 60, 1); lab.disparar(false); return { ...lab.armaVista(), st: lab.state() }; });
check('arma: en calidad baja sin luz de fogonazo ni reflejos', !av.reflejos && !av.luzFogonazoActiva && av.visible && av.fogonazo, `reflejos=${av.reflejos} luz=${av.luzFogonazoActiva} llamadas=${av.st.drawCalls} (arma ${av.llamadas})`);
av = await AV(() => { lab.calidad('alto'); lab.step(1 / 60, 2); return lab.armaVista(); });
check('arma: en calidad alta con reflejos de la sonda y luz de fogonazo', av.reflejos && av.luzFogonazoActiva, `sonda=${av.sonda}`);

// A9. Presupuesto con el arma desde los puntos de las capturas, con linterna y fogonazo.
let peorArma = { drawCalls: 0 };
for (const cam of Object.values(CAMARAS)) {
  const st = await AV((c) => { lab.linterna(true); lab.teleport(...c.pie); lab.look(c.yaw, c.pitch); lab.step(1 / 60, 10); lab.disparar(true); lab.step(1 / 60, 1); lab.disparar(false); return { ...lab.state(), arma: lab.armaVista().llamadas }; }, apuntar(cam));
  if (st.drawCalls > peorArma.drawCalls) peorArma = st;
}
check('arma: presupuesto de llamadas con arma, linterna y fogonazo < 100', peorArma.drawCalls < 100 && peorArma.triangulos < 300000, `calls=${peorArma.drawCalls} (arma ${peorArma.arma}) tris=${peorArma.triangulos}`);
check('arma: sin errores de consola', errores.length === errArma, errores.slice(errArma).join(' | '));
await arm.close();

// ───────────────────────── Reptador con su modelo (H1.4b) ─────────────────────────
// Página propia a 844 × 390 con `?shot`. Con swiftshader cada fotograma dibujado cuesta segundos:
// las animaciones largas se avanzan con `lab.pasosReptadores` (anima cada paso sin dibujar).
const errRep = errores.length;
const rep = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1 });
rep.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errores.push(`reptador ${m.type()}: ${m.text()}`); });
rep.on('pageerror', (e) => errores.push('reptador ' + String(e)));
rep.on('requestfailed', (r) => errores.push('reptador petición fallida: ' + r.url()));
await rep.goto(URL0 + '?capture&shot', { waitUntil: 'commit', timeout: 90000 });
await rep.waitForFunction('window.lab && window.lab.ready', null, { timeout: 120000 });
await rep.waitForFunction('lab.reptadores().cargado || lab.reptadores().error', null, { timeout: 120000 });
const RP = (fn, arg) => rep.evaluate(fn, arg);
const shotRep = async (nombre) => {
  // tres fotogramas más: el fogonazo del arma (dura dos) y su luz no deben salir en la captura
  await RP(() => { lab.step(1 / 60, 1); lab.step(1 / 60, 1); lab.step(1 / 60, 1); });
  await rep.screenshot({ path: path.join(OUT, nombre + '.png'), timeout: 400000 });
};
let rp = await RP(() => lab.reptadores());
check('reptador: el modelo carga (23 partes, un material)', rp.cargado && !rp.error && rp.partes === 23 && rp.provisionalOculto,
  `tris=${rp.triangulos} descarga=${(rp.bytes / 1e6).toFixed(2)} MB provisional oculto=${rp.provisionalOculto} ${rp.error ?? ''}`);

// R1. Quince reptadores en la sala: llamadas de dibujo dentro del presupuesto (23 partes + sombras + halos).
rp = await RP(() => {
  lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.linterna(true);
  lab.teleport(0.3, 0, 2.5); lab.look(0, -0.06); lab.step(1 / 60, 1);
  let n = 0;
  for (let i = 0; i < 15; i++) {
    const z = -1.5 - Math.floor(i / 5) * 2.6 - (i % 2) * 0.6;
    const x = -2.6 + (i % 5) * 1.3;
    if (lab.aparecer('reptador', x, 0, z)) n++;
  }
  lab.step(1 / 60, 1);
  const pasos = lab.pasosReptadores(240); // persiguen, se amontonan y atacan
  lab.step(1 / 60, 1);
  return { n, pasos, st: lab.state(), r: lab.reptadores() };
});
check('reptador: 15 a la vez, todos dibujados', rp.n === 15 && rp.r.dibujados === 15, `aparecidos=${rp.n} dibujados=${rp.r.dibujados} en cuadro=${rp.r.enCuadro}`);
// 23 partes del modelo completo (los 4 más cercanos) + 1 del simplificado (todos los demás) + sombras + halos.
check('reptador: con 15 drones las llamadas de dibujo siguen < 100 (y los drones cuestan las mismas que con uno)',
  rp.st.drawCalls < 100 && rp.r.llamadas <= 27, `calls=${rp.st.drawCalls} (reptadores ${rp.r.llamadas}) tris=${rp.st.triangulos} lod ${rp.r.lod.cerca}+${rp.r.lod.lejos}`);
console.log(`     coste de animar 15 reptadores: ${rp.pasos.msMedia.toFixed(2)} ms/fotograma de media, ${rp.pasos.msMax.toFixed(1)} ms el peor`);
// Umbral de 3 cm en el amontonamiento: en el fotograma de un golpe o una sacudida un pie delantero se queda
// sin alcance un instante (medido: hasta 2,3 cm durante un fotograma) y da un paso. Con un dron solo (R2) sigue en 1 cm.
check('reptador: los pies apoyados no patinan (< 3 cm entre fotogramas, 240 pasos con 15 drones)', rp.pasos.deslizamiento < 0.03 && rp.pasos.apoyadosMax > 30,
  `deslizamiento=${(rp.pasos.deslizamiento * 100).toFixed(2)} cm, pie-apoyo=${(rp.pasos.errorPies * 100).toFixed(2)} cm, apoyados ${rp.pasos.apoyadosMin}-${rp.pasos.apoyadosMax}`);
check('reptador: luz roja compartida en calidad alta', rp.r.luzRoja.activa && rp.r.luzRoja.intensidad > 0 && rp.r.reflejos, `luz=${rp.r.luzRoja.intensidad.toFixed(2)}`);

// R1b. LOD (H1.9): los 15 en cuadro, recién aparecidos en rejilla delante del jugador (de 4 a 10 m).
// Modelo completo solo para los 4 más cercanos a menos de 5 m; el resto, el simplificado en una llamada.
rp = await RP(() => {
  lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.linterna(true);
  lab.teleport(0.3, 0, 2.5); lab.look(0, -0.06); lab.step(1 / 60, 1);
  for (let i = 0; i < 15; i++) {
    const z = -1.5 - Math.floor(i / 5) * 2.6 - (i % 2) * 0.6;
    const x = -2.6 + (i % 5) * 1.3;
    lab.aparecer('reptador', x, 0, z);
  }
  lab.step(1 / 60, 1); lab.step(1 / 60, 1);
  return { st: lab.state(), r: lab.reptadores(), a: lab.armaVista() };
});
const lod = rp.r.lod;
check('reptador: LOD generado en la carga con la mitad de triángulos o menos', lod.listo && lod.triangulosSimple <= lod.triangulosCompleto / 2,
  `${lod.triangulosCompleto} → ${lod.triangulosSimple} triángulos por dron`);
check('reptador: con 15 en cuadro, modelo completo solo para los 4 más cercanos y el simplificado en una llamada',
  rp.r.enCuadro === 15 && lod.cerca <= 4 && lod.cerca + lod.lejos === 15 && lod.llamadasSimple === 1,
  `en cuadro=${rp.r.enCuadro} completos=${lod.cerca} simplificados=${lod.lejos}`);
check('reptador: 15 drones en cuadro < 200.000 triángulos (todo el fotograma, arma incluida) y < 100 llamadas',
  rp.st.triangulos < 200000 && rp.st.drawCalls < 100, `tris=${rp.st.triangulos} (drones ${rp.r.triangulosDibujados}) calls=${rp.st.drawCalls} (reptadores ${rp.r.llamadas})`);
await shotRep('dron_lod');

// R1c. Luces dinámicas: nunca más de 3. Linterna + baliza + la compartida (ojo del dron más cercano);
// al disparar, el fogonazo se queda la compartida y el ojo la pierde en ese fotograma.
rp = await RP(() => {
  lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.linterna(true);
  lab.teleport(0, 0, -3.5); lab.look(0, -0.3); lab.step(1 / 60, 1);
  lab.aparecer('reptador', 0.2, 0, -6); lab.step(1 / 60, 1); lab.pasosReptadores(60); lab.step(1 / 60, 1);
  const antes = { a: lab.armaVista(), r: lab.reptadores() };
  lab.disparar(true); lab.step(1 / 60, 1); lab.disparar(false);
  const disparo = { a: lab.armaVista(), r: lab.reptadores() };
  let peor = 0;
  for (let i = 0; i < 12; i++) { lab.disparar(i % 3 === 0); lab.step(1 / 60, 1); peor = Math.max(peor, lab.armaVista().luces.activas); }
  lab.disparar(false);
  return { antes, disparo, peor };
});
check('luces: con linterna y el dron cerca, 3 luces dinámicas activas (linterna, baliza y el ojo en la compartida)',
  rp.antes.a.luces.presentes <= 3 && rp.antes.a.luces.activas <= 3 && rp.antes.r.luzRoja.intensidad > 0, `${rp.antes.a.luces.activas}/${rp.antes.a.luces.presentes}: ${rp.antes.a.luces.nombres.join(', ')}`);
check('luces: al disparar con linterna y dron, nunca más de 3 activas (el fogonazo toma la compartida)',
  rp.disparo.a.luces.activas <= 3 && rp.disparo.a.luces.presentes <= 3 && rp.disparo.a.luzFogonazo > 0 && rp.disparo.r.luzRoja.intensidad === 0 && rp.peor <= 3,
  `activas=${rp.disparo.a.luces.activas} (peor ${rp.peor}) fogonazo=${rp.disparo.a.luzFogonazo.toFixed(1)} ojo=${rp.disparo.r.luzRoja.intensidad}`);

// R2. Uno solo corriendo por el pasillo: la cadencia sigue a la velocidad y los pies no patinan.
rp = await RP(() => {
  lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true);
  lab.teleport(0, 0, -3.2); lab.look(0, -0.2); lab.step(1 / 60, 1);
  lab.aparecer('reptador', 0.2, 0, -13.5);
  lab.step(1 / 60, 1);
  return { pasos: lab.pasosReptadores(120), r: lab.reptadores() };
});
check('reptador: corriendo por el pasillo no patina', rp.pasos.deslizamiento < 0.01 && rp.r.drones.length === 1, `deslizamiento=${(rp.pasos.deslizamiento * 100).toFixed(2)} cm`);

// R3. Capturas. A 2 m con linterna: se le deja venir y se pausa la partida.
rp = await RP(() => {
  lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.linterna(true);
  lab.teleport(0, 0, -3.5); lab.look(0, -0.5); lab.step(1 / 60, 1);
  lab.aparecer('reptador', 0.15, 0, -9);
  lab.step(1 / 60, 1);
  for (let i = 0; i < 400; i++) {
    lab.pasosReptadores(1);
    const d = lab.partida().lista[0];
    if (d && Math.hypot(d.centro[0], d.centro[2] + 3.5) < 2.05) break;
  }
  lab.pausar(true);
  lab.pasosReptadores(20);
  lab.step(1 / 60, 1);
  return lab.reptadores();
});
const dist2 = rp.drones[0] ? Math.hypot(rp.drones[0].pos[0], rp.drones[0].pos[2] + 3.5) : 0;
check('reptador: captura a 2 m con linterna', rp.enCuadro === 1 && dist2 > 1.6 && dist2 < 2.4 && rp.drones[0].ojo > 0.5, `a ${dist2.toFixed(2)} m ojo=${rp.drones[0]?.ojo.toFixed(2)}`);
await shotRep('dron_cerca');

// Tres viniendo por el pasillo, sin linterna: lo primero que se ve son los ojos.
rp = await RP(() => {
  lab.pausar(false); lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.linterna(false);
  lab.teleport(0.3, 0, -3.2); lab.look(0, -0.1); lab.step(1 / 60, 1);
  lab.aparecer('reptador', -0.45, 0, -14); lab.aparecer('reptador', 0.5, 0, -14.3); lab.aparecer('reptador', 0.05, 0, -13.2);
  lab.step(1 / 60, 1);
  lab.pasosReptadores(95);
  lab.pausar(true);
  lab.step(1 / 60, 1);
  return lab.reptadores();
});
check('reptador: tres en el pasillo, en cuadro y persiguiendo', rp.enCuadro === 3 && rp.drones.every((d) => d.estado === 'perseguir' && d.ojo > 0.5),
  rp.drones.map((d) => `${d.estado} z=${d.pos[2].toFixed(1)}`).join(', '));
await shotRep('dron_pasillo');

// Ataque: anticipación (se encoge, brazos atrás, el ojo sube) sincronizada con la carga de la simulación.
rp = await RP(() => {
  lab.pausar(false); lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.linterna(true);
  lab.teleport(0, 0, -3.5); lab.look(0, -0.95); lab.step(1 / 60, 1);
  lab.aparecer('reptador', 0.1, 0, -6);
  lab.step(1 / 60, 1);
  let carga = 0;
  for (let i = 0; i < 600; i++) { lab.pasosReptadores(1); if (lab.partida().lista[0]?.estado === 'atacar') break; }
  lab.pasosReptadores(18); // 0,3 s de los 0,4 s de carga
  lab.pausar(true);
  lab.step(1 / 60, 1);
  carga = lab.partida().lista[0]?.estado;
  return { r: lab.reptadores(), carga };
});
check('reptador: anticipación del ataque (estado atacar, ojo encendido)', rp.carga === 'atacar' && rp.r.drones[0]?.ojo > 3, `estado=${rp.carga} ojo=${rp.r.drones[0]?.ojo.toFixed(2)}`);
await shotRep('dron_ataque');

// Muerte: se desploma, chispas, el ojo se apaga y el cuerpo desaparece pasados unos segundos.
rp = await RP(() => {
  lab.pausar(false); lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.linterna(true);
  lab.teleport(0, 0, -3.5); lab.look(0, -0.45); lab.step(1 / 60, 1);
  lab.aparecer('reptador', 0.1, 0, -7.5);
  lab.step(1 / 60, 1);
  lab.pasosReptadores(45);
  lab.disparar(true);
  for (let i = 0; i < 240; i++) { const d = lab.partida().lista[0]; if (!d) break; lab.apuntarA(...d.centro); lab.pasosReptadores(1); }
  lab.disparar(false);
  const yaw = lab.state().yaw;
  lab.look(yaw, -0.5);
  lab.pasosReptadores(26);
  lab.step(1 / 60, 1);
  return lab.reptadores();
});
check('reptador: al morir queda el cadáver (desplomándose)', rp.cadaveres === 1 && rp.drones[0]?.muerto && rp.drones[0].tMuerte > 0.3 && rp.drones[0].tMuerte < 0.7,
  `cadáveres=${rp.cadaveres} t=${rp.drones[0]?.tMuerte.toFixed(2)} s`);
await shotRep('dron_muerte');
rp = await RP(() => { lab.pasosReptadores(80); const a = lab.reptadores(); lab.pasosReptadores(280); return [a, lab.reptadores()]; });
check('reptador: el ojo se apaga y el cuerpo sigue unos segundos', rp[0].cadaveres === 1 && rp[0].drones[0].ojo === 0, `t=${rp[0].drones[0]?.tMuerte.toFixed(2)} ojo=${rp[0].drones[0]?.ojo}`);
check('reptador: el dron muerto desaparece', rp[1].dibujados === 0 && rp[1].cadaveres === 0, `dibujados=${rp[1].dibujados}`);

// R4. Calidad baja: sin luz roja ni reflejos de sonda; vuelve en alta.
rp = await RP(() => {
  lab.pausar(false); lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true);
  lab.calidad('bajo'); lab.teleport(0, 0, -3.5); lab.look(0, -0.3); lab.step(1 / 60, 1);
  lab.aparecer('reptador', 0, 0, -7); lab.step(1 / 60, 1); lab.pasosReptadores(30); lab.step(1 / 60, 1);
  const bajo = lab.reptadores();
  lab.calidad('alto'); lab.step(1 / 60, 1);
  return [bajo, lab.reptadores()];
});
check('reptador: en calidad baja sin luz roja ni reflejos; en alta con ellos', !rp[0].luzRoja.activa && !rp[0].reflejos && rp[0].enCuadro === 1 && rp[1].luzRoja.activa && rp[1].reflejos);
check('reptador: sin errores de consola', errores.length === errRep, errores.slice(errRep).join(' | '));
await rep.close();

// ───────────────────────── Render del nivel (H0.8) ─────────────────────────
// Datos nuevos del nivel: cuatro sondas (HDR en alta, .webp en baja), lightmap de la luminaria
// averiada, suciedad, un solo programa para todo el nivel y presupuesto en cada calidad.
const errRender = errores.length;
const rn = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
rn.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errores.push(`render ${m.type()}: ${m.text()}`); });
rn.on('pageerror', (e) => errores.push('render ' + String(e)));
rn.on('requestfailed', (r) => errores.push('render petición fallida: ' + r.url()));
await rn.goto(URL0 + '?capture&shot&fov=75', { waitUntil: 'commit', timeout: 90000 });
await rn.waitForFunction('window.lab && window.lab.ready', null, { timeout: 120000 });
const shotRn = (nombre) => rn.screenshot({ path: path.join(OUT, nombre + '.png'), timeout: 400000 });
let rv = await rn.evaluate(() => lab.nivel());
const nSondas = nivel.sondas?.length ?? 0;
check('render: las cuatro sondas cargan (HDR en calidad alta) y el sombreador las usa todas',
  rv.sondas === nSondas && nSondas === 4 && rv.sondasHdr === 4 && rv.sondasSombreador === 4,
  `sondas=${rv.sondas} hdr=${rv.sondasHdr} sombreador=${rv.sondasSombreador} descarga=${(rv.bytesSondas / 1e6).toFixed(2)} MB`);
check('render: lightmap de la averiada y suciedad cargados', rv.lightmapAveriada && rv.suciedad);
check('render: un solo programa para todos los materiales del nivel', rv.programas === 1, `programas=${rv.programas}`);
check('render: variante alta con paralaje y suciedad sobre los reflejos', rv.variante.paralaje && rv.variante.sucReflejos,
  `lecturas de textura por píxel ${rv.lecturas[0]} (peor ${rv.lecturas[1]})`);
const tamano = (d) => fs.readdirSync(d).reduce((t, f) => { const q = path.join(d, f), st = fs.statSync(q); return t + (st.isDirectory() ? tamano(q) : st.size); }, 0);
const descarga = tamano(ROOT);
check('render: la descarga total (dist/, con los .hdr) sigue por debajo de 25 MB', descarga < 25e6, `${(descarga / 1e6).toFixed(2)} MB`);

await rn.waitForFunction('lab.armaVista().cargado || lab.armaVista().error', null, { timeout: 120000 });
// La luminaria averiada ilumina de verdad su zona: brillo medio de la zona (suelo y paredes del
// pasillo alrededor de z = -6) con la luminaria encendida y apagada.
const brilloZona = (on) => rn.evaluate((on) => {
  lab.ajuste('averiada', on);
  lab.teleport(0.3, 0, -3.6); lab.look(0, -0.15);
  lab.step(1 / 60, 1);
  const c = document.getElementById('lienzo');
  const o = new OffscreenCanvas(c.width, c.height);
  const ctx = o.getContext('2d');
  ctx.drawImage(c, 0, 0);
  // mitad izquierda (el arma queda a la derecha): suelo y pared del pasillo alrededor de z = -6
  const x0 = Math.round(c.width * 0.08), x1 = Math.round(c.width * 0.45), y0 = Math.round(c.height * 0.35), y1 = Math.round(c.height * 0.85);
  const d = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  return s / (d.length / 4);
}, on);
const zonaOn = await brilloZona(1);
await shotRn('averiada_encendida');
const zonaOff = await brilloZona(0);
await shotRn('averiada_apagada');
check('render: la luminaria averiada cambia el brillo de su zona', zonaOff < zonaOn * 0.8 && zonaOn > 20, `encendida ${zonaOn.toFixed(1)}, apagada ${zonaOff.toFixed(1)}`);
const mitad = await brilloZona(0.5);
check('render: con parpadeo intermedio el brillo queda entre los dos', mitad > zonaOff && mitad < zonaOn, `${mitad.toFixed(1)}`);
await rn.evaluate(() => lab.ajuste('averiada', -1));

// Presupuesto en cada calidad desde las cámaras de referencia, con linterna (la variante baja
// recompila el programa del nivel).
for (const cal of ['alto', 'medio', 'bajo']) {
  let peorCal = { drawCalls: 0, triangulos: 0 };
  for (const cam of Object.values(CAMARAS)) {
    const st = await rn.evaluate(([c, cal]) => { lab.calidad(cal); lab.linterna(true); lab.teleport(...c.pie); lab.look(c.yaw, c.pitch); lab.step(1 / 60, 1); return lab.state(); }, [apuntar(cam), cal]);
    if (st.drawCalls > peorCal.drawCalls) peorCal = st;
  }
  rv = await rn.evaluate(() => lab.nivel());
  check(`render: presupuesto en calidad ${cal} (< 100 llamadas, < 300.000 triángulos)`, peorCal.drawCalls > 0 && peorCal.drawCalls < 100 && peorCal.triangulos < 300000,
    `calls=${peorCal.drawCalls} (escena ${peorCal.drawCallsEscena}) tris=${peorCal.triangulos} programas=${rv.programas} paralaje=${rv.variante.paralaje}`);
}
check('render: en calidad baja el sombreador barato (4 lecturas de textura) y con un solo programa', rv.variante.sombreador === 'bajo' && rv.lecturas[1] === 4 && rv.programas === 1,
  `sombreador=${rv.variante.sombreador} lecturas=${rv.lecturas} programas=${rv.programas}`);
await rn.evaluate(() => { lab.linterna(false); lab.calidad('alto'); lab.step(1 / 60, 1); });
await rn.close();
// En calidad baja se cargan los .webp de las cuatro sondas.
const rb = await browser.newPage({ viewport: { width: 640, height: 360 } });
rb.on('pageerror', (e) => errores.push('render bajo ' + String(e)));
rb.on('console', (m) => { if (m.type() === 'error') errores.push(`render bajo ${m.type()}: ${m.text()}`); });
await rb.goto(URL0 + '?capture&shot&calidad=bajo', { waitUntil: 'commit', timeout: 90000 });
await rb.waitForFunction('window.lab && window.lab.ready', null, { timeout: 120000 });
rv = await rb.evaluate(() => { lab.step(1 / 60, 1); return lab.nivel(); });
check('render: en calidad baja las cuatro sondas llegan como .webp', rv.sondas === 4 && rv.sondasHdr === 0 && rv.variante.sombreador === 'bajo',
  `sondas=${rv.sondas} hdr=${rv.sondasHdr} descarga=${(rv.bytesSondas / 1e6).toFixed(2)} MB`);
await rb.close();
check('render: sin errores de consola', errores.length === errRender, errores.slice(errRender).join(' | '));
// ───────────────────────── Rendimiento en móvil (H5.1) ─────────────────────────
// Sombreador barato en medio y bajo, capturas a la resolución del móvil de referencia (763 × 251 css,
// dpr 2: 915 × 301 en bajo, 1068 × 351 en medio) y calidad inicial automática.
const mvErr = errores.length;
const mvPag = await browser.newPage({ viewport: { width: 763, height: 251 }, deviceScaleFactor: 2 });
mvPag.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errores.push(`móvil ${m.type()}: ${m.text()}`); });
mvPag.on('pageerror', (e) => errores.push('móvil ' + String(e)));
await mvPag.goto(URL0 + '?capture&shot', { waitUntil: 'commit', timeout: 90000 });
await mvPag.waitForFunction('window.lab && window.lab.ready', null, { timeout: 120000 });
await mvPag.waitForFunction('lab.armaVista().cargado || lab.armaVista().error', null, { timeout: 120000 });
// Dibuja una cámara y devuelve el lienzo (PNG) con su brillo medio y su contraste por zonas.
const mvVer = (cal, cam, extra = {}) => mvPag.evaluate(([c, cal, extra]) => {
  lab.calidad(cal); lab.linterna(!!extra.linterna);
  if (extra.reflejos !== undefined) lab.ajuste('reflejos', extra.reflejos);
  lab.teleport(...c.pie); lab.look(c.yaw, c.pitch); lab.step(1 / 60, 1); lab.step(1 / 60, 1);
  const cv = document.getElementById('lienzo');
  const o = new OffscreenCanvas(cv.width, cv.height);
  const ctx = o.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(cv, 0, 0);
  const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
  // mitad inferior central: el suelo (con reflejos)
  const suelo = ctx.getImageData(Math.round(cv.width * 0.3), Math.round(cv.height * 0.75), Math.round(cv.width * 0.4), Math.round(cv.height * 0.25)).data;
  const lum = (a) => { let s = 0, s2 = 0, n = a.length / 4; for (let i = 0; i < a.length; i += 4) { const l = 0.2126 * a[i] + 0.7152 * a[i + 1] + 0.0722 * a[i + 2]; s += l; s2 += l * l; } const m = s / n; return [m, Math.sqrt(Math.max(0, s2 / n - m * m))]; };
  let sat = 0;
  for (let i = 0; i < d.length; i += 4) sat += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
  const [media, contraste] = lum(d);
  const st = lab.state(), nv = lab.nivel();
  if (extra.reflejos !== undefined) lab.ajuste('reflejos', 1);
  return { png: cv.toDataURL('image/png'), w: cv.width, h: cv.height, media, contraste, saturacion: sat / (d.length / 4), suelo: lum(suelo)[0], st, nv };
}, [apuntar(cam), cal, extra]);
// Une sala (arriba) y pasillo (abajo) en un PNG a la resolución real del búfer.
const mvGuardar = async (nombre, a, b) => {
  const png = await mvPag.evaluate(async ([a, b]) => {
    const img = async (u) => { const i = new Image(); i.src = u; await i.decode(); return i; };
    const [ia, ib] = [await img(a.png), await img(b.png)];
    const c = document.createElement('canvas');
    c.width = Math.max(ia.width, ib.width); c.height = ia.height + ib.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(ia, 0, 0); ctx.drawImage(ib, 0, ia.height);
    return c.toDataURL('image/png');
  }, [a, b]);
  fs.writeFileSync(path.join(OUT, nombre + '.png'), Buffer.from(png.split(',')[1], 'base64'));
};
const mvRes = {};
for (const cal of ['alto', 'medio', 'bajo']) {
  mvRes[cal] = { sala: await mvVer(cal, CAMARAS.sala), pasillo: await mvVer(cal, CAMARAS.pasillo) };
}
await mvGuardar('movil_medio', mvRes.medio.sala, mvRes.medio.pasillo);
await mvGuardar('movil_bajo', mvRes.bajo.sala, mvRes.bajo.pasillo);
const mvB = mvRes.bajo.sala, mvM = mvRes.medio.sala;
check('móvil: búfer de 915 × 301 en bajo y 1068 × 351 en medio', mvB.w === 915 && mvB.h === 301 && mvM.w === 1068 && mvM.h === 351, `bajo ${mvB.w}×${mvB.h} medio ${mvM.w}×${mvM.h}`);
check('móvil: bajo con el sombreador barato (4 lecturas, sin ramas) y un solo programa',
  mvB.nv.variante.sombreador === 'bajo' && mvB.nv.lecturas[0] === 4 && mvB.nv.lecturas[1] === 4 && mvB.nv.programas === 1,
  `lecturas=${mvB.nv.lecturas} programas=${mvB.nv.programas}`);
check('móvil: medio con normales y dos sondas (6 lecturas) y un solo programa',
  mvM.nv.variante.sombreador === 'medio' && mvM.nv.lecturas[1] === 6 && mvM.nv.programas === 1,
  `lecturas=${mvM.nv.lecturas} programas=${mvM.nv.programas}`);
check('móvil: alto sigue con el sombreador estándar', mvRes.alto.sala.nv.variante.sombreador === 'alto' && mvRes.alto.sala.nv.variante.paralaje);
// «Bajo debe seguir pareciendo el mismo juego»: mismo brillo medio que alto (±20 %), con contraste y color.
for (const cal of ['medio', 'bajo']) for (const sitio of ['sala', 'pasillo']) {
  const a = mvRes.alto[sitio], b = mvRes[cal][sitio];
  check(`móvil: ${cal} en ${sitio} con el brillo de alto (±20 %), contraste y color`,
    Math.abs(b.media / a.media - 1) < 0.2 && b.contraste > 0.7 * a.contraste && b.saturacion > 0.6 * a.saturacion,
    `media ${b.media.toFixed(1)} (alto ${a.media.toFixed(1)}) contraste ${b.contraste.toFixed(1)} (${a.contraste.toFixed(1)}) color ${b.saturacion.toFixed(1)} (${a.saturacion.toFixed(1)})`);
}
// Reflejo sencillo: en bajo el suelo refleja la sonda (sin reflejos queda más oscuro).
const mvSinRefl = await mvVer('bajo', CAMARAS.pasillo, { reflejos: 0 });
check('móvil: bajo conserva el reflejo de la sonda en el suelo', mvRes.bajo.pasillo.suelo > mvSinRefl.suelo * 1.1,
  `suelo ${mvRes.bajo.pasillo.suelo.toFixed(1)} sin reflejos ${mvSinRefl.suelo.toFixed(1)}`);
// La linterna ilumina en el sombreador barato.
const mvLin = await mvVer('bajo', CAMARAS.pasillo, { linterna: true });
check('móvil: la linterna ilumina el nivel en bajo', mvLin.media > mvRes.bajo.pasillo.media * 1.05,
  `con linterna ${mvLin.media.toFixed(1)} sin ella ${mvRes.bajo.pasillo.media.toFixed(1)}`);
check('móvil: menos llamadas en bajo que en alto (sin posprocesado ni sombras)', mvB.st.drawCalls < mvRes.alto.sala.st.drawCalls,
  `bajo ${mvB.st.drawCalls} alto ${mvRes.alto.sala.st.drawCalls}`);
await mvPag.close();

// Calidad inicial: sin ?capture ni ?calidad, en un dispositivo táctil (y con GPU por software) empieza en bajo;
// el selector de opciones la cambia y se recuerda en localStorage.
const mvTac = await browser.newPage({ viewport: { width: 640, height: 300 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
mvTac.on('pageerror', (e) => errores.push('móvil táctil ' + String(e)));
await mvTac.goto(URL0, { waitUntil: 'commit', timeout: 90000 });
await mvTac.waitForFunction('window.lab && window.lab.ready', null, { timeout: 120000 });
let mvT = await mvTac.evaluate(() => ({ cal: lab.state().calidad, sel: !!document.querySelector('#ajustes select[data-ajuste="calidad"]') }));
check('calidad inicial: táctil empieza en bajo', mvT.cal === 'bajo', mvT.cal);
check('calidad: selector visible en el panel de ajustes', mvT.sel);
mvT = await mvTac.evaluate(() => {
  const sel = document.querySelector('#ajustes select[data-ajuste="calidad"]');
  sel.value = 'medio'; sel.dispatchEvent(new Event('change'));
  return { cal: lab.state().calidad, guardada: JSON.parse(localStorage.getItem('deriva.calidad')) };
});
check('calidad: elegir «Media» la fija y la guarda', mvT.cal === 'medio' && mvT.guardada?.modo === 'medio', JSON.stringify(mvT.guardada));
await mvTac.reload({ waitUntil: 'commit' });
await mvTac.waitForFunction('window.lab && window.lab.ready', null, { timeout: 120000 });
mvT = await mvTac.evaluate(() => {
  const r = { cal: lab.state().calidad, sel: document.querySelector('#ajustes select[data-ajuste="calidad"]')?.value };
  localStorage.removeItem('deriva.calidad');
  return r;
});
check('calidad: al volver se recuerda la elegida', mvT.cal === 'medio' && mvT.sel === 'medio', JSON.stringify(mvT));
await mvTac.close();
check('móvil: sin errores de consola', errores.length === mvErr, errores.slice(mvErr).join(' | '));
// ───────────────────────── Munición, recogidas y tienda (H2.7) ─────────────────────────
// En la página principal (844 × 390, táctil). Las comprobaciones de interfaz usan toques reales.
const errEco = errores.length;
await page.bringToFront();
await ev(() => document.documentElement.classList.remove('shot'));

// E1. La partida empieza con el fusil en la mano: dispara en el primer paso, sin sacar el arma.
pa = await ev(() => {
  lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.look(0, 0);
  lab.disparar(true); lab.step(1 / 60, 1, false); lab.disparar(false); lab.step(1 / 60, 1, false);
  return lab.partida();
});
check('economía: empieza con el fusil en la mano (dispara en el primer paso)', pa.arma === 'fusil' && pa.cargador === 44, `${pa.arma} cargador=${pa.cargador}`);

// E2. Un dron muerto suelta una recogida (con la semilla: se matan drones hasta que cae munición) y cogerla suma reserva.
pa = await ev(() => {
  lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true);
  lab.teleport(0, 0, 1.5); lab.step(1 / 60, 1, false);
  let muertos = 0;
  for (let k = 0; k < 40; k++) {
    if (lab.partida().recogidas.some((r) => r.clase === 'municion')) break;
    lab.aparecer('reptador', 0, 0, -4);
    lab.disparar(true);
    for (let i = 0; i < 300; i++) {
      const d = lab.partida().lista[0];
      if (!d) break;
      lab.apuntarA(...d.centro);
      lab.step(1 / 60, 1, false);
    }
    lab.disparar(false);
    lab.recargar();
    lab.step(1 / 60, 150, false); // el cuerpo libera su hueco y el arma recarga
    muertos++;
  }
  return { muertos, ...lab.partida() };
});
const rec = pa.recogidas.find((r) => r.clase === 'municion');
check('economía: un dron muerto suelta munición', !!rec && rec.cantidad > 0, `tras ${pa.muertos} bajas: ${JSON.stringify(pa.recogidas.map((r) => `${r.clase}+${r.cantidad}`))}`);
if (rec) {
  // A 2,2 m desde el lado del pasillo, mirándola, con el cadáver ya retirado: se dibuja con su forma emisiva.
  pa = await ev((r) => {
    lab.teleport(r.pos[0], 0, r.pos[2] - 2.2); lab.step(1 / 60, 1, false);
    lab.pasosReptadores(420);
    lab.apuntarA(r.pos[0], r.pos[1] + 0.35, r.pos[2]);
    lab.step(1 / 60, 1);
    return lab.partida();
  }, rec);
  check('economía: la recogida se dibuja', pa.recogidasDibujadas >= 1, `dibujadas=${pa.recogidasDibujadas}`);
  await shot('recogida');
  const antes = pa.reserva;
  pa = await ev((r) => { lab.teleport(r.pos[0], 0, r.pos[2]); lab.step(1 / 60, 2); return lab.partida(); }, rec);
  check('economía: pasar por encima coge la munición y lo avisa el HUD', pa.reserva === antes + rec.cantidad && !pa.recogidas.some((r) => r.id === rec.id) && /MUNICIÓN/.test(pa.avisoRecogida),
    `reserva ${antes} → ${pa.reserva} (+${rec.cantidad}) aviso="${pa.avisoRecogida}"`);
}

// E3. Tienda en la pausa entre oleadas: una oleada corta de cinco reptadores y, al acabar, a la consola.
const oleadasPrueba = [0, 1].map(() => ({ composicion: { reptador: 5, escupidor: 0, coloso: 0 }, intervalo: 0.4, maxSimultaneo: 5, jefe: false, objetivoExterior: false, pausa: 30 }));
pa = await ev((ol) => {
  lab.reset(); lab.empezarOleadas(ol); lab.invulnerable(true); lab.teleport(0, 0, 0.8); lab.saltarPausa();
  lab.step(1 / 60, 1, false);
  lab.disparar(true);
  for (let i = 0; i < 60 * 60 && lab.partida().faseOleadas !== 'pausa'; i++) {
    const d = lab.partida().lista[0];
    if (d) lab.apuntarA(...d.centro);
    lab.step(1 / 60, 1, false);
  }
  lab.disparar(false);
  lab.step(1 / 60, 1);
  return lab.partida();
}, oleadasPrueba);
const precio = (await ev(() => lab.catalogo())).find((a) => a.id === 'municion')?.precio ?? 0;
check('economía: tras la oleada llega la pausa con créditos', pa.faseOleadas === 'pausa' && pa.creditos >= precio && precio > 0, `fase=${pa.faseOleadas} creditos=${pa.creditos} precio=${precio}`);
pa = await ev(() => { lab.teleport(0, 0, -8); lab.step(1 / 60, 1); return lab.partida(); });
check('economía: lejos de la consola no hay botón de comprar', !pa.tienda.disponible && !(await page.locator('#tienda-boton').isVisible()));
check('economía: en la pausa se ve el botón para empezar ya la oleada', pa.tienda.saltar && await page.locator('#saltar-pausa').isVisible());
const term = nivel.terminales[0].pos;
pa = await ev((t) => { lab.teleport(t[0], 0, t[2]); lab.look(Math.PI / 2, -0.25); lab.step(1 / 60, 2); return lab.partida(); }, term);
check('economía: junto a la consola aparece «Comprar»', pa.tienda.disponible && pa.tienda.boton && await page.locator('#tienda-boton').isVisible());
await page.locator('#tienda-boton').tap();
pa = await ev(() => { lab.step(1 / 60, 1); return lab.partida(); });
check('economía: tocar «Comprar» abre el panel de la terminal', pa.tienda.abierta && await page.locator('#tienda').isVisible());
const textoTienda = await page.locator('#tienda').innerText();
check('economía: el panel ofrece munición, vida, mejoras, escopeta y torreta con precios', ['Munición', 'Botiquín', 'Daño I', 'Cargador I', 'Cadencia I', 'Escopeta', 'Torreta'].every((n) => textoTienda.includes(n)) && textoTienda.includes(`${pa.creditos} CR`),
  textoTienda.replace(/\s+/g, ' ').slice(0, 160));
const antesCompra = pa;
await page.locator('#tienda button[data-articulo=municion]').tap();
pa = await ev(() => { lab.step(1 / 60, 1); return lab.partida(); });
check('economía: comprar munición resta créditos y suma reserva', pa.creditos === antesCompra.creditos - precio && pa.reserva > antesCompra.reserva,
  `cr ${antesCompra.creditos} → ${pa.creditos}, reserva ${antesCompra.reserva} → ${pa.reserva}`);
await shot('tienda');
const sinCr = await ev(() => { const r = lab.comprar('municion'); lab.step(1 / 60, 1); return { r, ...lab.partida() }; });
const deshabilitado = await page.locator('#tienda button[data-articulo=municion]').isDisabled();
check('economía: sin créditos no deja comprar', pa.creditos < precio && !sinCr.r.ok && sinCr.r.motivo === 'sin_creditos' && sinCr.creditos === pa.creditos && sinCr.reserva === pa.reserva && deshabilitado,
  `cr=${sinCr.creditos} motivo=${sinCr.r.motivo} botón deshabilitado=${deshabilitado}`);
pa = await ev(() => { lab.teleport(0, 0, -8); lab.step(1 / 60, 2); return lab.partida(); });
check('economía: al alejarse se cierra la tienda', !pa.tienda.abierta && !(await page.locator('#tienda').isVisible()));
pa = await ev((t) => { lab.teleport(t[0], 0, t[2]); lab.step(1 / 60, 1); lab.tienda(true); lab.step(1 / 60, 1); return lab.partida(); }, term);
check('economía: se vuelve a abrir junto a la consola', pa.tienda.abierta);
await page.locator('#tienda [data-saltar]').tap();
pa = await ev(() => { lab.step(1 / 60, 2); return lab.partida(); });
check('economía: saltar la pausa empieza la oleada y cierra la tienda', pa.faseOleadas === 'oleada' && pa.oleada === 2 && !pa.tienda.abierta && !(await page.locator('#tienda').isVisible()),
  `fase=${pa.faseOleadas} oleada=${pa.oleada}`);

// E4. Detalles del HUD: el contador de fps no se ve sin `?fps` y los botones táctiles no bajan de 56 px.
check('economía: el contador de fps está oculto sin ?fps', !(await page.locator('#fps').isVisible()));
const botones = await page.locator('#tactil .boton').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { c: e.className, w: r.width, h: r.height, b: innerHeight - r.bottom }; }));
check('economía: botones táctiles de al menos 56 px', botones.length >= 5 && botones.every((b) => b.w >= 56 && b.h >= 56), botones.map((b) => `${b.c.replace('boton ', '')}=${b.w}`).join(' '));
// Captura del HUD con los botones táctiles reducidos y el fusil (créditos a la vista, sin el contador de fps).
await ev(() => { lab.disparar(false); lab.reset(); lab.empezar({ sinOleadas: true }); lab.step(1 / 60, 1); lab.step(1 / 60, 170, false); lab.step(1 / 60, 1); });
await shot('hud_tactil');
await ev(() => { lab.reset(); lab.step(1 / 60, 1); });
check('economía: sin errores de consola', errores.length === errEco, errores.slice(errEco).join(' | '));

// ───────────────────────── Escupidor y coloso con su modelo (H2.3c) ─────────────────────────
// Página propia a 1280 × 720 (×2 de densidad) con `?shot`; las capturas se recortan alrededor del dron
// (`lab.proyectar`), así que salen con el doble de detalle que el recorte de una pantalla normal.
// Las animaciones largas se avanzan con `lab.pasosEnemigos` (anima los tres tipos sin dibujar).
const errEne = errores.length;
const ene = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
ene.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errores.push(`enemigos ${m.type()}: ${m.text()}`); });
ene.on('pageerror', (e) => errores.push('enemigos ' + String(e)));
ene.on('requestfailed', (r) => errores.push('enemigos petición fallida: ' + r.url()));
await ene.goto(URL0 + '?capture&shot', { waitUntil: 'commit', timeout: 90000 });
await ene.waitForFunction('window.lab && window.lab.ready', null, { timeout: 120000 });
await ene.waitForFunction('(lab.escupidores().cargado || lab.escupidores().error) && (lab.colosos().cargado || lab.colosos().error) && lab.reptadores().cargado', null, { timeout: 120000 });
const EN = (fn, arg) => ene.evaluate(fn, arg);
/** Captura recortada (ancho × alto) centrada en el punto del mundo `p` (o en todo si no cae en pantalla). */
const shotEne = async (nombre, p, ancho = 640, alto = 360) => {
  const c = await EN(({ p }) => { lab.step(1 / 60, 1); lab.step(1 / 60, 1); return lab.proyectar(p[0], p[1], p[2]); }, { p });
  const clip = c ? { x: Math.max(0, Math.min(1280 - ancho, c[0] - ancho / 2)), y: Math.max(0, Math.min(720 - alto, c[1] - alto / 2)), width: ancho, height: alto } : undefined;
  await ene.screenshot({ path: path.join(OUT, nombre + '.png'), timeout: 400000, clip });
};
/** Yaw para mirar de (x, z) a (tx, tz) (0 mira a -Z). */
const yawA = (x, z, tx, tz) => Math.atan2(-(tx - x), -(tz - z));

let es = await EN(() => lab.escupidores());
let co = await EN(() => lab.colosos());
check('enemigos: el escupidor carga (18 partes, una llamada, provisional oculto)', es.cargado && !es.error && es.partes === 18 && es.provisionalOculto && es.lod.listo,
  `tris=${es.triangulos} (lejos ${es.lod.triangulosSimple}) descarga=${(es.bytes / 1e6).toFixed(2)} MB ${es.error ?? ''}`);
check('enemigos: el coloso carga (16 partes, una llamada, provisional oculto)', co.cargado && !co.error && co.partes === 16 && co.provisionalOculto,
  `tris=${co.triangulos} descarga=${(co.bytes / 1e6).toFixed(2)} MB golpe: hombro ${co.golpe.hombro}° codo ${co.golpe.codo}° maza a ${co.golpe.altura.toFixed(3)} m ${co.error ?? ''}`);

// N1. Escupidor a unos metros: se aleja mirando al jugador; dibujado a escala 1,25 (boca a 0,70 × 1,25 m).
es = await EN(() => {
  lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.linterna(true);
  lab.teleport(0.2, 0, -1.5); lab.look(0, -0.08);
  lab.aparecer('escupidor', 0.2, 0, -5);
  lab.step(1 / 60, 1);
  const pasos = lab.pasosEnemigos(105);
  return { pasos, e: lab.escupidores() };
});
let d0 = es.e.drones[0];
check('escupidor: marcha a cuatro patas sin que patinen los pies (< 1,5 cm entre fotogramas)', es.pasos.escupidor.deslizamiento < 0.015 && es.pasos.escupidor.apoyadosMax >= 3 && d0.estado === 'recolocar',
  `deslizamiento=${(es.pasos.escupidor.deslizamiento * 100).toFixed(2)} cm error=${(es.pasos.escupidor.errorPies * 100).toFixed(2)} cm apoyados ${es.pasos.escupidor.apoyadosMin}-${es.pasos.escupidor.apoyadosMax} estado=${d0.estado}`);
check('escupidor: dibujado a escala 1,25 (boca a ≈ 0,87 m del suelo)', es.e.escala === 1.25 && d0.boca[1] - d0.pos[1] > 0.78 && d0.boca[1] - d0.pos[1] < 0.98,
  `boca a ${(d0.boca[1] - d0.pos[1]).toFixed(3)} m`);
await EN((d) => { lab.look(Math.atan2(-(d.pos[0] - 0.2), -(d.pos[2] + 1.5)) - 0.12, -0.12); lab.pausar(true); lab.pasosEnemigos(1); }, d0);
await shotEne('escupidor', [d0.pos[0], d0.pos[1] + 0.55, d0.pos[2]], 400, 225);

// N2. Disparo: se planta, el depósito pulsa; al disparar, retroceso del cañón, el líquido baja y el
// proyectil sale de la boca (se dibuja desde ella y converge a la trayectoria de la simulación).
es = await EN(() => {
  lab.pausar(false); lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.linterna(true);
  lab.teleport(0.2, 0, -1); lab.look(0, 0);
  lab.aparecer('escupidor', 0, 0, -8.6);
  lab.step(1 / 60, 1);
  let i = 0;
  for (; i < 900; i++) { lab.pasosEnemigos(1); const p = lab.partida().lista[0]; if (p && p.estado === 'atacar' && lab.escupidores().drones[0].deposito > 3) break; }
  const d = lab.escupidores().drones[0];
  lab.look(Math.atan2(-(d.pos[0] - 0.2), -(d.pos[2] + 1)) - 0.1, -0.03);
  const carga = lab.escupidores().drones[0];
  const estado = lab.partida().lista[0]?.estado;
  return { i, estado, carga, n0: lab.escupidores().disparos };
});
await EN(() => lab.step(1 / 60, 1));
await ene.screenshot({ path: path.join(OUT, 'escupidor_carga.png'), timeout: 400000, clip: await EN((d) => { const c = lab.proyectar(d.pos[0], d.pos[1] + 0.55, d.pos[2]); return c ? { x: Math.max(0, Math.min(1280 - 400, c[0] - 200)), y: Math.max(0, Math.min(720 - 225, c[1] - 112)), width: 400, height: 225 } : undefined; }, es.carga) });
check('escupidor: al cargar el disparo se planta y el depósito pulsa', es.estado === 'atacar' && es.carga.deposito > 2.4,
  `estado=${es.estado} depósito=${es.carga.deposito.toFixed(2)} tras ${es.i} pasos`);
// el disparo llega: un fotograma dibujado (el proyectil se dibuja por primera vez) y otro más
es = await EN((n0) => {
  let j = 0;
  while (lab.escupidores().disparos === n0 && j < 90) { lab.step(1 / 60, 1); j++; }
  const proy = lab.escupidores().proyectil;
  lab.step(1 / 60, 1);
  const e = lab.escupidores();
  return { j, e, proy, d: e.drones[0] };
}, es.n0);
check('escupidor: al disparar retrocede el cañón y baja el líquido del depósito', es.e.disparos >= 1 && es.d.retroceso > 0.3 && es.d.nivel < 0.7,
  `disparos=${es.e.disparos} retroceso=${es.d.retroceso.toFixed(2)} nivel=${es.d.nivel.toFixed(2)}`);
check('escupidor: el proyectil sale de la boca del cañón (< 3 cm en el primer fotograma)', !!es.proy && es.proy.distBoca < 0.03,
  `a ${es.proy ? (es.proy.distBoca * 100).toFixed(1) : '?'} cm de la boca (la simulación lo lanza a ${es.proy ? (es.proy.distSim * 100).toFixed(0) : '?'} cm de ella)`);
d0 = es.d;
await EN(() => lab.pausar(true));
await ene.screenshot({ path: path.join(OUT, 'escupidor_disparo.png'), timeout: 400000, clip: await EN((d) => { const c = lab.proyectar(d.pos[0], d.pos[1] + 0.6, d.pos[2] + 0.6); return c ? { x: Math.max(0, Math.min(1280 - 400, c[0] - 200)), y: Math.max(0, Math.min(720 - 225, c[1] - 112)), width: 400, height: 225 } : undefined; }, d0) });
es = await EN(() => { lab.pausar(false); lab.pasosEnemigos(90); return lab.escupidores().drones[0]; });
check('escupidor: el depósito se rellena durante la recarga', es.nivel > d0.nivel + 0.2, `nivel ${d0.nivel.toFixed(2)} → ${es.nivel.toFixed(2)}`);

// N3. Coloso: marcha pesada hacia el jugador, los pies no patinan y cada pisada publica una sacudida.
co = await EN(() => {
  lab.pausar(false); lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.linterna(true);
  lab.teleport(0.2, 0, 0); lab.look(0, -0.02);
  lab.aparecer('coloso', 0, 0, -11);
  lab.step(1 / 60, 1);
  lab.pasosEnemigos(150); // aparece
  // cadencia: pisadas mientras persigue andando (la embestida, a 9 m/s, va aparte)
  let pisadas = 0, t = 0, prev = lab.colosos().pisadas;
  const pasos = { coloso: { deslizamiento: 0, errorPies: 0, peorPie: '' } };
  for (let i = 0; i < 150; i++) {
    const r = lab.pasosEnemigos(1);
    const c = lab.colosos();
    if (c.drones[0].estado === 'perseguir' && i > 30) { pisadas += c.pisadas - prev; t += 1 / 60; }
    prev = c.pisadas;
    if (r.coloso.errorPies > pasos.coloso.errorPies) pasos.coloso.peorPie = r.coloso.peorPie;
    pasos.coloso.deslizamiento = Math.max(pasos.coloso.deslizamiento, r.coloso.deslizamiento);
    pasos.coloso.errorPies = Math.max(pasos.coloso.errorPies, r.coloso.errorPies);
  }
  return { pasos, c: lab.colosos(), pisadas, t };
});
d0 = co.c.drones[0];
check('coloso: marcha bípeda con los pies clavados, también girando (< 1 cm entre fotogramas, apoyo a < 2 cm)', co.pasos.coloso.deslizamiento < 0.01 && co.pasos.coloso.errorPies < 0.02,
  `deslizamiento=${(co.pasos.coloso.deslizamiento * 100).toFixed(2)} cm error=${(co.pasos.coloso.errorPies * 100).toFixed(2)} cm (${co.pasos.coloso.peorPie}) estado=${d0.estado}`);
await EN((d) => { lab.look(Math.atan2(-(d.pos[0] - 0.2), -(d.pos[2])) - 0.2, 0.05); lab.pausar(true); lab.pasosEnemigos(1); }, d0);
await shotEne('coloso', [d0.pos[0], d0.pos[1] + 1.1, d0.pos[2]], 800, 450);
// cadencia en recta: desde el fondo de la sala hacia el fondo del pasillo (a más de 12 m no embiste)
const ca = await EN(() => {
  lab.pausar(false); lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true);
  lab.teleport(0.2, 0, -14.2); lab.aparecer('coloso', 0, 0, 2.6);
  lab.step(1 / 60, 1); lab.pasosEnemigos(150);
  let pisadas = 0, t = 0, prev = lab.colosos().pisadas;
  for (let i = 0; i < 150; i++) {
    lab.pasosEnemigos(1);
    const c = lab.colosos();
    if (c.drones[0].estado === 'perseguir') { pisadas += c.pisadas - prev; t += 1 / 60; }
    prev = c.pisadas;
  }
  return { pisadas, t, ultima: lab.colosos().ultimaSacudida };
});
check('coloso: pasos lentos en recta que publican el evento de pisada (< 5 pisadas/s a 1,8 m/s; el reptador pasa de 10)', ca.t > 1 && ca.pisadas >= 2 && ca.pisadas / ca.t < 5 && ca.ultima?.tipo === 'pisada',
  `${ca.pisadas} pisadas en ${ca.t.toFixed(2)} s (${(ca.pisadas / Math.max(ca.t, 1e-3)).toFixed(1)}/s; girando 180°: ${(co.pisadas / Math.max(co.t, 1e-3)).toFixed(1)}/s)`);

// N4. Golpe de maza: anticipación larga y golpe contra el suelo sincronizado con la simulación.
co = await EN(() => {
  lab.pausar(false); lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.linterna(true);
  lab.teleport(0.1, 0, -1); lab.look(0, -0.15);
  lab.aparecer('coloso', 0, 0, -3.8);
  lab.step(1 / 60, 1);
  let i = 0, carga = null;
  for (; i < 600; i++) {
    lab.pasosEnemigos(1);
    const p = lab.partida().lista[0];
    if (p && p.estado === 'atacar' && !carga) carga = { i };
    if (carga && i - carga.i === 50) carga.arriba = lab.colosos().drones[0];
    if (carga && p && p.estado !== 'atacar') break;
  }
  // el golpe llega con el final de la carga: la maza baja en 0,11 s
  const golpes0 = lab.colosos().golpes;
  lab.pasosEnemigos(9);
  const c = lab.colosos();
  return { i, carga, c, golpes0, sac: lab.sacudida() };
});
d0 = co.c.drones[0];
check('coloso: anticipación del golpe (maza arriba)', !!co.carga?.arriba && co.carga.arriba.maza[1] > 1.6, `maza a ${co.carga?.arriba?.maza[1].toFixed(2)} m`);
check('coloso: la maza golpea el suelo al acabar la carga y sacude la cámara', d0.maza[1] < 0.12 && co.c.golpes > co.golpes0 && co.sac > 0.2,
  `maza a ${d0.maza[1].toFixed(3)} m, sacudida ${co.sac.toFixed(2)}`);
// de cara al coloso la maza (su brazo izquierdo) cae a la derecha de la pantalla, tras el arma: se mira a ella
await EN((d) => { lab.pausar(true); const j = lab.state().ojos; lab.look(Math.atan2(-(d.maza[0] - j[0]), -(d.maza[2] - j[2])) + 0.05, -0.42); lab.step(1 / 60, 1); lab.step(1 / 60, 1); }, d0);
await ene.screenshot({ path: path.join(OUT, 'coloso_golpe.png'), timeout: 400000 });

// N5. Núcleo de la espalda: azul con vida, naranja con poca; destello al herirle por detrás.
co = await EN(() => {
  lab.pausar(false); lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.linterna(true);
  lab.teleport(0.6, 0, -0.5); lab.look(0, -0.02);
  lab.aparecer('coloso', 0.2, 0, -4.2); // aparece mirando a -Z: de espaldas al jugador
  lab.step(1 / 60, 1);
  lab.pasosEnemigos(95);
  lab.pausar(true);
  lab.pasosEnemigos(30);
  return lab.colosos().drones[0];
});
check('coloso: núcleo azul con la vida entera', co.nucleo.color[2] > co.nucleo.color[0] && co.nucleo.brillo > 1, `color=${co.nucleo.color.map((x) => x.toFixed(2))} brillo=${co.nucleo.brillo.toFixed(2)}`);
await EN((d) => { lab.look(Math.atan2(-(d.pos[0] - 0.6), -(d.pos[2] + 0.5)) - 0.15, 0.1); lab.pasosEnemigos(1); }, co);
await shotEne('coloso_espalda', [co.pos[0], co.pos[1] + 1.3, co.pos[2]], 800, 450);
co = await EN(() => {
  const id = lab.partida().lista[0].id;
  lab.pausar(false);
  for (let i = 0; i < 8; i++) lab.danar(id, 60, false);
  lab.danar(id, 20, true); // por la espalda: destello del núcleo
  lab.step(1 / 60, 1, false);
  lab.pausar(true);
  lab.pasosEnemigos(2);
  const flash = lab.colosos().drones[0];
  lab.pasosEnemigos(90);
  return { flash, d: lab.colosos().drones[0], partida: lab.partida().lista[0] };
});
check('coloso: el núcleo pasa a naranja con poca vida', co.d.nucleo.naranja > 0.8 && co.d.nucleo.color[0] > co.d.nucleo.color[2] && co.d.vida < 0.25,
  `vida ${(co.d.vida * 100).toFixed(0)} % color=${co.d.nucleo.color.map((x) => x.toFixed(2))}`);
check('coloso: destello del núcleo al recibir daño en la espalda', co.flash.nucleo.brillo > co.d.nucleo.brillo + 1.5, `brillo ${co.flash.nucleo.brillo.toFixed(2)} (luego ${co.d.nucleo.brillo.toFixed(2)})`);
await shotEne('coloso_espalda_naranja', [co.d.pos[0], co.d.pos[1] + 1.3, co.d.pos[2]], 800, 450);

// N6. Muerte: se arrodilla, se desploma con chispas y el núcleo se apaga.
co = await EN(() => {
  const id = lab.partida().lista[0].id;
  lab.pausar(false);
  lab.danar(id, 150, false);
  lab.pasosEnemigos(40);
  const rodillas = lab.colosos().drones[0];
  lab.pasosEnemigos(110);
  return { rodillas, d: lab.colosos().drones[0], c: lab.colosos() };
});
check('coloso: al morir se arrodilla y se desploma y el núcleo se apaga', co.rodillas.muerto && co.d.muerto && co.d.nucleo.brillo === 0 && co.d.ojo === 0 && co.d.torso < -0.5,
  `t=${co.d.tMuerte.toFixed(2)} torso=${(co.d.torso * 57.3).toFixed(0)}° núcleo=${co.d.nucleo.brillo}`);
await shotEne('coloso_muerte', [co.d.pos[0], co.d.pos[1] + 0.5, co.d.pos[2]], 800, 450);

// N7. Mezcla del peor caso de la partida (oleada 10: hasta 15 vivos, con escupidores y dos colosos):
// 7 reptadores, 6 escupidores y 2 colosos en cuadro, con linterna. Presupuesto de dibujo y de CPU.
let mz = await EN(() => {
  lab.pausar(false); lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.linterna(true);
  lab.teleport(0.3, 0, 2.6); lab.look(0, -0.08);
  const sitio = [];
  for (let i = 0; i < 7; i++) sitio.push(['reptador', -2.6 + i * 0.85, -0.6 - (i % 2) * 0.6]);
  for (let i = 0; i < 6; i++) sitio.push(['escupidor', -2.5 + i * 1, -2.2 - (i % 2) * 0.5]);
  sitio.push(['coloso', 0, -6], ['coloso', 0, -9.5]);
  let n = 0;
  for (const [t, x, z] of sitio) if (lab.aparecer(t, x, 0, z)) n++;
  lab.step(1 / 60, 1);
  const pasos = lab.pasosEnemigos(70);
  lab.teleport(0.3, 0, 2.6); lab.look(0, -0.08);
  lab.pausar(true);
  lab.step(1 / 60, 1);
  return { n, pasos, st: lab.state(), r: lab.reptadores(), e: lab.escupidores(), c: lab.colosos(), a: lab.armaVista() };
});
const llamadasDrones = mz.r.llamadas + mz.e.llamadas + mz.c.llamadas;
check('mezcla: 7 reptadores, 6 escupidores y 2 colosos dibujados', mz.n === 15 && mz.r.dibujados === 7 && mz.e.dibujados === 6 && mz.c.dibujados === 2,
  `aparecidos=${mz.n} en cuadro r=${mz.r.enCuadro} e=${mz.e.enCuadro} c=${mz.c.enCuadro}`);
check('mezcla: presupuesto con el peor caso (< 100 llamadas, < 300.000 triángulos, con linterna)', mz.st.drawCalls < 100 && mz.st.triangulos < 300000,
  `calls=${mz.st.drawCalls} (drones ${llamadasDrones}: reptador ${mz.r.llamadas}, escupidor ${mz.e.llamadas}, coloso ${mz.c.llamadas}) tris=${mz.st.triangulos} (drones ${mz.r.triangulosDibujados + mz.e.triangulosDibujados + mz.c.triangulosDibujados})`);
console.log(`     CPU de animar la mezcla: ${mz.pasos.msMedia.toFixed(2)} ms/fotograma de media, ${mz.pasos.msMax.toFixed(1)} ms el peor (reptador ${mz.pasos.reptador.msMedia.toFixed(2)}, escupidor ${mz.pasos.escupidor.msMedia.toFixed(2)}, coloso ${mz.pasos.coloso.msMedia.toFixed(2)})`);
await ene.screenshot({ path: path.join(OUT, 'mezcla.png'), timeout: 400000 });
check('mezcla: sin errores de consola', errores.length === errEne, errores.slice(errEne).join(' | '));
await ene.close();

// ───────────────────────── Pulido de combate (H2.8) ─────────────────────────
// Proyectil del escupidor con su radio real, apariciones del coloso donde cabe, tienda antes de la
// oleada 1 y con el HUD oculto, sacudida de cámara (solo la dibujada) y su ajuste, y señales de combate.
const errPul = errores.length;
const fuenteEnemigos = fs.readFileSync('src/sim/datos/enemigos.ts', 'utf8');
const RADIO_PROYECTIL = Number(/radioProyectil:\s*([\d.]+)/.exec(fuenteEnemigos)[1]);
const RADIO_AREA = Number(/ESCUPIDOR = \{[\s\S]*?radioArea:\s*([\d.]+)/.exec(fuenteEnemigos)[1]);
const RADIO_COLOSO = Number(/coloso: \{[\s\S]*?radio:\s*([\d.]+)/.exec(fuenteEnemigos)[1]);
/** Radio libre calculado aquí, aparte del juego: distancia en planta a las cajas que invaden 0,3-2,2 m sobre el suelo. */
const radioLibreNivel = (pos) => {
  let r = Infinity;
  for (const c of nivel.colisiones) {
    if (c.max[1] <= pos[1] + 0.3 || c.min[1] >= pos[1] + 2.2) continue;
    r = Math.min(r, Math.hypot(Math.max(c.min[0] - pos[0], 0, pos[0] - c.max[0]), Math.max(c.min[2] - pos[2], 0, pos[2] - c.max[2])));
  }
  return r;
};

// P1. Apariciones del coloso: 100 con semilla, nunca donde no cabe (radio libre medido con las colisiones).
const apar = await ev(() => lab.probarApariciones('coloso', 100, 2024));
const zonasColoso = new Map();
for (const a of apar) zonasColoso.set(a.zona, (zonasColoso.get(a.zona) ?? 0) + 1);
const malas = apar.filter((a) => {
  const pt = nivel.apariciones.find((x) => x.zona === a.zona);
  return !pt || radioLibreNivel(pt.pos) < RADIO_COLOSO || !a.admite;
});
const oeste = nivel.apariciones.filter((a) => radioLibreNivel(a.pos) < RADIO_COLOSO + 0.05).map((a) => a.zona);
check('pulido: 100 apariciones de coloso con semilla, ninguna donde no cabe', apar.length === 100 && malas.length === 0 && zonasColoso.size >= 3,
  `${[...zonasColoso].map(([z, n]) => `${z}=${n}`).join(' ')} · sin sitio: ${oeste.join(', ')} · fallos=${malas.length}`);
check('pulido: los puntos del oeste están marcados como sin sitio para el coloso', oeste.length === 2 && oeste.every((z) => !zonasColoso.has(z)) &&
  nivel.apariciones.every((a) => typeof a.radioLibre === 'number' && Math.abs(a.radioLibre - radioLibreNivel(a.pos)) < 0.002),
  nivel.apariciones.map((a) => `${a.zona}=${a.radioLibre}`).join(' '));

// P2. Tienda: no se ofrece antes de la oleada 1 (ni junto a la consola); en la pausa sí, y al abrirla el HUD se oculta.
const consola = nivel.terminales[0].pos;
pa = await ev((t) => {
  lab.disparar(false); lab.reset(); lab.empezar(); lab.invulnerable(true);
  lab.teleport(t[0], 0, t[2]); lab.look(Math.PI / 2, -0.25); lab.step(1 / 60, 2);
  const r = lab.tienda(true); lab.step(1 / 60, 1);
  return { ...r, abiertaTras: lab.partida().tienda.abierta };
}, consola);
check('pulido: la tienda no se ofrece antes de la oleada 1 (junto a la consola, en la preparación)', pa.faseOleadas === 'preparacion' && pa.oleada === 0 && !pa.tienda.disponible && !pa.abiertaTras && !(await page.locator('#tienda-boton').isVisible()),
  `fase=${pa.faseOleadas} disponible=${pa.tienda.disponible} abierta=${pa.abiertaTras}`);
const tablaTienda = [0, 1].map(() => ({ composicion: { reptador: 3, escupidor: 0, coloso: 0 }, intervalo: 0.3, maxSimultaneo: 3, jefe: false, objetivoExterior: false, pausa: 60 }));
pa = await ev(({ ol, t }) => {
  lab.reset(); lab.empezarOleadas(ol); lab.invulnerable(true); lab.teleport(0, 0, 0.8); lab.saltarPausa();
  lab.step(1 / 60, 1, false);
  lab.disparar(true);
  for (let i = 0; i < 60 * 60 && lab.partida().faseOleadas !== 'pausa'; i++) {
    const d = lab.partida().lista[0];
    if (d) lab.apuntarA(...d.centro);
    lab.step(1 / 60, 1, false);
  }
  lab.disparar(false);
  lab.teleport(t[0], 0, t[2]); lab.look(Math.PI / 2, -0.25); lab.step(1 / 60, 2);
  return lab.partida();
}, { ol: tablaTienda, t: consola });
const hudAntes = await page.locator('#hud').isVisible();
check('pulido: tras la oleada 1, junto a la consola, se ofrece la tienda', pa.faseOleadas === 'pausa' && pa.oleada === 1 && pa.tienda.disponible && hudAntes,
  `fase=${pa.faseOleadas} oleada=${pa.oleada} créditos=${pa.creditos}`);
await page.locator('#tienda-boton').tap();
pa = await ev(() => { lab.step(1 / 60, 1); return lab.partida(); });
const hudTienda = await page.locator('#hud').isVisible();
const tactilTienda = await page.locator('#tactil').evaluate((e) => getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().width > 0).catch(() => false);
check('pulido: con la tienda abierta el HUD y los controles de debajo se ocultan', pa.tienda.abierta && !pa.hud && !hudTienda && !tactilTienda,
  `abierta=${pa.tienda.abierta} hud=${hudTienda} táctil=${tactilTienda}`);
await shot('tienda');
pa = await ev(() => { lab.tienda(false); lab.step(1 / 60, 1); return lab.partida(); });
check('pulido: al cerrar la tienda vuelve el HUD', !pa.tienda.abierta && pa.hud && await page.locator('#hud').isVisible());

// P3. Sacudida de cámara: desplaza la cámara dibujada y no la mira; disparo muy leve; el coloso cerca sí, lejos no.
let cm = await ev(() => {
  lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true);
  lab.teleport(0.2, 0, 0); lab.look(0.3, 0.1); lab.step(1 / 60, 30);
  return lab.camara();
});
const distV = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
check('sacudida: en reposo la cámara dibujada es la de los ojos', distV(cm.dibujada.pos, cm.ojos) < 1e-6 && cm.dibujada.alabeo === 0 && cm.activa, JSON.stringify(cm.dibujada.pos));
const centro = await page.locator('#lienzo').evaluate((e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
let pico = { d: 0, alabeo: 0, mira: 0, yaw: 0, pitch: 0 };
for (let k = 0; k < 5; k++) {
  const r = await ev((k) => {
    if (k === 0) lab.sacudir(1);
    lab.step(1 / 60, 2);
    const c = lab.camara();
    // un punto a 20 m en la dirección de la mira real cae en el centro de la pantalla
    const f = [-Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), -Math.cos(c.yaw) * Math.cos(c.pitch)];
    return { c, px: lab.proyectar(c.ojos[0] + f[0] * 20, c.ojos[1] + f[1] * 20, c.ojos[2] + f[2] * 20) };
  }, k);
  pico.d = Math.max(pico.d, distV(r.c.dibujada.pos, r.c.ojos));
  pico.alabeo = Math.max(pico.alabeo, Math.abs(r.c.dibujada.alabeo));
  pico.mira = Math.max(pico.mira, r.px ? Math.hypot(r.px[0] - centro[0], r.px[1] - centro[1]) : 1e9);
  pico.yaw = Math.max(pico.yaw, Math.abs(r.c.yaw - cm.yaw), Math.abs(r.c.dibujada.yaw - cm.yaw));
  pico.pitch = Math.max(pico.pitch, Math.abs(r.c.pitch - cm.pitch), Math.abs(r.c.dibujada.pitch - cm.pitch));
}
check('sacudida: un golpe desplaza la cámara dibujada (y la gira sobre su eje de visión)', pico.d > 0.008 && pico.alabeo > 0.003,
  `desplazamiento ${(pico.d * 100).toFixed(1)} cm, alabeo ${(pico.alabeo * 57.3).toFixed(2)}°`);
check('sacudida: la mira no se mueve (yaw y pitch iguales; la mira real cae en el centro a < 3 px)', pico.yaw < 1e-9 && pico.pitch < 1e-9 && pico.mira < 3,
  `Δyaw=${pico.yaw} Δpitch=${pico.pitch} mira a ${pico.mira.toFixed(2)} px del centro`);
cm = await ev(() => { for (let i = 0; i < 10; i++) lab.step(1 / 60, 9); return lab.camara(); });
check('sacudida: el muelle amortiguado vuelve al reposo', cm.magnitud === 0 && distV(cm.dibujada.pos, cm.ojos) < 1e-6, `magnitud=${cm.magnitud}`);
cm = await ev(() => {
  lab.disparar(true); lab.step(1 / 60, 1); lab.disparar(false);
  let max = lab.camara().magnitud;
  for (let i = 0; i < 8; i++) { lab.step(1 / 60, 1); max = Math.max(max, lab.camara().magnitud); }
  return { max, ...lab.camara() };
});
check('sacudida: el retroceso al disparar es muy leve (< 5 mm)', cm.max > 0 && cm.max < 0.005, `${(cm.max * 1000).toFixed(2)} mm`);
const sacColoso = (lejos) => ev((lejos) => {
  lab.pausar(false); lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true);
  if (lejos) { lab.teleport(0.2, 0, -14.2); lab.aparecer('coloso', 0, 0, 2.6); } else { lab.teleport(0.2, 0, 0.5); lab.aparecer('coloso', 0, 0, -4.5); }
  lab.step(1 / 60, 1);
  const i0 = lab.camara().impulsos, p0 = lab.colosos().pisadas + lab.colosos().golpes;
  let max = 0;
  // lejos: 3,5 s (aparece, reacciona y anda algo más de un segundo: sigue a más de 12 m); cerca: 4 s
  for (let i = 0; i < (lejos ? 35 : 40); i++) { lab.pasosEnemigos(6); max = Math.max(max, lab.camara().magnitud); }
  const c = lab.colosos();
  const o = lab.state().ojos, d = c.drones[0].pos;
  return { impulsos: lab.camara().impulsos - i0, eventos: c.pisadas + c.golpes - p0, max, dist: Math.hypot(o[0] - d[0], o[2] - d[2]) };
}, lejos);
let sc = await sacColoso(false);
check('sacudida: las pisadas y golpes del coloso cerca sacuden la cámara', sc.eventos > 0 && sc.impulsos > 0 && sc.max > 0.002,
  `${sc.eventos} pisadas/golpes, ${sc.impulsos} impulsos, pico ${(sc.max * 100).toFixed(2)} cm, a ${sc.dist.toFixed(1)} m`);
sc = await sacColoso(true);
check('sacudida: a más de 12 m el coloso no sacude', sc.eventos > 0 && sc.impulsos === 0 && sc.max === 0 && sc.dist > 12,
  `${sc.eventos} pisadas a ${sc.dist.toFixed(1)} m, ${sc.impulsos} impulsos`);
// Ajuste «Sacudida de cámara» en opciones: activado por defecto, se guarda y apagado no hay sacudida.
await page.locator('#ajustes-boton').tap();
const casilla = page.locator('#ajustes input[data-ajuste=sacudida]');
const porDefecto = await casilla.isChecked();
const etiqueta = await page.locator('#ajustes label:has(input[data-ajuste=sacudida])').innerText();
await casilla.tap();
const sacGuardada = await ev(() => JSON.parse(localStorage.getItem('deriva.ajustes') ?? '{}').sacudida);
await page.locator('#ajustes-boton').tap();
cm = await ev(() => {
  lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.teleport(0.2, 0, 0.5); lab.step(1 / 60, 2);
  const i0 = lab.camara().impulsos;
  lab.sacudir(1);
  let max = 0;
  for (let i = 0; i < 5; i++) { lab.step(1 / 60, 2); const c = lab.camara(); max = Math.max(max, Math.hypot(c.dibujada.pos[0] - c.ojos[0], c.dibujada.pos[1] - c.ojos[1], c.dibujada.pos[2] - c.ojos[2]) + Math.abs(c.dibujada.alabeo)); }
  lab.aparecer('coloso', 0, 0, -4);
  lab.step(1 / 60, 1);
  for (let i = 0; i < 40; i++) { lab.pasosEnemigos(6); const c = lab.camara(); max = Math.max(max, c.magnitud); }
  return { max, ...lab.camara(), impulsos: lab.camara().impulsos - i0 };
});
check('sacudida: ajuste «Sacudida de cámara» activado por defecto y guardado al cambiarlo', porDefecto && /Sacudida de cámara/.test(etiqueta) && sacGuardada === false, `por defecto=${porDefecto} guardado=${sacGuardada}`);
check('sacudida: con el ajuste apagado no hay sacudida (ni golpe ni coloso)', !cm.activa && cm.max === 0 && cm.impulsos === 0, `max=${cm.max} impulsos=${cm.impulsos}`);
await page.locator('#ajustes-boton').tap();
await casilla.tap();
await page.locator('#ajustes-boton').tap();
check('sacudida: se vuelve a activar', await ev(() => { lab.step(1 / 60, 1); return lab.camara().activa; }));

// P4. Señales: aviso del punto débil la primera vez que entra un coloso, flecha al borde con pocos drones
// y marcador distinto (con el daño) al acertar en el núcleo.
const tablaColoso = [{ composicion: { reptador: 0, escupidor: 0, coloso: 1 }, intervalo: 0.3, maxSimultaneo: 3, jefe: false, objetivoExterior: false, pausa: 30 }];
pa = await ev((ol) => {
  lab.reset(); lab.empezarOleadas(ol); lab.invulnerable(true); lab.teleport(0.2, 0, -1); lab.saltarPausa();
  for (let i = 0; i < 120 && lab.partida().lista.length === 0; i++) lab.step(1 / 60, 1, false);
  lab.step(1 / 60, 1);
  return lab.partida();
}, tablaColoso);
check('señales: «PUNTO DÉBIL: ESPALDA» al aparecer el primer coloso', pa.lista[0]?.tipo === 'coloso' && /PUNTO DÉBIL: ESPALDA/.test(pa.aviso) && await page.locator('#hud .aviso').isVisible(), `aviso="${pa.aviso}"`);
const col = pa.lista[0];
pa = await ev((c) => {
  const o = lab.state().ojos;
  lab.look(Math.atan2(-(c.centro[0] - o[0]), -(c.centro[2] - o[2])) + Math.PI, 0);
  lab.step(1 / 60, 1); lab.step(1 / 60, 1);
  return lab.partida();
}, col);
const flechaCaja = await page.locator('#hud .flecha i').boundingBox();
check('señales: con 3 drones o menos, flecha al borde hacia el que no se ve', pa.flecha && !!flechaCaja && (flechaCaja.x < 80 || flechaCaja.x > 844 - 100 || flechaCaja.y > 390 - 130 || flechaCaja.y < 110),
  `flecha=${pa.flecha} en ${flechaCaja ? `${flechaCaja.x.toFixed(0)},${flechaCaja.y.toFixed(0)}` : '-'}`);
await shot('senales');
pa = await ev((c) => { lab.apuntarA(...c.centro); lab.step(1 / 60, 1); lab.step(1 / 60, 1); return lab.partida(); }, col);
check('señales: sin flecha cuando el dron se ve', !pa.flecha);
const debil = await ev((c) => {
  lab.danar(c.id, 10, true); lab.step(1 / 60, 1);
  const el = document.querySelector('#hud .impacto');
  return { debil: el.classList.contains('debil'), opacidad: Number(getComputedStyle(el).opacity), num: document.querySelector('#hud .dano-debil').textContent };
}, col);
// Un disparo de verdad a un reptador (sin punto débil): marcador normal. Antes se retira el coloso
// (el disparo automático táctil seguiría acertándole en la espalda).
const normal = await ev((c) => {
  lab.danar(c.id, 1e6);
  lab.step(1 / 60, 150, false);
  lab.teleport(0.2, 0, -1); lab.look(0, 0);
  lab.aparecer('reptador', 0.2, 0, -4);
  lab.step(1 / 60, 40, false);
  const d = lab.partida().lista.find((x) => x.tipo === 'reptador');
  lab.apuntarA(...d.centro);
  lab.disparar(true); lab.step(1 / 60, 1); lab.disparar(false);
  const el = document.querySelector('#hud .impacto');
  return { debil: el.classList.contains('debil'), opacidad: Number(getComputedStyle(el).opacity) };
}, col);
check('señales: acierto en el núcleo con marcador distinto y número de daño (y normal en un reptador)', debil.debil && debil.opacidad > 0.5 && /^−\d+$/.test(debil.num) && !normal.debil && normal.opacidad > 0.5,
  `núcleo: debil=${debil.debil} número="${debil.num}" · disparo a un reptador: debil=${normal.debil} opacidad=${normal.opacidad}`);
await ev(() => { lab.reset(); lab.step(1 / 60, 1); });

// P5. Proyectil del escupidor (página 1280 × 720 con ?shot): glóbulo con el radio real, estela, mancha y anillo del área.
const pp = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
pp.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errores.push(`proyectil ${m.type()}: ${m.text()}`); });
pp.on('pageerror', (e) => errores.push('proyectil ' + String(e)));
await pp.goto(URL0 + '?capture&shot', { waitUntil: 'commit', timeout: 90000 });
await pp.waitForFunction('window.lab && window.lab.ready', null, { timeout: 120000 });
await pp.waitForFunction('lab.escupidores().cargado || lab.escupidores().error', null, { timeout: 120000 });
const PP = (fn, arg) => pp.evaluate(fn, arg);
let pr = await PP(() => {
  lab.reset(); lab.empezar({ sinOleadas: true }); lab.invulnerable(true); lab.linterna(true);
  lab.teleport(0.2, 0, -1); lab.look(0, 0);
  lab.aparecer('escupidor', 0, 0, -8.6);
  lab.step(1 / 60, 1);
  const n0 = lab.escupidores().disparos;
  let i = 0;
  for (; i < 1200 && lab.escupidores().disparos === n0; i++) lab.pasosEnemigos(1);
  lab.step(1 / 60, 1);
  for (let k = 0; k < 7; k++) lab.step(1 / 60, 1);
  const p = lab.proyectiles();
  lab.pausar(true);
  return { i, p, d: lab.escupidores().drones[0] };
});
check('proyectil: se dibuja con el radio real de la simulación', pr.p.globos >= 1 && Math.abs(pr.p.radioDibujado - RADIO_PROYECTIL) < 1e-6 && Math.abs(pr.p.radioSimulacion - RADIO_PROYECTIL) < 1e-6 && pr.p.estelas >= 1,
  `radio dibujado ${pr.p.radioDibujado} m (simulación ${pr.p.radioSimulacion}, datos ${RADIO_PROYECTIL}) globos=${pr.p.globos} estelas=${pr.p.estelas} tras ${pr.i} pasos`);
// Desde un lado, para ver glóbulo, estela y torreta.
const vistaLado = await PP(({ p, d }) => {
  const ojo = [p.ultimo[0] + 2.6, 1.45, p.ultimo[2] + 2.4];
  lab.teleport(ojo[0], 0, ojo[2]);
  const mid = [(p.ultimo[0] + d.pos[0]) / 2, p.ultimo[1], (p.ultimo[2] + d.pos[2]) / 2];
  lab.look(Math.atan2(-(mid[0] - ojo[0]), -(mid[2] - ojo[2])), Math.atan2(mid[1] - 1.65, Math.hypot(mid[0] - ojo[0], mid[2] - ojo[2])));
  lab.step(1 / 60, 1); lab.step(1 / 60, 1);
  const c = lab.proyectar(...p.ultimo), t = lab.proyectar(d.boca[0], d.boca[1], d.boca[2]);
  return { c, t, st: lab.state(), p: lab.proyectiles() };
}, pr);
check('proyectil: glóbulo y estela dentro del presupuesto de dibujo', vistaLado.p.globos >= 1 && vistaLado.st.drawCalls < 100, `calls=${vistaLado.st.drawCalls}`);
// H1.10: se estira en el vuelo, suelta gotas y humo, y todo va instanciado (una llamada por clase).
check('proyectil: estirado en el vuelo, con gotas y humo, todo instanciado (≤ 5 llamadas)',
  vistaLado.p.estiramiento > 1.2 && vistaLado.p.gotas >= 1 && vistaLado.p.humo >= 1 && vistaLado.p.llamadas <= 5,
  `largo/ancho=${vistaLado.p.estiramiento.toFixed(2)} gotas=${vistaLado.p.gotas} humo=${vistaLado.p.humo} llamadas=${vistaLado.p.llamadas}`);
{
  const cx = vistaLado.c ? (vistaLado.c[0] + (vistaLado.t?.[0] ?? vistaLado.c[0])) / 2 : 640;
  const cy = vistaLado.c ? (vistaLado.c[1] + (vistaLado.t?.[1] ?? vistaLado.c[1])) / 2 : 360;
  await pp.screenshot({ path: path.join(OUT, 'proyectil.png'), timeout: 400000, clip: { x: Math.max(0, Math.min(1280 - 800, cx - 400)), y: Math.max(0, Math.min(720 - 450, cy - 225)), width: 800, height: 450 } });
}
// Impacto: el jugador vuelve a su sitio y el glóbulo le alcanza; mancha en el suelo y anillo del área un instante.
pr = await PP(() => {
  lab.teleport(0.2, 0, -1); lab.look(0, 0);
  lab.pausar(false);
  const i0 = lab.proyectiles().impactos;
  let k = 0;
  for (; k < 40 && lab.proyectiles().impactos === i0; k++) lab.step(1 / 60, 3);
  const nada = lab.proyectiles();
  // se aparta del escupidor para que no vuelva a disparar mientras se mira la mancha
  lab.pausar(true);
  return { k, p: nada };
});
check('proyectil: al impactar deja una mancha y dibuja el radio real del área', pr.p.impactos >= 1 && pr.p.manchas >= 1 && pr.p.anillos >= 1 && Math.abs(pr.p.radioAnillo - RADIO_AREA) < 1e-6,
  `manchas=${pr.p.manchas} anillos=${pr.p.anillos} radio del área ${pr.p.radioAnillo} m (datos ${RADIO_AREA})`);
const manchaVista = await PP(() => {
  lab.teleport(0.2, 0, 0.6); lab.look(0, -0.75); lab.step(1 / 60, 1); lab.step(1 / 60, 1);
  return lab.proyectiles();
});
await pp.screenshot({ path: path.join(OUT, 'proyectil_impacto.png'), timeout: 400000 });
pr = await PP(() => {
  for (let i = 0; i < 6; i++) lab.step(1 / 60, 6);
  const despues = lab.proyectiles();
  for (let i = 0; i < 10; i++) lab.step(1 / 60, 40);
  return { despues, final: lab.proyectiles() };
});
check('proyectil: el anillo del área dura un instante y la mancha unos segundos', manchaVista.anillos >= 0 && pr.despues.anillos === 0 && pr.despues.manchas >= 1 && pr.final.manchas === 0,
  `a los 0,6 s: anillos=${pr.despues.anillos} manchas=${pr.despues.manchas}; a los 7 s: manchas=${pr.final.manchas}`);
await pp.close();
check('pulido: sin errores de consola', errores.length === errPul, errores.slice(errPul).join(' | '));

// ───────────────────────── Rendimiento en móvil (H5.2) ─────────────────────────
// Bloque propio: variables con prefijo `pf`. Un navegador aparte con la memoria precisa activada.
const pfNavegador = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/root/.hermes/tools/chromium-1248/chrome-linux64/chrome',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info'],
});
const pfErrores = [];
const pfAbrir = async (consulta) => {
  const pg = await pfNavegador.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1 });
  pg.on('pageerror', (e) => pfErrores.push(String(e)));
  await pg.goto(URL0 + consulta, { waitUntil: 'commit', timeout: 90000 });
  await pg.waitForFunction('window.lab && window.lab.ready', null, { timeout: 120000 });
  return pg;
};
// pf1. La GPU sin render en coma flotante (algunas Mali): `?sinflotante` anula las extensiones antes de
// crear la vista. El arma tiene que cargar igual, sin error, y las sondas recortadas de los drones irse
// por el camino de reserva (las del nivel) en vez de prefiltrar en un búfer incompleto.
const pfSin = await pfAbrir('?capture&shot&sinflotante');
await pfSin.waitForFunction('lab.armaVista().cargado || lab.armaVista().carga.fase === "error"', null, { timeout: 180000 });
await pfSin.waitForFunction('lab.reptadores().cargado || lab.reptadores().error', null, { timeout: 180000 });
const pfArmaSin = await pfSin.evaluate(() => {
  lab.calidad('alto');
  for (let i = 0; i < 4; i++) lab.step(1 / 60, 1);
  const gl = document.getElementById('lienzo').getContext('webgl2');
  const a = lab.armaVista();
  return {
    cargado: a.cargado, error: a.error, visible: a.visible, carga: a.carga,
    sinExt: !gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float'),
  };
});
await pfSin.waitForFunction('lab.perfil().carga.sondas.reserva', null, { timeout: 30000 }).catch(() => {});
const pfSondasSin = await pfSin.evaluate(() => lab.perfil().carga.sondas);
check('pf: con ?sinflotante la GPU no ofrece render en coma flotante', pfArmaSin.sinExt);
check('pf: el arma carga sin extensiones de coma flotante (sin error y dibujada)', pfArmaSin.cargado && !pfArmaSin.error && pfArmaSin.visible,
  `fase=${pfArmaSin.carga.fase} intentos=${pfArmaSin.carga.intentos} error=${pfArmaSin.error ?? 'ninguno'}`);
check('pf: sin coma flotante las sondas recortadas van por el camino de reserva', pfSondasSin.reserva && pfSondasSin.ms.length === 0,
  `reserva=${pfSondasSin.reserva} prefiltradas=${pfSondasSin.ms.length}`);
await pfSin.close();

// pf2. La escena de `?diag` con 12 drones (8 reptadores, 3 escupidores y un coloso) delante del jugador.
const pf = await pfAbrir('?capture&shot');
await pf.waitForFunction('lab.armaVista().cargado && lab.reptadores().cargado && lab.escupidores().cargado && lab.colosos().cargado', null, { timeout: 180000 });
const pfDoce = (cal) => pf.evaluate((cal) => {
  lab.reset();
  lab.calidad(cal);
  lab.empezar({ sinOleadas: true });
  lab.invulnerable(true);
  const tipos = ['reptador', 'reptador', 'reptador', 'reptador', 'reptador', 'reptador', 'reptador', 'reptador', 'escupidor', 'escupidor', 'escupidor', 'coloso'];
  tipos.forEach((t, i) => lab.aparecer(t, -2.4 + (i % 4) * 1.6, 0, -2 - Math.floor(i / 4) * 2.2));
  lab.step(1 / 60, 30);
  return lab.partida().drones;
}, cal);
// CPU de animar los 12 (solo el `actualizar` de los tres tipos, sin render): objetivo en el móvil < 3 ms,
// es decir < 0,3 ms aquí. La máquina la comparten otros procesos: se toma la mejor de 12 tandas de 60.
const pfCpu = {};
for (const cal of ['bajo', 'alto']) {
  const n = await pfDoce(cal);
  pfCpu[cal] = { n, ...(await pf.evaluate(() => lab.cpuDrones(60, 12))) };
}
for (const cal of ['bajo', 'alto']) {
  const c = pfCpu[cal];
  check(`pf: CPU de animar 12 drones en calidad ${cal} < 0,3 ms por fotograma`, c.n === 12 && c.mejor < 0.3,
    `${c.mejor.toFixed(3)} ms la mejor tanda (media de las tandas ${c.media.toFixed(3)} ms), ${c.animados.toFixed(1)} drones animados por fotograma`);
}
// Desglose por bloques (lo que imprime `?diag`), con 60 fotogramas dibujados en calidad baja.
await pfDoce('bajo');
const pfPerfil = await pf.evaluate(() => { lab.perfil(true); for (let i = 0; i < 60; i++) lab.step(1 / 60, 1); return lab.perfil(); });
console.log('     perfil de CPU (ms por fotograma, media de 60 dibujados; calidad baja, 12 drones):');
for (const [k, v] of Object.entries(pfPerfil.ms)) console.log(`       ${k.padEnd(20)} ${v.toFixed(3).padStart(7)}   (peor ${pfPerfil.peor[k].toFixed(2)})`);
console.log('     carga (ms por paso):', JSON.stringify(pfPerfil.carga, (k, v) => (typeof v === 'number' ? Math.round(v) : v)));
check('pf: lab.perfil() da el desglose de simulación, drones y dibujo', pfPerfil.cuadros >= 60
  && ['sim', 'sim.drones', 'sim.separacion', 'sim.navegacion', 'drones', 'drones.animar', 'drones.ik', 'drones.instancias', 'drones.luzZona', 'dib.hud', 'dib.arma', 'dib.proyectiles', 'dib.provisional'].every((k) => k in pfPerfil.ms),
  Object.keys(pfPerfil.ms).join(', '));
// (el coloso no tiene modelo simplificado)
const pfBajo = await pf.evaluate(() => ({ r: lab.reptadores().lod, e: lab.escupidores().lod }));
check('pf: en calidad baja reptadores y escupidores van todos con el modelo simplificado', pfBajo.r.cerca === 0 && pfBajo.e.cerca === 0
  && pfBajo.r.lejos + pfBajo.e.lejos > 0, `simplificados: ${pfBajo.r.lejos} reptadores + ${pfBajo.e.lejos} escupidores`);

// pf3. Ninguna reserva grande de memoria por fotograma: muestreo del montón (CDP) con 60 fotogramas
// dibujados y, si no se puede, `performance.memory` (tolerante: si el navegador no lo da, no se comprueba).
let pfKb = null, pfCamino = '';
try {
  const cdp = await pf.context().newCDPSession(pf);
  await cdp.send('HeapProfiler.enable');
  await cdp.send('HeapProfiler.startSampling', { samplingInterval: 1024, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  await pf.evaluate(() => { for (let i = 0; i < 60; i++) lab.step(1 / 60, 1); });
  const { profile } = await cdp.send('HeapProfiler.stopSampling');
  pfKb = profile.samples.reduce((a, s) => a + s.size, 0) / 60 / 1024;
  pfCamino = 'muestreo del montón';
} catch (e) {
  const m = await pf.evaluate(() => {
    const mem = performance.memory;
    if (!mem) return null;
    const a = mem.usedJSHeapSize;
    for (let i = 0; i < 60; i++) lab.step(1 / 60, 1);
    return (mem.usedJSHeapSize - a) / 60 / 1024;
  });
  if (m !== null && m >= 0) { pfKb = m; pfCamino = 'performance.memory (crecimiento)'; }
}
if (pfKb === null) console.log('     reservas por fotograma: no medibles en este navegador (no se comprueba)');
else check('pf: reservas de memoria por fotograma < 256 KB (12 drones, todo el fotograma)', pfKb < 256, `${pfKb.toFixed(1)} KB por fotograma (${pfCamino})`);

// pf4. Paso fijo: como mucho 3 pasos por fotograma, también con fotogramas de 250 ms (el atraso se
// descarta), y uno por fotograma a 60 fps.
const pfPasos = await pf.evaluate(() => {
  lab.perfil(true);
  for (let i = 0; i < 6; i++) lab.step(0.25, 1);
  const lento = lab.perfil();
  // (el primer fotograma normal puede recoger el resto acumulado del último lento)
  lab.step(1 / 60, 2, false);
  lab.perfil(true);
  for (let i = 0; i < 6; i++) lab.step(1 / 60, 1);
  const normal = lab.perfil();
  return { lentoPeor: lento.peor['sim.pasos'], lentoMedia: lento.ms['sim.pasos'], normalPeor: normal.peor['sim.pasos'], normalMedia: normal.ms['sim.pasos'] };
});
check('pf: como mucho 3 pasos de simulación por fotograma (fotogramas de 250 ms)', pfPasos.lentoPeor === 3 && pfPasos.lentoMedia === 3,
  `peor ${pfPasos.lentoPeor}, media ${pfPasos.lentoMedia}`);
check('pf: un paso por fotograma a 60 fps', pfPasos.normalPeor <= 1 && pfPasos.normalMedia >= 0.99 && pfPasos.normalMedia <= 1.01,
  `peor ${pfPasos.normalPeor}, media ${pfPasos.normalMedia.toFixed(2)}`);
await pf.screenshot({ path: path.join(OUT, 'rendimiento_12_drones.png'), timeout: 400000 });
await pf.close();
await pfNavegador.close();
check('pf: sin errores de página', pfErrores.length === 0, pfErrores.join(' | '));

await browser.close();
srv.close();
console.log(fallos ? `\n${fallos} comprobaciones fallidas` : '\nTodo correcto');
process.exit(fallos ? 1 : 0);
