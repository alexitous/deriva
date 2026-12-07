"""Genera el reptador KM-07 (dron enemigo básico): GLB por partes, atlas PBR, JSON y renders de prueba.

    nice blender -b -P tools/enemigos/reptador.py                 # calidad final
    nice blender -b -P tools/enemigos/reptador.py -- prueba       # rápida (atlas a la mitad, pocas muestras)

Pasos: marcas (marcas.py con el python3 del sistema) → geometría (piezas.py) → UV en un atlas común →
horneado en Cycles (AO, cantos, color, rugosidad, metal, emisión, normales) → texturas WebP →
material final → jerarquía con pivotes → GLB sin imágenes → reptador.json → renders → comprobación.

Reutiliza tools/armas/geo.py y tools/armas/sombreado.py (se importan, no se modifican).
"""
import bpy
import json, math, os, struct, subprocess, sys, time
import numpy as np
from mathutils import Vector, Matrix

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, '..', '..'))
sys.path.insert(0, os.path.join(RAIZ, 'tools', 'armas'))
sys.path.insert(0, AQUI)
for m in ('geo', 'sombreado', 'piezas', 'pintura'):
    sys.modules.pop(m, None)
import geo          # noqa: E402
import piezas       # noqa: E402
import pintura      # noqa: E402

PUB = os.path.join(RAIZ, 'public', 'enemigos')
TEX = os.path.join(PUB, 'tex')
CACHE = os.path.join(AQUI, '.cache')
PRUEBA = os.path.join(AQUI, 'prueba')
for d in (PUB, TEX, CACHE, PRUEBA):
    os.makedirs(d, exist_ok=True)

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
CALIDAD = (ARGS[0] if ARGS else os.environ.get('DERIVA_CALIDAD', 'final')).lower()
Q = {
    'prueba': dict(atlas=1024, ao=32, borde=4, canal=1, normal=4, render=32, res=(960, 540)),
    'final': dict(atlas=2048, ao=128, borde=16, canal=4, normal=16, render=64, res=(1600, 900)),
}[CALIDAD]
ATLAS = Q['atlas']              # color y bake intermedio
LADO_NOR = ATLAS // 2           # normales, ORM y emisivo: 1024 en final
HILOS = min(2, int(os.environ.get('DERIVA_HILOS', '2')))     # el encargo pide 2 hilos de Cycles como mucho
UNIDAD = os.environ.get('DERIVA_UNIDAD', '07')
MAX_TRIS = 18000
T0 = time.time()
TIEMPOS = {}


def log(*a):
    print(f'[reptador {time.time() - T0:6.0f}s]', *a, flush=True)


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
subprocess.run([python_con_pil(), os.path.join(AQUI, 'marcas.py'), DIR_MARCAS, UNIDAD], check=True)
INFO_MARCAS = json.load(open(os.path.join(DIR_MARCAS, 'marcas.json')))

# ------------------------------------------------------------------------------------------- geometría
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
geo.MATERIALES.clear()
PIEZAS = piezas.construir()
PARTES = {}
for nombre, lista in PIEZAS.items():
    PARTES[nombre] = geo.unir(nombre, lista) if len(lista) > 1 else lista[0]
    PARTES[nombre].name = nombre
    PARTES[nombre].data.name = nombre
TRIS = {n: geo.triangulos(o) for n, o in PARTES.items()}
log('geometría: triángulos', TRIS, 'total', sum(TRIS.values()))
OBJS = list(PARTES.values())
marca('geometria')

# ------------------------------------------------------------------------------------------- UV


def seleccionar(objs, activo=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = activo or objs[0]


# Densidad de téxeles por tipo de cara: lo que se ve desde la altura de los ojos (arriba y costados) a tope,
# la panza a la mitad y lo enterrado dentro de otra pieza casi nada.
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
            loc, nh, idx, dist = arbol.ray_cast(c + n * 0.00005, n, 0.05)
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
log('caras por grupo (visible, panza, enterrada):', {k: v for k, v in GRUPOS.items() if not k.startswith('pata') or k.startswith('pata0')})

for o in OBJS:
    t = o.modifiers.new('tri', 'TRIANGULATE')
    t.min_vertices = 5
    t.ngon_method = 'BEAUTY'
    t.keep_custom_normals = True
    geo.aplicar(o)
OCUPACION = area_uv(OBJS, 0, {o.name: [0] * len(o.data.polygons) for o in OBJS})[1]
# densidad en una cara grande de la chapa dorsal (vista desde arriba)
_c = PARTES['cuerpo']
_p = max((p for p in _c.data.polygons if p.normal.z > 0.95 and p.center.z > 0.29 and abs(p.center.x) < 0.05), key=lambda p: p.area)
_uv = [_c.data.uv_layers[0].data[i].uv for i in _p.loop_indices]
_auv = sum(abs((_uv[i] - _uv[0]).cross(_uv[i + 1] - _uv[0])) / 2 for i in range(1, len(_uv) - 1))
DENSIDAD = ATLAS * math.sqrt(_auv / _p.area) / 1000.0
log(f'UV: ocupación {OCUPACION:.2f}, {DENSIDAD:.2f} téxeles/mm en las caras visibles (atlas de color)')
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
world.light_settings.distance = 0.06         # alcance de la AO horneada (m)

MASCARAS = pintura.cargar_mascaras(DIR_MARCAS, INFO_MARCAS)
MATS = dict(geo.MATERIALES)
log('zonas:', sorted(MATS))
HORNO = pintura.Horno(MATS, MASCARAS, piezas.ROTULOS, piezas.punta_soldador())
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
    if _f.startswith('reptador_'):
        os.remove(os.path.join(TEX, _f))
F = ATLAS // LADO_NOR
COLOR8 = u8(srgb(arriba(CANALES['color'])))
a_webp(COLOR8, os.path.join(TEX, 'reptador_col.webp'), 88)
orm = np.stack([AO[..., 0], CANALES['rug'][..., 0], CANALES['metal'][..., 0]], axis=-1)
ORM8 = u8(reducir(arriba(orm), F))
a_webp(ORM8, os.path.join(TEX, 'reptador_orm.webp'), 88)
nor = reducir(arriba(NORMAL), F) * 2.0 - 1.0
nor /= np.maximum(np.linalg.norm(nor, axis=-1, keepdims=True), 1e-6)
NOR8 = u8(nor * 0.5 + 0.5)
a_webp(NOR8, os.path.join(TEX, 'reptador_nor.webp'), 90)
emi = reducir(arriba(CANALES['emision']), F)
EMI8 = u8(srgb(emi))
a_webp(EMI8, os.path.join(TEX, 'reptador_emi.webp'), 90)
TAM_TEX = {f: os.path.getsize(os.path.join(TEX, f)) for f in sorted(os.listdir(TEX))}
log('texturas:', {k: f'{v // 1024} KB' for k, v in TAM_TEX.items()}, 'total', sum(TAM_TEX.values()) // 1024, 'KB')
a_webp(np.concatenate([reducir(COLOR8.astype(np.float32), F).astype(np.uint8), NOR8, ORM8, u8(np.clip(emi * 2, 0, 1))], axis=1),
       os.path.join(PRUEBA, 'atlas.webp'), 85)
a_webp(u8(np.repeat(arriba(BORDE)[..., :1], 3, axis=2)), os.path.join(CACHE, 'borde.webp'), 85)
marca('texturas')

# ------------------------------------------------------------------------------------------- material final
NOMBRES_TEX = dict(color='tex/reptador_col.webp', normal='tex/reptador_nor.webp', orm='tex/reptador_orm.webp',
                   emisivo='tex/reptador_emi.webp')


def material_final():
    m = bpy.data.materials.new('reptador')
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

# ------------------------------------------------------------------------------------------- jerarquía
PATAS = piezas.PATAS
PIVOTES = dict(cuerpo=piezas.PIV_CUERPO, cabeza=piezas.PIV_CABEZA, brazo_i=piezas.PIV_BRAZO[-1], brazo_d=piezas.PIV_BRAZO[1],
               testigo=Vector((piezas.TESTIGO.x, piezas.TESTIGO.y, 0.343)))
PADRES = dict(cuerpo='reptador', cabeza='cuerpo', brazo_i='cuerpo', brazo_d='cuerpo', testigo='cuerpo')
for p in PATAS:
    i = p['i']
    PIVOTES[f'pata{i}_coxa'], PADRES[f'pata{i}_coxa'] = p['C'], 'cuerpo'
    PIVOTES[f'pata{i}_femur'], PADRES[f'pata{i}_femur'] = p['F'], f'pata{i}_coxa'
    PIVOTES[f'pata{i}_tibia'], PADRES[f'pata{i}_tibia'] = p['K'], f'pata{i}_femur'
PIVOTES['reptador'] = Vector((0, 0, 0))

RAIZ_OB = bpy.data.objects.new('reptador', None)
sc.collection.objects.link(RAIZ_OB)
OBS = dict(reptador=RAIZ_OB, **PARTES)
for n in PARTES:          # el orden de PIEZAS ya pone a los padres antes que a los hijos
    o = PARTES[n]
    o.data.transform(Matrix.Translation(-PIVOTES[n]))
    o.data.update()
    o.location = PIVOTES[n] - PIVOTES[PADRES[n]]
    o.parent = OBS[PADRES[n]]
PUNTOS = dict(ojo=('cabeza', piezas.OJO), punta_soldador=('brazo_i', piezas.punta_soldador()),
              punta_pinza=('brazo_d', piezas.punta_pinza()), testigo_luz=('testigo', piezas.TESTIGO + Vector((0, 0, 0.012))))
for p in PATAS:
    PUNTOS[f'pata{p["i"]}_pie'] = (f'pata{p["i"]}_tibia', p['P'])
for n, (padre, pos) in PUNTOS.items():
    e = bpy.data.objects.new(n, None)
    e.empty_display_size = 0.01
    e.location = pos - PIVOTES[padre]
    e.parent = OBS[padre]
    sc.collection.objects.link(e)
bpy.context.view_layer.update()


def juego(v):
    """Blender (X, Y adelante, Z arriba) -> juego/glTF (x, y arriba, z; el dron mira hacia -z)."""
    return [round(float(v[0]), 4), round(float(v[2]), 4), round(float(-v[1]), 4)]


# ------------------------------------------------------------------------------------------- GLB
GLB = os.path.join(PUB, 'reptador.glb')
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
FILAS = ('delantera', 'central', 'trasera')


def eje(v):
    return [round(float(c), 4) for c in juego(Vector(v).normalized())]


def parte(n, **extra):
    d = dict(nodo=n, padre=PADRES[n], pivote=juego(PIVOTES[n] - PIVOTES[PADRES[n]]), pivote_modelo=juego(PIVOTES[n]))
    d.update(extra)
    return d


partes = {
    'cuerpo': parte('cuerpo', nota='balanceo y cabeceo del cuerpo: girar o desplazar este nodo (las patas cuelgan de él)'),
    'cabeza': parte('cabeza', ejes=dict(guinada=[0, 1, 0], cabeceo=[1, 0, 0]),
                    rango_grados=dict(guinada=[-55, 55], cabeceo=[-25, 20]),
                    nota='cabeceo positivo = mira hacia arriba; guiñada positiva = gira a su izquierda'),
    'brazo_i': parte('brazo_i', herramienta='soldador de plasma', ejes=dict(elevacion=[1, 0, 0], abertura=[0, 1, 0]),
                     rango_grados=dict(elevacion=[-40, 70], abertura=[-15, 25]),
                     nota='elevación positiva = la punta sube; golpe: sube durante la carga y baja de golpe'),
    'brazo_d': parte('brazo_d', herramienta='pinza de corte', ejes=dict(elevacion=[1, 0, 0], abertura=[0, 1, 0]),
                     rango_grados=dict(elevacion=[-40, 70], abertura=[-25, 15]),
                     nota='las mandíbulas son fijas (cerradas); elevación positiva = la punta sube'),
    'testigo': parte('testigo', nota='domo ámbar; el juego lo hace parpadear modulando la intensidad emisiva de este nodo'),
}
patas = []
for p in PATAS:
    i = p['i']
    lc, lf, lt = (p['F'] - p['C']).length, (p['K'] - p['F']).length, (p['P'] - p['K']).length
    kf = p['K'] - p['F']
    ang_f = math.degrees(math.atan2(kf.z, kf.dot(p['d'])))
    pk = p['P'] - p['K']
    ang_t = math.degrees(math.atan2(pk.z, pk.dot(p['d'])))
    partes[f'pata{i}_coxa'] = parte(f'pata{i}_coxa', ejes=dict(guinada=[0, 1, 0]), rango_grados=dict(guinada=[-30, 30]))
    partes[f'pata{i}_femur'] = parte(f'pata{i}_femur', ejes=dict(bisagra=eje(p['t'])), rango_grados=dict(bisagra=[-45, 40]))
    partes[f'pata{i}_tibia'] = parte(f'pata{i}_tibia', ejes=dict(bisagra=eje(p['t'])), rango_grados=dict(bisagra=[-35, 45]))
    patas.append(dict(
        indice=i, lado=p['lado'], fila=FILAS[i // 2],
        nodos=[f'pata{i}_coxa', f'pata{i}_femur', f'pata{i}_tibia'],
        longitudes=dict(coxa=round(lc, 4), femur=round(lf, 4), tibia=round(lt, 4)),
        eje_coxa=juego(p['C']), bisagra_cadera=juego(p['F']), rodilla=juego(p['K']), pie_reposo=juego(p['P']),
        direccion=eje(p['d']), eje_bisagra=eje(p['t']),
        angulos_reposo_grados=dict(femur=round(ang_f, 1), tibia=round(ang_t, 1)),
    ))
datos = {
    'version': 1,
    'nombre': f'Reptador KM-{UNIDAD}',
    'modelo': 'reptador.glb',
    'notas': ('Metros a escala real. Ejes del juego: mira hacia -z, arriba +y, origen en el suelo bajo el centro del cuerpo. '
              'Cada parte es un nodo del GLB con su origen en la articulación y sin rotación en reposo, así que los ejes de '
              'giro valen igual en el espacio local del nodo (quaternion.setFromAxisAngle(eje, ángulo)). '
              'Ángulo positivo según la regla de la mano derecha; en fémur y tibia el eje de bisagra está elegido para que '
              'positivo = levantar (la rodilla sube; la punta de la tibia se va hacia fuera y arriba). '
              'Pivotes relativos al padre; *_modelo y las posiciones de patas y puntos están en el espacio del nodo raíz. '
              'Material único "reptador" (flipY = false, UV0): orm = R oclusión, G rugosidad, B metal; normales OpenGL con '
              'tangentes en el GLB; emisivo en sRGB, emisión lineal = textura × intensidad_emisiva. '
              'Las patas se numeran de delante atrás; pares a la izquierda (x < 0), impares a la derecha.'),
    'dimensiones': dict(largo=round(bb[1].y - bb[0].y, 3), ancho=round(bb[1].x - bb[0].x, 3), alto=round(bb[1].z, 3),
                        radio_planta=round(radio, 3), radio_simulacion=0.30, altura_simulacion=0.45),
    'caja': dict(min=juego(Vector((bb[0].x, bb[1].y, bb[0].z))), max=juego(Vector((bb[1].x, bb[0].y, bb[1].z)))),
    'triangulos': dict(TRIS_FINAL, total=sum(TRIS_FINAL.values())),
    'mallas': len(PARTES),
    'partes': partes,
    'patas': patas,
    'puntos': {n: dict(nodo=n, padre=pa, pos=juego(pos - PIVOTES[pa]), pos_modelo=juego(pos)) for n, (pa, pos) in PUNTOS.items()},
    'materiales': {
        'reptador': dict(NOMBRES_TEX, canales_orm=dict(r='oclusion', g='rugosidad', b='metal'),
                         intensidad_emisiva=pintura.INTENSIDAD_EMISIVA, tam_color=ATLAS, tam_normal=LADO_NOR,
                         emisores=dict(ojo=list(pintura.EMISION['emisivo_rojo']), sensores=list(pintura.EMISION['sensor']),
                                       testigo=list(pintura.EMISION['emisivo_ambar']))),
    },
}
with open(os.path.join(PUB, 'reptador.json'), 'w') as f:
    json.dump(datos, f, indent=2, ensure_ascii=False)
    f.write('\n')
log('JSON escrito')

# ------------------------------------------------------------------------------------------- renders
EST = json.load(open(os.path.join(RAIZ, 'src', 'nivel', 'estacion.json')))
SONDAS = {s['archivo']: s.get('k', EST['lightmap']['k']) for s in EST['sondas']}
cy.use_denoising = True
try:
    cy.denoiser = 'OPENIMAGEDENOISE'
except Exception:
    pass
cy.max_bounces, cy.diffuse_bounces, cy.glossy_bounces, cy.transmission_bounces = 8, 3, 4, 4
sc.view_settings.view_transform = 'AgX'
sc.view_settings.exposure = float(os.environ.get('DERIVA_EXPOSICION', '0.0'))
sc.render.resolution_x, sc.render.resolution_y = Q['res']
sc.render.resolution_percentage = 100
ims = sc.render.image_settings
ims.file_format, ims.color_depth, ims.color_mode = 'PNG', '8', 'RGB'

# entorno: panorama de una sonda (decodificado como el lightmap: k · v^2.2); los rayos de cámara ven un fondo
# oscuro neutro salvo en el pasillo, donde la geometría real del nivel tapa el fondo
mundo = bpy.data.worlds.new('estacion')
sc.world = mundo
try:
    mundo.use_nodes = True
except Exception:
    pass
WN = pintura.Nodos.__new__(pintura.Nodos)
WN.nt = mundo.node_tree
WN.nt.nodes.clear()
WN.salida = WN.nt.nodes.new('ShaderNodeOutputWorld')
envn = WN.nodo('ShaderNodeTexEnvironment')
gam = WN.nodo('ShaderNodeGamma')
WN.nt.links.new(envn.outputs['Color'], gam.inputs['Color'])
gam.inputs['Gamma'].default_value = 2.2
fondo = WN.nodo('ShaderNodeBackground')
WN.nt.links.new(gam.outputs[0], fondo.inputs['Color'])
oscuro = WN.nodo('ShaderNodeBackground')
oscuro.inputs['Color'].default_value = (0.010, 0.011, 0.013, 1)
lp = WN.nodo('ShaderNodeLightPath')
mx = WN.nodo('ShaderNodeMixShader')
WN.nt.links.new(fondo.outputs[0], mx.inputs[1])
WN.nt.links.new(oscuro.outputs[0], mx.inputs[2])
WN.nt.links.new(lp.outputs['Is Camera Ray'], mx.inputs[0])
WN.nt.links.new(mx.outputs[0], WN.salida.inputs['Surface'])


def sonda(archivo):
    envn.image = bpy.data.images.load(os.path.join(RAIZ, 'public', 'nivel', archivo), check_existing=True)
    envn.image.colorspace_settings.name = 'Non-Color'
    fondo.inputs['Strength'].default_value = SONDAS.get(archivo, 1.0)


# luz de relleno (solo para las vistas de estudio; en el pasillo se apaga)
ld = bpy.data.lights.new('relleno', 'AREA')
ld.size = 0.8
ld.color = (0.82, 0.90, 1.0)
lo_ = bpy.data.objects.new('relleno', ld)
sc.collection.objects.link(lo_)


def colocar(ob, pos, mira):
    ob.location = pos
    ob.rotation_euler = (Vector(mira) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()


def render(nombre, ojo, mira, lente=50, fov=None, relleno=(0.9, 0.6, 1.2), energia=12.0):
    cd = bpy.data.cameras.new(nombre)
    co = bpy.data.objects.new(nombre, cd)
    sc.collection.objects.link(co)
    colocar(co, Vector(ojo), Vector(mira))
    cd.clip_start = 0.01
    if fov:
        cd.lens_unit = 'FOV'
        cd.sensor_fit = 'HORIZONTAL'
        cd.angle = math.radians(fov)
    else:
        cd.lens = lente
    sc.camera = co
    ld.energy = energia
    colocar(lo_, Vector(relleno), Vector((0, 0, 0.2)))
    sc.render.filepath = os.path.join(PRUEBA, f'{nombre}.png')
    cy.samples = Q['render']
    t = time.time()
    bpy.ops.render.render(write_still=True)
    log(f'render {nombre}: {time.time() - t:.0f} s')


# vistas de estudio con la luz del módulo central (sonda0) y un relleno frío
sonda('sonda0.webp')
render('tres_cuartos', (0.95, 1.20, 0.80), (0.0, 0.02, 0.17), lente=50)
render('lateral', (-1.75, 0.02, 0.21), (0.0, 0.02, 0.21), lente=50, relleno=(-1.0, 0.6, 0.9))
render('arriba', (0.0, -0.001, 2.0), (0.0, 0.0, 0.2), lente=50, relleno=(0.6, 0.8, 1.6))
render('frente', (0.16, 1.45, 0.50), (0.0, 0.08, 0.19), lente=60, relleno=(0.7, 1.0, 0.8))
render('tres_cuartos_trasero', (-0.85, -1.15, 0.75), (0.0, -0.03, 0.18), lente=50, relleno=(-0.8, -0.9, 1.0))
marca('renders_estudio')

# ------------------------------------------------------------------------------------------- pasillo
# Geometría real del nivel con su lightmap (solo visible para la cámara: emisión = color × k·lightmap^2.2, como
# en el juego) y el dron iluminado únicamente por la sonda del pasillo, que es lo que recibirá en el juego.
ld.energy = 0.0
lo_.hide_render = True
antes = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=os.path.join(RAIZ, 'public', 'nivel', 'estacion.glb'))
NIVEL = [o for o in bpy.data.objects if o not in antes and o.type == 'MESH']
K_LM = EST['lightmap']['k']
LM = bpy.data.images.load(os.path.join(RAIZ, 'public', 'nivel', EST['lightmap']['archivo']))
LM.colorspace_settings.name = 'Non-Color'
MATS_NIVEL = {}


def material_nivel(nombre, uv0, uv1):
    if nombre in MATS_NIVEL:
        return MATS_NIVEL[nombre]
    info = EST['materiales'].get(nombre)
    m = bpy.data.materials.new('nivel_' + nombre)
    try:
        m.use_nodes = True
    except Exception:
        pass
    N = pintura.Nodos(m)
    u0 = N.nodo('ShaderNodeUVMap', uv_map=uv0)
    u1 = N.nodo('ShaderNodeUVMap', uv_map=uv1)
    if info:
        img = bpy.data.images.load(os.path.join(RAIZ, 'public', 'nivel', info['color']), check_existing=True)
        col = N.imagen(img, u0.outputs['UV']).outputs['Color']
        emis = info.get('emisivo', [0, 0, 0])
    else:
        col, emis = N.rgb((0.2, 0.2, 0.2)), [0, 0, 0]
    lm = N.imagen(LM, u1.outputs['UV'], 'EXTEND').outputs['Color']
    g = N.nodo('ShaderNodeGamma')
    N._con(g.inputs['Color'], lm)
    g.inputs['Gamma'].default_value = 2.2
    luz = N.mezcla(1.0, col, g.outputs[0], 'RGBA')
    luz.node.blend_type = 'MULTIPLY'
    em = N.nodo('ShaderNodeEmission')
    N._con(em.inputs['Color'], luz)
    em.inputs['Strength'].default_value = K_LM
    em2 = N.nodo('ShaderNodeEmission')
    N._con(em2.inputs['Color'], col)
    em2.inputs['Strength'].default_value = max(emis) if max(emis) > 0 else 0.0
    tint = tuple(c / max(emis) for c in emis) if max(emis) > 0 else (0, 0, 0)
    em2.inputs['Color'].default_value = (0, 0, 0, 1)
    if max(emis) > 0:
        mul = N.mezcla(1.0, col, tint, 'RGBA')
        mul.node.blend_type = 'MULTIPLY'
        N._con(em2.inputs['Color'], mul)
    add = N.nodo('ShaderNodeAddShader')
    N.nt.links.new(em.outputs[0], add.inputs[0])
    N.nt.links.new(em2.outputs[0], add.inputs[1])
    N.nt.links.new(add.outputs[0], N.salida.inputs['Surface'])
    MATS_NIVEL[nombre] = m
    return m


for o in NIVEL:
    uvs = [u.name for u in o.data.uv_layers]
    for slot in o.material_slots:
        base = slot.material.name.split('.')[0] if slot.material else 'fondo'
        slot.material = material_nivel(base, uvs[0], uvs[1] if len(uvs) > 1 else uvs[0])
    o.visible_diffuse = o.visible_glossy = o.visible_shadow = o.visible_transmission = o.visible_volume_scatter = False
log('nivel importado:', len(NIVEL), 'mallas,', len(MATS_NIVEL), 'materiales')

# sombra de contacto falsa (mancha) bajo el dron, como la que pondrá el juego
bm_ = __import__('bmesh').new()
__import__('bmesh').ops.create_circle(bm_, cap_ends=True, radius=0.42, segments=32)
me_ = bpy.data.meshes.new('mancha')
bm_.to_mesh(me_)
bm_.free()
mancha = bpy.data.objects.new('mancha', me_)
sc.collection.objects.link(mancha)
mancha.parent = RAIZ_OB
mancha.location = (0, 0, 0.003)
mm = bpy.data.materials.new('mancha')
try:
    mm.use_nodes = True
except Exception:
    pass
N = pintura.Nodos(mm)
tc = N.nodo('ShaderNodeTexCoord')
dist = N.vmath('LENGTH', N.vmath('MULTIPLY', tc.outputs['Object'], (1.0, 0.8, 1.0)))
alfa = N.math('MULTIPLY', N.suave(dist, 0.40, 0.08), 0.75)
mezcla = N.nodo('ShaderNodeMixShader')
N._con(mezcla.inputs[0], alfa)
tr = N.nodo('ShaderNodeBsdfTransparent')
negro = N.nodo('ShaderNodeEmission')
negro.inputs['Color'].default_value = (0, 0, 0, 1)
N.nt.links.new(tr.outputs[0], mezcla.inputs[1])
N.nt.links.new(negro.outputs[0], mezcla.inputs[2])
N.nt.links.new(mezcla.outputs[0], N.salida.inputs['Surface'])
me_.materials.append(mm)
mancha.visible_diffuse = mancha.visible_glossy = mancha.visible_shadow = mancha.visible_transmission = False

sonda('sonda1.webp')
WN.nt.links.remove(mx.inputs[0].links[0])
mx.inputs[0].default_value = 0.0            # todos los rayos ven la sonda (la cámara ve el nivel delante)
# el dron en el pasillo (juego z = -9,5 -> Blender y = 9,5), girado hacia el jugador
Z_DRON = 9.5
RAIZ_OB.location = (0.0, Z_DRON, 0.0)
RAIZ_OB.rotation_euler = (0, 0, math.radians(180 - 22))
bpy.context.view_layer.update()
# ojos del jugador a 1,65 m y 4 m del dron, campo de visión del juego (90° horizontales)
render('pasillo', (0.0, Z_DRON - 4.0, 1.65), (0.0, Z_DRON, 0.25), fov=90, energia=0.0)
render('pasillo_cerca', (0.25, Z_DRON - 1.6, 1.65), (0.0, Z_DRON, 0.20), fov=90, energia=0.0)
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
requeridos = ['reptador', 'cuerpo', 'cabeza', 'brazo_i', 'brazo_d', 'testigo'] + \
    [f'pata{i}_{s}' for i in range(6) for s in ('coxa', 'femur', 'tibia')] + list(PUNTOS)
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
if mats != ['reptador']:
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
if datos['dimensiones']['alto'] > 0.45:
    errores.append(f'alto {datos["dimensiones"]["alto"]} m (> 0,45)')
_inv = RAIZ_OB.matrix_world.inverted()
cuerpo_radio = max(math.hypot(*(_inv @ PARTES[n].matrix_world @ v.co).xy) for n in ('cuerpo', 'cabeza', 'brazo_i', 'brazo_d')
                   for v in PARTES[n].data.vertices)
if cuerpo_radio > 0.30:
    errores.append(f'cuerpo, cabeza y brazos se salen del radio de 0,30 m ({cuerpo_radio:.3f})')
informe = dict(calidad=CALIDAD, segundos=round(time.time() - T0), tiempos=TIEMPOS, triangulos=datos['triangulos'],
               texturas_bytes=TAM_TEX, texturas_total=sum(TAM_TEX.values()), glb_bytes=os.path.getsize(GLB),
               ocupacion_uv=round(OCUPACION, 3), texeles_mm_visibles=round(DENSIDAD, 2), dimensiones=datos['dimensiones'],
               radio_cuerpo_cabeza_brazos=round(cuerpo_radio, 3), mallas=len(PARTES), errores=errores)
json.dump(informe, open(os.path.join(PRUEBA, 'informe.json'), 'w'), indent=1, ensure_ascii=False)
log('informe', informe)
if os.environ.get('DERIVA_GUARDAR_BLEND') == '1':
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(CACHE, 'reptador.blend'))
if errores:
    log('COMPROBACIÓN FALLIDA:', errores)
    sys.exit(1)
log('terminado')
