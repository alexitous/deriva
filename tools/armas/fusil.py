"""Genera el fusil de pulsos PR-7 en primera persona: GLB, atlas PBR, JSON y renders de prueba.

    nice blender -b -P tools/armas/fusil.py                 # calidad final
    nice blender -b -P tools/armas/fusil.py -- prueba       # rápida (atlas a la mitad, pocas muestras)

Pasos: rótulos (rotulos.py con el python3 del sistema) → geometría (forma.py) → UV en un atlas común →
horneado en Cycles (AO, cantos, color, rugosidad, metal, emisión, normales) → texturas WebP →
material final → GLB sin imágenes → fusil.json → renders de prueba → comprobación del GLB.
"""
import bpy
import json, math, os, struct, subprocess, sys, time
import numpy as np
from mathutils import Vector, Matrix

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, '..', '..'))
sys.path.insert(0, AQUI)
for m in ('geo', 'forma', 'sombreado'):
    sys.modules.pop(m, None)
import geo          # noqa: E402
import forma        # noqa: E402
import sombreado    # noqa: E402

PUB = os.path.join(RAIZ, 'public', 'armas')
TEX = os.path.join(PUB, 'tex')
CACHE = os.path.join(AQUI, '.cache')
PRUEBA = os.path.join(AQUI, 'prueba')
for d in (PUB, TEX, CACHE, PRUEBA):
    os.makedirs(d, exist_ok=True)

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
CALIDAD = (ARGS[0] if ARGS else os.environ.get('DERIVA_CALIDAD', 'final')).lower()
Q = {
    'prueba': dict(atlas=1024, ao=32, borde=4, canal=1, normal=4, render=24, res=(960, 540)),
    'final': dict(atlas=2048, ao=128, borde=16, canal=4, normal=16, render=128, res=(1600, 900)),
}[CALIDAD]
ATLAS = Q['atlas']              # color y bake intermedio
LADO_NOR = ATLAS // 2           # normales y mapa empaquetado: 1024 en final
HILOS = int(os.environ.get('DERIVA_HILOS', '3'))
T0 = time.time()
TIEMPOS = {}


def log(*a):
    print(f'[fusil {time.time() - T0:6.0f}s]', *a, flush=True)


def marca(nombre):
    TIEMPOS[nombre] = round(time.time() - T0)


log('calidad', CALIDAD, Q, 'hilos', HILOS)

# ------------------------------------------------------------------------------------------- rótulos


def python_con_pil():
    cands = [os.environ.get('DERIVA_PYTHON')] + [os.path.join(d, 'python3') for d in os.environ.get('PATH', '').split(os.pathsep)]
    for c in cands:
        if c and os.path.exists(c):
            r = subprocess.run([c, '-c', "from PIL import features; assert features.check('webp')"], capture_output=True)
            if r.returncode == 0:
                return c
    raise RuntimeError('No hay un python3 con Pillow en el PATH; indica uno con DERIVA_PYTHON')


DIR_ROT = os.path.join(CACHE, 'rotulos')
subprocess.run([python_con_pil(), os.path.join(AQUI, 'rotulos.py'), DIR_ROT], check=True)
INFO_ROT = json.load(open(os.path.join(DIR_ROT, 'rotulos.json')))

# ------------------------------------------------------------------------------------------- geometría
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
geo.MATERIALES.clear()
PIEZAS = forma.construir()
PARTES = {}
for nombre, lista in PIEZAS.items():
    PARTES[nombre] = geo.unir(nombre, lista) if len(lista) > 1 else lista[0]
    PARTES[nombre].name = nombre
    PARTES[nombre].data.name = nombre
TRIS = {n: geo.triangulos(o) for n, o in PARTES.items()}
log('geometría: triángulos', TRIS, 'total', sum(TRIS.values()))
OPACOS = [PARTES[n] for n in ('cuerpo', 'cargador', 'palanca', 'gatillo')]
marca('geometria')

# ------------------------------------------------------------------------------------------- UV


def seleccionar(objs, activo=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = activo or objs[0]


# Densidad de téxeles por tipo de cara: lo que el jugador ve (lado izquierdo, arriba, atrás) a tope, lo que mira
# hacia el otro lado a la mitad y lo enterrado dentro de otra pieza casi nada.
OJO = Vector((-0.40, -0.60, 0.70)).normalized()     # dirección media del arma al ojo en primera persona
PESOS = (1.0, 0.55, 0.12)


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
            loc, nh, idx, dist = arbol.ray_cast(c + n * 0.00005, n, 0.08)
            if loc is not None and nh.dot(n) > 0.05:
                g.append(2)                       # dentro de otro sólido
            elif n.dot(OJO) > -0.2:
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


def desplegar(objs, margen, ponderar=True):
    G = pesos_caras(objs) if ponderar else {o.name: [0] * len(o.data.polygons) for o in objs}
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
        f = peso / math.sqrt(auv / a3)          # densidad relativa = peso (en unidades de UV por metro)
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


for o in OPACOS + [PARTES['cristal']]:
    while len(o.data.uv_layers):
        o.data.uv_layers.remove(o.data.uv_layers[0])
    o.data.uv_layers.new(name='UVMap')
GRUPOS = desplegar(OPACOS, 0.0012)
desplegar([PARTES['cristal']], 0.01, False)
log('caras por grupo (visible, de espaldas, enterrada):', GRUPOS)


def ocupacion():
    """Fracción del atlas cubierta por las islas (estimada por el área UV)."""
    G = {o.name: [0] * len(o.data.polygons) for o in OPACOS}
    return area_uv(OPACOS, 0, G)[1]


for o in PARTES.values():
    # los n-gonos se triangulan tras desplegar (MikkTSpace del bake y del exportador necesita triángulos o cuadriláteros)
    t = o.modifiers.new('tri', 'TRIANGULATE')
    t.min_vertices = 5
    t.ngon_method = 'BEAUTY'
    t.keep_custom_normals = True
    geo.aplicar(o)
OCUPACION = ocupacion()
# densidad en las caras visibles: área UV / área 3D de una cara grande del costado izquierdo
_c = PARTES['cuerpo']
_p = max((p for p in _c.data.polygons if p.normal.x < -0.95 and p.center.y > 0.0 and p.center.z > 0.06), key=lambda p: p.area)
_uv = [_c.data.uv_layers[0].data[i].uv for i in _p.loop_indices]
_auv = sum(abs((_uv[i] - _uv[0]).cross(_uv[i + 1] - _uv[0])) / 2 for i in range(1, len(_uv) - 1))
DENSIDAD = ATLAS * math.sqrt(_auv / _p.area) / 1000.0     # téxeles por milímetro en el atlas de color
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
world.light_settings.distance = 0.035        # alcance de la AO horneada (m)
PARTES['cristal'].hide_render = True

MASCARAS = sombreado.cargar_mascaras(DIR_ROT, INFO_ROT)
MATS = dict(geo.MATERIALES)
HORNO = sombreado.Horno(MATS, MASCARAS, forma.ROTULOS)
bk = sc.render.bake
bk.margin = max(4, ATLAS // 256)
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
    seleccionar(OPACOS)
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
    # la emisión sin margen: si no, el verde de los indicadores sangra a las islas vecinas
    bk.margin = 0 if canal == 'emision' else max(4, ATLAS // 256)
    CANALES[canal] = hornear(canal, 'EMIT', Q['canal'], imagen(canal, ATLAS))
bk.margin = max(4, ATLAS // 256)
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
    """Media por bloques f × f."""
    if f == 1:
        return a
    h, w, c = a.shape
    return a.reshape(h // f, f, w // f, f, c).mean(axis=(1, 3))


arriba = lambda a: a[::-1]       # noqa: E731  las imágenes de Blender tienen la fila 0 abajo
F = ATLAS // LADO_NOR
COLOR8 = u8(srgb(arriba(CANALES['color'])))
a_webp(COLOR8, os.path.join(TEX, 'fusil_col.webp'), 90)
orm = np.stack([AO[..., 0], CANALES['rug'][..., 0], CANALES['metal'][..., 0]], axis=-1)
ORM8 = u8(reducir(arriba(orm), F))
a_webp(ORM8, os.path.join(TEX, 'fusil_orm.webp'), 90)
nor = reducir(arriba(NORMAL), F) * 2.0 - 1.0
nor /= np.maximum(np.linalg.norm(nor, axis=-1, keepdims=True), 1e-6)
NOR8 = u8(nor * 0.5 + 0.5)
a_webp(NOR8, os.path.join(TEX, 'fusil_nor.webp'), 92)
emi = reducir(arriba(CANALES['emision']), F)
EMI8 = u8(srgb(emi))
a_webp(EMI8, os.path.join(TEX, 'fusil_emi.webp'), 92)
TAM_TEX = {f: os.path.getsize(os.path.join(TEX, f)) for f in sorted(os.listdir(TEX))}
log('texturas:', {k: f'{v // 1024} KB' for k, v in TAM_TEX.items()}, 'total', sum(TAM_TEX.values()) // 1024, 'KB')
# hoja de contactos para revisar el atlas
a_webp(np.concatenate([reducir(COLOR8.astype(np.float32), F).astype(np.uint8), NOR8, ORM8,
                       u8(np.clip(emi * 4, 0, 1))], axis=1), os.path.join(PRUEBA, 'atlas.webp'), 85)
a_webp(u8(np.repeat(arriba(BORDE)[..., :1], 3, axis=2)), os.path.join(CACHE, 'borde.webp'), 85)
marca('texturas')

# ------------------------------------------------------------------------------------------- material final
NOMBRES_TEX = dict(color='tex/fusil_col.webp', normal='tex/fusil_nor.webp', orm='tex/fusil_orm.webp',
                   emisivo='tex/fusil_emi.webp')
CRISTAL = dict(color=[0.80, 0.93, 0.90], opacidad=0.16, rugosidad=0.04, metal=0.0, ior=1.52)


def material_final():
    m = bpy.data.materials.new('fusil')
    try:
        m.use_nodes = True
    except Exception:
        pass
    N = sombreado.Nodos(m)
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
    bsdf.inputs['Emission Strength'].default_value = sombreado.INTENSIDAD_EMISIVA
    return m


def material_cristal():
    m = bpy.data.materials.new('cristal')
    try:
        m.use_nodes = True
    except Exception:
        pass
    N = sombreado.Nodos(m)
    bsdf = N.nodo('ShaderNodeBsdfPrincipled')
    N.nt.links.new(bsdf.outputs[0], N.salida.inputs['Surface'])
    bsdf.inputs['Base Color'].default_value = tuple(CRISTAL['color']) + (1,)
    bsdf.inputs['Roughness'].default_value = CRISTAL['rugosidad']
    bsdf.inputs['Metallic'].default_value = 0.0
    bsdf.inputs['IOR'].default_value = CRISTAL['ior']
    bsdf.inputs['Transmission Weight'].default_value = 1.0
    try:
        m.surface_render_method = 'BLENDED'
    except Exception:
        pass
    return m


for _m in list(geo.MATERIALES.values()):     # materiales de zona: ya están horneados
    bpy.data.materials.remove(_m)
MAT_FUSIL, MAT_CRISTAL = material_final(), material_cristal()
for o in OPACOS:
    o.data.materials.clear()
    o.data.materials.append(MAT_FUSIL)
    for p in o.data.polygons:
        p.material_index = 0
cr = PARTES['cristal']
cr.data.materials.clear()
cr.data.materials.append(MAT_CRISTAL)
cr.hide_render = False

# UV de la pantalla de munición (convención glTF: v hacia abajo) para que la vista pueda pintar encima
cu = PARTES['cuerpo']
_pz = [p for p in cu.data.polygons if len(p.vertices) == 4 and abs(p.area - forma.PANTALLA['ancho'] * forma.PANTALLA['alto']) < 1e-6
       and p.normal.dot(forma.PANTALLA['n']) > 0.99]
assert len(_pz) == 1, f'no encuentro la cara de la pantalla ({len(_pz)})'
ESQ_PANTALLA = {}
for li in _pz[0].loop_indices:
    v = cu.data.vertices[cu.data.loops[li].vertex_index].co - forma.PANTALLA['c']
    clave = ('abajo' if v.dot(forma.PANTALLA['u']) < 0 else 'arriba') + '_' + ('izq' if v.dot(forma.PANTALLA['r']) < 0 else 'der')
    uv = cu.data.uv_layers[0].data[li].uv
    ESQ_PANTALLA[clave] = [round(uv.x, 5), round(1.0 - uv.y, 5)]

# cristal dentro del cuerpo (segunda primitiva de la misma malla)
CUERPO = geo.unir('cuerpo', [cu, cr])
PARTES['cuerpo'] = CUERPO
del PARTES['cristal']

# ------------------------------------------------------------------------------------------- jerarquía
MANO = Vector(forma.MANO)
PIVOTES = dict(cuerpo=MANO, cargador=Vector(forma.TOPE_CARGADOR), palanca=Vector(forma.PIVOTE_PALANCA),
               gatillo=Vector(forma.PIVOTE_GATILLO))
RAIZ_OB = bpy.data.objects.new('fusil', None)
sc.collection.objects.link(RAIZ_OB)
for n, o in PARTES.items():
    piv = PIVOTES[n] - MANO
    o.data.transform(Matrix.Translation(-MANO - piv))
    o.data.update()
    o.location = piv
    o.parent = RAIZ_OB
PUNTOS = dict(boca=Vector(forma.BOCA) - MANO, mira=Vector(forma.MIRA) - MANO, mano=Vector((0, 0, 0)))
for n, p in PUNTOS.items():
    e = bpy.data.objects.new(n, None)
    e.empty_display_size = 0.01
    e.location = p
    e.parent = RAIZ_OB
    sc.collection.objects.link(e)


def juego(v):
    """Blender (X, Y adelante, Z arriba) -> juego/glTF (x, y arriba, z; cañón hacia -z)."""
    return [round(float(v[0]), 4), round(float(v[2]), 4), round(float(-v[1]), 4)]


# ------------------------------------------------------------------------------------------- GLB
GLB = os.path.join(PUB, 'fusil.glb')
seleccionar([RAIZ_OB] + list(RAIZ_OB.children), RAIZ_OB)
bpy.ops.export_scene.gltf(filepath=GLB, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
                          export_materials='EXPORT', export_image_format='NONE', export_texcoords=True,
                          export_normals=True, export_tangents=True, export_vertex_color='NONE',
                          export_cameras=False, export_lights=False, export_extras=False)
log('GLB:', GLB, os.path.getsize(GLB) // 1024, 'KB')
marca('glb')

# ------------------------------------------------------------------------------------------- JSON
bb = [Vector((1e9,) * 3), Vector((-1e9,) * 3)]
for o in PARTES.values():
    for v in o.data.vertices:
        w = o.location + v.co
        bb = [Vector(map(min, bb[0], w)), Vector(map(max, bb[1], w))]
TRIS_FINAL = {n: geo.triangulos(o) for n, o in PARTES.items()}
datos = {
    'version': 1,
    'nombre': 'Fusil de fusión M74-A Cerbero',
    'modelo': 'fusil.glb',
    'notas': ('Metros a escala real. Ejes del juego: cañón hacia -z, arriba +y, origen en la empuñadura (= punto mano). '
              'El GLB no lleva imágenes: el material "fusil" se monta con las texturas de abajo (flipY = false, UV0). '
              'orm: R oclusión, G rugosidad, B metal (convención glTF; aoMap usa también UV0). '
              'Normales OpenGL (verde arriba), tangentes incluidas en el GLB. '
              'emisivo en sRGB; emisión lineal = textura × intensidad_emisiva. '
              'Las posiciones de partes y puntos son relativas al nodo raíz "fusil".'),
    'largo_m': round(bb[1].y - bb[0].y, 3),
    'caja': dict(min=juego(Vector((bb[0].x, bb[1].y, bb[0].z))), max=juego(Vector((bb[1].x, bb[0].y, bb[1].z)))),
    'triangulos': dict(TRIS_FINAL, total=sum(TRIS_FINAL.values())),
    'partes': {
        'cuerpo': dict(nodo='cuerpo', pivote=juego(PARTES['cuerpo'].location), materiales=['fusil', 'cristal']),
        'cargador': dict(nodo='cargador', pivote=juego(PARTES['cargador'].location), extraccion=[0, -0.975, -0.22],
                         recorrido_m=0.17, nota='pivote en la boca del pozo; se saca hacia abajo'),
        'palanca': dict(nodo='palanca', pivote=juego(PARTES['palanca'].location), eje=[0, 0, 1], recorrido_m=0.022,
                        nota='desliza hacia atrás (+z) por la ranura del costado izquierdo'),
        'gatillo': dict(nodo='gatillo', pivote=juego(PARTES['gatillo'].location), eje=[1, 0, 0], giro_grados=-14,
                        nota='gira alrededor de x; con ángulo negativo la uña va hacia atrás (+z)'),
    },
    'puntos': {n: juego(p) for n, p in PUNTOS.items()},
    'materiales': {
        'fusil': dict(NOMBRES_TEX, canales_orm=dict(r='oclusion', g='rugosidad', b='metal'),
                      intensidad_emisiva=sombreado.INTENSIDAD_EMISIVA, tam_color=ATLAS, tam_normal=LADO_NOR),
        'cristal': dict(CRISTAL, nota='transparente, sin texturas; la retícula la dibuja el juego en el punto mira'),
    },
    'pantalla': dict(uv=ESQ_PANTALLA, digitos_horneados='45', color_emision=list(sombreado.AMBAR),
                     nota='esquinas de la pantalla en UV0 (glTF); se puede pintar encima un CanvasTexture'),
}
with open(os.path.join(PUB, 'fusil.json'), 'w') as f:
    json.dump(datos, f, indent=2, ensure_ascii=False)
    f.write('\n')
log('JSON escrito')

# ------------------------------------------------------------------------------------------- renders
EST = json.load(open(os.path.join(RAIZ, 'src', 'nivel', 'estacion.json')))
K_SONDA = EST['lightmap']['k']
cy.use_denoising = True
try:
    cy.denoiser = 'OPENIMAGEDENOISE'
except Exception:
    pass
cy.max_bounces, cy.diffuse_bounces, cy.glossy_bounces, cy.transmission_bounces = 8, 3, 4, 6
sc.view_settings.view_transform = 'AgX'
sc.view_settings.exposure = float(os.environ.get('DERIVA_EXPOSICION', '0.0'))
sc.render.resolution_x, sc.render.resolution_y = Q['res']
sc.render.resolution_percentage = 100
ims = sc.render.image_settings
ims.file_format, ims.color_depth, ims.color_mode = 'PNG', '8', 'RGB'

# entorno: panorama de la sonda del módulo central (luz oscura de la estación), decodificado como el lightmap
mundo = bpy.data.worlds.new('estacion')
sc.world = mundo
try:
    mundo.use_nodes = True
except Exception:
    pass
WN = sombreado.Nodos.__new__(sombreado.Nodos)
WN.nt = mundo.node_tree
WN.nt.nodes.clear()
WN.salida = WN.nt.nodes.new('ShaderNodeOutputWorld')
envn = WN.nodo('ShaderNodeTexEnvironment')
envn.image = bpy.data.images.load(os.path.join(RAIZ, 'public', 'nivel', 'sonda0.webp'))
envn.image.colorspace_settings.name = 'Non-Color'
gam = WN.nodo('ShaderNodeGamma')
WN.nt.links.new(envn.outputs['Color'], gam.inputs['Color'])
gam.inputs['Gamma'].default_value = 2.2
fondo = WN.nodo('ShaderNodeBackground')
WN.nt.links.new(gam.outputs[0], fondo.inputs['Color'])
fondo.inputs['Strength'].default_value = K_SONDA
oscuro = WN.nodo('ShaderNodeBackground')
oscuro.inputs['Color'].default_value = (0.012, 0.013, 0.015, 1)
lp = WN.nodo('ShaderNodeLightPath')
mx = WN.nodo('ShaderNodeMixShader')
WN.nt.links.new(fondo.outputs[0], mx.inputs[1])
WN.nt.links.new(oscuro.outputs[0], mx.inputs[2])
FONDO_FAC = mx.inputs[0]
WN.nt.links.new(mx.outputs[0], WN.salida.inputs['Surface'])

# luz de relleno (área fría, arriba a la izquierda y algo por delante del jugador)
ld = bpy.data.lights.new('relleno', 'AREA')
ld.size = 0.6
ld.energy = 10.0
ld.color = (0.80, 0.88, 1.0)
lo_ = bpy.data.objects.new('relleno', ld)
sc.collection.objects.link(lo_)


def colocar(ob, pos, mira):
    ob.location = pos
    ob.rotation_euler = (Vector(mira) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()


def render(nombre, ojo, mira, fov=None, lente=None, fondo_estacion=False, relleno=None):
    """ojo y mira en coordenadas de construcción (se restan las de la mano)."""
    ojo, mira = Vector(ojo) - MANO, Vector(mira) - MANO
    cd = bpy.data.cameras.new(nombre)
    co = bpy.data.objects.new(nombre, cd)
    sc.collection.objects.link(co)
    colocar(co, ojo, mira)
    cd.clip_start = 0.01
    if fov:
        cd.lens_unit = 'FOV'
        cd.sensor_fit = 'HORIZONTAL'
        cd.angle = math.radians(fov)
    else:
        cd.lens = lente
    sc.camera = co
    # el mundo se ve detrás solo en la vista de primera persona; en el resto, fondo oscuro neutro
    if fondo_estacion:
        WN.nt.links.new(lp.outputs['Is Singular Ray'], FONDO_FAC)
        FONDO_FAC.default_value = 0.0
        for l in list(FONDO_FAC.links):
            WN.nt.links.remove(l)
    else:
        WN.nt.links.new(lp.outputs['Is Camera Ray'], FONDO_FAC)
    rp = Vector(relleno or (-0.6, -0.1, 0.5)) - MANO
    colocar(lo_, rp, Vector((0, 0.1, 0.05)) - MANO)
    sc.render.filepath = os.path.join(PRUEBA, f'{nombre}.png')
    cy.samples = Q['render']
    t = time.time()
    bpy.ops.render.render(write_still=True)
    log(f'render {nombre}: {time.time() - t:.0f} s')


# primera persona: unos 30 cm detrás y por encima de la empuñadura, a la izquierda (el arma va a la derecha),
# con el campo de visión del juego (90° horizontales)
render('primera_persona', (-0.115, -0.125, 0.215), (-0.05, 0.55, 0.045), fov=75, fondo_estacion=True,
       relleno=(-0.5, -0.3, 0.6))
render('tres_cuartos', (-0.78, -0.46, 0.40), (0.0, 0.17, 0.05), lente=50)
render('lateral', (-1.62, 0.175, 0.045), (0.0, 0.175, 0.045), lente=50, relleno=(-0.9, 0.2, 0.5))
render('cargador', (0.26, 0.40, -0.10), (0.0, 0.15, -0.02), lente=50, relleno=(0.5, 0.5, 0.1))
render('detalle_nucleo', (-0.30, 0.02, 0.16), (-0.02, 0.115, 0.07), lente=50, relleno=(-0.5, 0.0, 0.5))
marca('renders')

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
nodos = {nd.get('name'): nd for nd in g['nodes']}
for n in ('fusil', 'cuerpo', 'cargador', 'palanca', 'gatillo', 'boca', 'mira', 'mano'):
    if n not in nodos:
        errores.append(f'falta el nodo {n}')
if g.get('images'):
    errores.append('el GLB lleva imágenes incrustadas')
mats = sorted(m['name'] for m in g.get('materials', []))
if mats != ['cristal', 'fusil']:
    errores.append(f'materiales inesperados: {mats}')
for m in g['meshes']:
    for p in m['primitives']:
        for a in ('NORMAL', 'TEXCOORD_0', 'TANGENT'):
            if a not in p['attributes']:
                errores.append(f'{m["name"]}: falta {a}')
tot = datos['triangulos']['total']
if tot > 60000:
    errores.append(f'{tot} triángulos (> 60.000)')
if sum(TAM_TEX.values()) > 3 * 1024 * 1024:
    errores.append('texturas por encima de 3 MB')
if not 0.85 <= datos['largo_m'] <= 0.95:
    errores.append(f'largo {datos["largo_m"]} m')
informe = dict(calidad=CALIDAD, segundos=round(time.time() - T0), tiempos=TIEMPOS, triangulos=datos['triangulos'],
               texturas_bytes=TAM_TEX, glb_bytes=os.path.getsize(GLB), ocupacion_uv=round(OCUPACION, 3),
               texeles_mm_visibles=round(DENSIDAD, 2), largo_m=datos['largo_m'], puntos=datos['puntos'], errores=errores)
json.dump(informe, open(os.path.join(PRUEBA, 'informe.json'), 'w'), indent=1, ensure_ascii=False)
log('informe', informe)
if os.environ.get('DERIVA_GUARDAR_BLEND') == '1':
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(CACHE, 'fusil.blend'))
if errores:
    log('COMPROBACIÓN FALLIDA:', errores)
    sys.exit(1)
log('terminado')
