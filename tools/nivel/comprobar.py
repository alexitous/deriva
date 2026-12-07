"""Comprueba que los archivos del nivel cumplen el contrato de CLAUDE.md.

    python3 tools/nivel/comprobar.py

Sale con código 1 si algo falla. Solo usa la biblioteca estándar y Pillow (sin numpy).
"""
import json, os, struct, sys
from PIL import Image

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, '..', '..'))
PUB = os.path.join(RAIZ, 'public', 'nivel')
fallos = []


def ok(cond, msg):
    print(('  ok   ' if cond else '  FALLO ') + msg)
    if not cond:
        fallos.append(msg)


def leer_glb(ruta):
    b = open(ruta, 'rb').read()
    magia, ver, total = struct.unpack_from('<III', b, 0)
    assert magia == 0x46546C67, 'no es GLB'
    n, tipo = struct.unpack_from('<II', b, 12)
    assert tipo == 0x4E4F534A
    return json.loads(b[20:20 + n].decode('utf-8')), ver


datos = json.load(open(os.path.join(RAIZ, 'src', 'nivel', 'estacion.json')))
g, ver = leer_glb(os.path.join(PUB, 'estacion.glb'))
print('GLB versión', ver)

# --- materiales y atributos
mats_glb = [m['name'] for m in g.get('materials', [])]
claves = set(datos['materiales'])
ok(set(mats_glb) == claves and len(mats_glb) == len(claves), f'materiales del GLB = claves de materiales ({len(mats_glb)})')
ok(len(claves) <= 20, f'como mucho 20 materiales ({len(claves)})')
ok(not g.get('images'), 'GLB sin imágenes incrustadas')
tris = 0
por_material = {}
for mesh in g['meshes']:
    for p in mesh['primitives']:
        at = p['attributes']
        nombre = mats_glb[p['material']] if 'material' in p else None
        por_material[nombre] = por_material.get(nombre, 0) + 1
        ok('TEXCOORD_0' in at and 'TEXCOORD_1' in at and 'NORMAL' in at and 'COLOR_0' in at,
           f'{mesh["name"]}: NORMAL, TEXCOORD_0, TEXCOORD_1 y COLOR_0')
        if 'indices' in p:
            tris += g['accessors'][p['indices']]['count'] // 3
        else:
            tris += g['accessors'][at['POSITION']]['count'] // 3
ok(all(v == 1 for v in por_material.values()) and None not in por_material, 'una malla (primitiva) por material')
ok(tris <= 80000, f'triángulos {tris} <= 80000')

# --- archivos
for n, m in datos['materiales'].items():
    for k in ('color', 'normal'):
        ok(os.path.exists(os.path.join(PUB, m[k])), f'existe {m[k]}')
    for k in ('rugosidad', 'metal', 'tile', 'emisivo'):
        ok(k in m, f'{n}.{k}')
    c = Image.open(os.path.join(PUB, m['color']))
    nm = Image.open(os.path.join(PUB, m['normal']))
    ok(c.size == (1024, 1024) and nm.size == (512, 512), f'{n}: color 1024 y normal 512 ({c.size[0]}, {nm.size[0]})')
lm = os.path.join(PUB, datos['lightmap']['archivo'])
ok(os.path.exists(lm), 'existe el lightmap')
if os.path.exists(lm):
    im = Image.open(lm)
    ok(im.size[0] == im.size[1] and im.size[0] in (1024, 2048, 4096), f'lightmap {im.size}')
    for clave in ('averiada',):
        r = os.path.join(PUB, datos['lightmap'].get(clave, ''))
        ok(os.path.isfile(r) and Image.open(r).size == im.size, f'lightmap.{clave} del mismo tamaño')
    sr = os.path.join(PUB, datos.get('suciedad', {}).get('archivo', ''))
    ok(os.path.isfile(sr) and Image.open(sr).size == im.size, 'suciedad.webp del tamaño del lightmap')
ok(datos['lightmap'].get('k', 0) > 0, f'k del lightmap = {datos["lightmap"].get("k")}')
ok(datos['lightmap'].get('kAveriada', 0) > 0, f'kAveriada = {datos["lightmap"].get("kAveriada")}')
ok(len(datos['sondas']) >= 4, 'cuatro sondas')


def leer_hdr(ruta):
    b = open(ruta, 'rb').read(200)
    if not b.startswith(b'#?RADIANCE') and not b.startswith(b'#?RGBE'):
        return None
    for linea in b.split(b'\n'):
        if linea.startswith(b'-Y'):
            p = linea.split()
            return int(p[3]), int(p[1])
    return None


for s in datos['sondas']:
    ruta = os.path.join(PUB, s['archivo'])
    ok(os.path.exists(ruta) and Image.open(ruta).size == (1024, 512), f'{s["archivo"]} 1024 × 512')
    ok('hdr' in s and os.path.isfile(os.path.join(PUB, s['hdr'])) and leer_hdr(os.path.join(PUB, s['hdr'])) == (1024, 512),
       f'{s.get("hdr")} Radiance 1024 × 512')
    c = s.get('caja')
    ok(c is not None and all(c['min'][i] <= s['pos'][i] <= c['max'][i] for i in range(3)), f'caja de {s["archivo"]} contiene la sonda')
av = [l for l in datos['luces'] if l.get('averiada')]
ok(len(av) == 1, 'una luz averiada')
ok(all(l.get('potencia', 0) > 0 and len(l.get('tamano', [])) == 2 for l in datos['luces']), 'luces con potencia y tamano')
total = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(PUB) for f in fs)
ok(total < 12 * 1024 * 1024, f'public/nivel ocupa {total / 1024 / 1024:.2f} MB < 12 MB')

# --- inicio, límites y colisiones
cols = datos['colisiones']
ok(all(all(c['min'][i] < c['max'][i] for i in range(3)) for c in cols), f'{len(cols)} cajas de colisión bien formadas')
lim = datos['limites']
p = datos['inicio']['pos']
ok(all(lim['min'][i] <= p[i] <= lim['max'][i] for i in range(3)), 'inicio dentro de límites')


def suelo_en(x, z, y=0.0, tol=0.02):
    return any(c['min'][0] <= x <= c['max'][0] and c['min'][2] <= z <= c['max'][2] and abs(c['max'][1] - y) <= tol for c in cols)


def solapa(c, lo, hi):
    return all(c['min'][i] < hi[i] and c['max'][i] > lo[i] for i in range(3))


ok(suelo_en(p[0], p[2], p[1]), 'inicio sobre un suelo')
R = 0.35
ok(not any(solapa(c, (p[0] - R, p[1] + 0.05, p[2] - R), (p[0] + R, p[1] + 1.8, p[2] + R)) for c in cols),
   'la cápsula del jugador cabe en el inicio')
# sin huecos en el suelo: rejilla de puntos en la sala y el pasillo
huecos = []
pts = [(x / 10, z / 10) for x in range(-39, 40, 2) for z in range(-29, 30, 2)]
pts += [(x / 10, z / 10) for x in range(-12, 13, 2) for z in range(-149, -29, 2)]
for x, z in pts:
    if not suelo_en(x, z):
        huecos.append((x, z))
ok(not huecos, f'suelo continuo en {len(pts)} puntos' + (f' (huecos: {huecos[:5]})' if huecos else ''))
# cerrado: cualquier punto justo fuera del recinto a 1 m de altura está dentro de una caja
fuera = [(-4.2, 1.0, z / 2) for z in range(-6, 7)] + [(4.2, 1.0, z / 2) for z in range(-6, 7)]
fuera += [(x / 2, 1.0, 3.2) for x in range(-8, 9)] + [(x / 2, 1.0, -3.2) for x in range(-8, 9) if abs(x / 2) > 1.3]
fuera += [(-1.45, 1.0, z / 2) for z in range(-29, -6)] + [(1.45, 1.0, z / 2) for z in range(-29, -6)]
fuera += [(x / 4, 1.0, -15.2) for x in range(-5, 6)]
dentro = lambda q: any(all(c['min'][i] <= q[i] <= c['max'][i] for i in range(3)) for c in cols)
abiertos = [q for q in fuera if not dentro(q)]
ok(not abiertos, f'recinto cerrado ({len(fuera)} puntos)' + (f' abiertos: {abiertos[:5]}' if abiertos else ''))
# recorridos y puntos que usa tools/shot.mjs (cápsula de 0,35 m): deben quedar libres
def libre(x, z, y0=0.05, y1=1.8, r=R, rz=None):
    rz = r if rz is None else rz
    return not any(solapa(c, (x - r, y0, z - rz), (x + r, y1, z + rz)) for c in cols)


bloq = []
tramos = [((0, z / 10) for z in range(-145, 25, 2)),            # eje x = 0: inicio -> fondo del pasillo y -> sur
          ((x / 10, 1.9) for x in range(-36, 15, 2)),            # oeste desde el inicio, y a la derecha
          ((x / 10, -8.0) for x in range(0, 9))]                 # pasillo z = -8 hacia la pared derecha
for t in tramos:
    bloq += [(x, z) for x, z in t if not libre(x, z)]
for x, y, z in ((2.6, 0, 2.4), (0.3, 0, -3.6), (-0.6, 0, -6.0), (0, 0, -11)):    # cámaras de las capturas
    if not libre(x, z):
        bloq.append((x, z))
ok(not bloq, 'recorridos de tools/shot.mjs libres' + (f' (bloqueados: {bloq[:6]})' if bloq else ''))
# pasos de 2 m para drones de 1,5 m: el paso al pasillo y el pasillo entero (a 1-2 m de altura)
estrechos = [z / 10 for z in range(-144, -28, 2) if not any(libre(x / 100, z / 10, 0.6, 2.0, 1.0, 0.05) for x in range(-30, 31, 5))]
ok(not estrechos, 'pasillo con 2 m libres de lado a lado a 0,6-2 m de altura' + (f' (estrecho en z: {estrechos[:6]})' if estrechos else ''))
for l in datos['luces']:
    ok(l['tipo'] in ('techo', 'emergencia') and len(l['pos']) == 3 and len(l['color']) == 3, f'luz {l["tipo"]} {l["pos"]}')

print('RESULTADO:', 'todo correcto' if not fallos else f'{len(fallos)} fallos')
sys.exit(1 if fallos else 0)
