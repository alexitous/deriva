"""Genera el nivel de DERIVA (módulo central + pasillo de Kepler-9) y todos los archivos del contrato.

    blender -b -P tools/nivel/generar.py                      # calidad final
    DERIVA_CALIDAD=prueba blender -b -P tools/nivel/generar.py  # rápida (lightmap 1024, pocas muestras)
    blender -b -P tools/nivel/generar.py -- prueba            # igual que la anterior

Pasos: texturas (texturas.py, con el python3 del sistema) → geometría (estacion.py) → UV1 empaquetada →
bake DIFFUSE (directa + indirecta, sin color) → denoise (OIDN del compositor) → lightmap.webp →
GLB solo geometría → estacion.json → sondas equirectangulares → renders de prueba → comprobar.py.
"""
import bpy
import math, json, os, sys, subprocess, time
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, '..', '..'))
sys.path.insert(0, AQUI)
import geo        # noqa: E402
import estacion   # noqa: E402

PUB = os.path.join(RAIZ, 'public', 'nivel')
CACHE = os.path.join(AQUI, '.cache')
PRUEBA = os.path.join(AQUI, 'prueba')
JSON_OUT = os.path.join(RAIZ, 'src', 'nivel', 'estacion.json')
for d in (PUB, CACHE, PRUEBA, os.path.dirname(JSON_OUT)):
    os.makedirs(d, exist_ok=True)

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
CALIDAD = (ARGS[0] if ARGS else os.environ.get('DERIVA_CALIDAD', 'final')).lower()
Q = {
    'prueba': dict(lm=1024, bake=48, sonda=32, render=48, res=(960, 540)),
    'final': dict(lm=2048, bake=256, sonda=128, render=128, res=(1280, 720)),
}[CALIDAD]
HILOS = int(os.environ.get('DERIVA_HILOS', '3'))      # hay otros agentes en la máquina: no más de 3
T0 = time.time()


def log(*a):
    print(f'[nivel {time.time() - T0:6.0f}s]', *a, flush=True)


log('calidad', CALIDAD, Q, 'hilos', HILOS)

# ---------------------------------------------------------------------------------------- materiales
# rugosidad, metal, emisivo (multiplicador lineal del color de la textura; 0 = no emite)
PARAM = {
    'suelo_metal': (0.45, 0.85, (0, 0, 0)),
    'pared_panel': (0.6, 0.0, (0, 0, 0)),
    'pared_baja': (0.7, 0.0, (0, 0, 0)),
    'estructura': (0.5, 0.7, (0, 0, 0)),
    'techo': (0.65, 0.0, (0, 0, 0)),
    'conducto': (0.45, 0.8, (0, 0, 0)),
    'tuberia': (0.5, 0.3, (0, 0, 0)),
    'puerta': (0.45, 0.2, (0, 0, 0)),
    'plastico': (0.55, 0.0, (0, 0, 0)),
    'fondo': (0.8, 0.0, (0, 0, 0)),
    'luz_techo': (0.5, 0.0, (11.0, 12.5, 14.0)),
    'luz_tenue': (0.5, 0.0, (2.4, 2.75, 3.1)),
    'luz_emergencia': (0.5, 0.0, (14.0, 14.0, 14.0)),
    'pantalla': (0.3, 0.0, (2.2, 2.2, 2.2)),
}
assert set(PARAM) == set(geo.MATS)
# emisores que solo se ven (cámara y reflejos) y no iluminan: la luz real sale de las luces de área
SOLO_VISTA = {'luz_techo', 'luz_tenue', 'luz_emergencia'}
LUZ_TECHO_W = 42.0                       # potencia de una luminaria encendida (W de Blender)
LUZ_TECHO_COL = (0.74, 0.86, 1.0)        # blanco frío
LUZ_EMERG_W = 30.0
LUZ_EMERG_COL = (1.0, 0.07, 0.04)

# ---------------------------------------------------------------------------------------- texturas


def python_con_pil():
    """Primer python3 (DERIVA_PYTHON o el PATH) que tenga Pillow con WebP; el de Blender no lo trae."""
    cands = [os.environ.get('DERIVA_PYTHON')] + [os.path.join(d, 'python3') for d in os.environ.get('PATH', '').split(os.pathsep)]
    vistos = set()
    for c in cands:
        if not c or c in vistos or not os.path.exists(c):
            continue
        vistos.add(c)
        r = subprocess.run([c, '-c', "from PIL import features; assert features.check('webp')"], capture_output=True)
        if r.returncode == 0:
            return c
    raise RuntimeError('No hay un python3 con Pillow (WebP) en el PATH; indica uno con DERIVA_PYTHON')


faltan = [m for m in geo.MATS for s in ('col', 'nor') if not os.path.exists(os.path.join(PUB, 'tex', f'{m}_{s}.webp'))]
if faltan or os.environ.get('DERIVA_TEXTURAS') == '1':
    py = python_con_pil()
    log('texturas: ejecutando texturas.py con', py)
    subprocess.run([py, os.path.join(AQUI, 'texturas.py')], check=True)

# ---------------------------------------------------------------------------------------- geometría
M, E = estacion.construir()
log('geometría: tris', M.triangulos(), 'caras', len(M.F), 'cartas', M.ncartas)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


def g2b(p):
    """juego (x, y, z; Y arriba) -> Blender (x, -z, y; Z arriba)."""
    return (p[0], -p[2], p[1])


me = bpy.data.meshes.new('estacion')
me.from_pydata([g2b(v) for v in M.V], [], M.F)
uv0 = me.uv_layers.new(name='UVMap')
k = 0
for f, u in zip(M.F, M.UV):
    for j in range(len(f)):
        uv0.data[k].uv = u[j]
        k += 1

# --- lightmap: una carta rectangular por cara (o por cilindro), empaquetadas en estantes.
LM = Q['lm']
PAD = 2   # téxeles de margen alrededor de cada carta (la mitad para cada vecina)
# peso de densidad por material: el fondo de las juntas, los emisivos y lo que hay bajo la rejilla
# casi no se ven en el lightmap; así quedan más téxeles para suelos, paredes y techo.
PESO = dict(fondo=0.35, luz_techo=0.25, luz_tenue=0.25, luz_emergencia=0.25, pantalla=0.25)
cartas, peso = {}, {}
for fi, (c, co) in enumerate(M.LM):
    r = cartas.setdefault(c, [1e9, 1e9, -1e9, -1e9])
    for u, v in co:
        r[0], r[1], r[2], r[3] = min(r[0], u), min(r[1], v), max(r[2], u), max(r[3], v)
    w = PESO.get(geo.MATS[M.FM[fi]], 1.0)
    if max(M.V[i].y for i in M.F[fi]) < -0.03:
        w = min(w, 0.5)
    peso[c] = max(peso.get(c, 0.0), w)


# cartas giradas 90°: el lado largo siempre en horizontal, para que los estantes no queden altos y vacíos
GIRO = {c for c, r in cartas.items() if (r[3] - r[1]) > (r[2] - r[0]) * 1.01}


def empaquetar(D):
    items = []
    for c, r in cartas.items():
        w = max(1, math.ceil((r[2] - r[0]) * D * peso[c])) + 2 * PAD
        h = max(1, math.ceil((r[3] - r[1]) * D * peso[c])) + 2 * PAD
        if c in GIRO:
            w, h = h, w
        items.append((h, w, c))
    items.sort(reverse=True)
    pos, x, y, fila = {}, 0, 0, 0
    for h, w, c in items:
        if w > LM:
            return None
        if x + w > LM:
            x, y, fila = 0, y + fila, 0
        pos[c] = (x, y, w, h)
        x += w
        fila = max(fila, h)
    return pos if y + fila <= LM else None


lo, hi = 1.0, 400.0
for _ in range(22):
    mid = (lo + hi) / 2
    if empaquetar(mid):
        lo = mid
    else:
        hi = mid
DENS = lo
POS = empaquetar(DENS)
log('lightmap: cartas', len(cartas), 'densidad', round(DENS, 1), 'téxeles/m', f'({LM}px)')
uv1 = me.uv_layers.new(name='LM')
k = 0
for c, co in M.LM:
    r = cartas[c]
    px, py, pw, ph = POS[c]
    for u, v in co:
        fu = (u - r[0]) / max(1e-6, r[2] - r[0])
        fv = (v - r[1]) / max(1e-6, r[3] - r[1])
        if c in GIRO:
            fu, fv = fv, fu
        uv1.data[k].uv = ((px + PAD + fu * (pw - 2 * PAD)) / LM, (py + PAD + fv * (ph - 2 * PAD)) / LM)
        k += 1

for p, smooth in zip(me.polygons, M.SMOOTH):
    p.use_smooth = smooth

# ---------------------------------------------------------------------------------------- materiales
IMG_LM = bpy.data.images.new('LM', LM, LM, alpha=False, float_buffer=True)
IMG_LM.colorspace_settings.name = 'Non-Color'
NODOS = {}


def material(nombre):
    rug, met, emi = PARAM[nombre]
    mat = bpy.data.materials.new(nombre)
    try:
        mat.use_nodes = True
    except Exception:
        pass
    nt = mat.node_tree
    b = nt.nodes.get('Principled BSDF') or nt.nodes.new('ShaderNodeBsdfPrincipled')
    out = nt.nodes.get('Material Output') or nt.nodes.new('ShaderNodeOutputMaterial')
    if not b.outputs[0].links:
        nt.links.new(b.outputs[0], out.inputs['Surface'])
    uvn = nt.nodes.new('ShaderNodeUVMap')
    uvn.uv_map = 'UVMap'
    col = nt.nodes.new('ShaderNodeTexImage')
    col.image = bpy.data.images.load(os.path.join(PUB, 'tex', f'{nombre}_col.webp'), check_existing=True)
    nt.links.new(uvn.outputs[0], col.inputs['Vector'])
    nt.links.new(col.outputs['Color'], b.inputs['Base Color'])
    nor = nt.nodes.new('ShaderNodeTexImage')
    nor.image = bpy.data.images.load(os.path.join(PUB, 'tex', f'{nombre}_nor.webp'), check_existing=True)
    nor.image.colorspace_settings.name = 'Non-Color'
    nt.links.new(uvn.outputs[0], nor.inputs['Vector'])
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nm.uv_map = 'UVMap'
    nt.links.new(nor.outputs['Color'], nm.inputs['Color'])
    b.inputs['Roughness'].default_value = rug
    b.inputs['Metallic'].default_value = met
    emis = None
    if any(emi):
        mul = nt.nodes.new('ShaderNodeVectorMath')
        mul.operation = 'MULTIPLY'
        nt.links.new(col.outputs['Color'], mul.inputs[0])
        mul.inputs[1].default_value = emi
        nt.links.new(mul.outputs[0], b.inputs['Emission Color'])
        emis = b.inputs['Emission Strength']
        if nombre in SOLO_VISTA:
            lp = nt.nodes.new('ShaderNodeLightPath')
            mx = nt.nodes.new('ShaderNodeMath')
            mx.operation = 'MAXIMUM'
            nt.links.new(lp.outputs['Is Camera Ray'], mx.inputs[0])
            nt.links.new(lp.outputs['Is Glossy Ray'], mx.inputs[1])
            nt.links.new(mx.outputs[0], emis)
        else:
            emis.default_value = 1.0
    # destino del bake (nodo activo, sin conectar)
    tb = nt.nodes.new('ShaderNodeTexImage')
    tb.image = IMG_LM
    nt.nodes.active = tb
    NODOS[nombre] = dict(nt=nt, b=b, nm=nm, col=col, met=met, rug=rug, out=out)
    return mat


def modo(m):
    """'render': PBR completo. 'bake': sin metal ni mapa de normales (el lightmap guarda irradiancia
    difusa; con metal = 1 Cycles no tendría componente difusa que hornear)."""
    for n, d in NODOS.items():
        nt, b = d['nt'], d['b']
        for l in list(b.inputs['Normal'].links):
            nt.links.remove(l)
        if m == 'render':
            nt.links.new(d['nm'].outputs['Normal'], b.inputs['Normal'])
            b.inputs['Metallic'].default_value = d['met']
            b.inputs['Roughness'].default_value = d['rug']
        else:
            b.inputs['Metallic'].default_value = 0.0
            b.inputs['Roughness'].default_value = 0.9


for n in geo.MATS:
    me.materials.append(material(n))
for p, mi in zip(me.polygons, M.FM):
    p.material_index = mi
OB = bpy.data.objects.new('estacion', me)
sc.collection.objects.link(OB)
bpy.context.view_layer.objects.active = OB
OB.select_set(True)
me.uv_layers.active = me.uv_layers['LM']          # destino del bake
me.uv_layers['UVMap'].active_render = True         # TEXCOORD_0 al exportar

# ---------------------------------------------------------------------------------------- luces
world = bpy.data.worlds.new('vacio')
sc.world = world
try:
    world.use_nodes = True
except Exception:
    pass
bg = world.node_tree.nodes.get('Background')
if bg:
    bg.inputs[0].default_value = (0, 0, 0, 1)
    bg.inputs[1].default_value = 0.0
for i, l in enumerate(E.luces):
    if l['tipo'] == 'techo':
        ld = bpy.data.lights.new(f'techo{i}', 'AREA')
        ld.shape = 'RECTANGLE'
        ld.size, ld.size_y = l['tam'][0], l['tam'][1]
        ld.energy = LUZ_TECHO_W * l['nivel']
        ld.color = LUZ_TECHO_COL
    else:
        ld = bpy.data.lights.new(f'emergencia{i}', 'POINT')
        ld.energy = LUZ_EMERG_W
        ld.color = LUZ_EMERG_COL
        ld.shadow_soft_size = 0.1
    lo_ = bpy.data.objects.new(ld.name, ld)
    lo_.location = g2b(l['pos'])          # las luces de área miran hacia -Z de Blender: hacia el suelo
    sc.collection.objects.link(lo_)

sc.render.engine = 'CYCLES'
cy = sc.cycles
cy.device = 'CPU'
sc.render.threads_mode = 'FIXED'
sc.render.threads = HILOS
cy.max_bounces = 8
cy.diffuse_bounces = 4
cy.glossy_bounces = 2
cy.transmission_bounces = 2
cy.sample_clamp_indirect = 8.0
try:
    cy.use_light_tree = True
except Exception:
    pass

# ---------------------------------------------------------------------------------------- bake


def denoise(arr):
    """OIDN del compositor sobre una imagen flotante (H, W, 3), filas de abajo arriba."""
    h, w = arr.shape[:2]
    src = bpy.data.images.new('dn_src', w, h, alpha=False, float_buffer=True)
    src.colorspace_settings.name = 'Non-Color'
    a4 = np.ones((h, w, 4), np.float32)
    a4[..., :3] = arr
    src.pixels.foreach_set(a4.ravel())
    ng = bpy.data.node_groups.new('dn', 'CompositorNodeTree')
    ng.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    ni = ng.nodes.new('CompositorNodeImage')
    ni.image = src
    nd = ng.nodes.new('CompositorNodeDenoise')
    try:
        nd.inputs['HDR'].default_value = True
    except Exception:
        pass
    no = ng.nodes.new('NodeGroupOutput')
    ng.links.new(ni.outputs[0], nd.inputs['Image'])
    ng.links.new(nd.outputs[0], no.inputs[0])
    prev = (sc.render.engine, sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage, sc.camera)
    old_ng = sc.compositing_node_group
    sc.compositing_node_group = ng
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
    if sc.camera is None:
        cam = bpy.data.objects.new('cam_dn', bpy.data.cameras.new('cam_dn'))
        sc.collection.objects.link(cam)
        sc.camera = cam
    ims = sc.render.image_settings
    ims.file_format, ims.color_depth = 'OPEN_EXR', '32'
    ruta = os.path.join(CACHE, 'denoise.exr')
    sc.render.filepath = ruta
    bpy.ops.render.render(write_still=True)
    r = bpy.data.images.load(ruta, check_existing=False)
    b = np.empty(w * h * 4, np.float32)
    r.pixels.foreach_get(b)
    bpy.data.images.remove(r)
    bpy.data.images.remove(src)
    sc.compositing_node_group = old_ng
    bpy.data.node_groups.remove(ng)
    sc.render.engine, sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage, sc.camera = prev
    return b.reshape(h, w, 4)[..., :3].copy()


def a_webp(arr8, ruta, calidad=92):
    """Guarda una imagen uint8 (H, W, 3), fila 0 arriba, en WebP con ffmpeg."""
    h, w = arr8.shape[:2]
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-i', '-',
                    '-c:v', 'libwebp', '-quality', str(calidad), '-compression_level', '6', ruta],
                   input=np.ascontiguousarray(arr8).tobytes(), check=True)


def codificar(rad, k):
    return (np.clip(rad / k, 0.0, 1.0) ** (1 / 2.2) * 255.0 + 0.5).astype(np.uint8)


modo('bake')
cy.samples = Q['bake']
bk = sc.render.bake
bk.use_pass_direct, bk.use_pass_indirect, bk.use_pass_color = True, True, False
bk.margin = PAD + 1
try:
    bk.margin_type = 'EXTEND'
except Exception:
    pass
log('bake: empieza', LM, 'px', Q['bake'], 'muestras')
bpy.ops.object.bake(type='DIFFUSE')
log('bake: hecho')
raw = np.empty(LM * LM * 4, np.float32)
IMG_LM.pixels.foreach_get(raw)
raw = raw.reshape(LM, LM, 4)[..., :3].copy()
den = denoise(raw)
den = np.maximum(den, 0.0)
IMG_LM.pixels.foreach_set(np.concatenate([den, np.ones((LM, LM, 1), np.float32)], axis=2).ravel())
np.save(os.path.join(CACHE, 'lm.npy'), den[::-1].astype(np.float32))      # fila 0 arriba
# máscara de téxeles cubiertos por cartas, para las estadísticas
mask = np.zeros((LM, LM), bool)
for c, (px, py, pw, ph) in POS.items():
    mask[py + PAD:py + ph - PAD, px + PAD:px + pw - PAD] = True
lum = den[mask].mean(axis=1)
p50, p99, p995 = (float(np.percentile(lum, q)) for q in (50, 99, 99.5))
K = float(round(min(16.0, max(1.0, p995 / 0.9)), 2))
log(f'lightmap: p50 {p50:.4f} p99 {p99:.4f} p99.5 {p995:.4f} -> k = {K}')
a_webp(codificar(den[::-1], K), os.path.join(PUB, 'lightmap.webp'), 90)
a_webp(codificar(raw[::-1], K), os.path.join(CACHE, 'lightmap_sin_denoise.webp'), 90)
modo('render')

# ---------------------------------------------------------------------------------------- GLB
bpy.ops.object.select_all(action='DESELECT')
OB.select_set(True)
bpy.context.view_layer.objects.active = OB
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=1e-5)
bpy.ops.mesh.separate(type='MATERIAL')
bpy.ops.object.mode_set(mode='OBJECT')
PARTES = []
for o in list(sc.objects):
    if o.type == 'MESH':
        nombre = o.data.materials[o.data.polygons[0].material_index].name if o.data.polygons else o.name
        # una malla por material: se queda solo con su material, en el hueco 0
        mt = bpy.data.materials[nombre]
        o.data.materials.clear()
        o.data.materials.append(mt)
        for pg in o.data.polygons:
            pg.material_index = 0
        o.name = nombre
        o.data.name = nombre
        PARTES.append(o)
for p in PARTES:
    p.data.uv_layers['UVMap'].active_render = True
    p.data.uv_layers.active = p.data.uv_layers['UVMap']
bpy.ops.object.select_all(action='DESELECT')
for p in PARTES:
    p.select_set(True)
bpy.context.view_layer.objects.active = PARTES[0]
glb = os.path.join(PUB, 'estacion.glb')
bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
                          export_materials='EXPORT', export_image_format='NONE', export_texcoords=True,
                          export_normals=True, export_tangents=False, export_vertex_color='NONE',
                          export_cameras=False, export_lights=False)
log('GLB:', glb, os.path.getsize(glb) // 1024, 'KB,', len(PARTES), 'mallas')

# ---------------------------------------------------------------------------------------- JSON


def r3(v):
    return [round(float(x), 3) for x in v]


luces_json = []
for l in E.luces:
    if l['tipo'] == 'techo':
        col = [c * l['nivel'] for c in LUZ_TECHO_COL]
    else:
        col = list(LUZ_EMERG_COL)
    luces_json.append(dict(pos=r3(l['pos']), color=r3(col), tipo=l['tipo']))
datos = {
    'version': 1,
    'notas': ('UV0 (TEXCOORD_0) ya viene dividida por tile (metros por repetición): no hay que reescalarla. '
              'emisivo multiplica el color de la textura (radiancia lineal). Panoramas de las sondas: '
              'equirectangulares, centro de la imagen = +x del juego, codificados como el lightmap con su k. '
              'yaw 0 mira hacia -z.'),
    'inicio': dict(pos=r3(E.inicio['pos']), yaw=E.inicio['yaw']),
    'limites': dict(min=r3(E.limites['min']), max=r3(E.limites['max'])),
    'colisiones': E.colisiones,
    'luces': luces_json,
    'sondas': [dict(pos=r3(s['pos']), archivo=s['archivo'], k=K) for s in E.sondas],
    'lightmap': dict(archivo='lightmap.webp', k=K),
    'materiales': {n: dict(color=f'tex/{n}_col.webp', normal=f'tex/{n}_nor.webp', rugosidad=PARAM[n][0], metal=PARAM[n][1],
                           tile=geo.TILE[n], emisivo=r3(PARAM[n][2])) for n in geo.MATS},
}
with open(JSON_OUT, 'w') as f:
    json.dump(datos, f, indent=2, ensure_ascii=False)
    f.write('\n')
log('JSON:', JSON_OUT)

# ---------------------------------------------------------------------------------------- vistas
# Las mallas ya están separadas; el lightmap horneado sigue en IMG_LM (denoised) para la vista de control.
sc.render.engine = 'CYCLES'
cy.use_denoising = True
try:
    cy.denoiser = 'OPENIMAGEDENOISE'
except Exception:
    pass
sc.view_settings.view_transform = 'AgX'
sc.view_settings.look = 'None'


def leer_exr(ruta):
    im = bpy.data.images.load(ruta, check_existing=False)
    w, h = im.size
    b = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(b)
    bpy.data.images.remove(im)
    return b.reshape(h, w, 4)[::-1, :, :3].copy()     # fila 0 arriba


def camara(nombre, ojo, mira=None, pano=False):
    cd = bpy.data.cameras.new(nombre)
    co = bpy.data.objects.new(nombre, cd)
    sc.collection.objects.link(co)
    co.location = g2b(ojo)
    if pano:
        cd.type = 'PANO'
        try:
            cd.panorama_type = 'EQUIRECTANGULAR'
        except Exception:
            cd.cycles.panorama_type = 'EQUIRECTANGULAR'
        co.rotation_euler = (math.pi / 2, 0.0, -math.pi / 2)    # mira hacia +x del juego (= +x de Blender)
    else:
        from mathutils import Vector
        d = Vector(g2b(mira)) - Vector(g2b(ojo))
        co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        cd.lens_unit = 'FOV'
        cd.angle = math.radians(75)
        cd.clip_start = 0.05
    sc.camera = co
    return co


# --- sondas: panoramas equirectangulares 1024 × 512 en Cycles, codificados como el lightmap
cy.samples = Q['sonda']
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = 1024, 512, 100
ims = sc.render.image_settings
for i, s in enumerate(E.sondas):
    camara(f'sonda{i}', s['pos'], pano=True)
    ims.file_format, ims.color_depth = 'OPEN_EXR', '32'
    ruta = os.path.join(CACHE, f'sonda{i}.exr')
    sc.render.filepath = ruta
    bpy.ops.render.render(write_still=True)
    a_webp(codificar(leer_exr(ruta), K), os.path.join(PUB, s['archivo']), 90)
    log('sonda', s['archivo'])

# --- renders de prueba a la altura de los ojos (luz real de Cycles, texturas y mapas de normales)
cy.samples = Q['render']
sc.render.resolution_x, sc.render.resolution_y = Q['res']
sc.view_settings.exposure = float(os.environ.get('DERIVA_EXPOSICION', '1.0'))
ims.file_format, ims.color_depth = 'PNG', '8'
ims.color_mode = 'RGB'
for nombre, ojo, mira in E.camaras:
    camara('cam_' + nombre, ojo, mira)
    sc.render.filepath = os.path.join(PRUEBA, f'{nombre}.png')
    bpy.ops.render.render(write_still=True)
    log('render', nombre)

# --- vista de control del lightmap: color de la textura × lightmap horneado (lo que verá el juego,
# sin reflejos), emisivos aparte, sin luces ni rebotes. Sirve para ver fugas, costuras y ruido.
for l in [o for o in sc.objects if o.type == 'LIGHT']:
    l.hide_render = True
for n, d in NODOS.items():
    nt, b = d['nt'], d['b']
    uvl = nt.nodes.new('ShaderNodeUVMap')
    uvl.uv_map = 'LM'
    tl = nt.nodes.new('ShaderNodeTexImage')
    tl.image = IMG_LM
    nt.links.new(uvl.outputs[0], tl.inputs['Vector'])
    mul = nt.nodes.new('ShaderNodeVectorMath')
    mul.operation = 'MULTIPLY'
    nt.links.new(d['col'].outputs['Color'], mul.inputs[0])
    nt.links.new(tl.outputs['Color'], mul.inputs[1])
    em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(mul.outputs[0], em.inputs['Color'])
    add = nt.nodes.new('ShaderNodeAddShader')
    nt.links.new(em.outputs[0], add.inputs[0])
    e2 = nt.nodes.new('ShaderNodeEmission')
    emi = PARAM[n][2]
    if any(emi):
        m2 = nt.nodes.new('ShaderNodeVectorMath')
        m2.operation = 'MULTIPLY'
        nt.links.new(d['col'].outputs['Color'], m2.inputs[0])
        m2.inputs[1].default_value = emi
        nt.links.new(m2.outputs[0], e2.inputs['Color'])
    else:
        e2.inputs['Strength'].default_value = 0.0
    nt.links.new(e2.outputs[0], add.inputs[1])
    nt.links.new(add.outputs[0], d['out'].inputs['Surface'])
cy.max_bounces = 0
cy.samples = 16
for nombre, ojo, mira in E.camaras:
    sc.camera = sc.objects['cam_' + nombre]
    sc.render.filepath = os.path.join(PRUEBA, f'lm_{nombre}.png')
    bpy.ops.render.render(write_still=True)
    log('control lightmap', nombre)
# vista previa del lightmap (lo mismo que lightmap.webp, en PNG pequeño para mirarlo)
prev = codificar(den[::-1], K)
a_webp(prev[::max(1, LM // 1024), ::max(1, LM // 1024)], os.path.join(PRUEBA, 'lightmap_vista.webp'), 85)

# ---------------------------------------------------------------------------------------- informe
informe = dict(calidad=CALIDAD, segundos=round(time.time() - T0), triangulos=M.triangulos(), cartas=len(cartas),
               densidad_texeles_m=round(DENS, 1), lightmap_px=LM, k=K, p50=p50, p99=p99,
               materiales=len(geo.MATS), colisiones=len(E.colisiones), luces=len(E.luces))
json.dump(informe, open(os.path.join(AQUI, 'prueba', 'informe.json'), 'w'), indent=1)
log('informe', informe)
if os.environ.get('DERIVA_GUARDAR_BLEND') == '1':
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(CACHE, 'estacion.blend'))
r = subprocess.run([python_con_pil(), os.path.join(AQUI, 'comprobar.py')])
if r.returncode != 0:
    log('COMPROBACIÓN FALLIDA')
    sys.exit(1)
log('terminado')
