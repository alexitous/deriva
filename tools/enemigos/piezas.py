"""Geometría del reptador KM-07 (se ejecuta dentro de Blender, ver reptador.py).

Coordenadas de construcción (Blender): X derecha del dron, Y hacia delante (hacia donde mira), Z arriba,
metros, origen en el suelo bajo el centro del cuerpo. El exportador glTF las convierte en las del juego:
x = X, y = Z, z = -Y (el dron mira hacia -z).

Todo se construye en la pose de reposo y en coordenadas del modelo; reptador.py mueve después cada
parte a su pivote. Las patas se modelan en un marco local (u, v, w): u = dirección horizontal de la pata
hacia fuera, v = arriba, w = eje de las bisagras (u × v), con origen en la articulación.

Tamaño: el radio de colisión de la simulación es 0,30 m y la altura 0,45 m (src/sim/datos/enemigos.ts),
así que el diseño de 0,75 × 0,45 × 0,35 m se ha encogido para que cuerpo, cabeza, herramientas y pies
quepan en un círculo de 0,30 m: cuerpo 0,50 m de largo y 0,30 de ancho, con las patas 0,52 de ancho.
"""
import math
import bmesh
from mathutils import Vector, Matrix
import geo
from geo import extruir, caja, tornear, biselar, chaikin, booleana, unir, zona_unica

X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))

# ------------------------------------------------------------------------------------------- medidas
PIV_CUERPO = Vector((0.0, 0.0, 0.200))
PIV_CABEZA = Vector((0.0, 0.150, 0.212))
PIV_BRAZO = {-1: Vector((-0.085, 0.142, 0.150)), 1: Vector((0.085, 0.142, 0.150))}
MUNECA = {-1: Vector((-0.085, 0.222, 0.120)), 1: Vector((0.085, 0.222, 0.120))}
ANG_HERRAMIENTA = math.radians(-28)        # inclinación de soldador y pinza (hacia abajo)
DIR_HERR = Vector((0.0, math.cos(ANG_HERRAMIENTA), math.sin(ANG_HERRAMIENTA)))
LARGO_SOLDADOR = 0.066
LARGO_PINZA = 0.068
OJO = Vector((0.0, 0.2655, 0.207))
TESTIGO = Vector((0.0, -0.078, 0.338))

# patas: (y del montaje, ángulo hacia delante en grados, alcance de la rodilla, altura de la rodilla, alcance del pie)
# alcances horizontales medidos desde el eje de la coxa
FILAS = [(0.092, 36.0, 0.142, 0.178, 0.104),
         (-0.026, 3.0, 0.152, 0.184, 0.112),
         (-0.140, -33.0, 0.136, 0.172, 0.096)]
X_COXA = 0.128
Z_COXA = 0.185
LARGO_COXA = 0.050


def datos_pata(i):
    """Geometría de reposo de la pata i (pares a la izquierda, de delante atrás)."""
    fila, s = i // 2, (-1.0 if i % 2 == 0 else 1.0)
    y, ang, rk, hk, rp = FILAS[fila]
    a = math.radians(ang)
    d = Vector((s * math.cos(a), math.sin(a), 0.0))
    t = d.cross(Z).normalized()                     # eje de bisagra: ángulo positivo = levantar
    C = Vector((s * X_COXA, y, Z_COXA))
    F = C + d * LARGO_COXA
    K = C + d * rk + Z * hk
    P = C + d * rp
    P.z = 0.0
    return dict(i=i, lado=('izquierda' if s < 0 else 'derecha'), s=s, d=d, t=t, C=C, F=F, K=K, P=P,
                base=Matrix((d, Z, t)).transposed())


PATAS = [datos_pata(i) for i in range(6)]

# ------------------------------------------------------------------------------------------- utilidades


def a_mundo(ob, origen, base):
    """Lleva una malla construida en un marco local (columnas de `base`) a coordenadas del modelo."""
    ob.data.transform(Matrix.Translation(origen) @ base.to_4x4())
    ob.data.update()
    return ob


def orientar(ob, origen, eje):
    """Malla construida a lo largo de +Z en el origen -> eje dado, en `origen`."""
    q = Vector(eje).normalized().to_track_quat('Z', 'Y')
    ob.data.transform(Matrix.Translation(Vector(origen)) @ q.to_matrix().to_4x4())
    ob.data.update()
    return ob


def loft(nombre, secciones, zona, tapas=True):
    """Superficie que une secciones [(y, [(x, z)…])] con el mismo número de puntos; tapa los extremos."""
    bm = bmesh.new()
    anillos = [[bm.verts.new((x, y, z)) for x, z in pts] for y, pts in secciones]
    n = len(anillos[0])
    for a, b in zip(anillos, anillos[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new([a[i], a[j], b[j], b[i]])
    if tapas:
        bm.faces.new(list(reversed(anillos[0])))
        bm.faces.new(anillos[-1])
    return geo._obj(nombre, bm, zona)


def tubo(nombre, pts, r, zona='goma', n=6, suave=1, tapas=True):
    """Tubo de radio r a lo largo de una polilínea suavizada (transporte paralelo del marco)."""
    if suave:
        pts = chaikin([tuple(p) for p in pts], suave, cerrado=False)
    pts = [Vector(p) for p in pts]
    bm = bmesh.new()
    t_prev = (pts[1] - pts[0]).normalized()
    ref = Z if abs(t_prev.dot(Z)) < 0.9 else X
    nrm = t_prev.cross(ref).normalized()
    anillos = []
    for k, p in enumerate(pts):
        if k == 0:
            t = t_prev
        elif k == len(pts) - 1:
            t = (pts[k] - pts[k - 1]).normalized()
        else:
            t = (pts[k + 1] - pts[k - 1]).normalized()
        eje = t_prev.cross(t)
        if eje.length > 1e-7:
            nrm = Matrix.Rotation(t_prev.angle(t), 3, eje.normalized()) @ nrm
        t_prev = t
        b = t.cross(nrm)
        anillos.append([bm.verts.new(p + (nrm * math.cos(2 * math.pi * j / n) + b * math.sin(2 * math.pi * j / n)) * r)
                        for j in range(n)])
    for a, b in zip(anillos, anillos[1:]):
        for j in range(n):
            jj = (j + 1) % n
            bm.faces.new([a[j], a[jj], b[jj], b[j]])
    if tapas:
        bm.faces.new(list(reversed(anillos[0])))
        bm.faces.new(anillos[-1])
    return geo._obj(nombre, bm, zona)


def cilindro(nombre, a, b, perfil, zona, n=12):
    """Sólido de revolución entre los puntos a y b; perfil [(radio, fracción 0..1 del largo)]."""
    a, b = Vector(a), Vector(b)
    L = (b - a).length
    ob = tornear(nombre, [(r, f * L) for r, f in perfil], (0.0, 0.0), 'z', n, zona)
    return orientar(ob, a, b - a)


def barra(nombre, a, b, r, zona, n=10):
    return cilindro(nombre, a, b, [(0, 0), (r, 0), (r, 1), (0, 1)], zona, n)


def perno(c, nrm, r=0.0042, alto=0.0028, zona='acero'):
    """Tornillo de cabeza hexagonal apoyado en c, con la cabeza hacia nrm."""
    ob = tornear('perno', [(r, -0.001), (r, alto), (0, alto)], (0, 0), 'z', 6, zona)
    return orientar(ob, c, nrm)


def capsula(a, ra, b, rb, n=6):
    """Contorno 2D (antihorario) de la envolvente de dos círculos: viga que se estrecha de a a b."""
    a, b = Vector(a), Vector(b)
    e = (b - a).normalized()
    L = (b - a).length
    phi = math.asin(max(-1.0, min(1.0, (ra - rb) / L)))
    base = math.atan2(e.y, e.x)
    pts = []
    # arco alrededor de b (de -90°+phi a 90°-phi respecto a e) y luego alrededor de a
    for k in range(n + 1):
        ang = base - math.pi / 2 + phi + (math.pi - 2 * phi) * k / n
        pts.append((b.x + rb * math.cos(ang), b.y + rb * math.sin(ang)))
    for k in range(n + 1):
        ang = base + math.pi / 2 - phi + (math.pi + 2 * phi) * k / n
        pts.append((a.x + ra * math.cos(ang), a.y + ra * math.sin(ang)))
    return pts


def rr(hx, z0, z1, r, n=2, cx=0.0):
    """Sección (x, z) de rectángulo redondeado centrado en cx."""
    return geo.rect_redondo(cx - hx, z0, cx + hx, z1, r, n)


def octo(hx, z0, z1, ch):
    return [(-hx + ch, z0), (hx - ch, z0), (hx, z0 + ch), (hx, z1 - ch), (hx - ch, z1), (-hx + ch, z1), (-hx, z1 - ch),
            (-hx, z0 + ch)]


def estrechar(ob, centro, eje, f0, f1, L, comp):
    """Escala la componente `comp` (0, 1, 2) de los vértices según la distancia a lo largo de `eje` desde centro."""
    for v in ob.data.vertices:
        f = max(0.0, min(1.0, (v.co - centro).dot(eje) / L))
        k = f0 + (f1 - f0) * f
        co = v.co.copy()
        co[comp] = centro[comp] + (co[comp] - centro[comp]) * k
        v.co = co
    ob.data.update()
    return ob


def lado_x(pts_yz, x0, x1, zona):
    """Prisma de perfil lateral (y, z) extruido a lo ancho entre x0 y x1."""
    a, b = sorted((x0, x1))
    return extruir('pieza', pts_yz, a, b, 'x', zona)


# ------------------------------------------------------------------------------------------- cuerpo
def _arco_dorsal(esc=1.0, dz=0.0, grosor=0.010):
    """Sección (x, z) de la chapa dorsal: arco exterior + interior desplazado (cáscara)."""
    ext = [(-0.143, 0.231), (-0.131, 0.259), (-0.104, 0.283), (-0.060, 0.297), (0.060, 0.297), (0.104, 0.283),
           (0.131, 0.259), (0.143, 0.231)]
    ext = [(x * esc, z + dz) for x, z in ext]
    inte = [(x * (1 - grosor * 6.5), z - grosor) for x, z in ext]
    return ext + list(reversed(inte))


def chapa_dorsal(nombre, y0, y1, caida0=0.012, caida1=0.012):
    secs = [(y0, _arco_dorsal(0.93, -caida0)), (y0 + 0.016, _arco_dorsal()), (y1 - 0.016, _arco_dorsal()),
            (y1, _arco_dorsal(0.93, -caida1))]
    ob = loft(nombre, secs, 'amarillo')
    return biselar(ob, 0.0025, 2, 30)


def chasis():
    secs = [(-0.240, octo(0.094, 0.150, 0.250, 0.026)), (-0.222, octo(0.116, 0.134, 0.266, 0.032)),
            (0.132, octo(0.116, 0.134, 0.266, 0.032)), (0.153, octo(0.090, 0.150, 0.254, 0.026))]
    ob = loft('chasis', secs, 'oscuro')
    return [biselar(ob, 0.003, 2, 25)]


def faldones():
    """Faldones laterales grises sobre las raíces de las patas, con rejilla y tornillería."""
    piezas = []
    inc = math.radians(9)
    for s in (-1, 1):
        perfil = [(-0.206, 0.212), (-0.192, 0.196), (0.112, 0.196), (0.128, 0.209), (0.128, 0.238), (-0.206, 0.238)]
        f = lado_x(perfil, s * 0.136, s * 0.145, 'gris')
        # ranuras de ventilación detrás del montaje central
        cortes = [lado_x([(-0.112 + k * 0.011, 0.204), (-0.106 + k * 0.011, 0.204), (-0.106 + k * 0.011, 0.229),
                          (-0.112 + k * 0.011, 0.229)], s * 0.141, s * 0.2, 'gris') for k in range(4)]
        c = unir('cortes', cortes)
        booleana(f, c)
        zona_unica(f, 'gris')
        biselar(f, 0.0018, 1, 30)
        # inclinación: el canto inferior se mete hacia dentro
        M = (Matrix.Translation((s * 0.140, 0, 0.238)) @ Matrix.Rotation(s * inc, 4, 'Y')
             @ Matrix.Translation((-s * 0.140, 0, -0.238)))
        f.data.transform(M)
        piezas.append(f)
        # fondo oscuro de la rejilla, visible a través de las ranuras
        fondo = lado_x([(-0.116, 0.201), (-0.050, 0.201), (-0.050, 0.233), (-0.116, 0.233)], s * 0.128, s * 0.134, 'oscuro')
        piezas.append(fondo)
        nrm = Vector((s * math.cos(inc), 0, -math.sin(inc)))
        for y in (-0.192, -0.030, 0.112):
            piezas.append(perno(M @ Vector((s * 0.145, y, 0.231)), nrm, 0.0034, 0.0024))
    return piezas


def montajes():
    """Alojamientos de las coxas (fijos en el cuerpo) con su latiguillo hidráulico."""
    piezas = []
    for p in PATAS:
        C, s = p['C'], p['s']
        piezas.append(tornear('alojamiento', [(0, 0.138), (0.030, 0.138), (0.034, 0.143), (0.034, 0.166), (0.031, 0.170),
                                              (0, 0.170)], (C.x, C.y), 'z', 10, 'oscuro'))
        # orejeta que lo une al chasis
        piezas.append(biselar(caja('oreja', min(s * 0.100, C.x), max(s * 0.100, C.x), C.y - 0.022, C.y + 0.022, 0.142,
                                   0.166, 'oscuro'), 0.002, 1, 30))
        # latiguillo: del chasis (bajo el faldón) al alojamiento
        a = Vector((s * 0.112, C.y - s * 0.0 + 0.030, 0.226))
        b = Vector((s * 0.122, C.y + 0.040, 0.168))
        c = Vector((C.x - s * 0.006, C.y + 0.028, 0.158))
        if p['i'] in (0, 1, 4, 5):
            piezas.append(tubo('latiguillo', [a, a + Vector((s * 0.012, 0.004, -0.018)), b, c], 0.0042, 'goma', 5, tapas=False))
    return piezas


def cuello():
    piezas = [tornear('collar', [(0, 0.128), (0.046, 0.128), (0.050, 0.133), (0.050, 0.150), (0.046, 0.156), (0, 0.156)],
                      (0.0, PIV_CABEZA.z), 'y', 20, 'oscuro')]
    for k in range(6):
        a = math.radians(30 + 60 * k)
        piezas.append(perno(Vector((0.040 * math.cos(a), 0.1565, PIV_CABEZA.z + 0.040 * math.sin(a))), Y, 0.0028, 0.002))
    # soportes de los hombros
    for s in (-1, 1):
        piezas.append(biselar(caja('hombro', s * 0.064, s * 0.074, 0.120, 0.150, 0.136, 0.166, 'oscuro'), 0.002, 1, 30))
    return piezas


def lomo():
    """Chapas dorsales, hueco con el mazo de cables, batería, testigo y antena."""
    piezas = [chapa_dorsal('dorsal_del', 0.012, 0.142, 0.010, 0.020), chapa_dorsal('dorsal_tras', -0.232, -0.008, 0.026, 0.008)]
    # rejilla en la chapa delantera (marco hundido con lamas) por delante del número
    marco = caja('marco_rejilla', -0.042, 0.042, 0.026, 0.060, 0.288, 0.300, 'oscuro')
    piezas.append(biselar(marco, 0.0015, 1, 30))
    for k in range(6):
        y = 0.0295 + k * 0.0055
        piezas.append(caja('lama', -0.038, 0.038, y, y + 0.0022, 0.293, 0.3015, 'oscuro'))
    # mazo de cables y latiguillos que cruzan el hueco entre chapas
    for x, r, zona in ((-0.060, 0.0062, 'goma'), (-0.040, 0.0050, 'cable_rojo'), (0.032, 0.0075, 'goma'),
                       (0.056, 0.0050, 'cable_naranja')):
        z = 0.283 - abs(x) * 0.12
        piezas.append(tubo('mazo', [(x, 0.040, z), (x, 0.016, z), (x * 1.04, 0.002, z - 0.006), (x, -0.014, z),
                                    (x, -0.040, z)], r, zona, 6, tapas=False))
    # colector hidráulico en el centro del hueco
    piezas.append(biselar(caja('colector', -0.018, 0.018, -0.012, 0.018, 0.262, 0.286, 'acero'), 0.0015, 1, 30))
    for x in (-0.010, 0.010):
        piezas.append(tornear('racor', [(0, 0.286), (0.0045, 0.286), (0.0045, 0.292), (0, 0.292)], (x, 0.003), 'z', 6, 'acero'))
    # batería sobre la chapa trasera
    bat = caja('bateria', -0.066, 0.066, -0.196, -0.062, 0.288, 0.338, 'gris')
    piezas.append(biselar(bat, 0.004, 2, 30))
    for k in range(6):
        y = -0.182 + k * 0.0185
        piezas.append(caja('aleta', -0.056, 0.056, y, y + 0.0055, 0.336, 0.344, 'oscuro'))
    for y in (-0.172, -0.086):
        piezas.append(biselar(caja('cincha', -0.070, 0.070, y - 0.007, y + 0.007, 0.284, 0.342, 'oscuro'), 0.0015, 1, 30))
        for s in (-1, 1):
            piezas.append(perno(Vector((s * 0.070, y, 0.296)), Vector((s, 0, 0)), 0.0032, 0.0022))
    # borne y cables de la batería hacia el hueco
    piezas.append(biselar(caja('borne', -0.032, 0.032, -0.064, -0.050, 0.298, 0.326, 'oscuro'), 0.0015, 1, 30))
    for x, zona in ((-0.018, 'cable_rojo'), (0.018, 'goma')):
        piezas.append(tubo('cable_bat', [(x, -0.052, 0.314), (x, -0.040, 0.314), (x * 1.3, -0.020, 0.300), (x * 1.5, -0.006, 0.276),
                                         (x * 1.5, 0.004, 0.262)], 0.0055, zona, 6, tapas=False))
    # alojamiento del testigo (el domo es una parte aparte)
    piezas.append(tornear('base_testigo', [(0, 0.336), (0.015, 0.336), (0.015, 0.343), (0.0125, 0.344), (0, 0.344)],
                          (TESTIGO.x, TESTIGO.y), 'z', 14, 'oscuro'))
    # antena trasera
    piezas.append(biselar(caja('base_antena', -0.060, -0.040, -0.194, -0.176, 0.338, 0.348, 'oscuro'), 0.0012, 1, 30))
    piezas.append(barra('antena', (-0.050, -0.185, 0.346), (-0.050, -0.192, 0.432), 0.0022, 'acero', 6))
    piezas.append(tornear('punta_antena', [(0, 0.429), (0.004, 0.430), (0.004, 0.436), (0, 0.437)], (-0.050, -0.1922), 'z', 6, 'goma'))
    # tornillería de las chapas dorsales
    for y in (0.022, 0.132, -0.018, -0.222):
        for s in (-1, 1):
            piezas.append(perno(Vector((s * 0.122, y, 0.266)), Vector((s * 0.62, 0, 0.78)), 0.0034, 0.0024))
    return piezas


def popa():
    """Placa trasera con franjas de aviso y defensa."""
    perfil = [(-0.092, 0.150), (0.092, 0.150), (0.112, 0.172), (0.112, 0.240), (0.098, 0.252), (-0.098, 0.252),
              (-0.112, 0.240), (-0.112, 0.172)]
    pl = extruir('popa', perfil, -0.252, -0.238, 'y', 'franjas')
    piezas = [biselar(pl, 0.0025, 2, 30)]
    for x in (-0.096, 0.096):
        for z in (0.164, 0.238):
            piezas.append(perno(Vector((x, -0.252, z)), -Y, 0.0036, 0.0024))
    # defensa inferior
    piezas.append(biselar(caja('defensa', -0.080, 0.080, -0.262, -0.236, 0.138, 0.152, 'oscuro'), 0.002, 2, 30))
    return piezas


def vientre():
    piezas = [biselar(caja('quilla', -0.060, 0.060, -0.200, 0.110, 0.126, 0.136, 'oscuro'), 0.002, 1, 30)]
    return piezas


def cuerpo():
    piezas = []
    for f in (chasis, faldones, montajes, cuello, lomo, popa, vientre):
        piezas += f()
    return piezas


def testigo():
    return [tornear('testigo', [(0, 0.343), (0.0105, 0.343), (0.0105, 0.346), (0.0092, 0.3510), (0.0062, 0.3545),
                                (0, 0.3560)], (TESTIGO.x, TESTIGO.y), 'z', 12, 'emisivo_ambar')]


# ------------------------------------------------------------------------------------------- cabeza
def cabeza():
    zc = OJO.z
    secs = [(0.150, rr(0.070, 0.160, 0.262, 0.016)), (0.232, rr(0.066, 0.164, 0.258, 0.016)),
            (0.247, rr(0.057, 0.172, 0.250, 0.013))]
    bloque = loft('cabeza', secs, 'gris')
    piezas = [biselar(bloque, 0.0025, 2, 50)]
    # ceja: chapa amarilla que vuela sobre el ojo
    ceja = lado_x([(0.150, 0.257), (0.150, 0.269), (0.226, 0.267), (0.268, 0.249), (0.265, 0.242), (0.242, 0.250),
                   (0.200, 0.256)], -0.064, 0.064, 'amarillo')
    # esquinas delanteras recortadas en diagonal: la ceja acaba en un pico romo sobre el ojo
    cort = []
    for s in (-1, 1):
        c = caja('c', -0.05, 0.05, -0.05, 0.05, 0.20, 0.30, 'amarillo')
        c.data.transform(Matrix.Translation((s * 0.064, 0.234, 0)) @ Matrix.Rotation(s * math.radians(38), 4, 'Z')
                         @ Matrix.Translation((s * 0.05, 0.0, 0)))
        cort.append(c)
    booleana(ceja, unir('c', cort))
    zona_unica(ceja, 'amarillo')
    piezas.append(biselar(ceja, 0.0022, 2, 30))
    for s in (-1, 1):
        piezas.append(perno(Vector((s * 0.058, 0.168, 0.2715)), Z, 0.0032, 0.0022))
        piezas.append(perno(Vector((s * 0.058, 0.226, 0.2705)), Vector((0, 0.03, 1)), 0.0032, 0.0022))
        # mejillas oscuras con tornillos
        mej = lado_x([(0.158, 0.170), (0.236, 0.174), (0.246, 0.198), (0.238, 0.250), (0.158, 0.254)], s * 0.064, s * 0.076,
                     'oscuro')
        piezas.append(biselar(mej, 0.0018, 2, 30))
        for y, z in ((0.172, 0.244), (0.226, 0.186)):
            piezas.append(perno(Vector((s * 0.076, y, z)), Vector((s, 0, 0)), 0.0030, 0.0020))
        # sensores menores sobre el ojo
        cx = s * 0.043
        piezas.append(tornear('sensor', [(0, 0.236), (0.0095, 0.236), (0.0095, 0.256), (0.0075, 0.2585), (0.0050, 0.2585),
                                         (0.0050, 0.255), (0, 0.255)], (cx, 0.238), 'y', 8, 'oscuro'))
        piezas.append(tornear('sensor_lente', [(0, 0.2572), (0.0050, 0.2566), (0.0050, 0.2550), (0, 0.2550)], (cx, 0.238), 'y',
                              8, 'sensor'))
        # cables laterales de la cabeza hacia el cuello
        piezas.append(tubo('cable_cabeza', [(s * 0.077, 0.205, 0.208), (s * 0.084, 0.190, 0.205), (s * 0.080, 0.170, 0.196),
                                            (s * 0.058, 0.152, 0.186)], 0.0045, 'goma', 5, tapas=False))
    # ojo-cámara: barril, cristal oscuro, iris emisivo y anillo
    piezas.append(tornear('barril_ojo', [(0, 0.236), (0.035, 0.236), (0.035, 0.258), (0.032, 0.2645), (0.0272, 0.2645),
                                         (0.0272, 0.2560), (0, 0.2560)], (0, zc), 'y', 24, 'oscuro'))
    piezas.append(tornear('lente_ojo', [(0, 0.2632), (0.012, 0.2627), (0.021, 0.2608), (0.0270, 0.2575), (0.0270, 0.2560),
                                        (0, 0.2560)], (0, zc), 'y', 20, 'lente'))
    piezas.append(tornear('iris', [(0, 0.2640), (0.0085, 0.2637), (0.0092, 0.2628), (0, 0.2628)], (0, zc), 'y', 16,
                          'emisivo_rojo'))
    piezas.append(tornear('anillo_ojo', [(0.0150, 0.2628), (0.0170, 0.2626), (0.0170, 0.2615), (0.0150, 0.2618)], (0, zc), 'y',
                          20, 'emisivo_rojo', cerrado=True))
    # rendija del lidar bajo el ojo
    piezas.append(biselar(caja('lidar_marco', -0.032, 0.032, 0.238, 0.252, 0.168, 0.182, 'oscuro'), 0.0012, 1, 30))
    piezas.append(caja('lidar', -0.026, 0.026, 0.2505, 0.2525, 0.1725, 0.1775, 'sensor'))
    return piezas


# ------------------------------------------------------------------------------------------- brazos
def _eslabon(s):
    """Brazo superior común: cubo del hombro, viga, guarda amarilla y cilindro hidráulico."""
    H, M = PIV_BRAZO[s], MUNECA[s]
    piezas = [tornear('cubo_hombro', [(0, -0.016), (0.019, -0.016), (0.021, -0.013), (0.021, 0.013), (0.019, 0.016), (0, 0.016)],
                      (H.y, H.z), 'x', 12, 'oscuro')]
    piezas[0].data.transform(Matrix.Translation((H.x, 0, 0)))
    viga = lado_x(capsula((H.y, H.z), 0.016, (M.y, M.z), 0.013, 5), H.x - 0.011, H.x + 0.011, 'oscuro')
    piezas.append(biselar(viga, 0.0018, 2, 50))
    guarda = lado_x(capsula((H.y + 0.012, H.z - 0.002), 0.013, (M.y - 0.016, M.z + 0.004), 0.010, 3),
                    H.x + s * 0.011, H.x + s * 0.016, 'amarillo')
    piezas.append(biselar(guarda, 0.0015, 2, 50))
    for (yy, zz) in ((H.y + 0.016, H.z - 0.001), (M.y - 0.020, M.z + 0.005)):
        piezas.append(perno(Vector((H.x + s * 0.016, yy, zz)), Vector((s, 0, 0)), 0.0028, 0.0018))
    # actuador por encima de la viga
    a = Vector((H.x, H.y + 0.010, H.z + 0.024))
    b = Vector((M.x, M.y - 0.004, M.z + 0.020))
    piezas.append(cilindro('actuador', a, a.lerp(b, 0.58), [(0, 0), (0.0075, 0), (0.0075, 0.92), (0.006, 1), (0, 1)], 'gris', 10))
    piezas.append(barra('vastago', a.lerp(b, 0.5), b, 0.0038, 'acero', 8))
    piezas.append(tornear('muneca', [(0, -0.015), (0.015, -0.015), (0.015, 0.015), (0, 0.015)], (M.y, M.z), 'x', 14, 'oscuro'))
    piezas[-1].data.transform(Matrix.Translation((M.x, 0, 0)))
    return piezas


def brazo_soldador():
    s = -1
    M = MUNECA[s]
    piezas = _eslabon(s)
    d = DIR_HERR
    a = M + d * 0.004
    piezas.append(cilindro('soldador', a, a + d * 0.036, [(0, 0), (0.0155, 0), (0.0155, 1), (0, 1)], 'gris', 14))
    for f0 in (0.30, 0.66):
        piezas.append(cilindro('aleta_sold', a + d * 0.036 * f0, a + d * 0.036 * (f0 + 0.12),
                               [(0, 0), (0.0178, 0), (0.0178, 1), (0, 1)], 'oscuro', 12))
    piezas.append(cilindro('boquilla', a + d * 0.034, M + d * LARGO_SOLDADOR,
                           [(0, 0), (0.0115, 0), (0.0108, 0.25), (0.0070, 0.75), (0.0046, 0.94), (0.0030, 1.0), (0.0018, 1.0),
                            (0.0018, 0.90), (0, 0.90)], 'cobre', 12))
    # manguera de gas por debajo del brazo
    H = PIV_BRAZO[s]
    piezas.append(tubo('gas', [a + d * 0.012 + Vector((s * 0.012, 0, -0.012)), Vector((M.x + s * 0.014, M.y - 0.012, M.z - 0.012)),
                               Vector((H.x + s * 0.014, H.y + 0.030, H.z - 0.020)), Vector((H.x + s * 0.010, H.y - 0.004, H.z - 0.012))],
                       0.0035, 'cable_rojo', 6))
    return piezas


def brazo_pinza():
    s = 1
    M = MUNECA[s]
    piezas = _eslabon(s)
    d = DIR_HERR
    v = Vector((0.0, -d.z, d.y))           # perpendicular a la herramienta, hacia arriba
    base = Matrix((d, v, X)).transposed()   # marco local (u a lo largo, v arriba, w = X)
    cab = extruir('cabezal', [(0.000, -0.013), (0.024, -0.012), (0.028, -0.008), (0.028, 0.008), (0.024, 0.012), (0.000, 0.013)],
                  -0.013, 0.013, 'z', 'oscuro')
    piezas.append(a_mundo(biselar(cab, 0.0016, 2, 30), M, base))
    # dos mandíbulas en tijera, curvas, con dientes en el filo
    sup = [(0.020, 0.010), (0.036, 0.0145), (0.050, 0.0125), (0.061, 0.0060), (0.068, -0.0035), (0.0625, -0.0005),
           (0.0570, -0.0005), (0.0540, 0.0025), (0.0500, 0.0010), (0.0460, 0.0035), (0.0420, 0.0020), (0.0380, 0.0045),
           (0.0300, 0.0040), (0.0200, 0.0010)]
    for k, (w0, w1) in enumerate(((0.0005, 0.0060), (-0.0060, -0.0005))):
        pts = sup if k == 0 else [(u, -vv) for u, vv in reversed(sup)]
        m = extruir('mandibula', pts, w0, w1, 'z', 'acero')
        piezas.append(a_mundo(biselar(m, 0.0007, 1, 35), M, base))
    piezas.append(a_mundo(tornear('eje_pinza', [(0, -0.0085), (0.0055, -0.0085), (0.0055, 0.0085), (0, 0.0085)], (0.026, 0.0),
                                  'z', 10, 'acero'), M, base))
    # latiguillo hidráulico de la pinza
    H = PIV_BRAZO[s]
    piezas.append(tubo('hidraulico', [M + d * 0.010 + Vector((s * 0.013, 0, -0.010)), Vector((M.x + s * 0.015, M.y - 0.012, M.z - 0.012)),
                                      Vector((H.x + s * 0.015, H.y + 0.030, H.z - 0.020)), Vector((H.x + s * 0.011, H.y - 0.004, H.z - 0.012))],
                       0.0035, 'cable_naranja', 6))
    return piezas


def punta_pinza():
    return MUNECA[1] + DIR_HERR * LARGO_PINZA


def punta_soldador():
    return MUNECA[-1] + DIR_HERR * LARGO_SOLDADOR


# ------------------------------------------------------------------------------------------- patas
def _local(p, q):
    """Punto q (modelo) en el plano (u, v) de la pata p, relativo al origen o."""
    return lambda o: Vector(((q - o).dot(p['d']), (q - o).z))


def coxa(p):
    C, base = p['C'], p['base']
    piezas = [tornear('torreta', [(0, -0.016), (0.029, -0.016), (0.029, 0.006), (0.025, 0.009), (0, 0.009)], (C.x, C.y), 'z', 12,
                      'oscuro')]
    piezas[0].data.transform(Matrix.Translation((0, 0, C.z)))
    brazo = extruir('coxa', [(0.012, -0.014), (0.040, -0.014), (0.050, -0.019), (0.058, -0.010), (0.058, 0.010), (0.050, 0.016),
                             (0.012, 0.012)], -0.0155, 0.0155, 'z', 'gris')
    piezas.append(a_mundo(biselar(brazo, 0.0018, 2, 50), C, base))
    # horquilla de la cadera (dos chapas a los lados de la bisagra del fémur)
    for w0, w1 in ((0.0155, 0.0215), (-0.0215, -0.0155)):
        hq = extruir('horquilla', capsula((0.020, 0.0), 0.014, (LARGO_COXA, 0.0), 0.021, 3), w0, w1, 'z', 'oscuro')
        piezas.append(a_mundo(hq, C, base))
    for w in (0.0215, -0.0215):
        sg = 1 if w > 0 else -1
        piezas.append(a_mundo(tornear('pasador', [(0.0085, 0), (0.0085, sg * 0.0025), (0.0060, sg * 0.0040), (0, sg * 0.0040)],
                                      (LARGO_COXA, 0.0), 'z', 6, 'acero'), C, base))
        piezas[-1].data.transform(Matrix.Translation(p['t'] * w))
    for k in (-1, 1):
        piezas.append(perno(C + p['d'] * 0.030 + Z * 0.0125 + p['t'] * k * 0.008, Z, 0.0026, 0.0018))
    return piezas


def femur(p):
    F, K, base = p['F'], p['K'], p['base']
    k = Vector(((K - F).dot(p['d']), (K - F).z))
    L = k.length
    e = k / L
    nb = Vector((-e.y, e.x))                     # normal del lado superior de la viga
    r0, r1 = 0.0175, 0.0145
    piezas = [a_mundo(tornear('cubo_cadera', [(0, -0.0155), (0.0175, -0.0155), (0.0175, 0.0155), (0, 0.0155)], (0, 0), 'z', 12,
                              'acero'), F, base)]
    viga = extruir('femur', capsula((0, 0), r0, k, r1, 4), -0.0125, 0.0125, 'z', 'oscuro')
    piezas.append(a_mundo(biselar(viga, 0.0018, 2, 50), F, base))

    def q(f, off):
        return e * L * f + nb * (r0 + (r1 - r0) * f + off)
    # blindaje amarillo encima de la viga
    bl = [q(0.16, -0.003), q(0.86, -0.003), q(0.83, 0.005), q(0.62, 0.0075), q(0.20, 0.0065)]
    blind = extruir('blindaje', [tuple(v) for v in bl], -0.0165, 0.0165, 'z', 'gris')
    piezas.append(a_mundo(biselar(blind, 0.0016, 2, 50), F, base))
    for f in (0.24, 0.76):
        c = q(f, 0.0062)
        piezas.append(a_mundo(perno(Vector((c.x, c.y, 0.011)), Vector((nb.x, nb.y, 0)), 0.0026, 0.0018), F, base))
    # cilindro hidráulico por debajo (lado interior), visible de perfil
    def qa(f, off):
        v = q(f, 0) - nb * (2 * (r0 + (r1 - r0) * f) + off)
        return Vector((v.x, v.y, 0.0))
    a, b = qa(0.10, 0.008), qa(0.94, 0.006)
    piezas.append(a_mundo(cilindro('hidr_fem', a, a.lerp(b, 0.60), [(0, 0), (0.0075, 0), (0.0075, 0.93), (0.0060, 1), (0, 1)],
                                   'gris', 8), F, base))
    piezas.append(a_mundo(barra('vast_fem', a.lerp(b, 0.55), b, 0.0040, 'acero', 6), F, base))
    # latiguillo junto a la viga, por fuera
    h = [q(0.08, -0.004), q(0.5, -0.006), q(0.92, -0.004)]
    piezas.append(a_mundo(tubo('lat_fem', [Vector((v.x, v.y, 0.0150)) for v in h], 0.0032, 'goma', 5), F, base))
    return piezas


def tibia(p):
    K, P, base = p['K'], p['P'], p['base']
    k = Vector(((P - K).dot(p['d']), (P - K).z))
    L = k.length
    e = k / L
    nb = Vector((-e.y, e.x))                    # hacia fuera de la pata
    piezas = [a_mundo(tornear('rodilla', [(0, -0.0200), (0.0170, -0.0200), (0.0195, -0.0175), (0.0195, 0.0175), (0.0170, 0.0200),
                                          (0, 0.0200)], (0, 0), 'z', 12, 'oscuro'), K, base)]
    for w in (0.020, -0.020):
        sg = 1 if w > 0 else -1
        piezas.append(a_mundo(tornear('tapa_rodilla', [(0.0095, w), (0.0095, w + sg * 0.0022), (0.0065, w + sg * 0.0034),
                                                        (0, w + sg * 0.0034)], (0, 0), 'z', 6, 'acero'), K, base))
    fq = 0.80
    Q = e * L * fq
    viga = extruir('tibia', capsula((0, 0), 0.0150, Q, 0.0085, 4), -0.0110, 0.0110, 'z', 'gris')
    estrechar(viga, Vector((0, 0, 0)), Vector((e.x, e.y, 0)), 1.0, 0.62, L * fq, 2)
    piezas.append(a_mundo(biselar(viga, 0.0016, 2, 50), K, base))
    # rodillera: chapa amarilla en el lado exterior que asoma por encima de la rodilla, acabada en pico
    def q(f, off):
        return e * L * f + nb * (0.0150 + (0.0085 - 0.0150) * f / fq + off)
    rod = [(-e * 0.022 + nb * 0.006), (-e * 0.008 + nb * 0.020), q(0.05, 0.004), q(0.22, 0.0035), q(0.27, -0.002),
           q(0.18, -0.0030), (e * 0.010 + nb * 0.007)]
    rd = extruir('rodillera', [tuple(v) for v in rod], -0.0140, 0.0140, 'z', 'amarillo')
    estrechar(rd, Vector((0, 0, 0)), Vector((e.x, e.y, 0)), 1.0, 0.75, L * 0.27, 2)
    piezas.append(a_mundo(biselar(rd, 0.0014, 1, 50), K, base))
    c = q(0.12, 0.0035)
    piezas.append(a_mundo(perno(Vector((c.x, c.y, 0.0)), Vector((nb.x, nb.y, 0)), 0.0026, 0.0018), K, base))
    # virola y punta metálica
    Qv = Vector((Q.x, Q.y, 0.0))
    Pv = Vector((k.x, k.y, 0.0))
    piezas.append(a_mundo(cilindro('virola', Qv - Vector((e.x, e.y, 0)) * 0.012, Qv + Vector((e.x, e.y, 0)) * 0.006,
                                   [(0, 0), (0.0110, 0), (0.0115, 0.25), (0.0115, 1), (0, 1)], 'oscuro', 8), K, base))
    piezas.append(a_mundo(cilindro('punta', Qv + Vector((e.x, e.y, 0)) * 0.005, Pv,
                                   [(0.0090, 0), (0.0080, 0.30), (0.0045, 0.75), (0.0012, 0.97), (0, 1.0)],
                                   'acero', 8), K, base))
    # latiguillo corto de la rodilla a media tibia, por detrás
    h = [Vector((-0.004, 0.018 * 0)) - nb * 0.010, q(0.22, -0.026), q(0.45, -0.020)]
    piezas.append(a_mundo(tubo('lat_tib', [Vector((v.x, v.y, -0.0125)) for v in h], 0.0028, 'goma', 5), K, base))
    return piezas


# ------------------------------------------------------------------------------------------- todo
def construir():
    """Devuelve {parte: [objetos]} en coordenadas del modelo y pose de reposo."""
    partes = dict(cuerpo=cuerpo(), cabeza=cabeza(), brazo_i=brazo_soldador(), brazo_d=brazo_pinza(), testigo=testigo())
    for p in PATAS:
        i = p['i']
        partes[f'pata{i}_coxa'] = coxa(p)
        partes[f'pata{i}_femur'] = femur(p)
        partes[f'pata{i}_tibia'] = tibia(p)
    return partes


# Rótulos proyectados (los usa pintura.py): centro, eje u (lectura), eje v (arriba del texto), normal, ancho, alto (m)
INC_FALDON = math.radians(9)


def _rotulos():
    r = []
    # número grande en la chapa dorsal delantera, legible desde arriba con el morro hacia arriba
    r.append(dict(mascara='lomo', tipo='plantilla', c=Vector((0.0, 0.098, 0.297)), u=X, v=Y, n=Z, ancho=0.090, alto=0.060, prof=0.004))
    for s in (-1, 1):
        n = Vector((s * math.cos(INC_FALDON), 0, -math.sin(INC_FALDON)))
        v = Vector((s * math.sin(INC_FALDON), 0, math.cos(INC_FALDON)))
        u = v.cross(n)          # en el lado derecho se lee hacia delante (+Y), en el izquierdo hacia atrás
        # centro sobre la cara exterior del faldón (girada como en faldones())
        M = (Matrix.Translation((s * 0.140, 0, 0.238)) @ Matrix.Rotation(s * INC_FALDON, 4, 'Y')
             @ Matrix.Translation((-s * 0.140, 0, -0.238)))
        c = M @ Vector((s * 0.145, 0.030, 0.217))
        r.append(dict(mascara='lado', tipo='plantilla', c=c, u=u, v=v, n=n, ancho=0.120, alto=0.036, prof=0.004))
        # placa de aviso en el costado de la batería
        r.append(dict(mascara='bateria', tipo='etiqueta', c=Vector((s * 0.068, -0.130, 0.321)), u=(Y if s > 0 else -Y), v=Z,
                      n=Vector((s, 0, 0)), ancho=0.070, alto=0.050, prof=0.003))
    # aviso en la placa de popa (sobre las franjas)
    r.append(dict(mascara='popa', tipo='aviso', c=Vector((0.0, -0.252, 0.201)), u=X, v=Z, n=-Y, ancho=0.150, alto=0.040, prof=0.003))
    return r


ROTULOS = _rotulos()
