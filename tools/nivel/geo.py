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
TILE = dict(
    suelo_metal=1.0, pared_panel=1.3, pared_baja=1.2, estructura=1.0, techo=1.2, conducto=0.9,
    tuberia=0.8, puerta=1.6, plastico=1.0, fondo=1.0, luz_techo=1.0, luz_tenue=1.0,
    luz_emergencia=1.0, pantalla=1.0,
)
MATS = list(TILE.keys())


class Malla:
    def __init__(self, semilla=9):
        self.V, self.F, self.UV, self.FM, self.LM, self.SMOOTH = [], [], [], [], [], []
        self.ncartas = 0
        self.rnd = random.Random(semilla)

    def nueva_carta(self):
        self.ncartas += 1
        return self.ncartas

    # ------------------------------------------------------------------ cara básica
    def face(self, mat, pts, hint, uv=None, lm=None, off=(0.0, 0.0), smooth=False, rot=False):
        """Polígono convexo plano. Se orienta para que su normal apunte hacia `hint`."""
        assert mat in TILE, mat
        pts = [Vector(p) for p in pts]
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
        if lm is None:
            nn = (pts[1] - pts[0]).cross(pts[2] - pts[0]).normalized()
            # eje u de la carta: horizontal si se puede (texeles alineados con la geometría)
            up = Vector((0, 1, 0)) if abs(nn.y) < 0.9 else Vector((0, 0, 1))
            e = up.cross(nn).normalized()
            g = nn.cross(e)
            lm = (self.nueva_carta(), [((q - pts[0]).dot(e), (q - pts[0]).dot(g)) for q in pts])
        self.LM.append(lm)

    # ------------------------------------------------------------------ cajas y prismas
    def box(self, mat, x0, x1, y0, y1, z0, z1, skip='', off=None, rot=False):
        """Caja alineada a los ejes. skip: caras a omitir, p. ej. '-y+x'."""
        if off == 'rnd':
            off = (self.rnd.random(), self.rnd.random())
        off = off or (0.0, 0.0)
        c = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
             (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        for name, idx, h in (('+z', (4, 5, 6, 7), (0, 0, 1)), ('-z', (0, 1, 2, 3), (0, 0, -1)),
                             ('+x', (1, 5, 6, 2), (1, 0, 0)), ('-x', (0, 4, 7, 3), (-1, 0, 0)),
                             ('+y', (3, 2, 6, 7), (0, 1, 0)), ('-y', (0, 1, 5, 4), (0, -1, 0))):
            if name not in skip:
                self.face(mat, [c[i] for i in idx], h, off=off, rot=rot)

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
    def cyl(self, mat, a, b, r, n=10, caps=(True, True), ang0=0.0):
        """Cilindro entre los puntos a y b (cualquier orientación). UV0 y lightmap desenrollados."""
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
            self.face(mat, p, mid, uv=[(u0 / s, 0), (u1 / s, 0), (u1 / s, L / s), (u0 / s, L / s)],
                      lm=(ch, [(u0, 0), (u1, 0), (u1, L), (u0, L)]), smooth=True)
        for cap, c, h in ((caps[0], a, -w), (caps[1], b, w)):
            if cap:
                self.face(mat, [c + ring[i] * r for i in range(n)], h)

    def tubo(self, mat, pts, r, n=10, caps=(True, True)):
        """Tubería por una polilínea. Cada tramo se alarga r en los codos para que la junta quede cerrada,
        y en cada codo se pone un manguito algo más grueso a cada lado."""
        pts = [Vector(p) for p in pts]
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            w = (b - a).normalized()
            a2 = a - w * r if i > 0 else a
            b2 = b + w * r if i < len(pts) - 2 else b
            self.cyl(mat, a2, b2, r, n=n, caps=(caps[0] if i == 0 else False, caps[1] if i == len(pts) - 2 else False))
        for i in range(1, len(pts) - 1):
            p = pts[i]
            for q in (pts[i - 1], pts[i + 1]):
                w = (q - p).normalized()
                self.cyl(mat, p + w * (r * 1.3), p + w * (r * 1.3 + 0.05), r * 1.25, n=n)

    # ------------------------------------------------------------------ resumen
    def triangulos(self):
        return sum(len(f) - 2 for f in self.F)
