"""Trazado de un trozo de la estación Kepler-9: módulo central y pasillo con puerta cerrada al fondo.

Coordenadas de juego (metros, Y arriba). El módulo central ocupa x ∈ [-4, 4], z ∈ [-3, 3], con 3 m de
alto hasta el casco. El pasillo sale por la pared norte (z = -3) y llega hasta z = -15, con 2,5 m de ancho
y 2,6 m de alto. Las paredes acaban en un chaflán a 45° contra el techo, como en un módulo presurizado.

construir() devuelve la malla (geo.Malla) y los datos de juego: luces, colisiones, sondas, inicio y cámaras
de prueba.
"""
import math
from mathutils import Vector
from geo import Malla

# --- medidas principales
RX, RZ, RH = 4.0, 3.0, 3.0            # módulo central: semiancho x, semifondo z, altura del casco
RCH, RCI = 2.45, 0.40                 # chaflán del módulo: arranque en pared, entrada en el techo
CW, CH = 1.25, 2.6                    # pasillo: semiancho y altura del casco
CCH, CCI = 2.2, 0.35                  # chaflán del pasillo
CZ0, CZ1 = -3.0, -15.0                # el pasillo va de z = -3 a z = -15
PD = 0.04                             # lo que sobresalen los paneles de pared respecto al casco
GX = 0.45                             # semiancho del foso con rejilla del suelo
GZ_ROOM = 1.5                         # la rejilla del módulo llega hasta z = 1.5
PIT = 0.35                            # profundidad del foso bajo la rejilla
RIBS_C = [-5.0, -7.0, -9.0, -11.0, -13.0]   # marcos estructurales del pasillo (z)
RIBS_R = [-2.2, 2.2]                         # marcos estructurales del módulo (x)
RIBW = 0.12                                  # semiespesor de un marco
DOOR_Z = -15.0                               # plano de la puerta del fondo


def sec_modulo():
    """Sección del módulo central en el plano (z, y), en sentido antihorario."""
    return [(-RZ, 0.0), (RZ, 0.0), (RZ, RCH), (RZ - RCI, RH), (-RZ + RCI, RH), (-RZ, RCH)]


def sec_pasillo():
    """Sección del pasillo en el plano (x, y), en sentido antihorario."""
    return [(-CW, 0.0), (CW, 0.0), (CW, CCH), (CW - CCI, CH), (-CW + CCI, CH), (-CW, CCH)]


def hueco_puerta(w, h, c):
    """Hueco de puerta con las esquinas superiores achaflanadas (mismo orden que las secciones)."""
    return [(-w, 0.0), (w, 0.0), (w, h - c), (w - c, h), (-w + c, h), (-w, h - c)]


def encoger(poly, t, t0=0.0):
    """Desplaza hacia dentro un polígono convexo antihorario: cada arista t (la primera, t0)."""
    n = len(poly)
    lines = []
    for i in range(n):
        a, b = Vector(poly[i]), Vector(poly[(i + 1) % n])
        d = (b - a).normalized()
        nin = Vector((-d.y, d.x))
        off = t0 if i == 0 else t
        lines.append((a + nin * off, d))
    out = []
    for i in range(n):
        (p1, d1), (p2, d2) = lines[i - 1], lines[i]
        den = d1.x * d2.y - d1.y * d2.x
        s = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / den
        q = p1 + d1 * s
        out.append((q.x, q.y))
    return out


class Plano:
    """Sistema local de una pared, techo o puerta: o + a·ea + b·eb + d·en, con en hacia el espacio libre.
    Los tres ejes son ± ejes del mundo, así que las cajas locales siguen alineadas con el mundo."""

    def __init__(self, m, o, ea, eb, en):
        self.m = m
        self.o, self.ea, self.eb, self.en = Vector(o), Vector(ea), Vector(eb), Vector(en)

    def p(self, a, b, d=0.0):
        return tuple(self.o + self.ea * a + self.eb * b + self.en * d)

    def box(self, mat, a0, a1, b0, b1, d0, d1, skip='', off=None, rot=False):
        """skip con letras locales: 'n-' (cara trasera, d0), 'n+', 'a-', 'a+', 'b-', 'b+'."""
        c1, c2 = Vector(self.p(a0, b0, d0)), Vector(self.p(a1, b1, d1))
        lo = [min(c1[i], c2[i]) for i in range(3)]
        hi = [max(c1[i], c2[i]) for i in range(3)]
        ws = ''
        for k in ('n-', 'n+', 'a-', 'a+', 'b-', 'b+'):
            if k in skip:
                e = {'n': self.en, 'a': self.ea, 'b': self.eb}[k[0]] * (1 if k[1] == '+' else -1)
                ax = max(range(3), key=lambda i: abs(e[i]))
                ws += ('+' if e[ax] > 0 else '-') + 'xyz'[ax]
        self.m.box(mat, lo[0], hi[0], lo[1], hi[1], lo[2], hi[2], skip=ws, off=off, rot=rot)

    def quad(self, mat, a0, a1, b0, b1, d, uv=None, back=False):
        pts = [self.p(a0, b0, d), self.p(a1, b0, d), self.p(a1, b1, d), self.p(a0, b1, d)]
        self.m.face(mat, pts, tuple(self.en * (-1 if back else 1)), uv=uv)

    def poly(self, mat, pts2, d, back=False):
        self.m.face(mat, [self.p(a, b, d) for a, b in pts2], tuple(self.en * (-1 if back else 1)))

    def prism(self, mat, poly, t0, t1, eje='n', front=True, back=True, sides=None, off=None):
        """Extrusión de un polígono convexo. eje='n': poly en (a, b), extruido en d ∈ [t0, t1].
        eje='a': poly en (d, b), extruido en a ∈ [t0, t1]. sides: índices de aristas con cara lateral."""
        if off == 'rnd':
            off = (self.m.rnd.random(), self.m.rnd.random())

        def P(u, v, t):
            return self.p(u, v, t) if eje == 'n' else self.p(t, v, u)
        ax = self.en if eje == 'n' else self.ea
        if front:
            self.m.face(mat, [P(u, v, t1) for u, v in poly], tuple(ax), off=off or (0, 0))
        if back:
            self.m.face(mat, [P(u, v, t0) for u, v in poly], tuple(-ax), off=off or (0, 0))
        cu = sum(q[0] for q in poly) / len(poly)
        cv = sum(q[1] for q in poly) / len(poly)
        for i in range(len(poly)):
            if sides is not None and i not in sides:
                continue
            a, b = poly[i], poly[(i + 1) % len(poly)]
            mu, mv = (a[0] + b[0]) / 2 - cu, (a[1] + b[1]) / 2 - cv
            h = Vector(P(mu, mv, 0)) - Vector(P(0, 0, 0))
            self.m.face(mat, [P(a[0], a[1], t0), P(b[0], b[1], t0), P(b[0], b[1], t1), P(a[0], a[1], t1)],
                        tuple(h), off=off or (0, 0))

    def anillo(self, mat, inner, outer, d0, d1, quitar=(0,), exterior=False, front=True, back=True):
        """Marco entre dos polígonos con los vértices emparejados (piezas convexas por arista).
        quitar: aristas sin pieza (la del suelo). exterior: dibujar el canto exterior."""
        n = len(inner)
        for i in range(n):
            if i in quitar:
                continue
            j = (i + 1) % n
            q = [inner[i], inner[j], outer[j], outer[i]]
            sides = [0]
            if j in quitar or (j % n) in quitar:
                sides.append(1)
            if exterior:
                sides.append(2)
            if (i - 1) % n in quitar:
                sides.append(3)
            self.prism(mat, q, d0, d1, front=front, back=back, sides=sides)


def construir():
    m = Malla(semilla=11)
    E = Escena(m)
    E.modulo()
    E.pasillo()
    E.muebles()
    return m, E


class Escena:
    def __init__(self, m):
        self.m = m
        self.luces = []       # dict(pos, tam, energia, color, tipo, forma)
        self.colisiones = []  # (min, max)
        self.sondas = [dict(pos=[0.0, 1.6, 0.0], archivo='sonda0.webp'),
                       dict(pos=[0.0, 1.6, -9.0], archivo='sonda1.webp')]
        self.inicio = dict(pos=[0.0, 0.0, 1.9], yaw=0.0)   # yaw 0: mirando hacia -z (el pasillo)
        self.limites = dict(min=[-RX - 0.5, -PIT - 0.2, DOOR_Z - 0.6], max=[RX + 0.5, RH + 0.5, RZ + 0.5])
        # cámaras de los renders de prueba: (nombre, ojo, punto al que mira)
        self.camaras = [
            ('sala', (2.6, 1.65, 2.4), (-1.0, 1.3, -1.6)),
            ('pasillo', (0.3, 1.65, -3.6), (0.0, 1.35, -15.0)),
            ('sala_inversa', (-0.6, 1.65, -6.0), (0.6, 1.2, 2.5)),
        ]

    def col(self, lo, hi):
        self.colisiones.append(dict(min=[round(v, 3) for v in lo], max=[round(v, 3) for v in hi]))

    # ------------------------------------------------------------------ pared con paneles
    def pared(self, pl, tramos, ytop, banda=True):
        """Paneles de pared entre el suelo y el arranque del chaflán (ytop), en cada tramo [a0, a1]."""
        m, rnd = self.m, self.m.rnd
        g = 0.012
        for a0, a1 in tramos:
            if a1 - a0 < 0.05:
                continue
            pl.quad('fondo', a0, a1, 0.0, ytop, 0.0)
            pl.box('pared_baja', a0, a1, 0.0, 0.16, 0.0, 0.07, skip='n-b-', off='rnd')      # zócalo
            pl.box('pared_baja', a0, a1, 0.16, 0.19, 0.0, 0.05, skip='n-', off='rnd')       # remate del zócalo
            if banda:  # rebaje horizontal a media altura con un tubo de cables
                pl.box('estructura', a0, a1, 1.035, 1.065, 0.0, 0.022, skip='n-')
            n = max(1, round((a1 - a0) / 0.95))
            w = (a1 - a0) / n
            for i in range(n):
                m0, m1 = a0 + i * w + g / 2, a0 + (i + 1) * w - g / 2
                # panel bajo
                pl.box('pared_baja', m0, m1, 0.19 + g, 0.98, 0.0, PD - 0.005, skip='n-', off='rnd')
                # panel alto, con variantes
                y0, y1 = 1.12, ytop - g
                k = rnd.random()
                if k < 0.38 or m1 - m0 < 0.4:
                    pl.box('pared_panel', m0, m1, y0, y1, 0.0, PD, skip='n-', off='rnd')
                elif k < 0.75:
                    # marco perimetral con placa interior rebajada
                    f = 0.07
                    off = (rnd.random(), rnd.random())
                    pl.box('pared_panel', m0, m1, y0, y0 + f, 0.0, PD + 0.008, skip='n-', off=off)
                    pl.box('pared_panel', m0, m1, y1 - f, y1, 0.0, PD + 0.008, skip='n-', off=off)
                    pl.box('pared_panel', m0, m0 + f, y0 + f, y1 - f, 0.0, PD + 0.008, skip='n-b-b+', off=off)
                    pl.box('pared_panel', m1 - f, m1, y0 + f, y1 - f, 0.0, PD + 0.008, skip='n-b-b+', off=off)
                    pl.box('pared_panel', m0 + f, m1 - f, y0 + f, y1 - f, 0.0, PD - 0.012, skip='n-a-a+b-b+', off=off)
                    if rnd.random() < 0.5:   # placa de identificación
                        cx = (m0 + m1) / 2
                        pl.box('plastico', cx - 0.12, cx + 0.12, y1 - f - 0.16, y1 - f - 0.08, PD - 0.012, PD - 0.002, skip='n-')
                else:
                    # rejilla de ventilación: placa con un hueco y lamas
                    off = (rnd.random(), rnd.random())
                    hv0, hv1 = y0 + 0.12, y0 + 0.12 + min(0.5, (y1 - y0) * 0.45)
                    mm0, mm1 = m0 + 0.1, m1 - 0.1
                    pl.box('pared_panel', m0, m1, y0, hv0, 0.0, PD, skip='n-', off=off)
                    pl.box('pared_panel', m0, m1, hv1, y1, 0.0, PD, skip='n-', off=off)
                    pl.box('pared_panel', m0, mm0, hv0, hv1, 0.0, PD, skip='n-b-b+', off=off)
                    pl.box('pared_panel', mm1, m1, hv0, hv1, 0.0, PD, skip='n-b-b+', off=off)
                    yy = hv0 + 0.025
                    while yy < hv1 - 0.03:
                        pl.box('estructura', mm0, mm1, yy, yy + 0.014, 0.004, PD - 0.006, skip='n-a-a+')
                        yy += 0.045

    def chaflan(self, pl, A0, A1, b0, b1, inset, cortes, miter=(True, True)):
        """Chaflán a 45° entre la pared (b0, d=0) y el techo (b1, d=inset), en tiras de chapa con juntas.
        cortes: posiciones a donde va una junta. miter: si cada extremo se corta en inglete."""
        m = self.m

        def lim(t):
            return (A0 + (inset * t if miter[0] else 0.0), A1 - (inset * t if miter[1] else 0.0))

        def P(a, t, dd=0.0):
            # punto del chaflán a la altura relativa t (0 abajo, 1 arriba), desplazado dd hacia dentro
            nb, nd = -inset, (b1 - b0)
            ln = math.hypot(nb, nd)
            return pl.p(a, b0 + (b1 - b0) * t + nb / ln * dd, inset * t + nd / ln * dd)
        hint = tuple(pl.en * (b1 - b0) - pl.eb * inset)
        l0, l1 = lim(0), lim(1)
        m.face('fondo', [P(l0[0], 0), P(l0[1], 0), P(l1[1], 1), P(l1[0], 1)], hint)
        cs = [A0] + sorted(c for c in cortes if A0 < c < A1) + [A1]
        g = 0.01
        for c0, c1 in zip(cs[:-1], cs[1:]):
            a0, a1 = c0 + g / 2, c1 - g / 2
            pts = []
            for t, (x0, x1) in ((0.0, lim(0)), (1.0, lim(1))):
                pts.append((max(a0, x0), t))
                pts.append((min(a1, x1), t))
            q = [pts[0], pts[1], pts[3], pts[2]]
            if q[0][0] >= q[1][0] - 1e-4 and q[3][0] >= q[2][0] - 1e-4:
                continue
            m.face('techo', [P(a, t, 0.015) for a, t in q], hint, off=(m.rnd.random(), m.rnd.random()))

    def techo(self, x0, x1, z0, z1, y, nx, nz, luces=(), prof=0.04, hueco=(0.3, 0.9)):
        """Techo de paneles colgado a y (cara inferior), con huecos para luminarias empotradas.
        luces: {(i, j): estado} con estado 'on', 'tenue' u 'off'."""
        m = self.m
        pl = Plano(m, (0, y + prof, 0), (1, 0, 0), (0, 0, 1), (0, -1, 0))   # a = x, b = z, d hacia abajo
        g = 0.012
        w, h = (x1 - x0) / nx, (z1 - z0) / nz
        for i in range(nx):
            for j in range(nz):
                a0, a1 = x0 + i * w + g / 2, x0 + (i + 1) * w - g / 2
                b0, b1 = z0 + j * h + g / 2, z0 + (j + 1) * h - g / 2
                est = dict(luces).get((i, j))
                if est is None:
                    pl.box('techo', a0, a1, b0, b1, 0.0, prof, skip='n-', off='rnd')
                    continue
                hw, hh = hueco
                cx, cz = (a0 + a1) / 2, (b0 + b1) / 2
                ha0, ha1, hb0, hb1 = cx - hw / 2, cx + hw / 2, cz - hh / 2, cz + hh / 2
                pl.box('estructura', a0, a1, b0, hb0, 0.0, prof, skip='n-')
                pl.box('estructura', a0, a1, hb1, b1, 0.0, prof, skip='n-')
                pl.box('estructura', a0, ha0, hb0, hb1, 0.0, prof, skip='n-b-b+')
                pl.box('estructura', ha1, a1, hb0, hb1, 0.0, prof, skip='n-b-b+')
                # difusor rebajado
                mat = {'on': 'luz_techo', 'tenue': 'luz_tenue', 'off': 'plastico'}[est]
                pl.quad(mat, ha0, ha1, hb0, hb1, 0.012, uv=[(0, 0), (1, 0), (1, 1), (0, 1)])
                # lamas del difusor (rejilla antideslumbrante)
                for k in range(1, 4):
                    bb = hb0 + (hb1 - hb0) * k / 4
                    pl.box('estructura', ha0, ha1, bb - 0.006, bb + 0.006, 0.012, prof - 0.004, skip='n-a-a+')
                if est != 'off':
                    self.luces.append(dict(pos=(cx, y + prof - 0.035, cz), tam=(hw, hh), tipo='techo',
                                           nivel=1.0 if est == 'on' else 0.22))

    # ------------------------------------------------------------------ suelo
    def suelo_placas(self, x0, x1, z0, z1, nx, nz):
        m, g = self.m, 0.008
        m.face('fondo', [(x0, -0.02, z0), (x1, -0.02, z0), (x1, -0.02, z1), (x0, -0.02, z1)], (0, 1, 0))
        w, h = (x1 - x0) / nx, (z1 - z0) / nz
        for i in range(nx):
            for j in range(nz):
                m.box('suelo_metal', x0 + i * w + g / 2, x0 + (i + 1) * w - g / 2, -0.02, 0.0,
                      z0 + j * h + g / 2, z0 + (j + 1) * h - g / 2, skip='-y', off='rnd', rot=m.rnd.random() < 0.5)

    def foso_rejilla(self, z0, z1, paneles):
        """Foso bajo el suelo (x ∈ [-GX, GX]) con tuberías dentro y rejilla de pletinas encima."""
        m = self.m
        m.face('fondo', [(-GX, -PIT, z0), (GX, -PIT, z0), (GX, -PIT, z1), (-GX, -PIT, z1)], (0, 1, 0))
        for sx in (-1, 1):
            m.face('estructura', [(sx * GX, -PIT, z0), (sx * GX, -PIT, z1), (sx * GX, -0.02, z1), (sx * GX, -0.02, z0)], (-sx, 0, 0))
        for zz, hz in ((z0, 1), (z1, -1)):
            m.face('estructura', [(-GX, -PIT, zz), (GX, -PIT, zz), (GX, -0.02, zz), (-GX, -0.02, zz)], (0, 0, hz))
        for x, r, y in ((-0.22, 0.055, -PIT + 0.09), (0.05, 0.04, -PIT + 0.07), (0.25, 0.03, -PIT + 0.12)):
            m.cyl('tuberia', (x, y, z0), (x, y, z1), r, n=8, caps=(False, False))
        L = (z1 - z0) / paneles
        for k in range(paneles + 1):            # travesaños que soportan los paneles de rejilla
            zz = z0 + k * L
            m.box('estructura', -GX, GX, -0.05, -0.0, zz - 0.02, zz + 0.02, skip='-y')
            if 0 < k < paneles:
                m.box('estructura', -GX, GX, -PIT, -0.05, zz - 0.015, zz + 0.015, skip='-y')
        for sx in (-1, 1):                       # angulares laterales
            m.box('estructura', sx * GX - (0.03 if sx > 0 else 0), sx * GX + (0.03 if sx < 0 else 0), -0.04, 0.0, z0, z1, skip='-y')
        nb = 17
        xs = [-GX + 0.03 + (2 * GX - 0.06) * (i + 0.5) / nb for i in range(nb)]
        for k in range(paneles):
            za, zb = z0 + k * L + 0.02, z0 + (k + 1) * L - 0.02
            for x in xs:
                m.box('estructura', x - 0.007, x + 0.007, -0.032, -0.002, za, zb, skip='-y-z+z')
            for t in (0.33, 0.66):               # varillas transversales
                zz = za + (zb - za) * t
                m.box('estructura', -GX + 0.03, GX - 0.03, -0.012, -0.004, zz - 0.004, zz + 0.004, skip='-y-x+x')

    # ------------------------------------------------------------------ puertas
    def puerta(self, pl, inner, outer, prof, exterior, luz=False):
        """Puerta cerrada de dos hojas en un plano: marco, hojas con refuerzos y fondo oscuro detrás."""
        m = self.m
        pl.anillo('estructura', inner, outer, 0.0, prof, exterior=exterior)
        pl.poly('fondo', inner, 0.0)
        w = inner[1][0]
        h = inner[3][1]
        c = inner[3][1] - inner[2][1]
        g = 0.006
        for sx in (-1, 1):
            # hoja: pentágono convexo (el chaflán superior queda hacia fuera)
            hoja = [(sx * g, 0.0), (sx * w, 0.0), (sx * w, h - c), (sx * (w - c), h), (sx * g, h)]
            if sx < 0:
                hoja = hoja[::-1]
            pl.prism('puerta', hoja, 0.03, 0.09, back=False, off='rnd')
            for yb in (0.35, 1.0, 1.55):         # refuerzos horizontales
                x0, x1 = sorted((sx * 0.06, sx * (w - 0.08)))
                pl.box('estructura', x0, x1, yb, yb + 0.07, 0.09, 0.115, skip='n-')
            x0, x1 = sorted((sx * g, sx * 0.05))   # junta de goma del cierre central
            pl.box('pared_baja', x0, x1, 0.02, h - 0.02, 0.09, 0.105, skip='n-')
        if luz:   # piloto de emergencia sobre la puerta
            hy = h + 0.12
            pl.box('estructura', -0.17, 0.17, hy - 0.08, hy + 0.08, prof, prof + 0.07, skip='n-')
            pl.box('luz_emergencia', -0.13, 0.13, hy - 0.055, hy + 0.055, prof + 0.07, prof + 0.1, skip='n-')
            pos = pl.p(0.0, hy, prof + 0.25)
            self.luces.append(dict(pos=pos, tam=(0.26, 0.11), tipo='emergencia', nivel=1.0))

    # ------------------------------------------------------------------ módulo central
    def modulo(self):
        m = self.m
        W = Plano(m, (-RX, 0, 0), (0, 0, 1), (0, 1, 0), (1, 0, 0))     # pared oeste, a = z
        Es = Plano(m, (RX, 0, 0), (0, 0, 1), (0, 1, 0), (-1, 0, 0))    # pared este, a = z
        S = Plano(m, (0, 0, RZ), (1, 0, 0), (0, 1, 0), (0, 0, -1))     # pared sur, a = x
        N = Plano(m, (0, 0, -RZ), (1, 0, 0), (0, 1, 0), (0, 0, 1))     # pared norte, a = x
        self.planos = dict(W=W, E=Es, S=S, N=N)
        rw = [(r - RIBW, r + RIBW) for r in RIBS_R]
        self.pared(W, [(-RZ, -1.2), (1.0, RZ)], RCH)
        W.quad('fondo', -1.2, 1.0, 0.0, RCH, 0.0)
        self.pared(Es, [(-RZ, -0.2), (0.8, RZ)], RCH)
        Es.quad('fondo', -0.2, 0.8, 0.0, RCH, 0.0)
        HX = 0.8                                                         # escotilla de la pared sur
        S.quad('fondo', -RX, rw[0][0], 0.0, RCH, 0.0)
        self.pared(S, [(rw[0][1], HX - 0.95), (HX + 0.95, rw[1][0]), (rw[1][1], RX)], RCH)
        S.quad('fondo', rw[0][0], rw[0][1], 0, RCH, 0)
        S.quad('fondo', rw[1][0], rw[1][1], 0, RCH, 0)
        self.pared(N, [(-RX, rw[0][0]), (rw[0][1], -1.45), (1.45, rw[1][0]), (rw[1][1], RX)], RCH)
        N.quad('fondo', rw[0][0], rw[0][1], 0, RCH, 0)
        N.quad('fondo', rw[1][0], rw[1][1], 0, RCH, 0)
        # chaflanes con juntas alineadas con los marcos
        self.chaflan(W, -RZ, RZ, RCH, RH, RCI, [-1.5, 0.0, 1.5])
        self.chaflan(Es, -RZ, RZ, RCH, RH, RCI, [-1.5, 0.0, 1.5])
        for pl in (S, N):
            self.chaflan(pl, -RX, RX, RCH, RH, RCI, [-3.0, -2.2, -1.1, 0.0, 1.1, 2.2, 3.0])
        # pilastras en las esquinas
        for sx in (-1, 1):
            for sz in (-1, 1):
                x, z = sx * RX, sz * RZ
                m.box('estructura', min(x, x - sx * 0.14), max(x, x - sx * 0.14), 0, RCH,
                      min(z, z - sz * 0.14), max(z, z - sz * 0.14), skip=('+x' if sx > 0 else '-x') + ('+z' if sz > 0 else '-z'))
        # suelo: placas alrededor del foso con rejilla
        self.suelo_placas(-RX, -GX, -RZ, RZ, 4, 6)
        self.suelo_placas(GX, RX, -RZ, RZ, 4, 6)
        self.suelo_placas(-GX, GX, GZ_ROOM, RZ, 1, 2)
        # techo: casco y paneles entre los marcos
        cx0, cz0 = RX - RCI, RZ - RCI
        m.face('fondo', [(-cx0, RH, -cz0), (cx0, RH, -cz0), (cx0, RH, cz0), (-cx0, RH, cz0)], (0, -1, 0))
        yp = RH - 0.07
        self.techo(-cx0, rw[0][0], -cz0, cz0, yp, 1, 5, luces={(0, 2): 'off'})
        self.techo(rw[0][1], rw[1][0], -cz0, cz0, yp, 4, 5, luces={(1, 2): 'on', (2, 2): 'on'})
        self.techo(rw[1][1], cx0, -cz0, cz0, yp, 1, 5, luces={(0, 2): 'tenue'})
        # marcos estructurales del módulo (pórticos en el plano z-y)
        sec = sec_modulo()
        inn = encoger(sec, 0.15)
        for x in RIBS_R:
            pl = Plano(m, (x, 0, 0), (0, 0, 1), (0, 1, 0), (1, 0, 0))
            pl.anillo('estructura', inn, sec, -RIBW, RIBW)
            for sz in (-1, 1):                    # pies del marco
                pl.box('estructura', sz * RZ - (0.24 if sz > 0 else -0.24), sz * RZ, 0, 0.12, -RIBW - 0.04, RIBW + 0.04,
                       skip='b-' + ('a+' if sz > 0 else 'a-'))
            for sz in (-1, 1):
                self.col((x - RIBW, 0, sz * RZ - (0.15 if sz > 0 else 0)), (x + RIBW, RH, sz * RZ + (0 if sz > 0 else 0.15)))
        # conducto de ventilación a lo largo de x y tuberías junto a la pared norte
        zd0, zd1, yd0, yd1 = 1.45, 1.95, 2.5, 2.82
        m.box('conducto', -RX, RX, yd0, yd1, zd0, zd1, skip='-x+x')
        xx = -RX + 0.6
        while xx < RX:
            m.box('estructura', xx - 0.025, xx + 0.025, yd0 - 0.025, yd1 + 0.025, zd0 - 0.025, zd1 + 0.025)
            for zz in (zd0 - 0.05, zd1 + 0.04):   # tirantes al techo
                m.box('estructura', xx - 0.01, xx + 0.01, yd1, RH - 0.07, zz, zz + 0.01)
            xx += 1.3
        m.tubo('tuberia', [(-RX, 2.66, -2.42), (RX, 2.66, -2.42)], 0.05, n=10)
        m.tubo('tuberia', [(-RX, 2.54, -2.5), (RX, 2.54, -2.5)], 0.035, n=8)
        xx = -RX + 0.5
        while xx < RX:
            m.box('estructura', xx - 0.02, xx + 0.02, 2.48, 2.72, -2.58, -2.36)
            xx += 1.5
        # marco del paso al pasillo (lado del módulo)
        hp = hueco_puerta(1.05, 2.3, 0.3)
        outer = [(-1.45, 0.0), (1.45, 0.0), (1.45, 2.0), (1.45, RCH), (-1.45, RCH), (-1.45, 2.0)]
        N.anillo('estructura', hp, outer, 0.0, 0.18, exterior=True, back=False)
        for sx in (-1, 1):                         # bandas de aviso en las jambas
            N.box('pared_baja', sx * 1.05 - (0.0 if sx > 0 else 0.03), sx * 1.05 + (0.03 if sx > 0 else 0.0), 0.0, 2.0, 0.02, 0.16, skip='n-n+')
        self.col((-RX - 0.5, -0.6, -RZ - 0.5), (-1.05, RH + 0.5, -RZ + 0.18))
        self.col((1.05, -0.6, -RZ - 0.5), (RX + 0.5, RH + 0.5, -RZ + 0.18))
        self.col((-1.45, 2.3, -RZ - 0.5), (1.45, RH + 0.5, -RZ + 0.18))
        # escotilla sellada en la pared sur
        S2 = Plano(m, (HX, 0, RZ), (1, 0, 0), (0, 1, 0), (0, 0, -1))
        self.puerta(S2, hueco_puerta(0.65, 2.05, 0.25),
                    [(-0.95, 0.0), (0.95, 0.0), (0.95, 1.8), (0.95, 2.35), (-0.95, 2.35), (-0.95, 1.8)], 0.15, True)
        # colisiones del módulo: suelo, techo y paredes
        self.col((-RX - 0.5, -0.6, -RZ - 0.5), (RX + 0.5, 0.0, RZ + 0.5))
        self.col((-RX - 0.5, RH - 0.07, -RZ - 0.5), (RX + 0.5, RH + 0.5, RZ + 0.5))
        self.col((-RX - 0.5, -0.6, -RZ - 0.5), (-RX + PD, RH + 0.5, RZ + 0.5))
        self.col((RX - PD, -0.6, -RZ - 0.5), (RX + 0.5, RH + 0.5, RZ + 0.5))
        self.col((-RX - 0.5, -0.6, RZ - PD), (RX + 0.5, RH + 0.5, RZ + 0.5))
        self.col((HX - 0.95, 0.0, RZ - 0.15), (HX + 0.95, 2.35, RZ))

    # ------------------------------------------------------------------ pasillo
    def pasillo(self):
        m = self.m
        L = Plano(m, (-CW, 0, 0), (0, 0, 1), (0, 1, 0), (1, 0, 0))     # pared izquierda (x = -1.25), a = z
        R = Plano(m, (CW, 0, 0), (0, 0, 1), (0, 1, 0), (-1, 0, 0))     # pared derecha
        za, zb = DOOR_Z + 0.18, CZ0 - 0.25                              # entre el marco de la puerta y el del paso
        cortes = [za] + sorted(z for r in RIBS_C for z in (r - RIBW, r + RIBW)) + [zb]
        tramos = [(cortes[i], cortes[i + 1]) for i in range(0, len(cortes) - 1, 2)]
        for pl in (L, R):
            self.pared(pl, tramos, CCH)
            for r in RIBS_C:
                pl.quad('fondo', r - RIBW, r + RIBW, 0.0, CCH, 0.0)
            self.chaflan(pl, DOOR_Z, CZ0, CCH, CH, CCI, cortes, miter=(False, False))
        # techo y casco
        x0 = CW - CCI
        m.face('fondo', [(-x0, CH, DOOR_Z), (x0, CH, DOOR_Z), (x0, CH, CZ0), (-x0, CH, CZ0)], (0, -1, 0))
        estados = ['off', 'tenue', 'on', 'off', 'on', 'on']   # de la puerta hacia el módulo
        for k, (t0, t1) in enumerate(tramos):
            self.techo(-x0, x0, t0, t1, CH - 0.07, 1, 1, luces={(0, 0): estados[k]}, hueco=(0.28, 1.1))
        # marcos estructurales
        sec = sec_pasillo()
        inn = encoger(sec, 0.12)
        for r in RIBS_C:
            pl = Plano(m, (0, 0, r), (1, 0, 0), (0, 1, 0), (0, 0, 1))
            pl.anillo('estructura', inn, sec, -RIBW, RIBW)
            for sx in (-1, 1):
                pl.box('estructura', sx * CW - (0.2 if sx > 0 else -0.2), sx * CW, 0.0, 0.1, -RIBW - 0.04, RIBW + 0.04,
                       skip='b-' + ('a+' if sx > 0 else 'a-'))
                # placa con número de sección pintada: un rectángulo claro
                pl.box('puerta', sx * (CW - 0.128), sx * (CW - 0.12), 1.5, 1.62, -0.07, 0.07, skip='a+' if sx > 0 else 'a-')
                self.col((min(sx * CW, sx * (CW - 0.12)), 0, r - RIBW), (max(sx * CW, sx * (CW - 0.12)), CH, r + RIBW))
        # suelo: placas a los lados del foso con rejilla
        n = 12
        self.suelo_placas(-CW, -GX, DOOR_Z, CZ0, 1, n)
        self.suelo_placas(GX, CW, DOOR_Z, CZ0, 1, n)
        self.foso_rejilla(DOOR_Z + 0.18, GZ_ROOM, 16)
        # tuberías por la pared derecha, bajo el chaflán
        for y, r in ((2.04, 0.045), (1.9, 0.035)):
            m.tubo('tuberia', [(CW - 0.1, y, DOOR_Z + 0.18), (CW - 0.1, y, CZ0 - 0.25)], r, n=8)
        for r_ in RIBS_C + [-4.0]:
            zz = r_ + 1.0
            if zz < CZ0 - 0.3:
                m.box('estructura', CW - 0.17, CW - PD, 1.84, 2.1, zz - 0.02, zz + 0.02, skip='+x')
        # bandeja de cables por la pared izquierda
        xb = -CW + 0.05
        m.box('estructura', xb, xb + 0.2, 2.05, 2.065, DOOR_Z + 0.18, CZ0 - 0.25, skip='-x-z+z')
        m.box('estructura', xb + 0.19, xb + 0.2, 2.065, 2.12, DOOR_Z + 0.18, CZ0 - 0.25, skip='-z+z')
        for k, (dx, rr) in enumerate(((0.05, 0.014), (0.09, 0.012), (0.13, 0.016), (0.16, 0.01))):
            m.cyl('pared_baja', (xb + dx, 2.065 + rr, DOOR_Z + 0.18), (xb + dx, 2.065 + rr, CZ0 - 0.25), rr, n=6, caps=(False, False))
        # paso al módulo, lado del pasillo: marco que rellena la sección
        P2 = Plano(m, (0, 0, CZ0), (1, 0, 0), (0, 1, 0), (0, 0, -1))
        P2.anillo('estructura', hueco_puerta(1.05, 2.3, 0.3), sec, 0.0, 0.25, back=False)
        # puerta cerrada del fondo con piloto rojo
        D = Plano(m, (0, 0, DOOR_Z), (1, 0, 0), (0, 1, 0), (0, 0, 1))
        hd = hueco_puerta(0.8, 2.1, 0.3)
        self.puerta(D, hd, sec, 0.18, False, luz=True)
        # cuadro de mando junto a la puerta
        D.box('plastico', 0.88, 1.14, 1.05, 1.5, 0.18, 0.25, skip='n-')
        D.quad('pantalla', 0.92, 1.1, 1.22, 1.44, 0.252, uv=[(0.55, 0.05), (0.95, 0.05), (0.95, 0.5), (0.55, 0.5)])
        D.box('luz_emergencia', 0.97, 1.03, 1.1, 1.16, 0.25, 0.265, skip='n-')
        # colisiones del pasillo
        self.col((-CW - 0.5, -0.6, DOOR_Z - 0.5), (CW + 0.5, 0.0, CZ0 + 0.3))
        self.col((-CW - 0.5, CH - 0.07, DOOR_Z - 0.5), (CW + 0.5, CH + 0.5, CZ0 + 0.3))
        self.col((-CW - 0.5, -0.6, DOOR_Z - 0.5), (-CW + PD, CH + 0.5, CZ0))
        self.col((CW - PD, -0.6, DOOR_Z - 0.5), (CW + 0.5, CH + 0.5, CZ0))
        self.col((-CW - 0.5, -0.6, DOOR_Z - 0.5), (CW + 0.5, CH + 0.5, DOOR_Z + 0.09))
        self.col((-CW, -0.6, CZ0 - 0.25), (-1.05, CH, CZ0))
        self.col((1.05, -0.6, CZ0 - 0.25), (CW, CH, CZ0))
        self.col((-CW, 2.3, CZ0 - 0.25), (CW, CH, CZ0))

    # ------------------------------------------------------------------ muebles
    def muebles(self):
        m = self.m
        Es, W, S = self.planos['E'], self.planos['W'], self.planos['S']
        # --- terminal de compra (pared este, a = z ∈ [-0.2, 0.8])
        a0, a1 = -0.2, 0.8
        Es.box('pared_baja', a0 + 0.03, a1 - 0.03, 0.0, 0.1, 0.0, 0.52, skip='n-b-')
        Es.box('plastico', a0, a1, 0.1, 0.84, 0.0, 0.58, skip='n-')
        Es.box('fondo', a0 + 0.06, a1 - 0.06, 0.2, 0.74, 0.58, 0.585, skip='n-')       # tapa de registro
        Es.box('plastico', a0 + 0.1, a1 - 0.1, 0.25, 0.69, 0.585, 0.595, skip='n-')
        Es.prism('estructura', [(0.0, 0.84), (0.62, 0.84), (0.62, 0.88), (0.24, 1.02), (0.0, 1.02)], a0, a1, eje='a')
        Es.prism('fondo', [(0.3, 0.97), (0.56, 0.875), (0.565, 0.89), (0.305, 0.985)], a0 + 0.12, a1 - 0.12, eje='a', back=True)
        Es.box('plastico', a0 + 0.02, a1 - 0.02, 1.02, 1.82, 0.0, 0.22, skip='n-')
        Es.box('estructura', a0 + 0.04, a1 - 0.04, 1.08, 1.76, 0.22, 0.228, skip='n-')
        Es.quad('pantalla', a0 + 0.07, a1 - 0.07, 1.11, 1.73, 0.229, uv=[(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)])
        Es.box('estructura', a0 + 0.02, a1 - 0.02, 1.82, 1.86, 0.0, 0.24, skip='n-')   # visera
        m.tubo('pared_baja', [(RX - 0.12, 1.84, 0.3), (RX - 0.12, RCH + 0.06, 0.3)], 0.025, n=6)
        self.col((RX - 0.62, 0.0, a0), (RX, 1.86, a1))
        # --- taquillas (pared oeste, a = z ∈ [-1.2, 1.0])
        n, b0, b1 = 4, -1.2, 1.0
        w = (b1 - b0) / n
        W.box('pared_baja', b0, b1, 0.0, 0.08, 0.0, 0.5, skip='n-b-')
        W.box('estructura', b0 - 0.01, b1 + 0.01, 2.0, 2.04, 0.0, 0.52, skip='n-')
        for i in range(n):
            c0, c1 = b0 + i * w, b0 + (i + 1) * w
            W.box('puerta', c0 + 0.004, c1 - 0.004, 0.08, 2.0, 0.0, 0.48, skip='n-b-b+', off='rnd')
            W.box('puerta', c0 + 0.02, c1 - 0.02, 0.1, 1.98, 0.48, 0.5, skip='n-', off='rnd')
            for k in range(6):                    # rendijas de ventilación
                yy = 1.62 + k * 0.045
                W.box('fondo', c0 + 0.12, c1 - 0.12, yy, yy + 0.018, 0.5, 0.503, skip='n-')
            W.box('estructura', c1 - 0.09, c1 - 0.06, 0.95, 1.15, 0.5, 0.53, skip='n-')   # tirador
            W.box('plastico', c0 + 0.14, c1 - 0.14, 1.4, 1.48, 0.5, 0.505, skip='n-')     # etiqueta
        self.col((-RX, 0.0, b0), (-RX + 0.53, 2.04, b1))
        # --- cajas de carga (esquina noroeste)
        for x0, x1, y0, y1, z0, z1 in ((-3.85, -3.0, 0.0, 0.62, -2.85, -2.1), (-3.75, -3.12, 0.62, 1.06, -2.78, -2.25),
                                       (-2.95, -2.42, 0.0, 0.5, -2.82, -2.3)):
            m.box('tuberia', x0, x1, y0, y1, z0, z1, skip='-y', off='rnd')
            for t in (0.18, 0.82):                # flejes
                yy = y0 + (y1 - y0) * t
                m.box('estructura', x0 - 0.008, x1 + 0.008, yy - 0.025, yy + 0.025, z0 - 0.008, z1 + 0.008, skip='-y+y')
            for xx in (x0, x1 - 0.06):            # cantoneras
                for zz in (z0, z1 - 0.06):
                    m.box('estructura', xx - 0.01, xx + 0.07, y0, y1 + 0.01, zz - 0.01, zz + 0.07, skip='-y')
            self.col((x0, y0, z0), (x1, y1, z1))
        # --- soporte vital (pared sur, a = x ∈ [-3.85, -2.4])
        a0, a1 = -3.85, -2.42
        S.box('estructura', a0, a1, 0.0, 2.3, 0.0, 0.62, skip='n-b-')
        S.box('pared_baja', a0 + 0.03, a1 - 0.03, 0.0, 0.12, 0.62, 0.64, skip='n-b-')
        for y0, y1 in ((0.2, 0.95), (1.05, 1.5)):
            S.box('plastico', a0 + 0.08, a1 - 0.08, y0, y1, 0.62, 0.64, skip='n-', off='rnd')
        for k in range(3):                        # manómetros
            cx = a0 + 0.3 + k * 0.4
            S.box('fondo', cx - 0.11, cx + 0.11, 1.6, 1.82, 0.62, 0.635, skip='n-')
            S.box('pantalla', cx - 0.08, cx + 0.08, 1.63, 1.79, 0.635, 0.64, skip='n-')
        for k in range(8):                        # rejilla superior
            yy = 1.92 + k * 0.042
            S.box('fondo', a0 + 0.1, a1 - 0.1, yy, yy + 0.02, 0.62, 0.625, skip='n-')
        for xx in (a0 + 0.35, a1 - 0.35):         # tuberías que suben al techo
            m.tubo('tuberia', [(xx, 2.3, RZ - 0.32), (xx, RH - 0.1, RZ - 0.32)], 0.06, n=10)
        m.tubo('tuberia', [(a1 - 0.1, 0.6, RZ - 0.4), (a1 + 0.25, 0.6, RZ - 0.4), (a1 + 0.25, 0.0, RZ - 0.4)], 0.04, n=8, caps=(False, False))
        self.col((a0, 0.0, RZ - 0.64), (a1 + 0.3, 2.3, RZ))
