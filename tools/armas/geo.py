"""Primitivas de superficie dura para el fusil (se ejecuta dentro de Blender).

Coordenadas de Blender durante la construcción: X derecha, Y hacia la boca del cañón, Z arriba, en metros.
El exportador glTF (export_yup) las convierte en las del juego: x = X, y = Z, z = -Y (cañón hacia -z).

Cada pieza se hace con bmesh (extrusión de perfiles, torneado, cajas), se recorta con booleanas
exactas cuando hace falta y se bisela con un modificador Bevel por ángulo + normales ponderadas
(Weighted Normal), que es lo que da cantos redondeados con caras planas limpias.
"""
import math
import bpy
import bmesh
from mathutils import Vector, Matrix

ZONAS = ['polimero', 'pavonado', 'blindaje', 'acero', 'goma', 'emisivo', 'emisivo_rojo', 'cable_rojo', 'cable_azul', 'pantalla', 'cristal']
MATERIALES = {}   # nombre de zona -> material de Blender (los crea sombreado.py antes de construir)


def mat(zona):
    if zona not in MATERIALES:
        MATERIALES[zona] = bpy.data.materials.new(zona)
    return MATERIALES[zona]


def _obj(nombre, bm, zona):
    me = bpy.data.meshes.new(nombre)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(nombre, me)
    bpy.context.scene.collection.objects.link(ob)
    me.materials.append(mat(zona))
    for p in me.polygons:
        p.use_smooth = True
    return ob


def _P(eje, a, b, t):
    """Punto 3D a partir de coordenadas de perfil (a, b) y profundidad t a lo largo de `eje`."""
    if eje == 'x':      # perfil lateral (y, z)
        return (t, a, b)
    if eje == 'y':      # sección (x, z)
        return (a, t, b)
    return (a, b, t)    # planta (x, y)


def chaikin(pts, it=2, cerrado=True, fijos=()):
    """Suaviza un polígono cortando esquinas; los índices de `fijos` se conservan como esquina viva."""
    marcas = [i in fijos for i in range(len(pts))]
    for _ in range(it):
        n = len(pts)
        nuevo, nm = [], []
        for i in range(n if cerrado else n - 1):
            a, b = Vector(pts[i]), Vector(pts[(i + 1) % n])
            if marcas[i]:
                nuevo.append(tuple(a)); nm.append(True)
            nuevo.append(tuple(a * 0.75 + b * 0.25) if not marcas[i] else tuple(a * 0.9 + b * 0.1)); nm.append(False)
            nuevo.append(tuple(a * 0.25 + b * 0.75) if not marcas[(i + 1) % n] else tuple(a * 0.1 + b * 0.9)); nm.append(False)
        if not cerrado:
            nuevo = [pts[0]] + nuevo + [pts[-1]]
            nm = [marcas[0]] + nm + [marcas[-1]]
        pts, marcas = nuevo, nm
    return [tuple(p) for p in pts]


def arco(c, r, a0, a1, n):
    """Puntos de un arco (grados) alrededor de c en el plano del perfil."""
    return [(c[0] + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             c[1] + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def rect_redondo(a0, b0, a1, b1, r, n=3):
    """Rectángulo con esquinas redondeadas (perfil 2D), en sentido antihorario."""
    p = []
    p += arco((a1 - r, b0 + r), r, -90, 0, n)
    p += arco((a1 - r, b1 - r), r, 0, 90, n)
    p += arco((a0 + r, b1 - r), r, 90, 180, n)
    p += arco((a0 + r, b0 + r), r, 180, 270, n)
    return p


def extruir(nombre, pts, t0, t1, eje='x', zona='polimero'):
    """Prisma: polígono 2D (puede ser cóncavo) extruido entre t0 y t1 a lo largo de `eje`."""
    bm = bmesh.new()
    vs = [bm.verts.new(_P(eje, a, b, t0)) for a, b in pts]
    f = bm.faces.new(vs)
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    nv = [g for g in r['geom'] if isinstance(g, bmesh.types.BMVert)]
    d = _P(eje, 0, 0, t1 - t0)
    bmesh.ops.translate(bm, verts=nv, vec=d)
    return _obj(nombre, bm, zona)


def caja(nombre, x0, x1, y0, y1, z0, z1, zona='polimero'):
    return extruir(nombre, [(x0, z0), (x1, z0), (x1, z1), (x0, z1)], y0, y1, 'y', zona)


def tornear(nombre, perfil, centro, eje='y', n=24, zona='acero', ang0=0.0, cerrado=False):
    """Sólido de revolución. perfil: [(r, t)] en orden; si r = 0 en un extremo se cierra con tapa.
    centro: coordenadas del eje en las otras dos componentes (para eje 'y': (x, z))."""
    bm = bmesh.new()
    anillos = []
    for r, t in perfil:
        if r < 1e-7:
            anillos.append(None)
            continue
        anillo = []
        for i in range(n):
            a = ang0 + 2 * math.pi * i / n
            u, v = r * math.cos(a), r * math.sin(a)
            if eje == 'y':
                p = (centro[0] + u, t, centro[1] + v)
            elif eje == 'x':
                p = (t, centro[0] + u, centro[1] + v)
            else:
                p = (centro[0] + u, centro[1] + v, t)
            anillo.append(bm.verts.new(p))
        anillos.append(anillo)
    reales = [a for a in anillos if a is not None]
    pares = list(zip(reales, reales[1:])) + ([(reales[-1], reales[0])] if cerrado else [])
    for a, b in pares:
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new([a[i], a[j], b[j], b[i]])
    if anillos[0] is None:
        bm.faces.new(list(reversed(reales[0])))
    if anillos[-1] is None:
        bm.faces.new(reales[-1])
    return _obj(nombre, bm, zona)


def transformar(ob, rot=None, eje='X', piv=(0, 0, 0), mover=(0, 0, 0)):
    """Gira `rot` grados alrededor de un eje por el punto piv y luego traslada (horneado en la malla)."""
    m = Matrix.Translation(Vector(mover))
    if rot:
        m = m @ Matrix.Translation(Vector(piv)) @ Matrix.Rotation(math.radians(rot), 4, eje) @ Matrix.Translation(-Vector(piv))
    ob.data.transform(m)
    ob.data.update()
    return ob


def aplicar(ob):
    """Aplica todos los modificadores (sin operadores, a través del depsgraph)."""
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    viejo = ob.data
    ob.modifiers.clear()
    ob.data = me
    me.name = ob.name
    if viejo.users == 0:
        bpy.data.meshes.remove(viejo)
    return ob


def booleana(ob, cortadores, op='DIFFERENCE'):
    """Recorta ob con uno o varios cortadores (que se borran). Solver exacto."""
    if not isinstance(cortadores, (list, tuple)):
        cortadores = [cortadores]
    for c in cortadores:
        m = ob.modifiers.new('bool', 'BOOLEAN')
        m.operation = op
        m.solver = 'EXACT'
        m.object = c
        c.hide_render = True
        aplicar(ob)
        bpy.data.objects.remove(c)
    # la booleana copia los materiales del cortador: deja solo los del objeto original
    return ob


def biselar(ob, ancho=0.0009, seg=2, ang=32, normales=True):
    """Bisel en todos los cantos con ángulo mayor que `ang` y normales ponderadas por área."""
    for p in ob.data.polygons:
        p.use_smooth = True
    b = ob.modifiers.new('bisel', 'BEVEL')
    b.width = ancho
    b.segments = seg
    b.limit_method = 'ANGLE'
    b.angle_limit = math.radians(ang)
    b.use_clamp_overlap = True
    b.miter_outer = 'MITER_ARC'
    b.profile = 0.6 if seg > 1 else 0.5
    b.harden_normals = False
    if normales:
        w = ob.modifiers.new('normales', 'WEIGHTED_NORMAL')
        w.mode = 'FACE_AREA'
        w.weight = 80
        w.keep_sharp = True
        w.thresh = 0.01
    aplicar(ob)
    return ob


def unir(nombre, piezas):
    """Une varios objetos en uno (conserva materiales y normales personalizadas)."""
    piezas = [p for p in piezas if p is not None]
    base = piezas[0]
    with bpy.context.temp_override(active_object=base, selected_editable_objects=piezas, object=base):
        bpy.ops.object.join()
    base.name = nombre
    base.data.name = nombre
    return base


def zona_unica(ob, zona):
    """Fuerza toda la malla a una zona (tras booleanas que añaden materiales del cortador)."""
    ob.data.materials.clear()
    ob.data.materials.append(mat(zona))
    for p in ob.data.polygons:
        p.material_index = 0
    return ob


def triangulos(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def quad(nombre, pts, zona):
    """Una cara suelta (pantalla, cristal)."""
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(p) for p in pts])
    return _obj(nombre, bm, zona)


def caja_orientada(nombre, c, r, u, n, ar, au, n0, n1, zona):
    """Caja en el marco (r, u, n) centrada en c: r en ±ar, u en ±au, n entre n0 y n1."""
    c, r, u, n = Vector(c), Vector(r), Vector(u), Vector(n)
    bm = bmesh.new()
    vs = []
    for k in (n0, n1):
        for a, b in ((-ar, -au), (ar, -au), (ar, au), (-ar, au)):
            vs.append(bm.verts.new(c + r * a + u * b + n * k))
    for f in ((0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)):
        bm.faces.new([vs[i] for i in f])
    return _obj(nombre, bm, zona)
