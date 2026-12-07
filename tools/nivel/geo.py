"""Primitivas de geometría en coordenadas de juego (metros, Y arriba, sistema de three.js).

Todo lo que se emite acaba en listas planas (vértices, caras, UV0, material, carta de lightmap) que
generar.py convierte en una malla de Blender. No depende de bpy, solo de mathutils.

- UV0: proyección en caja según la normal, dividida por el tamaño de mosaico del material (TILE).
- Carta de lightmap: cada cara es su propia carta (sus coordenadas en metros dentro de su plano), salvo
  las superficies curvas (cilindros), que comparten una carta desenrollada.
"""
import math
import random
from mathutils import Vector

# tamaño en metros que cubre una repetición de la textura de cada material
# Los materiales de atlas (ATLAS) no se repiten: cada cara lleva UV explícitas dentro de una celda.
TILE = dict(
    suelo_metal=1.0, pared_panel=1.0, pared_baja=1.0, estructura=1.0, techo=1.2, conducto=0.9,
    tuberia=0.8, puerta=1.6, plastico=1.0, fondo=1.0, luz_techo=1.0, luz_tenue=1.0,
    luz_emergencia=1.0, pantalla=1.0, aviso=0.5, rotulos=1.0, metal_desnudo=0.6, goma=0.5,
    tira_luz=1.0,
)
MATS = list(TILE.keys())
ATLAS = {'pared_panel', 'pared_baja', 'rotulos', 'pantalla'}
BLANCO = (1.0, 1.0, 1.0)


def celda(n, i, j, margen=0.004):
    """Rectángulo UV (u0, v0, u1, v1) de la celda (i, j) de un atlas de n × n (j = 0 abajo)."""
    return (i / n + margen, j / n + margen, (i + 1) / n - margen, (j + 1) / n - margen)


def proyeccion(o, eu, ev, su, sv, rect):
    """Función punto → UV: proyecta sobre los ejes eu, ev desde o; [0, su] × [0, sv] cubre rect."""
    o, eu, ev = Vector(o), Vector(eu), Vector(ev)
    u0, v0, u1, v1 = rect

    def f(p):
        d = Vector(p) - o
        return (u0 + (u1 - u0) * d.dot(eu) / su, v0 + (v1 - v0) * d.dot(ev) / sv)
    return f


class Malla:
    def __init__(self, semilla=9):
        self.V, self.F, self.UV, self.FM, self.LM, self.SMOOTH, self.COL = [], [], [], [], [], [], []
        self.ncartas = 0
        self.tinte = BLANCO       # color de vértice (multiplica el albedo) de las caras que se emitan
        self.CANTO = []           # cara de bisel (para el desgaste de los cantos en suciedad.py)
        self._canto = False
        self.rnd = random.Random(semilla)

    def nueva_carta(self):
        self.ncartas += 1
        return self.ncartas

    # ------------------------------------------------------------------ cara básica
    def face(self, mat, pts, hint, uv=None, lm=None, off=(0.0, 0.0), smooth=False, rot=False, uvf=None):
        """Polígono convexo plano. Se orienta para que su normal apunte hacia `hint`.
        uvf: función punto → UV (atlas); tiene prioridad sobre la proyección en caja."""
        assert mat in TILE, mat
        pts = [Vector(p) for p in pts]
        if uvf is not None and uv is None:
            uv = [uvf(p) for p in pts]
        h = Vector(hint)
        n = (pts[1] - pts[0]).cross(pts[2] - pts[0])
        if n.length < 1e-10:
            return
        if n.dot(h) < 0:
            pts.reverse()
            uv = uv[::-1] if uv else None
            lm = (lm[0], lm[1][::-1]) if lm else None
        # caras que tocan el suelo mirando hacia abajo: nunca se ven
        if h.y < -0.9 and max(p.y for p in pts) < 0.002 and min(p.y for p in pts) > -0.002:
            return
        if uv is None:
            s = TILE[mat]
            nn = (pts[1] - pts[0]).cross(pts[2] - pts[0]).normalized()
            a = max(range(3), key=lambda i: abs(nn[i]))
            sg = 1 if nn[a] > 0 else -1
            if a == 0:
                uv = [(-sg * p.z, p.y) for p in pts]
            elif a == 2:
                uv = [(sg * p.x, p.y) for p in pts]
            else:
                uv = [(p.x, -sg * p.z) for p in pts]
            if rot:
                uv = [(v, -u) for u, v in uv]
            uv = [(u / s + off[0], v / s + off[1]) for u, v in uv]
        b = len(self.V)
        self.V.extend(pts)
        self.F.append(list(range(b, b + len(pts))))
        self.UV.append(uv)
        self.FM.append(MATS.index(mat))
        self.SMOOTH.append(smooth)
        self.COL.append(self.tinte)
        self.CANTO.append(self._canto)
        if lm is None:
            nn = (pts[1] - pts[0]).cross(pts[2] - pts[0]).normalized()
            # eje u de la carta: horizontal si se puede (texeles alineados con la geometría)
            up = Vector((0, 1, 0)) if abs(nn.y) < 0.9 else Vector((0, 0, 1))
            e = up.cross(nn).normalized()
            g = nn.cross(e)
            lm = (self.nueva_carta(), [((q - pts[0]).dot(e), (q - pts[0]).dot(g)) for q in pts])
        self.LM.append(lm)

    # ------------------------------------------------------------------ cajas y prismas
    def box(self, mat, x0, x1, y0, y1, z0, z1, skip='', off=None, rot=False, uvf=None, bisel=0.0):
        """Caja alineada a los ejes. skip: caras a omitir, p. ej. '-y+x'. bisel: chaflán de los cantos."""
        if bisel > 0:
            return self.bbox(mat, x0, x1, y0, y1, z0, z1, bisel, skip=skip, off=off, rot=rot, uvf=uvf)
        if off == 'rnd':
            off = (self.rnd.random(), self.rnd.random())
        off = off or (0.0, 0.0)
        c = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
             (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        for name, idx, h in (('+z', (4, 5, 6, 7), (0, 0, 1)), ('-z', (0, 1, 2, 3), (0, 0, -1)),
                             ('+x', (1, 5, 6, 2), (1, 0, 0)), ('-x', (0, 4, 7, 3), (-1, 0, 0)),
                             ('+y', (3, 2, 6, 7), (0, 1, 0)), ('-y', (0, 1, 5, 4), (0, -1, 0))):
            if name not in skip:
                self.face(mat, [c[i] for i in idx], h, off=off, rot=rot, uvf=uvf)

    def bbox(self, mat, x0, x1, y0, y1, z0, z1, c, skip='', off=None, rot=False, uvf=None):
        """Caja con los cantos achaflanados a 45° (c metros). Las caras de `skip` quedan abiertas y sus
        cantos sin chaflán (la caja se apoya ahí en otra superficie), así que no hay rendijas."""
        if off == 'rnd':
            off = (self.rnd.random(), self.rnd.random())
        off = off or (0.0, 0.0)
        lo, hi = [x0, y0, z0], [x1, y1, z1]
        c = min(c, 0.3 * min(hi[i] - lo[i] for i in range(3)))
        if c < 0.0015:
            return self.box(mat, x0, x1, y0, y1, z0, z1, skip=skip, off=off, rot=rot, uvf=uvf)
        abierta = {(a, s): (('+' if s > 0 else '-') + 'xyz'[a]) in skip for a in range(3) for s in (-1, 1)}

        def plano(a, s):
            return hi[a] if s > 0 else lo[a]

        def dentro(a, s):
            return hi[a] - c if s > 0 else lo[a] + c

        def rango(a):
            return (lo[a] + (0 if abierta[(a, -1)] else c), hi[a] - (0 if abierta[(a, 1)] else c))

        def pt(d):
            return (d[0], d[1], d[2])
        # caras
        for a in range(3):
            b, t = [i for i in range(3) if i != a]
            for s in (-1, 1):
                if abierta[(a, s)]:
                    continue
                (b0, b1), (t0, t1) = rango(b), rango(t)
                q = []
                for vb, vt in ((b0, t0), (b1, t0), (b1, t1), (b0, t1)):
                    d = [0, 0, 0]
                    d[a], d[b], d[t] = plano(a, s), vb, vt
                    q.append(pt(d))
                h = [0, 0, 0]
                h[a] = s
                self.face(mat, q, h, off=off, rot=rot, uvf=uvf)
        # cantos
        self._canto = True
        for a in range(3):
            for b in range(a + 1, 3):
                t = 3 - a - b
                for sa in (-1, 1):
                    for sb in (-1, 1):
                        if abierta[(a, sa)] or abierta[(b, sb)]:
                            continue
                        t0, t1 = rango(t)
                        q = []
                        for vt, cara in ((t0, 0), (t1, 0), (t1, 1), (t0, 1)):
                            d = [0, 0, 0]
                            d[t] = vt
                            if cara == 0:
                                d[a], d[b] = plano(a, sa), dentro(b, sb)
                            else:
                                d[a], d[b] = dentro(a, sa), plano(b, sb)
                            q.append(pt(d))
                        h = [0, 0, 0]
                        h[a], h[b] = sa, sb
                        self.face(mat, q, h, off=off, rot=rot, uvf=uvf)
        # esquinas
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    ss = (sx, sy, sz)
                    if any(abierta[(i, ss[i])] for i in range(3)):
                        continue
                    q = []
                    for i in range(3):
                        d = [dentro(j, ss[j]) for j in range(3)]
                        d[i] = plano(i, ss[i])
                        q.append(pt(d))
                    self.face(mat, q, ss, off=off, rot=rot, uvf=uvf)
        self._canto = False

    def prism(self, mat, poly, t0, t1, axis='z', skip_front=False, skip_back=False, skip_sides=(), off=None, rot=False):
        """Extrusión de un polígono convexo 2D (s, y) entre t0 y t1 a lo largo de `axis` ('x' o 'z').
        Con axis='z': s = x. Con axis='x': s = z. skip_sides: índices de aristas cuya cara lateral se omite."""
        if off == 'rnd':
            off = (self.rnd.random(), self.rnd.random())
        off = off or (0.0, 0.0)

        def P(s, y, t):
            return (s, y, t) if axis == 'z' else (t, y, s)
        tn = (0, 0, 1) if axis == 'z' else (1, 0, 0)
        tneg = tuple(-v for v in tn)
        hi, lo = (t1, t0) if t1 > t0 else (t0, t1)
        if not skip_front:
            self.face(mat, [P(s, y, hi) for s, y in poly], tn, off=off, rot=rot)
        if not skip_back:
            self.face(mat, [P(s, y, lo) for s, y in poly], tneg, off=off, rot=rot)
        # centroide para orientar las caras laterales hacia fuera
        cs = sum(p[0] for p in poly) / len(poly)
        cy = sum(p[1] for p in poly) / len(poly)
        for i in range(len(poly)):
            if i in skip_sides:
                continue
            a, b = poly[i], poly[(i + 1) % len(poly)]
            ms, my = (a[0] + b[0]) / 2 - cs, (a[1] + b[1]) / 2 - cy
            h = P(ms, my, 0)
            self.face(mat, [P(a[0], a[1], lo), P(b[0], b[1], lo), P(b[0], b[1], hi), P(a[0], a[1], hi)], h, off=off, rot=rot)

    # ------------------------------------------------------------------ cilindros
    def cyl(self, mat, a, b, r, n=10, caps=(True, True), ang0=0.0, rect=None, lm_carta=True):
        """Cilindro entre los puntos a y b (cualquier orientación). UV0 y lightmap desenrollados.
        rect: rectángulo UV del atlas donde se desenrolla la superficie lateral (en vez de repetir)."""
        a, b = Vector(a), Vector(b)
        d = b - a
        L = d.length
        w = d.normalized()
        ref = Vector((0, 1, 0)) if abs(w.y) < 0.9 else Vector((1, 0, 0))
        u = ref.cross(w).normalized()
        v = w.cross(u)
        s = TILE[mat]
        circ = 2 * math.pi * r
        ch = self.nueva_carta()
        ring = [u * math.cos(ang0 + 2 * math.pi * i / n) + v * math.sin(ang0 + 2 * math.pi * i / n) for i in range(n + 1)]
        for i in range(n):
            p = [a + ring[i] * r, a + ring[i + 1] * r, b + ring[i + 1] * r, b + ring[i] * r]
            u0, u1 = circ * i / n, circ * (i + 1) / n
            mid = (ring[i] + ring[i + 1]).normalized()
            if rect:
                ru0, rv0, ru1, rv1 = rect
                uvs = [(ru0 + (ru1 - ru0) * i / n, rv0), (ru0 + (ru1 - ru0) * (i + 1) / n, rv0),
                       (ru0 + (ru1 - ru0) * (i + 1) / n, rv1), (ru0 + (ru1 - ru0) * i / n, rv1)]
            else:
                uvs = [(u0 / s, 0), (u1 / s, 0), (u1 / s, L / s), (u0 / s, L / s)]
            self.face(mat, p, mid, uv=uvs, lm=(ch, [(u0, 0), (u1, 0), (u1, L), (u0, L)]), smooth=True)
        for cap, c, h in ((caps[0], a, -w), (caps[1], b, w)):
            if cap:
                if rect:   # tapas: un punto del borde de la celda (color liso)
                    self.face(mat, [c + ring[i] * r for i in range(n)], h, uv=[(rect[0] + 0.002, rect[1] + 0.002)] * n)
                else:
                    self.face(mat, [c + ring[i] * r for i in range(n)], h)

    def perno(self, mat, p, normal, r=0.012, alto=0.008, n=6):
        """Cabeza de tornillo hexagonal sobre una superficie (p en la superficie, normal hacia fuera)."""
        p, w = Vector(p), Vector(normal).normalized()
        self.cyl(mat, p - w * 0.001, p + w * alto, r, n=n, caps=(False, True), ang0=0.3)

    def tubo(self, mat, pts, r, n=10, caps=(True, True), rect=None, codos=True):
        """Tubería por una polilínea. Cada tramo se alarga r en los codos para que la junta quede cerrada,
        y en cada codo se pone un manguito algo más grueso a cada lado."""
        pts = [Vector(p) for p in pts]
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            w = (b - a).normalized()
            a2 = a - w * r if i > 0 else a
            b2 = b + w * r if i < len(pts) - 2 else b
            self.cyl(mat, a2, b2, r, n=n, caps=(caps[0] if i == 0 else False, caps[1] if i == len(pts) - 2 else False), rect=rect)
        for i in range(1, len(pts) - 1 if codos else 1):
            p = pts[i]
            for q in (pts[i - 1], pts[i + 1]):
                w = (q - p).normalized()
                self.cyl(mat, p + w * (r * 1.3), p + w * (r * 1.3 + 0.05), r * 1.25, n=n, rect=rect)

    def obox(self, mat, c, ex, ey, ez, uvf=None, skip=()):
        """Caja orientada: centro c y semiejes ex, ey, ez (vectores ortogonales). skip: índices de cara
        0..5 = (+ex, -ex, +ey, -ey, +ez, -ez) que no se dibujan."""
        c, ex, ey, ez = Vector(c), Vector(ex), Vector(ey), Vector(ez)
        k = 0
        for e, f1, f2 in ((ex, ey, ez), (ey, ez, ex), (ez, ex, ey)):
            for s in (1, -1):
                if k not in skip:
                    o = c + e * s
                    self.face(mat, [o - f1 - f2, o + f1 - f2, o + f1 + f2, o - f1 + f2], tuple(e * s), uvf=uvf)
                k += 1

    # ------------------------------------------------------------------ resumen
    def triangulos(self):
        return sum(len(f) - 2 for f in self.F)
