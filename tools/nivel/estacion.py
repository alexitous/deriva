"""Trazado de un trozo de la estación Kepler-9: módulo central y pasillo con puerta cerrada al fondo.

Coordenadas de juego (metros, Y arriba). El módulo central ocupa x ∈ [-4, 4], z ∈ [-3, 3], con 3 m de
alto hasta el casco. El pasillo sale por la pared norte (z = -3) y llega hasta z = -15, con 2,5 m de ancho
y 2,6 m de alto. Las paredes acaban en un chaflán a 45° contra el techo, como en un módulo presurizado.

construir() devuelve la malla (geo.Malla) y los datos de juego: luces, colisiones, sondas, inicio y cámaras
de prueba.
"""
import math
from mathutils import Vector
from geo import Malla, celda, proyeccion, BLANCO

# tintes por panel (color de vértice, multiplica el albedo): pintura de lotes distintos y algún panel
# repuesto más nuevo o más sucio
TINTES_PANEL = [(1.0, 1.0, 1.0), (0.94, 0.96, 0.98), (0.98, 0.96, 0.91), (0.9, 0.93, 0.9), (0.96, 0.95, 0.95),
                (0.86, 0.88, 0.9), (1.0, 0.98, 0.95)]
TINTES_BAJO = [(1.0, 1.0, 1.0), (0.92, 0.95, 1.0), (0.95, 0.93, 0.9), (0.85, 0.87, 0.9)]


def _c(i, j):
    return celda(4, i, j, margen=0.003)


# Atlas de rótulos (rotulos_col.webp, 4 × 4 celdas de 256 px; j = 0 es la fila de abajo de la imagen).
# texturas.py dibuja cada celda en el mismo sitio: si se cambia aquí, hay que cambiarlo allí.
ROT = dict(
    C=[_c(0, 3), _c(1, 3), _c(2, 3), _c(3, 3), _c(0, 2)],          # placas de sección C-01 … C-05
    mando=_c(1, 2), botiquin=_c(2, 2), extintor_senal=_c(3, 2),
    extintor=_c(0, 1), tension=_c(1, 1), correa=_c(2, 1),
    armero=_c(0, 0), esclusa=_c(1, 0), grande=_c(2, 0),
    suelo=(0.752, 0.062, 0.998, 0.247),        # celda (3, 0): flecha de suelo arriba, franja amarilla lisa abajo
    amarillo=(0.758, 0.008, 0.992, 0.038),
    # celda (3, 1): arriba 4 franjas de color para cables; debajo, tres placas de identificación de 256 × 64
    ident=[(0.752, 0.3125 + 0.0625 * k + 0.002, 0.998, 0.375 + 0.0625 * k - 0.002) for k in (1, 0, -1)],
)
CABLES = [(0.75 + k * 0.0625 + 0.006, 0.44, 0.75 + (k + 1) * 0.0625 - 0.006, 0.496) for k in range(4)]
# Atlas de pantallas (pantalla_col.webp, 2 × 2): mapa táctico, terminal de suministros, sensores, puerta
PANT = dict(mapa=celda(2, 0, 1), terminal=celda(2, 1, 1), sensores=celda(2, 0, 0), puerta=celda(2, 1, 0))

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

    def der(self):
        """Dirección 'derecha' para quien mira la superficie de frente (desde el espacio libre)."""
        return (-self.en).cross(self.eb)

    def atlas(self, a0, a1, b0, b1, rect, d=0.0):
        """Proyección que lleva el rectángulo [a0, a1] × [b0, b1] del plano a la celda rect, sin espejar."""
        r = self.der()
        o = self.p(a0 if r.dot(self.ea) > 0 else a1, b0, d)
        return proyeccion(o, r, self.eb, abs(a1 - a0), b1 - b0, rect)

    def box(self, mat, a0, a1, b0, b1, d0, d1, skip='', off=None, rot=False, uvf=None, bisel=0.0):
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
        self.m.box(mat, lo[0], hi[0], lo[1], hi[1], lo[2], hi[2], skip=ws, off=off, rot=rot, uvf=uvf, bisel=bisel)

    def quad(self, mat, a0, a1, b0, b1, d, uv=None, back=False, uvf=None):
        pts = [self.p(a0, b0, d), self.p(a1, b0, d), self.p(a1, b1, d), self.p(a0, b1, d)]
        self.m.face(mat, pts, tuple(self.en * (-1 if back else 1)), uv=uv, uvf=uvf)

    def placa(self, mat, a0, a1, b0, b1, d0, d1, rect, bisel=0.004):
        """Placa (rótulo, pantalla, botiquín...) con la celda rect del atlas en su cara frontal."""
        self.box(mat, a0, a1, b0, b1, d0, d1, skip='n-', uvf=self.atlas(a0, a1, b0, b1, rect), bisel=bisel)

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
        # sondas: 0 centro del módulo y 1 mitad del pasillo (las dos que ya usaba el visor), 2 boca del
        # pasillo y 3 fondo. caja: volumen de la estancia para la corrección de paralaje.
        sala = dict(min=[-RX, 0.0, -RZ], max=[RX, RH, RZ])
        pas = dict(min=[-CW, 0.0, DOOR_Z], max=[CW, CH, CZ0])
        self.sondas = [dict(pos=[0.0, 1.6, 0.0], archivo='sonda0.webp', caja=sala),
                       dict(pos=[0.0, 1.6, -9.0], archivo='sonda1.webp', caja=pas),
                       dict(pos=[0.0, 1.6, -3.9], archivo='sonda2.webp', caja=pas),
                       dict(pos=[0.0, 1.6, -13.6], archivo='sonda3.webp', caja=pas)]
        self.goteos = []      # chorretones: dict(p, n, r, ancho, largo) en coordenadas de juego
        self.quemados = [dict(p=(0.0, 1.0, DOOR_Z + 0.1), radio=1.6)]   # marcas de quemado junto a la puerta del fondo
        self.tiras = []       # tiras de luz (emisivas que sí iluminan en el bake)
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
    def pared(self, pl, tramos, ytop, banda=True, abrir=(), sin_alto=()):
        """Paneles de pared entre el suelo y el arranque del chaflán (ytop), en cada tramo [a0, a1].
        Los paneles son celdas de atlas (pared_panel / pared_baja, 2 × 2 variantes) con tinte por panel.
        abrir: posiciones a cuyo panel alto se le quita la tapa (registro abierto con cables).
        sin_alto: posiciones cuyo panel alto no se pone (otra cosa ocupa ese hueco)."""
        m, rnd = self.m, self.m.rnd
        g = 0.012
        r = pl.der()
        for a0, a1 in tramos:
            if a1 - a0 < 0.05:
                continue
            n = max(1, round((a1 - a0) / 0.95))
            w = (a1 - a0) / n
            huecos = []
            for i in range(n):
                m0, m1 = a0 + i * w + g / 2, a0 + (i + 1) * w - g / 2
                if any(m0 <= x <= m1 for x in abrir):
                    huecos.append((m0 + 0.05, m1 - 0.05, 1.17, ytop - 0.06))
            # fondo de las juntas (casco), con los huecos de registro recortados
            if not huecos:
                pl.quad('fondo', a0, a1, 0.0, ytop, 0.0)
            else:
                h0, h1, y0, y1 = huecos[0]
                pl.quad('fondo', a0, h0, 0.0, ytop, 0.0)
                pl.quad('fondo', h1, a1, 0.0, ytop, 0.0)
                pl.quad('fondo', h0, h1, 0.0, y0, 0.0)
                pl.quad('fondo', h0, h1, y1, ytop, 0.0)
                self.registro(pl, h0, h1, y0, y1)
            m.tinte = (0.55, 0.56, 0.58)
            pl.box('estructura', a0, a1, 0.0, 0.16, 0.0, 0.07, skip='n-b-a-a+', off='rnd', bisel=0.012)   # zócalo
            m.tinte = BLANCO
            pl.box('goma', a0, a1, 0.16, 0.19, 0.0, 0.05, skip='n-a-a+', off='rnd', bisel=0.008)          # remate
            if banda:  # rebaje horizontal a media altura con un tubo de cables
                pl.box('estructura', a0, a1, 1.035, 1.065, 0.0, 0.022, skip='n-a-a+', bisel=0.005)
                m.tinte = (0.35, 0.36, 0.38)
                m.cyl('goma', pl.p(a0, 1.09, 0.03), pl.p(a1, 1.09, 0.03), 0.012, n=6, caps=(False, False))
                m.tinte = BLANCO
            for i in range(n):
                m0, m1 = a0 + i * w + g / 2, a0 + (i + 1) * w - g / 2
                # panel bajo: celda de atlas al azar y tinte propio
                yb0, yb1 = 0.19 + g, 0.98
                m.tinte = rnd.choice(TINTES_BAJO)
                cb = celda(2, rnd.randrange(2), rnd.randrange(2))
                pl.box('pared_baja', m0, m1, yb0, yb1, 0.0, PD - 0.005, skip='n-', uvf=pl.atlas(m0, m1, yb0, yb1, cb), bisel=0.007)
                # panel alto, con variantes de geometría y de atlas
                y0, y1 = 1.12, ytop - g
                m.tinte = rnd.choice(TINTES_PANEL)
                abierto = any(m0 <= x <= m1 for x in abrir)
                if any(m0 <= x <= m1 for x in sin_alto):
                    m.tinte = BLANCO
                    continue
                k = rnd.random()
                # la celda 3 (1, 1) lleva rótulo: que no salga en paneles estrechos ni demasiadas veces
                ci = rnd.choice([(0, 0), (1, 0), (0, 1), (0, 0), (1, 0)] + ([(1, 1)] if m1 - m0 > 0.6 else []))
                uvf = pl.atlas(m0, m1, y0, y1, celda(2, *ci))
                if abierto:
                    f = 0.05   # marco que queda al quitar la tapa
                    for bb in ((m0, m1, y0, y0 + f), (m0, m1, y1 - f, y1), (m0, m0 + f, y0 + f, y1 - f), (m1 - f, m1, y0 + f, y1 - f)):
                        pl.box('pared_panel', *bb, 0.0, PD, skip='n-', uvf=uvf, bisel=0.004)
                elif k < 0.45 or m1 - m0 < 0.4:
                    pl.box('pared_panel', m0, m1, y0, y1, 0.0, PD, skip='n-', uvf=uvf, bisel=0.008)
                    if rnd.random() < 0.6:   # tornillería en las esquinas
                        for aa in (m0 + 0.035, m1 - 0.035):
                            for yy in (y0 + 0.035, y1 - 0.035):
                                m.tinte = BLANCO
                                m.perno('metal_desnudo', pl.p(aa, yy, PD), tuple(pl.en), r=0.009, alto=0.005)
                elif k < 0.75:
                    # marco perimetral con placa interior rebajada
                    f = 0.07
                    pl.box('pared_panel', m0, m1, y0, y0 + f, 0.0, PD + 0.008, skip='n-', uvf=uvf, bisel=0.006)
                    pl.box('pared_panel', m0, m1, y1 - f, y1, 0.0, PD + 0.008, skip='n-', uvf=uvf, bisel=0.006)
                    pl.box('pared_panel', m0, m0 + f, y0 + f, y1 - f, 0.0, PD + 0.008, skip='n-b-b+', uvf=uvf, bisel=0.006)
                    pl.box('pared_panel', m1 - f, m1, y0 + f, y1 - f, 0.0, PD + 0.008, skip='n-b-b+', uvf=uvf, bisel=0.006)
                    pl.box('pared_panel', m0 + f, m1 - f, y0 + f, y1 - f, 0.0, PD - 0.012, skip='n-a-a+b-b+', uvf=uvf)
                    if rnd.random() < 0.5:   # placa de identificación
                        cx = (m0 + m1) / 2
                        m.tinte = BLANCO
                        pl.placa('rotulos', cx - 0.12, cx + 0.12, y1 - f - 0.16, y1 - f - 0.08, PD - 0.012, PD - 0.002,
                                 ROT['ident'][rnd.randrange(len(ROT['ident']))])
                else:
                    # rejilla de ventilación: placa con un hueco y lamas
                    hv0, hv1 = y0 + 0.12, y0 + 0.12 + min(0.5, (y1 - y0) * 0.45)
                    mm0, mm1 = m0 + 0.1, m1 - 0.1
                    pl.box('pared_panel', m0, m1, y0, hv0, 0.0, PD, skip='n-', uvf=uvf, bisel=0.006)
                    pl.box('pared_panel', m0, m1, hv1, y1, 0.0, PD, skip='n-', uvf=uvf, bisel=0.006)
                    pl.box('pared_panel', m0, mm0, hv0, hv1, 0.0, PD, skip='n-b-b+', uvf=uvf, bisel=0.006)
                    pl.box('pared_panel', mm1, m1, hv0, hv1, 0.0, PD, skip='n-b-b+', uvf=uvf, bisel=0.006)
                    m.tinte = (0.7, 0.72, 0.74)
                    yy = hv0 + 0.025
                    while yy < hv1 - 0.03:
                        pl.box('estructura', mm0, mm1, yy, yy + 0.014, 0.004, PD - 0.006, skip='n-a-a+')
                        yy += 0.045
                    # chorretón bajo la rejilla (lo pinta la textura de suciedad)
                    self.goteos.append(dict(p=pl.p((mm0 + mm1) / 2, hv0, PD), n=tuple(pl.en), r=tuple(r),
                                            ancho=mm1 - mm0, largo=hv0 - 0.2))
                m.tinte = BLANCO
            m.tinte = BLANCO

    def registro(self, pl, a0, a1, b0, b1, prof=0.16):
        """Panel de registro abierto: hueco en la pared con mazos de cables, una caja de empalmes y el
        fondo del casco."""
        m, rnd = self.m, self.m.rnd
        pl.quad('fondo', a0, a1, b0, b1, -prof)
        for aa, h in ((a0, 1), (a1, -1)):
            m.face('fondo', [pl.p(aa, b0, -prof), pl.p(aa, b1, -prof), pl.p(aa, b1, 0), pl.p(aa, b0, 0)], tuple(pl.ea * h))
        for bb, h in ((b0, 1), (b1, -1)):
            m.face('fondo', [pl.p(a0, bb, -prof), pl.p(a1, bb, -prof), pl.p(a1, bb, 0), pl.p(a0, bb, 0)], tuple(pl.eb * h))
        # caja de empalmes
        cx = a0 + (a1 - a0) * 0.62
        pl.box('plastico', cx - 0.11, cx + 0.11, b0 + 0.35, b0 + 0.62, -prof, -prof + 0.08, skip='n-', bisel=0.006)
        pl.placa('rotulos', cx - 0.08, cx + 0.08, b0 + 0.52, b0 + 0.6, -prof + 0.08, -prof + 0.083, ROT['tension'], bisel=0.0)
        # mazos de cables verticales, algunos se curvan hacia la caja
        for k in range(7):
            aa = a0 + 0.05 + k * (a1 - a0 - 0.1) / 6.5
            rr = 0.008 + rnd.random() * 0.008
            dd = -prof + 0.025 + rnd.random() * 0.07
            rect = CABLES[rnd.randrange(len(CABLES))]
            if k % 3 == 0:
                m.tubo('rotulos', [pl.p(aa, b0 - 0.02, dd), pl.p(aa, b0 + 0.42, dd), pl.p(cx - 0.11, b0 + 0.46, dd)], rr, n=6, caps=(False, True), rect=rect, codos=False)
            else:
                m.cyl('rotulos', pl.p(aa, b0 - 0.02, dd), pl.p(aa, b1 + 0.02, dd), rr, n=6, caps=(False, False), rect=rect)
        # dos cables sueltos que cuelgan fuera del hueco
        for k, (da, caida) in enumerate(((0.3, 0.32), (0.55, 0.22))):
            aa = a0 + (a1 - a0) * da
            rect = CABLES[k]
            pts = [pl.p(aa, b1 - 0.1, -prof + 0.05), pl.p(aa + 0.02, b1 - 0.16, 0.06), pl.p(aa + 0.05, b1 - 0.16 - caida, 0.09)]
            for p, q in zip(pts[:-1], pts[1:]):
                m.cyl('rotulos', p, q, 0.009, n=6, caps=(False, True), rect=rect)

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
                    m.tinte = self.m.rnd.choice([(1.0, 1.0, 1.0), (0.93, 0.94, 0.96), (0.97, 0.96, 0.93)])
                    pl.box('techo', a0, a1, b0, b1, 0.0, prof, skip='n-', off='rnd', bisel=0.008)
                    m.tinte = BLANCO
                    continue
                hw, hh = hueco
                cx, cz = (a0 + a1) / 2, (b0 + b1) / 2
                ha0, ha1, hb0, hb1 = cx - hw / 2, cx + hw / 2, cz - hh / 2, cz + hh / 2
                pl.box('estructura', a0, a1, b0, hb0, 0.0, prof, skip='n-')
                pl.box('estructura', a0, a1, hb1, b1, 0.0, prof, skip='n-')
                pl.box('estructura', a0, ha0, hb0, hb1, 0.0, prof, skip='n-b-b+')
                pl.box('estructura', ha1, a1, hb0, hb1, 0.0, prof, skip='n-b-b+')
                # difusor rebajado
                mat = {'on': 'luz_techo', 'averiada': 'luz_techo', 'tenue': 'luz_tenue', 'off': 'plastico'}[est]
                pl.quad(mat, ha0, ha1, hb0, hb1, 0.012, uv=[(0, 0), (1, 0), (1, 1), (0, 1)])
                # lamas del difusor (rejilla antideslumbrante)
                for k in range(1, 4):
                    bb = hb0 + (hb1 - hb0) * k / 4
                    pl.box('estructura', ha0, ha1, bb - 0.006, bb + 0.006, 0.012, prof - 0.004, skip='n-a-a+')
                if est != 'off':
                    self.luces.append(dict(pos=(cx, y + prof - 0.035, cz), tam=(hw, hh), tipo='techo',
                                           nivel=0.22 if est == 'tenue' else 1.0, averiada=est == 'averiada'))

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
            pl.box('goma', x0, x1, 0.02, h - 0.02, 0.09, 0.105, skip='n-', bisel=0.004)
            # franjas de aviso en el canto de cada hoja y tornillería de los refuerzos
            x0, x1 = sorted((sx * (w - 0.08), sx * (w - 0.005)))
            pl.box('aviso', x0, x1, 0.05, h - c - 0.05, 0.09, 0.095, skip='n-')
            for yb in (0.35, 1.0, 1.55):
                for xx in (sx * 0.1, sx * (w - 0.13)):
                    self.m.perno('metal_desnudo', pl.p(xx, yb + 0.035, 0.115), tuple(pl.en), r=0.01, alto=0.006)
        if luz:   # piloto de emergencia sobre la puerta
            hy = h + 0.12
            pl.box('estructura', -0.17, 0.17, hy - 0.08, hy + 0.08, prof, prof + 0.07, skip='n-')
            pl.box('luz_emergencia', -0.13, 0.13, hy - 0.055, hy + 0.055, prof + 0.07, prof + 0.1, skip='n-')
            pos = pl.p(0.0, hy, prof + 0.25)
            self.luces.append(dict(pos=pos, tam=(0.26, 0.11), tipo='emergencia', nivel=1.0))

    # ------------------------------------------------------------------ piezas comunes
    def bandeja(self, pl, a0, a1, y, d0=0.04, ancho=0.2, ncables=7, soportes=0.8):
        """Bandeja de cables en una pared, de a0 a a1 a la altura y, con mazos de cables de colores."""
        m, rnd = self.m, self.m.rnd
        d1 = d0 + ancho
        m.tinte = (0.75, 0.76, 0.78)
        pl.box('estructura', a0, a1, y, y + 0.012, d0, d1, skip='a-a+')
        pl.box('estructura', a0, a1, y + 0.012, y + 0.07, d1 - 0.01, d1, skip='a-a+', bisel=0.003)
        aa = a0 + 0.1
        while aa < a1 - 0.05:                       # escuadras
            pl.box('estructura', aa - 0.015, aa + 0.015, y - 0.12, y, 0.0, d1 - 0.02, skip='n-', bisel=0.004)
            aa += soportes
        m.tinte = BLANCO
        for k in range(ncables):
            rr = 0.009 + rnd.random() * 0.01
            dd = d0 + 0.02 + (ancho - 0.04) * (k + 0.5) / ncables
            p0, p1 = pl.p(a0, y + 0.012 + rr, dd), pl.p(a1, y + 0.012 + rr, dd)
            if rnd.random() < 0.4:
                m.cyl('rotulos', p0, p1, rr, n=6, caps=(False, False), rect=CABLES[rnd.randrange(len(CABLES))])
            else:
                m.tinte = rnd.choice([(0.25, 0.25, 0.26), (0.4, 0.4, 0.42), (0.18, 0.18, 0.2)])
                m.cyl('goma', p0, p1, rr, n=6, caps=(False, False))
                m.tinte = BLANCO
        # bridas cada cierto trecho
        aa = a0 + 0.35
        while aa < a1 - 0.1:
            pl.box('goma', aa - 0.006, aa + 0.006, y + 0.012, y + 0.05, d0 + 0.01, d1 - 0.012, skip='n-b-')
            aa += 0.7

    def cornisa(self, pl, a0, a1, y, d=PD):
        """Tira de luz oculta en una repisa al pie del chaflán: ilumina hacia arriba el chaflán y el techo."""
        pl.box('estructura', a0, a1, y - 0.05, y, d - 0.04, d + 0.09, skip='n-', bisel=0.006)
        pl.box('estructura', a0, a1, y, y + 0.045, d + 0.075, d + 0.09, skip='n-a-a+', bisel=0.004)
        pts = [pl.p(a0, y + 0.002, d + 0.01), pl.p(a1, y + 0.002, d + 0.01), pl.p(a1, y + 0.002, d + 0.07), pl.p(a0, y + 0.002, d + 0.07)]
        self.m.face('tira_luz', pts, (0, 1, 0), uv=[(0.1, 0.1), (0.9, 0.1), (0.9, 0.9), (0.1, 0.9)])
        self.tiras.append(dict(a=pts[0], b=pts[2]))

    def tira_techo(self, x0, x1, z, y):
        """Tira de luz vista, colgada bajo el techo a lo largo de x."""
        m = self.m
        m.box('estructura', x0, x1, y - 0.03, y, z - 0.03, z + 0.03, skip='+y', bisel=0.006)
        pts = [(x0 + 0.02, y - 0.0305, z - 0.015), (x1 - 0.02, y - 0.0305, z - 0.015), (x1 - 0.02, y - 0.0305, z + 0.015), (x0 + 0.02, y - 0.0305, z + 0.015)]
        m.face('tira_luz', pts, (0, -1, 0), uv=[(0.1, 0.1), (0.9, 0.1), (0.9, 0.9), (0.1, 0.9)])
        self.tiras.append(dict(a=pts[0], b=pts[2]))

    def marca_suelo(self, mat, x0, x1, z0, z1, rect=None, arriba=(0, 0, -1)):
        """Pintura en el suelo (2 mm por encima de las placas). rect: celda de atlas con 'arriba' hacia la
        dirección indicada (-z o +z); sin rect, proyección en mosaico."""
        y = 0.002
        pts = [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)]
        uv = None
        if rect:
            u0, v0, u1, v1 = rect
            if arriba[2] < 0:    # arriba = -z: z0 arriba, x0 a la izquierda
                uv = [(u0, v1), (u1, v1), (u1, v0), (u0, v0)]
            else:                # arriba = +z: x1 a la izquierda
                uv = [(u1, v0), (u0, v0), (u0, v1), (u1, v1)]
        self.m.face(mat, pts, (0, 1, 0), uv=uv)

    def correa(self, x0, x1, y1, zc, eje='x', z0=None, z1=None):
        """Correa de carga naranja sobre una caja: pasa por encima y baja por los dos lados hasta un
        anclaje en el suelo. eje='x': la correa cruza la caja a lo largo de x a la altura zc."""
        m = self.m
        w, t = 0.022, 0.004
        rect = ROT['correa']
        if eje == 'x':
            uvf = proyeccion((x0, 0, zc - w), (1, 0, 0), (0, 0, 1), 0.4, 2 * w, rect)
            m.box('rotulos', x0 - t, x1 + t, y1, y1 + t, zc - w, zc + w, skip='-y', uvf=uvf)
            for xx, s in ((x0, -1), (x1, 1)):
                uvs = proyeccion((xx, 0, zc - w), (0, 1, 0), (0, 0, 1), 0.4, 2 * w, rect)
                m.box('rotulos', min(xx, xx + s * t), max(xx, xx + s * t), 0.0, y1, zc - w, zc + w, skip='-y+y', uvf=uvs)
                m.tinte = (0.6, 0.6, 0.62)
                m.cyl('metal_desnudo', (xx + s * 0.06, 0.0, zc - 0.03), (xx + s * 0.06, 0.012, zc - 0.03), 0.025, n=6, caps=(False, True))
                m.tinte = BLANCO
            m.box('metal_desnudo', x1 + t, x1 + t + 0.02, y1 * 0.45, y1 * 0.45 + 0.09, zc - 0.03, zc + 0.03, bisel=0.004)  # carraca
        else:
            uvf = proyeccion((zc - w, 0, z0), (0, 0, 1), (1, 0, 0), 0.4, 2 * w, rect)
            m.box('rotulos', zc - w, zc + w, y1, y1 + t, z0 - t, z1 + t, skip='-y', uvf=uvf)
            for zz, s in ((z0, -1), (z1, 1)):
                uvs = proyeccion((zc - w, 0, zz), (0, 1, 0), (1, 0, 0), 0.4, 2 * w, rect)
                m.box('rotulos', zc - w, zc + w, 0.0, y1, min(zz, zz + s * t), max(zz, zz + s * t), skip='-y+y', uvf=uvs)
            m.box('metal_desnudo', zc - 0.03, zc + 0.03, y1 * 0.45, y1 * 0.45 + 0.09, z1 + t, z1 + t + 0.02, bisel=0.004)

    def caja_carga(self, x0, x1, y0, y1, z0, z1, tinte, correa=True):
        m = self.m
        m.tinte = tinte
        m.box('tuberia', x0, x1, y0, y1, z0, z1, skip='-y', off='rnd', bisel=0.012)
        m.tinte = (0.6, 0.6, 0.62)
        for t in (0.18, 0.82):                # flejes
            yy = y0 + (y1 - y0) * t
            m.box('estructura', x0 - 0.008, x1 + 0.008, yy - 0.025, yy + 0.025, z0 - 0.008, z1 + 0.008, skip='-y+y')
        for xx in (x0, x1 - 0.06):            # cantoneras
            for zz in (z0, z1 - 0.06):
                m.box('estructura', xx - 0.01, xx + 0.07, y0, y1 + 0.01, zz - 0.01, zz + 0.07, skip='-y', bisel=0.006)
        m.tinte = BLANCO
        # placa de identificación en la cara +z y en la -x
        cx = (x0 + x1) / 2
        F = Plano(m, (0, 0, z1), (1, 0, 0), (0, 1, 0), (0, 0, 1))
        yy = y0 + (y1 - y0) * 0.5
        F.placa('rotulos', cx - 0.12, cx + 0.12, yy - 0.04, yy + 0.04, 0.0, 0.003, ROT['ident'][int(x0 * 7) % 3], bisel=0.0)
        if correa and y0 < 0.01:
            self.correa(x0, x1, y1, (z0 + z1) / 2 + 0.07)
        self.col((x0, y0, z0), (x1, y1, z1))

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
        self.pared(Es, [(-RZ, -1.95), (-0.45, -0.2), (0.8, RZ)], RCH)
        Es.quad('fondo', -1.95, -0.45, 0.0, RCH, 0.0)
        Es.quad('fondo', -0.2, 0.8, 0.0, RCH, 0.0)
        HX = 0.8                                                         # escotilla de la pared sur
        S.quad('fondo', -RX, rw[0][0], 0.0, RCH, 0.0)
        self.pared(S, [(rw[0][1], HX - 0.95), (HX + 0.95, rw[1][0]), (rw[1][1], RX)], RCH)
        S.quad('fondo', rw[0][0], rw[0][1], 0, RCH, 0)
        S.quad('fondo', rw[1][0], rw[1][1], 0, RCH, 0)
        self.pared(N, [(-RX, rw[0][0]), (rw[0][1], -1.45), (1.45, rw[1][0]), (rw[1][1], RX)], RCH, abrir=[-1.76])
        N.quad('fondo', rw[0][0], rw[0][1], 0, RCH, 0)
        N.quad('fondo', rw[1][0], rw[1][1], 0, RCH, 0)
        # chaflanes con juntas alineadas con los marcos
        self.chaflan(W, -RZ, RZ, RCH, RH, RCI, [-1.5, 0.0, 1.5])
        self.chaflan(Es, -RZ, RZ, RCH, RH, RCI, [-1.5, 0.0, 1.5])
        for pl in (S, N):
            self.chaflan(pl, -RX, RX, RCH, RH, RCI, [-3.0, -2.2, -1.1, 0.0, 1.1, 2.2, 3.0])
        # tiras de luz ocultas al pie de los chaflanes (bañan el chaflán y el techo) y tiras vistas en el techo
        for pl in (S, N):
            for a0, a1 in ((-RX + 0.14, rw[0][0]), (rw[0][1], rw[1][0]), (rw[1][1], RX - 0.14)):
                self.cornisa(pl, a0, a1, RCH)
        for pl in (W, Es):
            self.cornisa(pl, -RZ + 0.14, RZ - 0.14, RCH)
        for z in (-2.5, 2.5):
            self.tira_techo(rw[0][1] + 0.05, rw[1][0] - 0.05, z, RH - 0.07)
        # pilastras en las esquinas
        for sx in (-1, 1):
            for sz in (-1, 1):
                x, z = sx * RX, sz * RZ
                m.box('estructura', min(x, x - sx * 0.14), max(x, x - sx * 0.14), 0, RCH,
                      min(z, z - sz * 0.14), max(z, z - sz * 0.14), skip=('+x' if sx > 0 else '-x') + ('+z' if sz > 0 else '-z') + '-y',
                      bisel=0.01)
        # suelo: placas alrededor del foso con rejilla
        self.suelo_placas(-RX, -GX, -RZ, RZ, 4, 6)
        self.suelo_placas(GX, RX, -RZ, RZ, 4, 6)
        self.suelo_placas(-GX, GX, GZ_ROOM, RZ, 1, 2)
        # señalización en el suelo: líneas amarillas junto al foso, franja de aviso en el umbral y flecha
        for sx in (-1, 1):
            self.marca_suelo('rotulos', min(sx * 0.48, sx * 0.53), max(sx * 0.48, sx * 0.53), -RZ + 0.2, GZ_ROOM, rect=ROT['amarillo'])
        self.marca_suelo('rotulos', -0.53, 0.53, GZ_ROOM + 0.02, GZ_ROOM + 0.07, rect=ROT['amarillo'])
        for x0, x1 in ((-1.05, -0.5), (0.5, 1.05)):
            self.marca_suelo('aviso', x0, x1, -RZ + 0.2, -RZ + 0.45)
        self.marca_suelo('rotulos', 0.62, 1.05, -2.45, -1.65, rect=ROT['suelo'], arriba=(0, 0, -1))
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
                       skip='b-' + ('a+' if sz > 0 else 'a-'), bisel=0.012)
                for yy in (0.4, 1.2, 2.0):        # pernos en la cara del pórtico
                    for xx in (x - RIBW - 0.0, x + RIBW):
                        m.perno('metal_desnudo', (xx, yy, sz * (RZ - 0.075)), (1 if xx > x else -1, 0, 0), r=0.011, alto=0.007)
            for sz in (-1, 1):
                self.col((x - RIBW, 0, sz * RZ - (0.15 if sz > 0 else 0)), (x + RIBW, RH, sz * RZ + (0 if sz > 0 else 0.15)))
        # conducto de ventilación a lo largo de x y tuberías junto a la pared norte
        zd0, zd1, yd0, yd1 = 1.45, 1.95, 2.5, 2.82
        m.box('conducto', -RX, RX, yd0, yd1, zd0, zd1, skip='-x+x', bisel=0.015)
        xx = -RX + 0.6
        while xx < RX:
            m.box('estructura', xx - 0.025, xx + 0.025, yd0 - 0.025, yd1 + 0.025, zd0 - 0.025, zd1 + 0.025, bisel=0.008)
            for zz in (zd0 - 0.05, zd1 + 0.04):   # tirantes al techo
                m.box('estructura', xx - 0.01, xx + 0.01, yd1, RH - 0.07, zz, zz + 0.01)
            xx += 1.3
        self.goteos.append(dict(p=(0.0, yd0, zd1 + 0.002), n=(0, 0, 1), r=(1, 0, 0), ancho=7.6, largo=0.0, techo=True))
        m.tubo('tuberia', [(-RX, 2.66, -2.42), (RX, 2.66, -2.42)], 0.05, n=10)
        m.tubo('tuberia', [(-RX, 2.54, -2.5), (RX, 2.54, -2.5)], 0.035, n=8)
        xx = -RX + 0.5
        while xx < RX:
            m.box('estructura', xx - 0.02, xx + 0.02, 2.48, 2.72, -2.58, -2.36, bisel=0.006)
            xx += 1.5
        # bandejas de cables bajo el chaflán, en las paredes largas
        self.bandeja(W, -RZ + 0.2, RZ - 0.2, 2.27)
        self.bandeja(Es, -RZ + 0.2, RZ - 0.2, 2.27)
        # marco del paso al pasillo (lado del módulo)
        hp = hueco_puerta(1.05, 2.3, 0.3)
        outer = [(-1.45, 0.0), (1.45, 0.0), (1.45, 2.0), (1.45, RCH), (-1.45, RCH), (-1.45, 2.0)]
        N.anillo('estructura', hp, outer, 0.0, 0.18, exterior=True, back=False)
        for sx in (-1, 1):                         # bandas de aviso en las jambas
            N.box('aviso', sx * 1.05 - (0.0 if sx > 0 else 0.03), sx * 1.05 + (0.03 if sx > 0 else 0.0), 0.0, 2.0, 0.02, 0.16, skip='n-n+')
            for yy in (0.3, 1.0, 1.7):
                m.perno('metal_desnudo', N.p(sx * 1.25, yy, 0.18), (0, 0, 1), r=0.012, alto=0.007)
        N.placa('rotulos', -0.45, 0.45, 2.315, 2.435, 0.18, 0.19, ROT['mando'])   # rótulo sobre el paso
        self.col((-RX - 0.5, -0.6, -RZ - 0.5), (-1.05, RH + 0.5, -RZ + 0.18))
        self.col((1.05, -0.6, -RZ - 0.5), (RX + 0.5, RH + 0.5, -RZ + 0.18))
        self.col((-1.45, 2.3, -RZ - 0.5), (1.45, RH + 0.5, -RZ + 0.18))
        # escotilla sellada en la pared sur, con su rótulo
        S2 = Plano(m, (HX, 0, RZ), (1, 0, 0), (0, 1, 0), (0, 0, -1))
        self.puerta(S2, hueco_puerta(0.65, 2.05, 0.25),
                    [(-0.95, 0.0), (0.95, 0.0), (0.95, 1.8), (0.95, 2.35), (-0.95, 2.35), (-0.95, 1.8)], 0.15, True)
        S2.placa('rotulos', -0.3, 0.3, 2.13, 2.27, 0.15, 0.16, ROT['esclusa'])
        # número de sección grande, pintado en la pared oeste junto a la esquina
        W.placa('rotulos', 1.25, 1.85, 1.55, 2.15, PD + 0.012, PD + 0.014, ROT['grande'], bisel=0.0)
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
        PZ0, PZ1 = -12.62, -11.38                                       # puerta lateral (pared izquierda)
        tramos_L = []
        for t0, t1 in tramos:
            if t0 < PZ0 and t1 > PZ1:
                tramos_L += [(t0, PZ0), (PZ1, t1)]
            else:
                tramos_L.append((t0, t1))
        self.pared(L, tramos_L, CCH, abrir=[-7.6])
        self.pared(R, tramos, CCH)
        for pl in (L, R):
            for r in RIBS_C:
                pl.quad('fondo', r - RIBW, r + RIBW, 0.0, CCH, 0.0)
            self.chaflan(pl, DOOR_Z, CZ0, CCH, CH, CCI, cortes, miter=(False, False))
        self.puerta_lateral(L, PZ0, PZ1)
        # techo y casco
        x0 = CW - CCI
        m.face('fondo', [(-x0, CH, DOOR_Z), (x0, CH, DOOR_Z), (x0, CH, CZ0), (-x0, CH, CZ0)], (0, -1, 0))
        estados = ['off', 'tenue', 'on', 'off', 'averiada', 'on']   # de la puerta hacia el módulo
        for k, (t0, t1) in enumerate(tramos):
            self.techo(-x0, x0, t0, t1, CH - 0.07, 1, 1, luces={(0, 0): estados[k]}, hueco=(0.28, 1.1))
        # marcos estructurales con su placa de número de sección
        sec = sec_pasillo()
        inn = encoger(sec, 0.12)
        for k, r in enumerate(sorted(RIBS_C, reverse=True)):
            pl = Plano(m, (0, 0, r), (1, 0, 0), (0, 1, 0), (0, 0, 1))
            pl.anillo('estructura', inn, sec, -RIBW, RIBW)
            for sx in (-1, 1):
                pl.box('estructura', sx * CW - (0.2 if sx > 0 else -0.2), sx * CW, 0.0, 0.1, -RIBW - 0.04, RIBW + 0.04,
                       skip='b-' + ('a+' if sx > 0 else 'a-'), bisel=0.01)
                Pc = Plano(m, (sx * (CW - 0.12), 0, r), (0, 0, 1), (0, 1, 0), (-sx, 0, 0))
                Pc.placa('rotulos', -0.1, 0.1, 1.42, 1.62, 0.0, 0.006, ROT['C'][k])
                for yy in (0.3, 0.9, 1.9):
                    for zz in (r - RIBW + 0.03, r + RIBW - 0.03):
                        m.perno('metal_desnudo', (sx * (CW - 0.12), yy, zz), (-sx, 0, 0), r=0.01, alto=0.006)
                self.col((min(sx * CW, sx * (CW - 0.12)), 0, r - RIBW), (max(sx * CW, sx * (CW - 0.12)), CH, r + RIBW))
        # suelo: placas a los lados del foso con rejilla, líneas amarillas y franjas de aviso
        n = 12
        self.suelo_placas(-CW, -GX, DOOR_Z, CZ0, 1, n)
        self.suelo_placas(GX, CW, DOOR_Z, CZ0, 1, n)
        self.foso_rejilla(DOOR_Z + 0.18, GZ_ROOM, 16)
        for sx in (-1, 1):
            self.marca_suelo('rotulos', min(sx * 0.48, sx * 0.53), max(sx * 0.48, sx * 0.53), DOOR_Z + 0.5, CZ0 - 0.3, rect=ROT['amarillo'])
        for z0 in (CZ0 - 0.6, DOOR_Z + 0.25):
            for x0_, x1_ in ((-1.2, -0.5), (0.5, 1.2)):
                self.marca_suelo('aviso', x0_, x1_, z0, z0 + 0.25)
        for x0_, x1_ in ((-1.2, -0.5),):
            self.marca_suelo('aviso', x0_, x1_, PZ0 + 0.1, PZ1 - 0.1)
        self.marca_suelo('rotulos', 0.6, 1.05, -9.6, -8.8, rect=ROT['suelo'], arriba=(0, 0, 1))
        # tuberías por la pared derecha, bajo el chaflán
        for y, r in ((2.04, 0.045), (1.9, 0.035)):
            m.tubo('tuberia', [(CW - 0.1, y, DOOR_Z + 0.18), (CW - 0.1, y, CZ0 - 0.25)], r, n=8)
            self.goteos.append(dict(p=(CW - PD, y - r, (DOOR_Z + CZ0) / 2), n=(-1, 0, 0), r=(0, 0, 1),
                                    ancho=abs(CZ0 - DOOR_Z) - 0.5, largo=y - 0.3, tuberia=True))
        for r_ in RIBS_C + [-4.0]:
            zz = r_ + 1.0
            if zz < CZ0 - 0.3:
                m.box('estructura', CW - 0.17, CW - PD, 1.84, 2.1, zz - 0.02, zz + 0.02, skip='+x', bisel=0.005)
        # una válvula de volante en la tubería gruesa
        m.cyl('metal_desnudo', (CW - 0.1, 2.04, -10.0), (CW - 0.24, 2.04, -10.0), 0.012, n=6)
        m.tinte = (0.9, 0.25, 0.15)
        m.cyl('tuberia', (CW - 0.24, 2.04, -10.0), (CW - 0.26, 2.04, -10.0), 0.09, n=10)
        m.tinte = BLANCO
        # bandeja de cables por la pared izquierda (más cables que cuelgan junto al registro abierto)
        self.bandeja(L, DOOR_Z + 0.18, CZ0 - 0.25, 2.05, d0=0.05, ancho=0.2, ncables=8, soportes=1.0)
        # panel arrancado: el registro abierto en z = -7.6 y la tapa apoyada contra la pared
        self.tapa_caida(-7.58)
        # paso al módulo, lado del pasillo: marco que rellena la sección
        P2 = Plano(m, (0, 0, CZ0), (1, 0, 0), (0, 1, 0), (0, 0, -1))
        P2.anillo('estructura', hueco_puerta(1.05, 2.3, 0.3), sec, 0.0, 0.25, back=False)
        # puerta cerrada del fondo con piloto rojo
        D = Plano(m, (0, 0, DOOR_Z), (1, 0, 0), (0, 1, 0), (0, 0, 1))
        hd = hueco_puerta(0.8, 2.1, 0.3)
        self.puerta(D, hd, sec, 0.18, False, luz=True)
        # cuadro de mando junto a la puerta
        D.box('plastico', 0.88, 1.14, 1.05, 1.5, 0.18, 0.25, skip='n-', bisel=0.008)
        D.quad('pantalla', 0.92, 1.1, 1.22, 1.44, 0.252, uvf=D.atlas(0.92, 1.1, 1.22, 1.44, PANT['puerta']))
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

    def puerta_lateral(self, pl, a0, a1):
        """Puerta lateral cerrada (mantenimiento) en una pared del pasillo, entre a0 y a1."""
        m = self.m
        hy = 2.05
        pl.quad('fondo', a0, a1, 0.0, CCH, 0.0)
        f = 0.12
        m.tinte = (0.8, 0.82, 0.85)
        pl.box('estructura', a0, a0 + f, 0.0, hy + f, 0.0, 0.09, skip='n-b-', bisel=0.01)
        pl.box('estructura', a1 - f, a1, 0.0, hy + f, 0.0, 0.09, skip='n-b-', bisel=0.01)
        pl.box('estructura', a0, a1, hy, CCH, 0.0, 0.09, skip='n-', bisel=0.01)
        m.tinte = BLANCO
        for aa in (a0 + f, a1 - f - 0.03):       # franjas de aviso en las jambas
            pl.box('aviso', aa, aa + 0.03, 0.0, hy, 0.01, 0.085, skip='n-n+')
        # hoja corredera algo rehundida, con mirilla, refuerzos y barra de cierre
        b0, b1 = a0 + f, a1 - f
        m.tinte = (0.85, 0.9, 0.95)
        pl.box('puerta', b0, b1, 0.0, hy, 0.0, 0.035, skip='n-b-', off='rnd', bisel=0.008)
        m.tinte = BLANCO
        cm = (b0 + b1) / 2
        pl.box('fondo', cm - 0.15, cm + 0.15, 1.45, 1.75, 0.035, 0.037, skip='n-')
        pl.box('estructura', cm - 0.18, cm + 0.18, 1.42, 1.45, 0.035, 0.05, skip='n-', bisel=0.004)
        pl.box('estructura', cm - 0.18, cm + 0.18, 1.75, 1.78, 0.035, 0.05, skip='n-', bisel=0.004)
        for yy in (0.25, 0.9):
            pl.box('estructura', b0 + 0.05, b1 - 0.05, yy, yy + 0.06, 0.035, 0.055, skip='n-', bisel=0.005)
        m.cyl('metal_desnudo', pl.p(b1 - 0.1, 0.85, 0.07), pl.p(b1 - 0.1, 1.25, 0.07), 0.016, n=8)
        for yy in (0.85, 1.25):
            pl.box('metal_desnudo', b1 - 0.115, b1 - 0.085, yy - 0.02, yy + 0.02, 0.035, 0.07, skip='n-')
        # cuadro de acceso en la jamba y rótulo encima
        pl.box('plastico', a1 - f + 0.015, a1 - 0.015, 1.15, 1.42, 0.09, 0.12, skip='n-', bisel=0.005)
        pl.box('luz_emergencia', a1 - f / 2 - 0.015, a1 - f / 2 + 0.015, 1.36, 1.39, 0.12, 0.125, skip='n-')
        pl.placa('rotulos', cm - 0.3, cm + 0.3, hy + 0.025, hy + 0.125, 0.09, 0.096, ROT['ident'][1])

    def tapa_caida(self, zc):
        """Tapa de un panel arrancado, apoyada contra la pared izquierda del pasillo."""
        m = self.m
        abajo, arriba = Vector((-CW + 0.33, 0.0, zc)), Vector((-CW + PD + 0.02, 0.98, zc))
        d = (arriba - abajo)
        ey = d * 0.5
        nrm = Vector((d.y, -d.x, 0)).normalized()          # normal hacia el pasillo
        if nrm.x < 0:
            nrm = -nrm
        c = (abajo + arriba) * 0.5 + nrm * 0.012
        ez = Vector((0, 0, 0.4))
        m.tinte = (0.9, 0.92, 0.9)
        uvf = proyeccion(tuple(c - ey - ez), (0, 0, 1), tuple(d.normalized()), 0.8, d.length, celda(2, 1, 0))
        m.obox('pared_panel', tuple(c), tuple(nrm * 0.012), tuple(ey), tuple(ez), uvf=uvf)
        m.tinte = BLANCO
        self.col((-CW, 0.0, zc - 0.42), (-CW + 0.36, 1.0, zc + 0.42))

    # ------------------------------------------------------------------ muebles
    def muebles(self):
        self.terminal()
        self.taquillas()
        self.soporte_vital()
        self.mesa_mando()
        self.armero()
        self.pared_detalles()
        # cajas de carga con correas: esquina noroeste y esquina noreste
        oliva, gris, naranja, azul = (0.78, 0.88, 0.62), (0.7, 0.72, 0.75), (1.0, 0.78, 0.55), (0.62, 0.75, 0.95)
        self.caja_carga(-3.85, -3.0, 0.0, 0.62, -2.85, -2.1, oliva)
        self.caja_carga(-3.75, -3.12, 0.62, 1.06, -2.78, -2.25, gris, correa=False)
        self.caja_carga(-2.95, -2.42, 0.0, 0.5, -2.82, -2.3, naranja)
        self.caja_carga(2.45, 3.3, 0.0, 0.7, -2.86, -2.2, azul)
        self.caja_carga(2.55, 3.15, 0.7, 1.08, -2.8, -2.3, oliva, correa=False)
        self.caja_carga(3.36, 3.84, 0.0, 0.52, -2.84, -2.36, gris)
        self.correa(0, 0, 1.06, -3.43, eje='z', z0=-2.78, z1=-2.25)

    def terminal(self):
        """Terminal de compra (pared este, a = z ∈ [-0.2, 0.8])."""
        m, Es = self.m, self.planos['E']
        a0, a1 = -0.2, 0.8
        m.tinte = (0.5, 0.5, 0.52)
        Es.box('estructura', a0 + 0.03, a1 - 0.03, 0.0, 0.1, 0.0, 0.52, skip='n-b-', bisel=0.01)
        m.tinte = BLANCO
        Es.box('plastico', a0, a1, 0.1, 0.84, 0.0, 0.58, skip='n-', bisel=0.02)
        Es.box('fondo', a0 + 0.06, a1 - 0.06, 0.2, 0.74, 0.58, 0.585, skip='n-')       # tapa de registro
        Es.box('plastico', a0 + 0.1, a1 - 0.1, 0.25, 0.69, 0.585, 0.595, skip='n-', bisel=0.004)
        for aa in (a0 + 0.13, a1 - 0.13):
            for yy in (0.28, 0.66):
                m.perno('metal_desnudo', Es.p(aa, yy, 0.595), tuple(Es.en), r=0.008, alto=0.004)
        Es.prism('estructura', [(0.0, 0.84), (0.62, 0.84), (0.62, 0.88), (0.24, 1.02), (0.0, 1.02)], a0, a1, eje='a')
        Es.prism('fondo', [(0.3, 0.97), (0.56, 0.875), (0.565, 0.89), (0.305, 0.985)], a0 + 0.12, a1 - 0.12, eje='a', back=True)
        # canto de metal desnudo donde se apoyan las manos
        m.cyl('metal_desnudo', Es.p(a0, 0.88, 0.615), Es.p(a1, 0.88, 0.615), 0.014, n=8)
        Es.box('plastico', a0 + 0.02, a1 - 0.02, 1.02, 1.82, 0.0, 0.22, skip='n-', bisel=0.015)
        Es.box('estructura', a0 + 0.04, a1 - 0.04, 1.08, 1.76, 0.22, 0.228, skip='n-', bisel=0.004)
        Es.quad('pantalla', a0 + 0.07, a1 - 0.07, 1.11, 1.73, 0.229, uvf=Es.atlas(a0 + 0.07, a1 - 0.07, 1.11, 1.73, PANT['terminal']))
        Es.box('estructura', a0 + 0.02, a1 - 0.02, 1.82, 1.86, 0.0, 0.24, skip='n-', bisel=0.006)   # visera
        Es.placa('rotulos', a0 + 0.2, a1 - 0.2, 1.9, 2.0, PD + 0.012, PD + 0.016, ROT['ident'][2])
        m.tinte = (0.3, 0.3, 0.32)
        m.tubo('goma', [(RX - 0.12, 1.84, 0.3), (RX - 0.12, 2.3, 0.3)], 0.025, n=6)
        m.tinte = BLANCO
        self.col((RX - 0.62, 0.0, a0), (RX, 1.86, a1))

    def taquillas(self):
        """Taquillas (pared oeste, a = z ∈ [-1.2, 1.0])."""
        m, W = self.m, self.planos['W']
        n, b0, b1 = 4, -1.2, 1.0
        w = (b1 - b0) / n
        m.tinte = (0.45, 0.45, 0.47)
        W.box('estructura', b0, b1, 0.0, 0.08, 0.0, 0.5, skip='n-b-', bisel=0.008)
        m.tinte = BLANCO
        W.box('estructura', b0 - 0.01, b1 + 0.01, 2.0, 2.04, 0.0, 0.52, skip='n-', bisel=0.006)
        tintes = [(1.0, 1.0, 1.0), (0.9, 0.95, 1.0), (1.0, 0.97, 0.93), (0.85, 0.9, 0.95)]
        for i in range(n):
            c0, c1 = b0 + i * w, b0 + (i + 1) * w
            m.tinte = tintes[i]
            W.box('puerta', c0 + 0.004, c1 - 0.004, 0.08, 2.0, 0.0, 0.48, skip='n-b-b+', off='rnd')
            W.box('puerta', c0 + 0.02, c1 - 0.02, 0.1, 1.98, 0.48, 0.5, skip='n-', off='rnd', bisel=0.008)
            m.tinte = BLANCO
            for k in range(6):                    # rendijas de ventilación
                yy = 1.62 + k * 0.045
                W.box('fondo', c0 + 0.12, c1 - 0.12, yy, yy + 0.018, 0.5, 0.503, skip='n-')
            W.box('metal_desnudo', c1 - 0.09, c1 - 0.06, 0.95, 1.15, 0.5, 0.53, skip='n-', bisel=0.006)   # tirador
            W.placa('rotulos', c0 + 0.1, c1 - 0.1, 1.4, 1.46, 0.5, 0.505, ROT['ident'][i % 3], bisel=0.0)
            for yy in (0.3, 1.75):               # bisagras
                W.box('metal_desnudo', c0 + 0.02, c0 + 0.035, yy, yy + 0.09, 0.5, 0.512, skip='n-')
        self.col((-RX, 0.0, b0), (-RX + 0.53, 2.04, b1))

    def soporte_vital(self):
        """Soporte vital (pared sur, a = x ∈ [-3.85, -2.42])."""
        m, S = self.m, self.planos['S']
        a0, a1 = -3.85, -2.42
        m.tinte = (0.8, 0.82, 0.85)
        S.box('estructura', a0, a1, 0.0, 2.3, 0.0, 0.62, skip='n-b-', bisel=0.015)
        m.tinte = (0.45, 0.45, 0.47)
        S.box('estructura', a0 + 0.03, a1 - 0.03, 0.0, 0.12, 0.62, 0.64, skip='n-b-')
        m.tinte = BLANCO
        for y0, y1 in ((0.2, 0.95), (1.05, 1.5)):
            S.box('plastico', a0 + 0.08, a1 - 0.08, y0, y1, 0.62, 0.64, skip='n-', off='rnd', bisel=0.006)
            for aa in (a0 + 0.12, a1 - 0.12):
                for yy in (y0 + 0.04, y1 - 0.04):
                    m.perno('metal_desnudo', S.p(aa, yy, 0.64), tuple(S.en), r=0.008, alto=0.004)
        S.box('aviso', a0 + 0.08, a1 - 0.08, 0.13, 0.19, 0.62, 0.645, skip='n-')
        S.placa('rotulos', a0 + 0.45, a1 - 0.45, 0.75, 0.88, 0.64, 0.644, ROT['tension'])
        for k in range(3):                        # manómetros
            cx = a0 + 0.3 + k * 0.4
            S.box('fondo', cx - 0.11, cx + 0.11, 1.6, 1.82, 0.62, 0.635, skip='n-', bisel=0.004)
            r = celda(2, 0, 0)
            sub = (r[0] + (r[2] - r[0]) * k / 3, r[1], r[0] + (r[2] - r[0]) * (k + 1) / 3, r[1] + (r[3] - r[1]) * 0.45)
            S.box('pantalla', cx - 0.08, cx + 0.08, 1.63, 1.79, 0.635, 0.64, skip='n-', uvf=S.atlas(cx - 0.08, cx + 0.08, 1.63, 1.79, sub))
        for k in range(8):                        # rejilla superior
            yy = 1.92 + k * 0.042
            S.box('fondo', a0 + 0.1, a1 - 0.1, yy, yy + 0.02, 0.62, 0.625, skip='n-')
        self.goteos.append(dict(p=S.p((a0 + a1) / 2, 1.92, 0.625), n=tuple(S.en), r=tuple(S.der()), ancho=a1 - a0 - 0.2, largo=0.4))
        for xx in (a0 + 0.35, a1 - 0.35):         # tuberías que suben al techo
            m.tubo('tuberia', [(xx, 2.3, RZ - 0.32), (xx, RH - 0.1, RZ - 0.32)], 0.06, n=10)
        m.tubo('tuberia', [(a1 - 0.1, 0.6, RZ - 0.4), (a1 + 0.25, 0.6, RZ - 0.4), (a1 + 0.25, 0.0, RZ - 0.4)], 0.04, n=8, caps=(False, False))
        self.col((a0, 0.0, RZ - 0.64), (a1 + 0.3, 2.3, RZ))

    def mesa_mando(self):
        """Mesa de mando con pantallas encendidas a los dos lados, monitor doble y dos asientos anclados.
        Está al oeste del foso: el eje x = 0 (recorrido del inicio al pasillo) queda libre."""
        m = self.m
        x0, x1, z0, z1 = -1.45, -0.6, -1.1, 0.7
        xm = (x0 + x1) / 2
        m.tinte = (0.45, 0.46, 0.48)
        m.box('estructura', x0 + 0.08, x1 - 0.08, 0.0, 0.1, z0 + 0.08, z1 - 0.08, skip='-y', bisel=0.012)
        m.tinte = (0.92, 0.93, 0.95)
        m.box('plastico', x0 + 0.03, x1 - 0.03, 0.1, 0.78, z0 + 0.03, z1 - 0.03, skip='-y', off='rnd', bisel=0.025)
        m.tinte = BLANCO
        # registros de los costados con rejillas
        for xx, s in ((x0 + 0.03, -1), (x1 - 0.03, 1)):
            for zc in (z0 + 0.45, z1 - 0.45):
                m.box('fondo', min(xx, xx + s * 0.004), max(xx, xx + s * 0.004), 0.25, 0.6, zc - 0.3, zc + 0.3)
                for k in range(6):
                    yy = 0.29 + k * 0.05
                    m.box('estructura', min(xx, xx + s * 0.012), max(xx, xx + s * 0.012), yy, yy + 0.016, zc - 0.28, zc + 0.28, skip='')
        # tablero inclinado (perfil en x-y extruido a lo largo de z)
        perfil = [(x0, 0.78), (x1, 0.78), (x1, 0.86), (x1 - 0.26, 0.98), (x0 + 0.26, 0.98), (x0, 0.86)]
        m.tinte = (0.55, 0.56, 0.6)
        m.prism('estructura', perfil, z0, z1, axis='z')
        m.tinte = BLANCO
        # pantallas en los dos faldones inclinados
        for lado, (pa, pb), celda_ in ((1, ((x1, 0.86), (x1 - 0.26, 0.98)), PANT['mapa']), (-1, ((x0, 0.86), (x0 + 0.26, 0.98)), PANT['sensores'])):
            da = Vector((pb[0] - pa[0], pb[1] - pa[1], 0))
            nrm = Vector((-da.y, da.x, 0)).normalized()
            if nrm.x * lado < 0:
                nrm = -nrm
            for za, zb in ((z0 + 0.08, -0.25), (-0.15, z1 - 0.08)):
                q = []
                for t, zz in ((0.12, za), (0.12, zb), (0.88, zb), (0.88, za)):
                    p = Vector((pa[0], pa[1], 0)) + da * t + nrm * 0.003
                    q.append((p.x, p.y, zz))
                u0, v0, u1, v1 = celda_
                if lado > 0:
                    uv = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
                else:
                    uv = [(u1, v0), (u0, v0), (u0, v1), (u1, v1)]
                m.face('pantalla', q, tuple(nrm), uv=uv)
        # pasamanos de metal desnudo en los cantos, con soportes
        for xx in (x0 - 0.03, x1 + 0.03):
            m.cyl('metal_desnudo', (xx, 0.8, z0 + 0.05), (xx, 0.8, z1 - 0.05), 0.016, n=8)
            xa, xb = (xx, x0) if xx < xm else (x1, xx)
            for zz in (z0 + 0.12, z1 - 0.12):
                m.box('metal_desnudo', xa, xb, 0.79, 0.81, zz - 0.012, zz + 0.012)
        # monitor doble en el centro
        m.box('metal_desnudo', xm - 0.035, xm + 0.035, 0.98, 1.14, -0.24, -0.16, skip='-y')
        m.tinte = (0.35, 0.36, 0.38)
        m.box('plastico', xm - 0.045, xm + 0.045, 1.12, 1.52, -0.78, 0.38, bisel=0.012)
        m.tinte = BLANCO
        for xx, s, cel in ((xm + 0.046, 1, PANT['terminal']), (xm - 0.046, -1, PANT['mapa'])):
            u0, v0, u1, v1 = cel
            q = [(xx, 1.15, -0.74), (xx, 1.15, 0.34), (xx, 1.49, 0.34), (xx, 1.49, -0.74)]
            uv = [(u1, v0), (u0, v0), (u0, v1), (u1, v1)] if s > 0 else [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
            m.face('pantalla', q, (s, 0, 0), uv=uv)
        # rótulo de la mesa en el costado norte
        F = Plano(m, (0, 0, z0 + 0.03), (1, 0, 0), (0, 1, 0), (0, 0, -1))
        F.placa('rotulos', xm - 0.25, xm + 0.25, 0.55, 0.65, 0.0, 0.004, ROT['ident'][0])
        # mazo de cables de la mesa al foso del suelo
        for k, rr in enumerate((0.018, 0.014, 0.012)):
            zz = 0.25 + k * 0.05
            m.tinte = (0.22, 0.22, 0.24)
            m.tubo('goma', [(x1 - 0.1, 0.12, zz), (x1 + 0.02, rr, zz), (-GX + 0.06, rr, zz), (-GX + 0.12, -0.2, zz)], rr, n=6, caps=(False, False), codos=False)
            m.tinte = BLANCO
        self.col((x0 - 0.05, 0.0, z0), (x1 + 0.05, 1.52, z1))
        # asientos anclados al suelo, mirando a la mesa
        for zc in (-0.62, 0.25):
            self.asiento(-1.92, zc)

    def asiento(self, xc, zc):
        m = self.m
        m.tinte = (0.6, 0.6, 0.62)
        m.cyl('metal_desnudo', (xc, 0.0, zc), (xc, 0.015, zc), 0.2, n=10, caps=(False, True))
        for k in range(4):
            a = math.pi / 4 + k * math.pi / 2
            m.perno('metal_desnudo', (xc + 0.15 * math.cos(a), 0.015, zc + 0.15 * math.sin(a)), (0, 1, 0), r=0.012, alto=0.008)
        m.tinte = BLANCO
        m.cyl('metal_desnudo', (xc, 0.015, zc), (xc, 0.4, zc), 0.04, n=8, caps=(False, False))
        m.box('estructura', xc - 0.2, xc + 0.2, 0.4, 0.44, zc - 0.2, zc + 0.2, bisel=0.01)
        m.tinte = (0.3, 0.3, 0.33)
        m.box('goma', xc - 0.22, xc + 0.22, 0.44, 0.52, zc - 0.22, zc + 0.22, bisel=0.03)
        # respaldo algo inclinado hacia atrás
        inc = math.radians(12)
        up = Vector((-math.sin(inc), math.cos(inc), 0))
        nrm = Vector((math.cos(inc), math.sin(inc), 0))
        c = Vector((xc - 0.22, 0.82, zc)) + up * 0.0
        m.obox('goma', tuple(c), tuple(nrm * 0.04), tuple(up * 0.26), (0, 0, 0.2))
        m.tinte = BLANCO
        m.box('metal_desnudo', xc - 0.3, xc - 0.18, 0.44, 0.47, zc - 0.03, zc + 0.03)
        m.obox('metal_desnudo', tuple(Vector((xc - 0.29, 0.52, zc)) + up * 0.04), tuple(nrm * 0.015), tuple(up * 0.08), (0, 0, 0.025))
        for sz in (-1, 1):                        # reposabrazos
            m.box('metal_desnudo', xc - 0.18, xc - 0.16, 0.52, 0.68, zc + sz * 0.235 - 0.012, zc + sz * 0.235 + 0.012)
            m.tinte = (0.3, 0.3, 0.33)
            m.box('goma', xc - 0.2, xc + 0.14, 0.68, 0.72, zc + sz * 0.235 - 0.03, zc + sz * 0.235 + 0.03, bisel=0.012)
            m.tinte = BLANCO
        self.col((xc - 0.3, 0.0, zc - 0.27), (xc + 0.22, 1.08, zc + 0.27))

    def armero(self):
        """Armero en la pared este (a = z ∈ [-1.95, -0.45]): armario abierto con cuatro fusiles y cajas."""
        m, Es = self.m, self.planos['E']
        a0, a1, d1 = -1.95, -0.45, 0.32
        m.tinte = (0.5, 0.52, 0.55)
        Es.box('estructura', a0, a1, 0.0, 0.3, 0.0, d1, skip='n-b-', bisel=0.012)             # zócalo con cajón
        Es.box('estructura', a0, a1, 2.02, 2.1, 0.0, d1, skip='n-', bisel=0.01)
        Es.box('estructura', a0, a0 + 0.04, 0.3, 2.02, 0.0, d1, skip='n-b-b+', bisel=0.008)
        Es.box('estructura', a1 - 0.04, a1, 0.3, 2.02, 0.0, d1, skip='n-b-b+', bisel=0.008)
        m.tinte = (0.3, 0.31, 0.33)
        Es.box('estructura', a0 + 0.04, a1 - 0.04, 0.3, 2.02, PD, PD + 0.01, skip='n-a-a+b-b+')  # fondo
        m.tinte = BLANCO
        Es.box('aviso', a0 + 0.04, a1 - 0.04, 0.24, 0.29, d1, d1 + 0.004, skip='n-')
        Es.placa('rotulos', -1.6, -0.8, 2.12, 2.26, PD + 0.012, PD + 0.016, ROT['armero'], bisel=0.0)
        # barra de sujeción y repisa inferior
        m.cyl('metal_desnudo', Es.p(a0 + 0.04, 1.25, 0.2), Es.p(a1 - 0.04, 1.25, 0.2), 0.012, n=8, caps=(False, False))
        Es.box('estructura', a0 + 0.04, a1 - 0.04, 0.3, 0.33, PD, d1 - 0.02, skip='n-a-a+', bisel=0.004)
        for k in range(4):                        # fusiles en vertical, culata abajo
            ac = a0 + 0.27 + k * 0.32
            m.tinte = (0.22, 0.22, 0.24)
            Es.box('goma', ac - 0.022, ac + 0.022, 0.34, 0.62, 0.11, 0.22, bisel=0.01)              # culata
            m.tinte = (0.55, 0.56, 0.58)
            Es.box('estructura', ac - 0.026, ac + 0.026, 0.62, 1.12, 0.12, 0.2, bisel=0.008)        # cajón de mecanismos
            Es.box('estructura', ac - 0.02, ac + 0.02, 0.8, 0.98, 0.2, 0.27, bisel=0.006)           # cargador
            m.tinte = (0.25, 0.25, 0.27)
            Es.box('goma', ac - 0.018, ac + 0.018, 0.68, 0.78, 0.2, 0.25, bisel=0.006)              # empuñadura
            m.tinte = BLANCO
            m.cyl('metal_desnudo', Es.p(ac, 1.12, 0.165), Es.p(ac, 1.62, 0.165), 0.011, n=6)       # cañón
            Es.box('estructura', ac - 0.015, ac + 0.015, 1.1, 1.2, 0.2, 0.235, bisel=0.004)         # mira
        self.col((RX - d1 - 0.02, 0.0, a0), (RX, 2.1, a1))

    def pared_detalles(self):
        """Extintor, botiquín, carteles y cableado suelto en las paredes del módulo."""
        m = self.m
        N, S = self.planos['N'], self.planos['S']
        # extintor junto al paso (pared norte, al este del marco)
        ax = 1.78
        N.box('estructura', ax - 0.09, ax + 0.09, 0.58, 0.64, PD, 0.1, skip='n-', bisel=0.005)
        N.box('estructura', ax - 0.03, ax + 0.03, 0.25, 0.28, PD, 0.1, skip='n-', bisel=0.004)
        c0, c1 = Vector(N.p(ax, 0.28, 0.13)), Vector(N.p(ax, 0.86, 0.13))
        m.cyl('rotulos', tuple(c0), tuple(c1), 0.075, n=14, caps=(True, False), rect=ROT['extintor'])
        m.tinte = (0.8, 0.12, 0.08)
        m.cyl('tuberia', tuple(c1), tuple(c1 + Vector((0, 0.03, 0))), 0.06, n=12)
        m.tinte = BLANCO
        m.cyl('metal_desnudo', tuple(c1 + Vector((0, 0.03, 0))), tuple(c1 + Vector((0, 0.09, 0))), 0.022, n=8)
        N.box('metal_desnudo', ax - 0.07, ax + 0.03, 0.95, 0.97, 0.11, 0.15, bisel=0.004)          # palanca
        m.tinte = (0.15, 0.15, 0.16)
        m.tubo('goma', [N.p(ax + 0.02, 0.93, 0.13), N.p(ax + 0.1, 0.9, 0.16), N.p(ax + 0.1, 0.45, 0.19)], 0.012, n=6, codos=False)
        m.cyl('goma', N.p(ax + 0.1, 0.45, 0.19), N.p(ax + 0.1, 0.36, 0.19), 0.02, n=8)
        m.tinte = BLANCO
        N.placa('rotulos', ax - 0.12, ax + 0.12, 1.25, 1.49, PD + 0.012, PD + 0.016, ROT['extintor_senal'], bisel=0.0)
        self.col((ax - 0.12, 0.0, -RZ), (ax + 0.14, 1.0, -RZ + 0.22))
        # botiquín de pared (pared sur, al oeste de la escotilla)
        b0, b1 = -1.6, -1.05
        m.tinte = (0.95, 0.95, 0.93)
        S.box('plastico', b0, b1, 1.22, 1.62, PD, PD + 0.11, skip='n-', bisel=0.012)
        m.tinte = BLANCO
        S.placa('rotulos', b0 + 0.02, b1 - 0.02, 1.24, 1.6, PD + 0.11, PD + 0.116, ROT['botiquin'], bisel=0.006)
        S.box('metal_desnudo', b1 - 0.06, b1 - 0.035, 1.36, 1.46, PD + 0.116, PD + 0.13, bisel=0.003)
        # cartel de alta tensión junto al registro abierto de la pared norte
        N.placa('rotulos', -2.0, -1.55, 0.6, 0.9, PD + 0.012, PD + 0.016, ROT['tension'], bisel=0.0)
