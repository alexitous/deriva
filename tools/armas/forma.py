"""Geometría del fusil de fusión M74-A «Cerbero» (se ejecuta dentro de Blender, ver fusil.py).

Modelado a partir del arte conceptual de `ref/concepto.jpg` (vista lateral izquierda grande). Las
piezas se definen en PÍXELES de esa imagen y se convierten a metros con `yy` y `zz`, de modo que
las proporciones son las del dibujo:

    Y (hacia la boca) = (XR - x_px) * S        Z (arriba) = (YB - y_px) * S + Z0

Coordenadas de construcción (Blender): X derecha, Y hacia la boca, Z arriba, metros. El lado que
se ve en el concepto (y el que ve el jugador en primera persona) es el izquierdo: X negativa.
"""
import math
from mathutils import Vector
import geo
from geo import (extruir, caja, tornear, transformar, booleana, biselar, chaikin, quad, zona_unica)

S = 0.00075           # metros por píxel del concepto (largo total ≈ 0,91 m)
XR = 966.0            # píxel x que cae en Y = 0
YB = 214.0            # píxel y del eje del ánima
Z0 = 0.078            # altura del eje del ánima
W = 0.0240            # semiancho del cajón
WG = 0.0215           # semiancho del guardamanos


def yy(x):
    return (XR - x) * S


def zz(y):
    return (YB - y) * S + Z0


BOCA = (0.0, yy(125), Z0)
Y_VISOR = 110.0
MIRA = (0.0, yy(934), zz(Y_VISOR))
MANO = (0.0, yy(1000), zz(335))
PIVOTE_GATILLO = (0.0, yy(908), zz(281))
PIVOTE_PALANCA = (-W, yy(673), zz(216))
TOPE_CARGADOR = (0.0, yy(786), zz(290))

X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
# pantalla de munición (la hexagonal trasera del costado izquierdo); el texto se lee hacia la culata
PANTALLA = dict(c=Vector((-(W - 0.0010), yy(790), zz(267))), r=-Y, u=Z, n=-X, ancho=58 * S, alto=20 * S)
ESTADO = dict(c=Vector((-(W - 0.0010), yy(702.5), zz(246))), r=-Y, u=Z, n=-X, ancho=57 * S, alto=19 * S)


# ------------------------------------------------------------------------------------- utilidades
def _sgn(v):
    return -1.0 if v < 0 else 1.0


def perfil(pts):
    """Polígono en píxeles del concepto -> perfil lateral (y, z) en metros."""
    return [(yy(x), zz(y)) for x, y in pts]


def ex(nombre, pts, x0, x1, zona='polimero'):
    """Extruye a lo ancho (eje X) un polígono dado en píxeles."""
    a, b = sorted((x0, x1))
    return extruir(nombre, perfil(pts), a, b, 'x', zona)


def caja_px(nombre, xa, xb, ya, yb, x0, x1, zona='polimero'):
    """Caja dada por un rectángulo en píxeles (xa < xb, ya < yb) y su extensión en X."""
    a, b = sorted((x0, x1))
    return caja(nombre, a, b, yy(xb), yy(xa), zz(yb), zz(ya), zona)


def torno(nombre, perf, y_px=YB, n=28, zona='pavonado', cerrado=False):
    """Sólido de revolución sobre un eje paralelo al cañón. perf: [(radio_px, x_px)]."""
    return tornear(nombre, [(r * S, yy(x)) for r, x in perf], (0, zz(y_px)), 'y', n, zona, cerrado=cerrado)


def disco(nombre, cx, cy, r_px, x0, x1, zona='acero', n=16, bisel=0.0004):
    """Cilindro de eje X (botón, cabeza de perno) centrado en un píxel, entre x0 y x1."""
    s = _sgn(x1 - x0)
    r = r_px * S
    ob = tornear(nombre, [(0, x0), (r, x0), (r, x1 - s * bisel), (r - bisel, x1), (0, x1)], (yy(cx), zz(cy)), 'x', n, zona)
    return ob


def perno(nombre, cx, cy, lado, base, r_px=4.0, zona='acero'):
    """Perno de cabeza con hueco de llave sobre un costado. lado = -1 (izquierdo) o +1."""
    s, r = lado, r_px * S
    t0, t1 = base - s * 0.001, base + s * 0.0014
    return tornear(nombre, [(0, t0), (r, t0), (r, t1 - s * 0.0004), (r - 0.0004, t1), (r * 0.5, t1), (r * 0.5, t1 - s * 0.0010),
                            (0, t1 - s * 0.0010)], (yy(cx), zz(cy)), 'x', 12, zona)


def piel(nombre, anillos, zona, tapas=True):
    """Superficie que une anillos de puntos 3D (mismo número de puntos) y tapa los extremos."""
    import bmesh
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in a] for a in anillos]
    n = len(anillos[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new([a[i], a[j], b[j], b[i]])
    if tapas:
        bm.faces.new(list(reversed(vs[0])))
        bm.faces.new(vs[-1])
    return geo._obj(nombre, bm, zona)


def interp(tabla, t):
    """Interpolación suave por tramos en una tabla [(t, valor)] ordenada por t."""
    if t <= tabla[0][0]:
        return tabla[0][1]
    for (t0, v0), (t1, v1) in zip(tabla, tabla[1:]):
        if t <= t1:
            u = (t - t0) / (t1 - t0)
            u = u * u * (3 - 2 * u)
            return v0 + (v1 - v0) * u
    return tabla[-1][1]


def cortar(ob, cortadores, zona):
    """Una sola booleana con todos los cortadores unidos."""
    c = geo.unir('cortes', cortadores) if len(cortadores) > 1 else cortadores[0]
    booleana(ob, c)
    return zona_unica(ob, zona)


def chaflanes(xa, xb, w, y_px, c, arriba=True):
    """Dos prismas triangulares que matan las aristas longitudinales (superiores o inferiores)."""
    z = zz(y_px)
    k = 1 if arriba else -1
    out = []
    for s in (1, -1):
        pts = [(s * (w - c), z + k * 0.002), (s * (w + 0.002), z + k * 0.002), (s * (w + 0.002), z - k * c)]
        out.append(extruir('c', pts, yy(xb) - 0.002, yy(xa) + 0.002, 'y'))
    return out


def ranura_px(xa, xb, ya, yb, x0, x1):
    """Cortador con forma de ranura de extremos redondos (rectángulo en píxeles), a lo largo de X."""
    pts = []
    if xb - xa >= yb - ya:                             # ranura horizontal
        r, cy = (yb - ya) / 2, (ya + yb) / 2
        for cx, a0 in ((xb - r, -90), (xa + r, 90)):
            for i in range(7):
                a = math.radians(a0 + 180 * i / 6)
                pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    else:                                              # ranura vertical
        r, cx = (xb - xa) / 2, (xa + xb) / 2
        for cy, a0 in ((yb - r, 0), (ya + r, 180)):
            for i in range(7):
                a = math.radians(a0 + 180 * i / 6)
                pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return ex('c', pts, x0, x1)


def tubo_curva(nombre, pts, r, zona, m=8, pasos=6):
    """Cable: tubo de sección circular a lo largo de una curva suave que pasa por los puntos 3D."""
    P = [Vector(p) for p in pts]
    P = [P[0]] + P + [P[-1]]
    camino = []
    for i in range(1, len(P) - 2):
        for k in range(pasos):
            t = k / pasos
            a, b, c, d = P[i - 1], P[i], P[i + 1], P[i + 2]
            camino.append(0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t ** 3))
    camino.append(P[-2])
    anillos = []
    n0 = Vector((1, 0, 0))
    for i, p in enumerate(camino):
        t = (camino[min(i + 1, len(camino) - 1)] - camino[max(i - 1, 0)]).normalized()
        u = (n0 - t * n0.dot(t))
        u = u.normalized() if u.length > 1e-6 else Vector((0, 0, 1))
        v = t.cross(u)
        anillos.append([tuple(p + (u * math.cos(2 * math.pi * k / m) + v * math.sin(2 * math.pi * k / m)) * r) for k in range(m)])
    return piel(nombre, anillos, zona)


HEX_NUCLEO = [(752, 210), (775, 188), (883, 188), (905, 210), (883, 232), (775, 232)]
HEX_NUCLEO_EXT = [(739, 210), (769, 179), (889, 179), (919, 210), (889, 241), (769, 241)]
HEX_PANTALLA = [(749, 267), (761, 254), (819, 254), (831, 267), (819, 280), (761, 280)]
HEX_PANTALLA_EXT = [(743, 267), (758, 249), (822, 249), (837, 267), (822, 285), (758, 285)]
HEX_ESTADO = [(661, 246), (673, 233), (732, 233), (744, 246), (732, 259), (673, 259)]
HEX_ESTADO_EXT = [(655, 246), (670, 228), (735, 228), (750, 246), (735, 264), (670, 264)]


# ------------------------------------------------------------------------------------------- cajón
def cajon():
    """Cuerpo central: bloque anguloso con la ventana pasante del núcleo y los alojamientos de las pantallas."""
    cont = [(618, 167), (1038, 167), (1063, 186), (1063, 250), (1040, 277), (962, 283), (618, 283)]
    ob = ex('cajon', cont, -W, W, 'polimero')
    cort = chaflanes(618, 1063, W, 167, 0.0075) + chaflanes(618, 1063, W, 283, 0.0050, False)
    cort.append(ex('c', HEX_NUCLEO, -0.06, 0.06))                              # ventana pasante del núcleo
    cort.append(ex('c', HEX_PANTALLA, -0.06, -(W - 0.0016)))                   # alojamientos de las pantallas
    cort.append(ex('c', HEX_ESTADO, -0.06, -(W - 0.0016)))
    for i in range(3):                                                         # branquias inclinadas
        x = 699 + i * 9
        for s in (1, -1):
            cort.append(ex('c', [(x, 223), (x + 5, 223), (x + 13, 206), (x + 8, 206)], s * (W - 0.0022), s * 0.06))
    cort.append(caja_px('c', 652, 698, 211, 221, -0.06, -(W - 0.0030)))       # corredera de la palanca de montar
    for s in (1, -1):                                                          # rebaje largo bajo la placa trasera
        cort.append(ex('c', [(925, 212), (1048, 208), (1052, 246), (1036, 268), (965, 272), (930, 240)], s * (W - 0.0012), s * 0.06))
    cortar(ob, cort, 'polimero')
    biselar(ob, 0.0014, 2)
    piezas = [ob]

    for s in (1, -1):
        a, b = s * (W - 0.0010), s * (W + 0.0028)
        marco = ex('marco_nucleo', HEX_NUCLEO_EXT, a, b, 'pavonado')
        cortar(marco, [ex('c', HEX_NUCLEO, -0.06, 0.06)], 'pavonado')
        piezas.append(biselar(marco, 0.0009, 2))
        for cx, cy in ((757, 187), (901, 187), (757, 233), (901, 233)):
            piezas.append(perno('perno_marco', cx, cy, s, s * (W + 0.0006), 3.2))
        # placa de aluminio trasera, atornillada
        placa = ex('placa', [(868, 172), (962, 169), (1034, 178), (1041, 203), (922, 206), (900, 190)], s * (W - 0.0010), s * (W + 0.0020), 'acero')
        piezas.append(biselar(placa, 0.0008, 2))
        for cx, cy in ((912, 181), (975, 177), (1028, 196)):
            piezas.append(perno('perno_placa', cx, cy, s, s * (W + 0.0020), 3.6, 'pavonado'))
        tapa = ex('tapa_cajon', [(620, 170), (748, 170), (704, 204), (620, 204)], s * (W - 0.0010), s * (W + 0.0016), 'blindaje')
        cortar(tapa, chaflanes(610, 760, W + 0.0016, 170, 0.0075), 'blindaje')
        piezas.append(biselar(tapa, 0.0008, 2))
        # botón rojo y su aro
        piezas.append(disco('aro_boton', 854, 253, 10.5, s * (W - 0.001), s * (W + 0.0016), 'pavonado', 20))
        piezas.append(disco('boton', 854, 253, 6.5, s * (W - 0.001), s * (W + 0.0030), 'emisivo_rojo', 16, 0.0008))
        for cx, cy in ((632, 176), (1052, 238), (640, 274), (962, 274), (1050, 190)):
            piezas.append(perno('perno_cajon', cx, cy, s, s * W, 3.4))

    # costado izquierdo: marcos de las pantallas, módulo indicador, conector y cables
    for nombre, ext_, int_ in (('marco_pantalla', HEX_PANTALLA_EXT, HEX_PANTALLA), ('marco_estado', HEX_ESTADO_EXT, HEX_ESTADO)):
        m = ex(nombre, ext_, -(W - 0.0010), -(W + 0.0020), 'pavonado')
        cortar(m, [ex('c', int_, -0.06, 0.06)], 'pavonado')
        piezas.append(biselar(m, 0.0008, 2))
    for P in (PANTALLA, ESTADO):
        c, r, u = P['c'], P['r'], P['u']
        pts = [c + r * a + u * b for a, b in ((-P['ancho'] / 2, -P['alto'] / 2), (P['ancho'] / 2, -P['alto'] / 2),
                                              (P['ancho'] / 2, P['alto'] / 2), (-P['ancho'] / 2, P['alto'] / 2))]
        piezas.append(quad('pantalla', [tuple(p) for p in pts], 'pantalla'))
    modulo = caja_px('modulo_indicador', 707, 741, 181, 200, -(W - 0.0010), -(W + 0.0022), 'pavonado')
    piezas.append(biselar(modulo, 0.0009, 2))
    piezas.append(caja_px('indicador', 719, 733, 188, 195, -(W + 0.0018), -(W + 0.0026), 'emisivo'))
    piezas.append(caja_px('piloto', 744, 753, 179, 184, -(W - 0.0010), -(W + 0.0016), 'emisivo_rojo'))
    conector = caja_px('conector', 1006, 1041, 180, 197, -(W - 0.0010), -(W + 0.0045), 'pavonado')
    piezas.append(biselar(conector, 0.0010, 2))
    xr = -(W + 0.0010)
    cables = [
        ('cable_rojo', [(906, 204), (928, 199), (958, 204), (988, 192), (1008, 187)], 1.9),
        ('cable_azul', [(906, 214), (932, 222), (962, 213), (992, 203), (1008, 192)], 1.9),
        ('cable_azul', [(866, 244), (900, 240), (934, 228), (962, 218), (990, 212), (1010, 194)], 1.5),
        ('cable_rojo', [(906, 222), (925, 232), (950, 232), (975, 222)], 1.4),
    ]
    for i, (zona, camino, rpx) in enumerate(cables):
        pts = []
        for k, (x, y) in enumerate(camino):
            fuera = 0.0 if k in (0, len(camino) - 1) else 0.0008 + 0.0008 * ((i + k) % 2)
            pts.append((xr - fuera + (0.0030 if k in (0, len(camino) - 1) else 0.0), yy(x), zz(y)))
        piezas.append(tubo_curva(zona, pts, rpx * S, zona))
    return piezas


def nucleo():
    """Núcleo de fusión: dos culatas metálicas con aletas, electrodos y el plasma entre ellos."""
    yc = 210
    piezas = []
    for a, b, sg in ((752, 792, 1), (905, 865, -1)):
        perf = [(0, a), (21, a)]
        x = a
        for i in range(4):
            x0 = a + sg * (4 + i * 9)
            perf += [(21, x0), (17.5, x0 + sg * 1.2), (17.5, x0 + sg * 3.6), (21, x0 + sg * 4.8)]
        perf += [(21, b), (0, b)]
        piezas.append(torno('nucleo_culata', perf, yc, 28, 'pavonado'))
        piezas.append(torno('nucleo_electrodo', [(0, b - sg * 2), (7, b - sg * 2), (7, b + sg * 6), (3.2, b + sg * 12), (0, b + sg * 12)], yc, 16, 'acero'))
        piezas.append(torno('nucleo_aro', [(19.2, b - sg * 1), (21.8, b - sg * 1), (21.8, b + sg * 4), (19.2, b + sg * 4)], yc, 28, 'acero', cerrado=True))
    piezas.append(torno('plasma', [(0, 798), (4.2, 798), (5.2, 806), (6.6, 828.5), (5.2, 851), (4.2, 859), (0, 859)], yc, 20, 'emisivo'))
    for x in (806, 851):
        piezas.append(torno('plasma_anillo', [(8.5, x - 2.2), (11, x - 2.2), (11, x + 2.2), (8.5, x + 2.2)], yc, 20, 'acero', cerrado=True))
    return piezas


def vidrio_nucleo():
    return torno('vidrio_nucleo', [(18.6, 790), (18.6, 867)], 210, 28, 'cristal')


# ------------------------------------------------------------------------------------- parte delantera
def guardamanos():
    piezas = []
    # carcasa superior, con frente en cuña y cinco ranuras por lado
    sup = ex('carcasa_sup', [(347, 203), (354, 196), (397, 167), (642, 167), (642, 203)], -WG, WG, 'blindaje')
    cort = chaflanes(340, 642, WG, 167, 0.0080)
    cort.append(torno('c', [(0, 330), (12.5, 330), (12.5, 660), (0, 660)], YB, 24))
    for i, xa in enumerate((408, 451, 495, 538, 581)):
        for s in (1, -1):
            c = ranura_px(xa, xa + 29, 181, 192, s * (WG - 0.0032), s * 0.06)
            cort.append(c)
    cortar(sup, cort, 'blindaje')
    biselar(sup, 0.0013, 2)
    piezas.append(sup)
    for s in (1, -1):
        luz = caja_px('luz_ranura', 583, 608, 183, 190, s * (WG - 0.0040), s * (WG - 0.0026), 'emisivo')
        piezas.append(luz)
        canto = ex('canto_carcasa', [(362, 196), (642, 196), (642, 203), (350, 203)], s * (WG - 0.0010), s * (WG + 0.0010), 'acero')
        piezas.append(biselar(canto, 0.0005, 1))
    piezas.append(biselar(ex('punto_mira', [(434, 167), (440, 151), (447, 151), (453, 167)], -0.0040, 0.0040, 'pavonado'), 0.0006, 1))

    # banda central rebajada: pernos, tramo de raíl lateral y ranura iluminada
    wb = WG - 0.0030
    banda = caja_px('banda', 357, 642, 201, 241, -wb, wb, 'pavonado')
    cort = [torno('c', [(0, 330), (11.5, 330), (11.5, 660), (0, 660)], YB, 24)]
    for s in (1, -1):
        cort.append(ranura_px(524, 602, 217, 227, s * (wb - 0.0030), s * 0.06))
    cortar(banda, cort, 'pavonado')
    biselar(banda, 0.0010, 2)
    piezas.append(banda)
    for s in (1, -1):
        for cx in (377, 397):
            piezas.append(disco('casquillo', cx, 221, 7.5, s * (wb - 0.001), s * (wb + 0.0012), 'acero', 18))
            piezas.append(disco('casquillo_int', cx, 221, 4.0, s * (wb - 0.001), s * (wb + 0.0022), 'pavonado', 12))
        base = caja_px('rail_lat', 409, 482, 205, 237, s * (wb - 0.001), s * (wb + 0.0012), 'pavonado')
        piezas.append(biselar(base, 0.0005, 1))
        for i in range(6):
            x0 = 412 + i * 12
            d = caja_px('diente_lat', x0, x0 + 7, 204, 238, s * (wb + 0.0008), s * (wb + 0.0034), 'pavonado')
            piezas.append(biselar(d, 0.0005, 1, normales=False))
        piezas.append(caja_px('luz_punto', 502, 515, 219, 225, s * (wb - 0.001), s * (wb + 0.0008), 'emisivo'))
        piezas.append(caja_px('luz_banda', 590, 640, 219, 225, s * (wb - 0.0034), s * (wb - 0.0022), 'emisivo'))

    # carcasa inferior con pico delantero y raíl por debajo
    wi = WG + 0.0005
    inf = ex('carcasa_inf', [(300, 242), (642, 242), (642, 286), (602, 286), (590, 278), (430, 278), (418, 270), (380, 270),
                             (350, 259), (312, 255)], -wi, wi, 'polimero')
    cort = chaflanes(296, 646, wi, 278, 0.0075, False)
    for s in (1, -1):
        cort.append(ex('c', [(290, 236), (352, 236), (372, 262), (290, 262)], s * 0.0125, s * 0.06))       # pico más estrecho
        cort.append(ex('c', [(398, 256), (604, 256), (598, 263), (404, 263)], s * (wi - 0.0014), s * 0.06))  # nervio lateral
    cortar(inf, cort, 'polimero')
    biselar(inf, 0.0014, 2)
    piezas.append(inf)
    piezas.append(biselar(caja_px('rail_inf', 430, 590, 276, 282, -0.0098, 0.0098, 'pavonado'), 0.0004, 1))
    dientes = []
    x = 434
    while x < 586:
        dientes.append(caja_px('diente', x, x + 5.5, 281, 287, -0.0106, 0.0106, 'pavonado'))
        x += 10.5
    piezas.append(biselar(geo.unir('dientes_inf', dientes), 0.0003, 1, 50, normales=False))
    for s in (1, -1):
        for cx, cy in ((455, 250), (620, 250), (362, 250)):
            piezas.append(perno('perno_guard', cx, cy, s, s * (wi if cx > 380 else 0.0125), 3.2))
    return piezas


def canon():
    """Cañón con collarines escalonados y bocacha de dos cámaras."""
    c = torno('canon', [(0, 650), (10.5, 650), (10.5, 250), (13.5, 248), (13.5, 235), (17, 232), (17, 216), (0, 216)], YB, 24, 'acero')
    boc = torno('bocacha', [(0, 218), (20.5, 218), (23, 213), (23, 131), (20.5, 125), (10, 125), (10, 196), (0, 196)], YB, 32, 'blindaje')
    cort = []
    for xa in (136, 168):
        cort.append(ranura_px(xa, xa + 24, 198, 230, -0.06, 0.06))
    for xa in (140, 172):
        cort.append(extruir('c', [(-0.0045, yy(xa + 17)), (0.0045, yy(xa + 17)), (0.0045, yy(xa)), (-0.0045, yy(xa))], Z0, Z0 + 0.05, 'z'))
    cort.append(torno('c', [(21.6, 203), (30, 203), (30, 207), (21.6, 207)], YB, 32, cerrado=True))        # garganta
    cortar(boc, cort, 'blindaje')
    biselar(boc, 0.0008, 2)
    return [c, boc]


def rail():
    base = caja_px('rail', 452, 918, 160, 168, -0.0095, 0.0095, 'pavonado')
    biselar(base, 0.0005, 1)
    dientes = []
    x = 456.0
    while x < 912:
        if not (776 < x < 884):                       # bajo el montaje del visor no hay dientes
            d = extruir('diente', [(-0.0106, zz(161)), (0.0106, zz(161)), (0.0106, zz(158)), (0.0086, zz(155.5)), (-0.0086, zz(155.5)),
                                   (-0.0106, zz(158))], yy(x + 5.2), yy(x), 'y', 'pavonado')
            dientes.append(d)
        x += 9.6
    d = geo.unir('dientes', dientes)
    biselar(d, 0.0003, 1, 50, normales=False)
    return [base, d]


def visor():
    """Visor con telémetro: parasol en cuña, cuerpo de tubo, torreta, mando lateral y ocular."""
    yv = Y_VISOR
    piezas = []
    base = caja_px('visor_base', 779, 885, 146, 166, -0.0135, 0.0135, 'pavonado')
    cortar(base, [caja_px('c', 770, 890, 157.5, 170, -0.0096, 0.0096)], 'pavonado')
    piezas.append(biselar(base, 0.0009, 2))
    cuello = ex('visor_cuello', [(805, 147), (877, 147), (868, 132), (814, 132)], -0.0090, 0.0090, 'pavonado')
    piezas.append(biselar(cuello, 0.0010, 2))
    for s in (1, -1):
        for cx in (800, 870):
            piezas.append(perno('perno_visor', cx, 156, s, s * 0.0135, 4.2))
        for cx in (812, 866):
            piezas.append(perno('perno_cuello', cx, 140, s, s * 0.0090, 2.8))
    cuerpo = torno('visor_cuerpo', [(17, 798), (21, 812), (23, 838), (23, 897), (20.5, 900), (19.5, 902), (19.5, 919), (24, 922),
                                    (24.5, 930), (24, 940), (21, 941.5), (20, 934), (17, 934)], yv, 32, 'pavonado', cerrado=True)
    piezas.append(biselar(cuerpo, 0.0005, 1, 40))
    for x in (905, 911, 917):                          # estrías del anillo de enfoque
        piezas.append(torno('visor_estria', [(19.5, x - 1.2), (20.6, x - 1.2), (20.6, x + 1.2), (19.5, x + 1.2)], yv, 32, 'pavonado', cerrado=True))
    wh = 0.0158
    capota = ex('visor_parasol', [(713, 82), (800, 82), (812, 90), (812, 132), (790, 140), (752, 140)], -wh, wh, 'polimero')
    cort = chaflanes(700, 815, wh, 82, 0.0050) + chaflanes(700, 815, wh, 140, 0.0050, False)
    cort.append(ex('c', [(700, 88), (797, 88), (797, 134), (738, 134)], -(wh - 0.0028), wh - 0.0028))
    cortar(capota, cort, 'polimero')
    piezas.append(biselar(capota, 0.0009, 2))
    for s in (1, -1):
        franja = ex('visor_franja', [(732, 91), (752, 91), (783, 131), (763, 131)], s * (wh - 0.0008), s * (wh + 0.0008), 'acero')
        piezas.append(biselar(franja, 0.0004, 1))
        piezas.append(ex('visor_linea', [(757, 91), (760.5, 91), (791.5, 131), (788, 131)], s * (wh - 0.0008), s * (wh + 0.0006), 'emisivo'))
        mando = disco('visor_mando', 852, yv, 12, s * 0.0160, s * 0.0235, 'pavonado', 24, 0.0008)
        piezas.append(mando)
        piezas.append(disco('visor_mando_int', 852, yv, 7, s * 0.0230, s * 0.0248, 'acero', 18))
    piezas.append(caja_px('visor_testigo', 871, 883, 106, 112, -0.0181, -0.0166, 'emisivo'))
    r = 13 * S
    torreta = tornear('visor_torreta', [(0, zz(90)), (r * 0.8, zz(90)), (r * 0.8, zz(86.5)), (r, zz(86)), (r, zz(77.5)), (r - 0.001, zz(76)),
                                        (0, zz(76))], (0, yy(869)), 'z', 24, 'pavonado')
    estrias = []
    for k in range(24):
        c = caja('c', -0.0006, 0.0006, yy(869) + r - 0.0008, yy(869) + r + 0.002, zz(85), zz(78))
        estrias.append(transformar(c, 15 * k, 'Z', (0, yy(869), 0)))
    cortar(torreta, estrias, 'pavonado')
    piezas.append(biselar(torreta, 0.0004, 1, 40))
    return piezas


def lentes():
    out = []
    zc = zz(Y_VISOR)
    for x, r in ((934, 17.2), (801, 16.5)):
        pts = [(r * S * math.cos(2 * math.pi * k / 24), yy(x), zc + r * S * math.sin(2 * math.pi * k / 24)) for k in range(24)]
        out.append(quad('lente', pts, 'cristal'))
    return out


def alza():
    a = ex('alza', [(921, 167), (928, 151), (957, 139), (977, 141), (989, 160), (991, 167)], -0.0105, 0.0105, 'pavonado')
    cortar(a, [ex('c', [(952, 130), (970, 130), (970, 146), (952, 149)], -0.0042, 0.0042)], 'pavonado')
    biselar(a, 0.0010, 2)
    piezas = [a]
    for s in (1, -1):
        for cx, cy in ((944, 159), (974, 151)):
            piezas.append(perno('perno_alza', cx, cy, s, s * 0.0105, 4.2))
    return piezas


# ------------------------------------------------------------------------------------- parte trasera
def culata():
    piezas = []
    cuello = caja_px('culata_cuello', 1058, 1102, 178, 222, -0.0165, 0.0165, 'pavonado')
    cortar(cuello, chaflanes(1050, 1110, 0.0165, 178, 0.006) + chaflanes(1050, 1110, 0.0165, 222, 0.006, False), 'pavonado')
    piezas.append(biselar(cuello, 0.0010, 2))
    pestillo = caja_px('culata_pestillo', 1040, 1074, 224, 247, -0.0125, 0.0125, 'pavonado')
    piezas.append(biselar(pestillo, 0.0012, 2))
    for i in range(3):
        piezas.append(caja_px('pestillo_estria', 1046, 1066, 229 + i * 5, 231.5 + i * 5, -0.0135, 0.0135, 'acero'))

    ws = 0.0175
    esq = ex('culata', [(1085, 217), (1099, 197), (1297, 197), (1301, 348), (1267, 348), (1150, 241), (1085, 241)], -ws, ws, 'polimero')
    cortar(esq, [ex('c', chaikin([(1172, 231), (1258, 231), (1281, 251), (1281, 298), (1262, 303)], 2), -0.06, 0.06)], 'polimero')
    cort = []
    for s in (1, -1):
        cort.append(ex('c', [(1096, 221), (1150, 221), (1146, 236), (1092, 236)], s * (ws - 0.0015), s * 0.06))
        cort.append(ex('c', [(1215, 318), (1262, 318), (1268, 338), (1238, 338)], s * (ws - 0.0015), s * 0.06))
    cort += chaflanes(1080, 1305, ws, 348, 0.0050, False)
    cortar(esq, cort, 'polimero')
    biselar(esq, 0.0022, 3, 30)
    piezas.append(esq)

    wc = 0.0208
    carrillera = ex('carrillera', [(1098, 172), (1287, 172), (1299, 181), (1290, 213), (1141, 213), (1101, 183)], -wc, wc, 'polimero')
    cort = chaflanes(1090, 1305, wc, 172, 0.0085)
    for s in (1, -1):
        cort.append(ex('c', [(1150, 200), (1262, 200), (1266, 205), (1156, 205)], s * (wc - 0.0012), s * 0.06))
    cortar(carrillera, cort, 'polimero')
    biselar(carrillera, 0.0024, 3, 30)
    piezas.append(carrillera)

    cant = ex('cantonera', chaikin([(1298, 172), (1327, 176), (1336, 191), (1323, 250), (1326, 335), (1318, 349), (1298, 349)], 2,
                                   fijos=(0, 6)), -0.0215, 0.0215, 'goma')
    cortar(cant, [caja_px('c', 1328, 1345, 196 + i * 13, 199.5 + i * 13, -0.03, 0.03) for i in range(11)], 'goma')
    biselar(cant, 0.0022, 3, 28)
    piezas.append(cant)
    for s in (1, -1):
        piezas.append(disco('culata_eje', 1292, 205, 8.5, s * (ws - 0.001), s * (wc + 0.0010), 'pavonado', 20, 0.0008))
        piezas.append(disco('culata_eje_int', 1292, 205, 4.5, s * wc, s * (wc + 0.0020), 'acero', 12))
        piezas.append(disco('culata_eje2', 1286, 330, 7.5, s * (ws - 0.001), s * (ws + 0.0016), 'pavonado', 20, 0.0008))
        piezas.append(disco('culata_eje2_int', 1286, 330, 4.0, s * ws, s * (ws + 0.0026), 'acero', 12))
        piezas.append(perno('perno_cuello', 1072, 190, s, s * 0.0165, 4.0))
    return piezas


def bajos():
    """Brocal del cargador, guardamonte y retenida."""
    piezas = []
    wm = 0.0205
    brocal = ex('brocal', [(708, 271), (867, 271), (859, 314), (733, 319)], -wm, wm, 'polimero')
    cort = [ex('c', [(741, 260), (837, 260), (819, 345), (716, 345)], -0.0150, 0.0150)]
    for s in (1, -1):
        cort.append(ex('c', [(748, 290), (850, 290), (846, 307), (752, 310)], s * (wm - 0.0012), s * 0.06))
    cortar(brocal, cort, 'polimero')
    biselar(brocal, 0.0016, 2)
    piezas.append(brocal)
    g = ex('guardamonte', [(860, 281), (872, 314), (940, 314), (956, 291), (956, 281)], -0.0058, 0.0058, 'polimero')
    cortar(g, [ex('c', [(871, 276), (880, 307), (936, 307), (948, 289), (948, 276)], -0.02, 0.02)], 'polimero')
    piezas.append(biselar(g, 0.0012, 2))
    ret = ex('retenida', chaikin([(844, 315), (857, 315), (860, 346), (852, 349), (848, 330)], 1), -0.0040, 0.0040, 'acero')
    piezas.append(biselar(ret, 0.0008, 2))
    for s in (1, -1):
        piezas.append(disco('eje_retenida', 850, 316, 5.5, s * 0.0040, s * (wm + 0.0012), 'pavonado', 14))
        piezas.append(perno('perno_brocal', 722, 290, s, s * wm, 3.2))
    return piezas


def empunadura():
    """Empuñadura por secciones: ovalada, inclinada hacia atrás, con surcos de dedos y base en cuña."""
    m = 30
    lf_t = [(275, 30), (300, 31), (340, 28), (380, 29), (410, 31)]
    lb_t = [(275, 62), (288, 52), (303, 38), (340, 31), (380, 32), (410, 34)]
    w_t = [(275, 0.0135), (310, 0.0150), (345, 0.0162), (385, 0.0152), (410, 0.0150)]
    anillos = []
    ys = [410 - i * 5 for i in range(28)]              # de abajo arriba
    for y in ys:
        cx = 984 + (y - 300) * 0.44
        lf, lb, w = interp(lf_t, y) * S, interp(lb_t, y) * S, interp(w_t, y)
        if 300 < y < 386:                              # tres surcos para los dedos en el frente
            lf -= 0.0016 * (0.5 - 0.5 * math.cos(2 * math.pi * (y - 300) / 28.7))
        e = 2.0 / 2.7
        anillo = []
        for k in range(m):
            a = 2 * math.pi * k / m
            c, s = math.cos(a), math.sin(a)
            px = w * _sgn(c) * abs(c) ** e * (1.0 - 0.20 * max(s, 0.0))
            py = yy(cx) + (lf if s > 0 else lb) * _sgn(s) * abs(s) ** e
            anillo.append((px, py, zz(y)))
        anillos.append(anillo)
    g = piel('empunadura', anillos, 'goma')
    cortar(g, [ex('c', [(950, 408), (1085, 352), (1085, 440), (950, 440)], -0.05, 0.05)], 'goma')       # base en cuña
    biselar(g, 0.0022, 3, 40)
    piezas = [g]
    tapa = ex('tapa_empu', chaikin([(1010, 372), (1027, 364), (1032, 371), (1015, 380)], 1), -0.0166, 0.0166, 'pavonado')
    piezas.append(biselar(tapa, 0.0006, 1))
    return piezas


# ------------------------------------------------------------------------------------- piezas móviles
def palanca():
    cuerpo = caja_px('palanca', 657, 689, 208, 224, -(W - 0.0020), -(W + 0.0062), 'pavonado')
    cortar(cuerpo, [caja_px('c', 661 + i * 7, 664.5 + i * 7, 200, 230, -(W + 0.0045), -0.06) for i in range(4)], 'pavonado')
    return [biselar(cuerpo, 0.0008, 2)]


def gatillo():
    g = ex('gatillo', chaikin([(902, 278), (915, 278), (917, 291), (923, 302), (917, 305), (909, 294), (905, 287)], 2, fijos=(0, 1)),
           -0.0032, 0.0032, 'acero')
    return [biselar(g, 0.0006, 2, 28)]


def cargador():
    """Carcasa del núcleo: cuerpo inclinado hacia delante con nervios y zapata."""
    wc = 0.0145
    c = ex('cargador', [(743, 284), (830, 284), (797, 432), (706, 398)], -wc, wc, 'polimero')
    cort = []
    for s in (1, -1):
        cort.append(ex('c', [(760, 322), (768, 322), (744, 408), (736, 405)], s * (wc - 0.0013), s * 0.06))
        cort.append(ex('c', [(799, 328), (806, 328), (784, 420), (777, 417)], s * (wc - 0.0013), s * 0.06))
        cort.append(ex('c', [(774, 322), (793, 322), (771, 414), (752, 408)], s * (wc - 0.0006), s * 0.06))
    cortar(c, cort, 'polimero')
    biselar(c, 0.0013, 2)
    zap = ex('zapata', [(699, 393), (801, 431), (796, 447), (693, 409)], -0.0168, 0.0168, 'pavonado')
    biselar(zap, 0.0014, 2)
    piezas = [c, zap]
    for s in (1, -1):
        piezas.append(ex('cargador_luz', [(781, 334), (785, 334), (768, 404), (764, 403)], s * (wc - 0.0010), s * (wc - 0.0002), 'emisivo'))
        piezas.append(perno('perno_zapata', 715, 408, s, s * 0.0168, 3.0))
    return piezas


def construir():
    """Devuelve las piezas por parte animable y los cristales (vidrio del núcleo y lentes del visor)."""
    cuerpo = []
    for f in (cajon, nucleo, guardamanos, canon, rail, visor, alza, culata, bajos, empunadura):
        cuerpo += f()
    return dict(cuerpo=cuerpo, cargador=cargador(), palanca=palanca(), gatillo=gatillo(), cristal=[vidrio_nucleo()] + lentes())


# Rótulos proyectados (los usa sombreado.py): centro, eje u (lectura), eje v (arriba), normal, ancho, alto (m)
ROTULOS = [
    dict(mascara='izq_modelo', tipo='grabado', c=Vector((-0.0208, yy(1200), zz(190))), u=-Y, v=Z, n=-X, ancho=0.064, alto=0.011),
    dict(mascara='izq_serie', tipo='grabado', c=Vector((-(WG + 0.0005), yy(500), zz(249))), u=-Y, v=Z, n=-X, ancho=0.036, alto=0.004),
    dict(mascara='der_fabricante', tipo='grabado', c=Vector((0.0208, yy(1200), zz(190))), u=Y, v=Z, n=X, ancho=0.062, alto=0.009),
    dict(mascara='celula', tipo='etiqueta', c=Vector((0.0145, yy(772), zz(352))), u=Y, v=Z, n=X, ancho=0.040, alto=0.035),
    dict(mascara='pantalla', tipo='pantalla', c=PANTALLA['c'], u=PANTALLA['r'], v=PANTALLA['u'], n=PANTALLA['n'],
         ancho=PANTALLA['ancho'], alto=PANTALLA['alto']),
    dict(mascara='estado', tipo='pantalla', c=ESTADO['c'], u=ESTADO['r'], v=ESTADO['u'], n=ESTADO['n'],
         ancho=ESTADO['ancho'], alto=ESTADO['alto']),
]
