"""Genera el coloso KM-C2 (dron pesado): GLB por partes, atlas PBR, JSON y renders de prueba.

    nice blender -b -P tools/enemigos/coloso.py                 # calidad final
    nice blender -b -P tools/enemigos/coloso.py -- prueba       # rápida (atlas a la mitad, pocas muestras)
    nice blender -b -P tools/enemigos/coloso.py -- forma        # solo geometría con colores planos (iterar la forma)

Pasos: marcas (coloso_marcas.py con el python3 del sistema) → geometría (coloso_geo.py y
coloso_extremidades.py) → UV en un atlas común → horneado en Cycles (AO, cantos, color, rugosidad, metal,
emisión, normales) con los materiales por zonas de pintura.py → texturas WebP → material final → jerarquía
con pivotes → GLB sin imágenes → coloso.json → renders (coloso_escena.py) → comprobación.

Importa tools/armas/geo.py, tools/armas/sombreado.py, piezas.py, pintura.py y marcas.py sin modificarlos.
pintura.py tiene sus escalas de ruido, franjas y desgaste en metros pensadas para el reptador (0,5 m): el coloso
se hornea encogido a ESCALA_HORNO (los desconchones, arañazos y franjas salen 2,5 veces más grandes, a la medida
de una máquina de 2,2 m y de la densidad de su atlas) y se devuelve a escala real antes de exportar.
"""
import bpy
import json, math, os, struct, subprocess, sys, time
import numpy as np
from mathutils import Vector, Matrix

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, '..', '..'))
sys.path.insert(0, os.path.join(RAIZ, 'tools', 'armas'))
sys.path.insert(0, AQUI)
for m in ('geo', 'sombreado', 'piezas', 'pintura', 'coloso_geo', 'coloso_extremidades', 'coloso_escena'):
    sys.modules.pop(m, None)
import geo                    # noqa: E402
import pintura                # noqa: E402
import coloso_geo as cg       # noqa: E402
import coloso_extremidades as ce   # noqa: E402

PUB = os.path.join(RAIZ, 'public', 'enemigos')
TEX = os.path.join(PUB, 'tex')
CACHE = os.path.join(AQUI, '.cache', 'coloso')
PRUEBA = os.path.join(AQUI, 'prueba')
for d in (PUB, TEX, CACHE, PRUEBA):
    os.makedirs(d, exist_ok=True)

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
CALIDAD = (ARGS[0] if ARGS else os.environ.get('DERIVA_CALIDAD', 'final')).lower()
Q = {
    'forma': dict(atlas=0, render=16, res=(800, 450)),
    'prueba': dict(atlas=1024, ao=32, borde=4, canal=1, normal=4, render=32, res=(960, 540)),
    'final': dict(atlas=2048, ao=128, borde=16, canal=4, normal=16, render=64, res=(1600, 900)),
}[CALIDAD]
ATLAS = Q['atlas']
LADO_NOR = ATLAS // 2
HILOS = min(2, int(os.environ.get('DERIVA_HILOS', '2')))     # el encargo pide 2 hilos de Cycles como mucho
UNIDAD = os.environ.get('DERIVA_UNIDAD', 'C2')
MAX_TRIS = 26000
ESCALA_HORNO = 0.4
T0 = time.time()
TIEMPOS = {}

# zona nueva: núcleo de refrigeración (emisivo azul-blanco). Se añade a las tablas de pintura.py en memoria.
pintura.ZONA['nucleo'] = dict(base=(0.40, 0.60, 0.80), gastado=(0.40, 0.60, 0.80), rug=0.15, rug_g=0.15, metal=0.0, metal_g=0.0,
                              desgaste=0.0)
pintura.EMISION['nucleo'] = (0.30, 0.66, 1.0)


def log(*a):
    print(f'[coloso {time.time() - T0:6.0f}s]', *a, flush=True)


def marca(nombre):
    TIEMPOS[nombre] = round(time.time() - T0)


log('calidad', CALIDAD, Q, 'hilos', HILOS)

# ------------------------------------------------------------------------------------------- marcas


def python_con_pil():
    cands = [os.environ.get('DERIVA_PYTHON')] + [os.path.join(d, 'python3') for d in os.environ.get('PATH', '').split(os.pathsep)]
    for c in cands:
        if c and os.path.exists(c):
            r = subprocess.run([c, '-c', "from PIL import features; assert features.check('webp')"], capture_output=True)
            if r.returncode == 0:
                return c
    raise RuntimeError('No hay un python3 con Pillow en el PATH; indica uno con DERIVA_PYTHON')


DIR_MARCAS = os.path.join(CACHE, 'marcas')
if CALIDAD != 'forma':
    subprocess.run([python_con_pil(), os.path.join(AQUI, 'coloso_marcas.py'), DIR_MARCAS, UNIDAD], check=True)
    INFO_MARCAS = json.load(open(os.path.join(DIR_MARCAS, 'coloso_marcas.json')))

# ------------------------------------------------------------------------------------------- geometría
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
geo.MATERIALES.clear()
PIEZAS = dict(torso=cg.torso(), cabeza=cg.cabeza(), nucleo=cg.nucleo(), testigo=cg.testigo())
PIEZAS.update(ce.construir())      # el orden pone a los padres antes que a los hijos
PARTES = {}
for nombre, lista in PIEZAS.items():
    PARTES[nombre] = geo.unir(nombre, lista) if len(lista) > 1 else lista[0]
    PARTES[nombre].name = nombre
    PARTES[nombre].data.name = nombre
TRIS = {n: geo.triangulos(o) for n, o in PARTES.items()}
log('geometría: triángulos', TRIS, 'total', sum(TRIS.values()))
OBJS = list(PARTES.values())
marca('geometria')

# ------------------------------------------------------------------------------------------- jerarquía (datos)
PIVOTES = dict(coloso=Vector((0, 0, 0)), torso=cg.PIV_TORSO, cabeza=cg.PIV_CABEZA, nucleo=cg.NUCLEO, testigo=cg.TESTIGO)
PADRES = dict(torso='coloso', cabeza='torso', nucleo='torso', testigo='torso')
for s, l in ((-1, 'i'), (1, 'd')):
    herr = 'maza' if s < 0 else 'pinza'
    PIVOTES[f'brazo_{l}_hombro'], PADRES[f'brazo_{l}_hombro'] = cg.HOMBRO[s], 'torso'
    PIVOTES[f'brazo_{l}_antebrazo'], PADRES[f'brazo_{l}_antebrazo'] = cg.CODO[s], f'brazo_{l}_hombro'
    PIVOTES[f'brazo_{l}_{herr}'], PADRES[f'brazo_{l}_{herr}'] = cg.MUNECA[s], f'brazo_{l}_antebrazo'
    PIVOTES[f'pierna_{l}_muslo'], PADRES[f'pierna_{l}_muslo'] = cg.CADERA[s], 'torso'
    PIVOTES[f'pierna_{l}_tibia'], PADRES[f'pierna_{l}_tibia'] = cg.RODILLA[s], f'pierna_{l}_muslo'
    PIVOTES[f'pierna_{l}_pie'], PADRES[f'pierna_{l}_pie'] = cg.TOBILLO[s], f'pierna_{l}_tibia'
PUNTA_MAZA = cg.MUNECA[-1] + cg.DIR_MAZA * cg.LARGO_MAZA
PUNTA_PINZA = cg.MUNECA[1] + cg.DIR_PINZA * cg.LARGO_PINZA
PUNTOS = dict(ojo=('cabeza', cg.OJO), ojo_menor_i=('cabeza', cg.OJOS_MENORES[-1]), ojo_menor_d=('cabeza', cg.OJOS_MENORES[1]),
              nucleo_centro=('nucleo', cg.NUCLEO), punta_maza=('brazo_i_maza', PUNTA_MAZA), punta_pinza=('brazo_d_pinza', PUNTA_PINZA),
              testigo_luz=('testigo', cg.TESTIGO + Vector((0, 0, 0.022))),
              pie_i=('pierna_i_pie', cg.PIE[-1]), pie_d=('pierna_d_pie', cg.PIE[1]))
RAIZ_OB = None


def montar_jerarquia():
    """Mueve cada parte a su pivote, la cuelga de su padre y crea los vacíos de los puntos."""
    global RAIZ_OB
    RAIZ_OB = bpy.data.objects.new('coloso', None)
    sc.collection.objects.link(RAIZ_OB)
    obs = dict(coloso=RAIZ_OB, **PARTES)
    for n in PARTES:
        o = PARTES[n]
        o.data.transform(Matrix.Translation(-PIVOTES[n]))
        o.data.update()
        o.location = PIVOTES[n] - PIVOTES[PADRES[n]]
        o.parent = obs[PADRES[n]]
    for n, (padre, pos) in PUNTOS.items():
        e = bpy.data.objects.new(n, None)
        e.empty_display_size = 0.03
        e.location = pos - PIVOTES[padre]
        e.parent = obs[padre]
        sc.collection.objects.link(e)
    bpy.context.view_layer.update()


import coloso_escena as escena   # noqa: E402

if CALIDAD == 'forma':
    escena.materiales_planos(geo.MATERIALES)
    montar_jerarquia()
    escena.preparar(sc, Q, HILOS, PRUEBA, RAIZ)
    escena.estudio('forma_', RAIZ_OB, extra=True)
    log('forma: renders de estudio escritos en prueba/coloso_forma_*.png')
    sys.exit(0)

# ------------------------------------------------------------------------------------------- UV
# Se trabaja encogido a ESCALA_HORNO desde aquí hasta acabar el horneado (ver el docstring).
ENCOGER = Matrix.Scale(ESCALA_HORNO, 4)
for o in OBJS:
    o.data.transform(ENCOGER)
    o.data.update()
ROTULOS = []
for r in cg.rotulos() + ce.rotulos():
    r = dict(r)
    r['c'] = Vector(r['c']) * ESCALA_HORNO
    for k in ('ancho', 'alto', 'prof'):
        r[k] = r[k] * ESCALA_HORNO
    ROTULOS.append(r)


def seleccionar(objs, activo=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = activo or objs[0]


# Densidad de téxeles por tipo de cara: lo que se ve desde la altura de los ojos (arriba y costados) a tope,
# lo que mira al suelo a la mitad y lo enterrado dentro de otra pieza casi nada.
PESOS = (1.0, 0.45, 0.12)


def pesos_caras(objs):
    from mathutils.bvhtree import BVHTree
    vs, ps = [], []
    for o in objs:
        b = len(vs)
        vs += [v.co.copy() for v in o.data.vertices]
        ps += [[b + i for i in p.vertices] for p in o.data.polygons]
    arbol = BVHTree.FromPolygons(vs, ps, epsilon=0.0)
    out = {}
    for o in objs:
        g = []
        for p in o.data.polygons:
            n, c = p.normal, p.center
            loc, nh, idx, dist = arbol.ray_cast(c + n * 0.00005, n, 0.02)
            if loc is not None and nh.dot(n) > 0.05:
                g.append(2)                       # dentro de otro sólido
            elif n.z > -0.45:
                g.append(0)
            else:
                g.append(1)
        out[o.name] = g
    return out


def area_uv(objs, grupo, G):
    a3, auv = 0.0, 0.0
    for o in objs:
        uv = o.data.uv_layers[0].data
        for p, g in zip(o.data.polygons, G[o.name]):
            if g != grupo:
                continue
            a3 += p.area
            pts = [uv[i].uv for i in p.loop_indices]
            for i in range(1, len(pts) - 1):
                auv += abs((pts[i] - pts[0]).cross(pts[i + 1] - pts[0])) / 2
    return a3, auv


def desplegar(objs, margen):
    G = pesos_caras(objs)
    for grupo, peso in enumerate(PESOS):
        if not any(grupo in G[o.name] for o in objs):
            continue
        for o in objs:
            for p, g in zip(o.data.polygons, G[o.name]):
                p.select = g == grupo
        seleccionar(objs)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(50), island_margin=0.0, area_weight=0.0,
                                 correct_aspect=True, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode='OBJECT')
        a3, auv = area_uv(objs, grupo, G)
        f = peso / math.sqrt(auv / a3)
        for o in objs:
            uv = o.data.uv_layers[0].data
            for p, g in zip(o.data.polygons, G[o.name]):
                if g == grupo:
                    for i in p.loop_indices:
                        uv[i].uv = uv[i].uv * f
    for o in objs:
        for p in o.data.polygons:
            p.select = True
    seleccionar(objs)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=margen, shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')
    return {k: [v.count(i) for i in range(3)] for k, v in G.items()}


for o in OBJS:
    while len(o.data.uv_layers):
        o.data.uv_layers.remove(o.data.uv_layers[0])
    o.data.uv_layers.new(name='UVMap')
GRUPOS = desplegar(OBJS, 0.0020)
log('caras por grupo (visible, abajo, enterrada):', GRUPOS)

for o in OBJS:
    t = o.modifiers.new('tri', 'TRIANGULATE')
    t.min_vertices = 5
    t.ngon_method = 'BEAUTY'
    t.keep_custom_normals = True
    geo.aplicar(o)
OCUPACION = area_uv(OBJS, 0, {o.name: [0] * len(o.data.polygons) for o in OBJS})[1]
# densidad en la cara exterior de la chapa izquierda del pecho (la del KM-C2), a escala real
_c = PARTES['torso']
_p = max((p for p in _c.data.polygons if p.normal.y > 0.95 and p.center.z > 1.6 * ESCALA_HORNO and p.center.x < -0.1 * ESCALA_HORNO),
         key=lambda p: p.area)
_uv = [_c.data.uv_layers[0].data[i].uv for i in _p.loop_indices]
_auv = sum(abs((_uv[i] - _uv[0]).cross(_uv[i + 1] - _uv[0])) / 2 for i in range(1, len(_uv) - 1))
DENSIDAD = ATLAS * math.sqrt(_auv / (_p.area / ESCALA_HORNO ** 2)) / 1000.0
log(f'UV: ocupación {OCUPACION:.2f}, {DENSIDAD:.2f} téxeles/mm en las caras visibles (atlas de color, escala real)')
marca('uv')

# ------------------------------------------------------------------------------------------- horneado
sc.render.engine = 'CYCLES'
cy = sc.cycles
cy.device = 'CPU'
sc.render.threads_mode = 'FIXED'
sc.render.threads = HILOS
cy.use_denoising = False
world = bpy.data.worlds.new('horno')
sc.world = world
try:
    world.use_nodes = True
except Exception:
    pass
bg = world.node_tree.nodes.get('Background')
bg.inputs[0].default_value = (1, 1, 1, 1)
bg.inputs[1].default_value = 1.0
world.light_settings.distance = 0.06         # alcance de la AO horneada (0,15 m a escala real)

MASCARAS = pintura.cargar_mascaras(DIR_MARCAS, INFO_MARCAS)
MATS = dict(geo.MATERIALES)
log('zonas:', sorted(MATS))
HORNO = pintura.Horno(MATS, MASCARAS, ROTULOS, Vector((0.0, 0.0, -10.0)))     # sin zona de cobre: la punta no se usa
bk = sc.render.bake
MARGEN = max(4, ATLAS // 256)
bk.margin = MARGEN
try:
    bk.margin_type = 'EXTEND'
except Exception:
    pass
bk.use_selected_to_active = False
bk.target = 'IMAGE_TEXTURES'


def imagen(nombre, lado):
    img = bpy.data.images.new(nombre, lado, lado, alpha=False, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    return img


def hornear(nombre, tipo, muestras, img, **kw):
    HORNO.apuntar(img)
    cy.samples = muestras
    seleccionar(OBJS)
    t = time.time()
    bpy.ops.object.bake(type=tipo, **kw)
    log(f'bake {nombre}: {time.time() - t:.0f} s ({img.size[0]} px, {muestras} muestras)')
    a = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(img.size[1], img.size[0], 4)[..., :3].copy()


HORNO.construir()
IMG_AO = imagen('ao', ATLAS)
AO = hornear('oclusión', 'AO', Q['ao'], IMG_AO)
HORNO.salida_borde()
IMG_BORDE = imagen('borde', ATLAS)
BORDE = hornear('cantos', 'EMIT', Q['borde'], IMG_BORDE)
HORNO.construir(IMG_BORDE, IMG_AO)
CANALES = {}
for canal in ('color', 'rug', 'metal', 'emision'):
    HORNO.salida_emision(canal)
    bk.margin = 0 if canal == 'emision' else MARGEN      # la emisión sin margen: no sangra a islas vecinas
    CANALES[canal] = hornear(canal, 'EMIT', Q['canal'], imagen(canal, ATLAS))
bk.margin = MARGEN
HORNO.salida_normal()
NORMAL = hornear('normales', 'NORMAL', Q['normal'], imagen('normal', ATLAS), normal_space='TANGENT')
marca('horneado')

# de vuelta a escala real
CRECER = Matrix.Scale(1.0 / ESCALA_HORNO, 4)
for o in OBJS:
    o.data.transform(CRECER)
    o.data.update()

# ------------------------------------------------------------------------------------------- texturas


def a_webp(arr8, ruta, calidad=90):
    """Guarda una imagen uint8 (H, W, 3), fila 0 arriba, en WebP con ffmpeg."""
    h, w = arr8.shape[:2]
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-i', '-',
                    '-c:v', 'libwebp', '-quality', str(calidad), '-compression_level', '6', ruta],
                   input=np.ascontiguousarray(arr8).tobytes(), check=True)


def srgb(x):
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)


def u8(x):
    return (np.clip(x, 0.0, 1.0) * 255.0 + 0.5).astype(np.uint8)


def reducir(a, f):
    if f == 1:
        return a
    h, w, c = a.shape
    return a.reshape(h // f, f, w // f, f, c).mean(axis=(1, 3))


def arriba(a):
    return a[::-1]       # las imágenes de Blender tienen la fila 0 abajo


for _f in os.listdir(TEX):
    if _f.startswith('coloso_'):
        os.remove(os.path.join(TEX, _f))
F = ATLAS // LADO_NOR
COLOR8 = u8(srgb(arriba(CANALES['color'])))
a_webp(COLOR8, os.path.join(TEX, 'coloso_col.webp'), 88)
orm = np.stack([AO[..., 0], CANALES['rug'][..., 0], CANALES['metal'][..., 0]], axis=-1)
ORM8 = u8(reducir(arriba(orm), F))
a_webp(ORM8, os.path.join(TEX, 'coloso_orm.webp'), 88)
nor = reducir(arriba(NORMAL), F) * 2.0 - 1.0
nor /= np.maximum(np.linalg.norm(nor, axis=-1, keepdims=True), 1e-6)
NOR8 = u8(nor * 0.5 + 0.5)
a_webp(NOR8, os.path.join(TEX, 'coloso_nor.webp'), 90)
emi = reducir(arriba(CANALES['emision']), F)
EMI8 = u8(srgb(emi))
a_webp(EMI8, os.path.join(TEX, 'coloso_emi.webp'), 90)
TAM_TEX = {f: os.path.getsize(os.path.join(TEX, f)) for f in sorted(os.listdir(TEX)) if f.startswith('coloso_')}
log('texturas:', {k: f'{v // 1024} KB' for k, v in TAM_TEX.items()}, 'total', sum(TAM_TEX.values()) // 1024, 'KB')
a_webp(np.concatenate([reducir(COLOR8.astype(np.float32), F).astype(np.uint8), NOR8, ORM8, u8(np.clip(emi * 2, 0, 1))], axis=1),
       os.path.join(PRUEBA, 'coloso_atlas.webp'), 85)
a_webp(u8(np.repeat(arriba(BORDE)[..., :1], 3, axis=2)), os.path.join(CACHE, 'borde.webp'), 85)
marca('texturas')

# ------------------------------------------------------------------------------------------- material final
NOMBRES_TEX = dict(color='tex/coloso_col.webp', normal='tex/coloso_nor.webp', orm='tex/coloso_orm.webp',
                   emisivo='tex/coloso_emi.webp')


def material_final():
    m = bpy.data.materials.new('coloso')
    try:
        m.use_nodes = True
    except Exception:
        pass
    N = pintura.Nodos(m)
    bsdf = N.nodo('ShaderNodeBsdfPrincipled')
    N.nt.links.new(bsdf.outputs[0], N.salida.inputs['Surface'])

    def tex(clave, color):
        img = bpy.data.images.load(os.path.join(PUB, NOMBRES_TEX[clave]), check_existing=True)
        img.colorspace_settings.name = 'sRGB' if color else 'Non-Color'
        return N.imagen(img)
    N.nt.links.new(tex('color', True).outputs['Color'], bsdf.inputs['Base Color'])
    r, g, b = N.separar(tex('orm', False).outputs['Color'])
    N.nt.links.new(g, bsdf.inputs['Roughness'])
    N.nt.links.new(b, bsdf.inputs['Metallic'])
    nm = N.nodo('ShaderNodeNormalMap')
    N.nt.links.new(tex('normal', False).outputs['Color'], nm.inputs['Color'])
    N.nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    N.nt.links.new(tex('emisivo', True).outputs['Color'], bsdf.inputs['Emission Color'])
    bsdf.inputs['Emission Strength'].default_value = pintura.INTENSIDAD_EMISIVA
    return m


for _m in list(geo.MATERIALES.values()):
    bpy.data.materials.remove(_m)
MAT = material_final()
for o in OBJS:
    o.data.materials.clear()
    o.data.materials.append(MAT)
    for p in o.data.polygons:
        p.material_index = 0

montar_jerarquia()


def juego(v):
    """Blender (X, Y adelante, Z arriba) -> juego/glTF (x, y arriba, z; el dron mira hacia -z)."""
    return [round(float(v[0]), 4), round(float(v[2]), 4), round(float(-v[1]), 4)]


# ------------------------------------------------------------------------------------------- GLB
GLB = os.path.join(PUB, 'coloso.glb')
seleccionar([RAIZ_OB] + list(RAIZ_OB.children_recursive), RAIZ_OB)
bpy.ops.export_scene.gltf(filepath=GLB, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
                          export_materials='EXPORT', export_image_format='NONE', export_texcoords=True,
                          export_normals=True, export_tangents=True, export_vertex_color='NONE',
                          export_cameras=False, export_lights=False, export_extras=False)
log('GLB:', GLB, os.path.getsize(GLB) // 1024, 'KB')
marca('glb')

# ------------------------------------------------------------------------------------------- JSON
bb = [Vector((1e9,) * 3), Vector((-1e9,) * 3)]
radio = 0.0
for o in PARTES.values():
    mw = o.matrix_world
    for v in o.data.vertices:
        w = mw @ v.co
        bb = [Vector(map(min, bb[0], w)), Vector(map(max, bb[1], w))]
        radio = max(radio, math.hypot(w.x, w.y))
TRIS_FINAL = {n: geo.triangulos(o) for n, o in PARTES.items()}


def eje(v):
    return [round(float(c), 4) for c in juego(Vector(v).normalized())]


def angulo(a, b):
    """Ángulo del segmento a -> b desde la vertical hacia abajo, positivo hacia delante (grados)."""
    d = b - a
    return round(math.degrees(math.atan2(d.y, -d.z)), 1)


def parte(n, **extra):
    d = dict(nodo=n, padre=PADRES[n], pivote=juego(PIVOTES[n] - PIVOTES[PADRES[n]]), pivote_modelo=juego(PIVOTES[n]))
    d.update(extra)
    return d


EJE_X, EJE_Y, EJE_Z = [1, 0, 0], [0, 1, 0], [0, 0, 1]
partes = {
    'torso': parte('torso', ejes=dict(guinada=EJE_Y, cabeceo=EJE_X), rango_grados=dict(guinada=[-35, 35], cabeceo=[-10, 20]),
                   nota='pelvis y pecho en una pieza; piernas, brazos, cabeza, núcleo y testigo cuelgan de él. Para girar la cintura '
                        'sin mover las caderas, girar el torso y contrarrestar en los muslos. cabeceo positivo = se echa hacia atrás'),
    'cabeza': parte('cabeza', ejes=dict(guinada=EJE_Y, cabeceo=EJE_X), rango_grados=dict(guinada=[-45, 45], cabeceo=[-20, 15]),
                    nota='hundida entre los hombros: más allá del rango choca con las chapas del pecho'),
    'nucleo': parte('nucleo', nota='punto débil. Malla propia para cambiarle el color: clonar el material para este nodo y '
                                   'multiplicar emissive (azul-blanco en la textura) por un naranja con poca vida; también puede pulsar'),
    'testigo': parte('testigo', nota='domo ámbar; el juego lo hace parpadear modulando la intensidad emisiva de este nodo'),
}
brazos, piernas = [], []
for s, l in ((-1, 'i'), (1, 'd')):
    herr = 'maza' if s < 0 else 'pinza'
    H, E, W = cg.HOMBRO[s], cg.CODO[s], cg.MUNECA[s]
    punta = PUNTA_MAZA if s < 0 else PUNTA_PINZA
    abre = [-35, 10] if s < 0 else [-10, 35]
    partes[f'brazo_{l}_hombro'] = parte(f'brazo_{l}_hombro', ejes=dict(elevacion=EJE_X, abertura=EJE_Z),
                                        rango_grados=dict(elevacion=[-45, 130], abertura=abre),
                                        nota='elevación positiva = el brazo sube hacia delante (para el golpe al suelo: subir a ~110 y '
                                             'bajar de golpe a -10); abertura positiva = la mano se va hacia +x')
    partes[f'brazo_{l}_antebrazo'] = parte(f'brazo_{l}_antebrazo', ejes=dict(codo=EJE_X), rango_grados=dict(codo=[-25, 95]),
                                           nota='positivo = la muñeca sube (dobla el codo)')
    ej_herr = dict(cabeceo=EJE_X) if s < 0 else dict(cabeceo=EJE_X, giro=eje(cg.DIR_PINZA))
    rg_herr = dict(cabeceo=[-40, 60]) if s < 0 else dict(cabeceo=[-40, 60], giro=[-90, 90])
    partes[f'brazo_{l}_{herr}'] = parte(f'brazo_{l}_{herr}', ejes=ej_herr, rango_grados=rg_herr,
                                        nota=('maza hidráulica: el vástago y la cabeza son fijos' if s < 0 else
                                              'pinza de tres garras fijas (entreabiertas); giro alrededor de su eje'))
    brazos.append(dict(lado='izquierdo' if s < 0 else 'derecho', herramienta=herr,
                       nodos=[f'brazo_{l}_hombro', f'brazo_{l}_antebrazo', f'brazo_{l}_{herr}'],
                       longitudes=dict(brazo=round((E - H).length, 4), antebrazo=round((W - E).length, 4),
                                       herramienta=round((punta - W).length, 4)),
                       hombro=juego(H), codo=juego(E), muneca=juego(W), punta=juego(punta), eje_bisagras=EJE_X,
                       angulos_reposo_grados=dict(brazo=angulo(H, E), antebrazo=angulo(E, W), herramienta=angulo(W, punta))))
    C, K, A, P = cg.CADERA[s], cg.RODILLA[s], cg.TOBILLO[s], cg.PIE[s]
    partes[f'pierna_{l}_muslo'] = parte(f'pierna_{l}_muslo', ejes=dict(cadera=EJE_X, separacion=EJE_Z),
                                        rango_grados=dict(cadera=[-45, 60], separacion=[-12, 12]),
                                        nota='cadera positiva = la rodilla sube hacia delante')
    partes[f'pierna_{l}_tibia'] = parte(f'pierna_{l}_tibia', ejes=dict(rodilla=EJE_X), rango_grados=dict(rodilla=[-50, 30]),
                                        nota='rodilla adelantada (digitígrada): negativo = dobla más (el tobillo sube hacia atrás)')
    partes[f'pierna_{l}_pie'] = parte(f'pierna_{l}_pie', ejes=dict(tobillo=EJE_X), rango_grados=dict(tobillo=[-40, 40]),
                                      nota='positivo = la puntera sube; en apoyo, mantener la planta paralela al suelo')
    piernas.append(dict(lado='izquierda' if s < 0 else 'derecha', nodos=[f'pierna_{l}_muslo', f'pierna_{l}_tibia', f'pierna_{l}_pie'],
                        longitudes=dict(muslo=round((K - C).length, 4), tibia=round((A - K).length, 4), pie=round((P - A).length, 4)),
                        cadera=juego(C), rodilla=juego(K), tobillo=juego(A), pie_reposo=juego(P), eje_bisagras=EJE_X,
                        angulos_reposo_grados=dict(muslo=angulo(C, K), tibia=angulo(K, A), pie=angulo(A, P)),
                        planta=dict(largo=0.53, ancho=0.34, alto_tobillo=round(A.z, 3))))
datos = {
    'version': 1,
    'nombre': f'Coloso KM-{UNIDAD}',
    'modelo': 'coloso.glb',
    'notas': ('Metros a escala real. Ejes del juego: mira hacia -z, arriba +y, origen en el suelo bajo el centro del cuerpo. '
              'Cada parte es un nodo del GLB con su origen en la articulación y sin rotación en reposo, así que los ejes de '
              'giro valen igual en el espacio local del nodo (quaternion.setFromAxisAngle(eje, ángulo)). Ángulo positivo según '
              'la regla de la mano derecha: sobre +x, positivo = la punta del segmento gira hacia delante y arriba. '
              'Brazos y piernas son cadenas planas: cada una vive en un plano x = cte y todas sus bisagras son paralelas a x '
              '(IK de dos huesos en el plano yz). angulos_reposo_grados: ángulo de cada segmento desde la vertical hacia abajo, '
              'positivo hacia delante (-z). Pivotes relativos al padre; *_modelo, brazos, piernas y puntos están en el espacio '
              'del nodo raíz. Material único "coloso" (flipY = false, UV0): orm = R oclusión, G rugosidad, B metal; normales '
              'OpenGL con tangentes en el GLB; emisivo en sRGB, emisión lineal = textura × intensidad_emisiva.'),
    'dimensiones': dict(largo=round(bb[1].y - bb[0].y, 3), ancho=round(bb[1].x - bb[0].x, 3), alto=round(bb[1].z, 3),
                        radio_planta=round(radio, 3), radio_simulacion=0.75, altura_simulacion=2.2),
    'caja': dict(min=juego(Vector((bb[0].x, bb[1].y, bb[0].z))), max=juego(Vector((bb[1].x, bb[0].y, bb[1].z)))),
    'triangulos': dict(TRIS_FINAL, total=sum(TRIS_FINAL.values())),
    'mallas': len(PARTES),
    'partes': partes,
    'brazos': brazos,
    'piernas': piernas,
    'puntos': {n: dict(nodo=n, padre=pa, pos=juego(pos - PIVOTES[pa]), pos_modelo=juego(pos)) for n, (pa, pos) in PUNTOS.items()},
    'nucleo': dict(nodo='nucleo', centro=juego(cg.NUCLEO), radio=cg.NUCLEO_R, medio_alto=cg.NUCLEO_MEDIO_ALTO, eje=EJE_Y,
                   normal=[0, 0, 1], radio_impacto=0.16,
                   nota='cilindro vertical a la espalda, visible entre dos placas desde unos ±60° por detrás; radio_impacto '
                        'incluye la jaula. Abierto hacia +z (detrás del dron)'),
    'materiales': {
        'coloso': dict(NOMBRES_TEX, canales_orm=dict(r='oclusion', g='rugosidad', b='metal'),
                       intensidad_emisiva=pintura.INTENSIDAD_EMISIVA, tam_color=ATLAS, tam_normal=LADO_NOR,
                       emisores=dict(ojo=list(pintura.EMISION['emisivo_rojo']), ojos_menores=list(pintura.EMISION['sensor']),
                                     nucleo=list(pintura.EMISION['nucleo']), testigo=list(pintura.EMISION['emisivo_ambar']))),
    },
}
with open(os.path.join(PUB, 'coloso.json'), 'w') as f:
    json.dump(datos, f, indent=2, ensure_ascii=False)
    f.write('\n')
log('JSON escrito')

# ------------------------------------------------------------------------------------------- renders
escena.preparar(sc, Q, HILOS, PRUEBA, RAIZ)
escena.estudio('', RAIZ_OB, extra=True)
marca('renders_estudio')
escena.pasillo(RAIZ_OB)
marca('renders_pasillo')

# ------------------------------------------------------------------------------------------- comprobación


def leer_glb(ruta):
    with open(ruta, 'rb') as f:
        b = f.read()
    magia, ver, total = struct.unpack('<III', b[:12])
    assert magia == 0x46546C67 and ver == 2 and total == len(b), 'cabecera GLB inválida'
    n, tipo = struct.unpack('<II', b[12:20])
    assert tipo == 0x4E4F534A
    return json.loads(b[20:20 + n])


g = leer_glb(GLB)
errores = []
nodos = {nd.get('name'): (k, nd) for k, nd in enumerate(g['nodes'])}
padre_de = {}
for k, nd in enumerate(g['nodes']):
    for h in nd.get('children', []):
        padre_de[g['nodes'][h].get('name')] = nd.get('name')
requeridos = ['coloso', 'torso', 'cabeza', 'nucleo', 'testigo'] + \
    [f'brazo_{l}_{p}' for l in 'id' for p in ('hombro', 'antebrazo')] + ['brazo_i_maza', 'brazo_d_pinza'] + \
    [f'pierna_{l}_{p}' for l in 'id' for p in ('muslo', 'tibia', 'pie')] + list(PUNTOS)
for n in requeridos:
    if n not in nodos:
        errores.append(f'falta el nodo {n}')
for n, pa in PADRES.items():
    if padre_de.get(n) != pa:
        errores.append(f'{n}: padre {padre_de.get(n)} en vez de {pa}')
for n in PARTES:
    nd = nodos.get(n, (0, {}))[1]
    if 'rotation' in nd or 'scale' in nd:
        errores.append(f'{n}: lleva rotación o escala en reposo')
    if 'mesh' not in nd:
        errores.append(f'{n}: sin malla')
    t = nd.get('translation', [0, 0, 0])
    esperado = juego(PIVOTES[n] - PIVOTES[PADRES[n]])
    if max(abs(a - b) for a, b in zip(t, esperado)) > 1e-3:
        errores.append(f'{n}: traslación {t} en vez de {esperado}')
if g.get('images'):
    errores.append('el GLB lleva imágenes incrustadas')
mats = sorted(m['name'] for m in g.get('materials', []))
if mats != ['coloso']:
    errores.append(f'materiales inesperados: {mats}')
for m in g['meshes']:
    for p in m['primitives']:
        for a in ('NORMAL', 'TEXCOORD_0', 'TANGENT'):
            if a not in p['attributes']:
                errores.append(f'{m["name"]}: falta {a}')
tot = datos['triangulos']['total']
if tot > MAX_TRIS:
    errores.append(f'{tot} triángulos (> {MAX_TRIS})')
if sum(TAM_TEX.values()) > 3 * 1024 * 1024:
    errores.append('texturas por encima de 3 MB')
if datos['dimensiones']['alto'] > 2.2:
    errores.append(f'alto {datos["dimensiones"]["alto"]} m (> 2,2)')
if datos['dimensiones']['ancho'] > 1.6:
    errores.append(f'ancho {datos["dimensiones"]["ancho"]} m (> 1,6: no cabría con holgura por un paso de 2 m)')
if min(bb[0].z, 0.0) < -1e-3:
    errores.append(f'hay geometría bajo el suelo (z = {bb[0].z:.3f})')
informe = dict(calidad=CALIDAD, segundos=round(time.time() - T0), tiempos=TIEMPOS, triangulos=datos['triangulos'],
               texturas_bytes=TAM_TEX, texturas_total=sum(TAM_TEX.values()), glb_bytes=os.path.getsize(GLB),
               ocupacion_uv=round(OCUPACION, 3), texeles_mm_visibles=round(DENSIDAD, 2), dimensiones=datos['dimensiones'],
               mallas=len(PARTES), errores=errores)
json.dump(informe, open(os.path.join(PRUEBA, 'coloso_informe.json'), 'w'), indent=1, ensure_ascii=False)
log('informe', informe)
if os.environ.get('DERIVA_GUARDAR_BLEND') == '1':
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(CACHE, 'coloso.blend'))
if errores:
    log('COMPROBACIÓN FALLIDA:', errores)
    sys.exit(1)
log('terminado')
