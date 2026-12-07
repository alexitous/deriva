"""Geometría del coloso KM-C2: medidas, torso, cabeza, núcleo y testigo (se ejecuta dentro de Blender).

Coordenadas de construcción (Blender), las mismas que el reptador: X derecha del dron, Y hacia delante (hacia
donde mira), Z arriba, metros a escala real, origen en el suelo bajo el centro del cuerpo. El exportador glTF
las convierte en las del juego: x = X, y = Z, z = -Y (mira hacia -z).

Brazos y piernas están en coloso_extremidades.py. Todo se construye en la pose de reposo y en coordenadas del
modelo; coloso.py mueve después cada parte a su pivote. Reutiliza las primitivas de tools/armas/geo.py y las
utilidades de piezas.py (loft, tubo, cilindro, barra, cápsula, perno), sin modificarlos.

Tamaño: radio 0,75 m y altura 2,2 m en la tabla de src/sim/datos/enemigos.ts. Hombros de 1,5 m de ancho
(|x| ≤ 0,75), alto 2,16 m con las chimeneas; cabe por el pasillo de la estación (2,26 m entre pilares y techo
a 2,53 m).
"""
import math
import bmesh
from mathutils import Vector, Matrix
import geo
import piezas
from geo import extruir, caja, tornear, biselar, booleana, unir, zona_unica
from piezas import tubo, cilindro, barra, capsula, lado_x, octo

X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))

# ------------------------------------------------------------------------------------------- medidas
PIV_TORSO = Vector((0.0, 0.0, 1.02))                 # centro de la pelvis
PIV_CABEZA = Vector((0.0, 0.20, 1.80))
OJO = Vector((0.0, 0.535, 1.805))                    # cristal del ojo principal
OJOS_MENORES = {s: Vector((s * 0.098, 0.522, 1.738)) for s in (-1, 1)}
NUCLEO = Vector((0.0, -0.33, 1.50))                   # centro del núcleo de refrigeración
NUCLEO_R, NUCLEO_MEDIO_ALTO = 0.10, 0.23
TESTIGO = Vector((0.13, -0.33, 1.975))                # base del domo ámbar

# brazos: hombro (pivote), codo y muñeca; s = -1 izquierda (maza), +1 derecha (pinza)
HOMBRO = {s: Vector((s * 0.56, 0.02, 1.72)) for s in (-1, 1)}
CODO = {s: Vector((s * 0.58, 0.08, 1.24)) for s in (-1, 1)}
MUNECA = {-1: Vector((-0.58, 0.40, 0.94)), 1: Vector((0.58, 0.42, 0.90))}
DIR_MAZA = Vector((0.0, 0.30, -1.0)).normalized()
DIR_PINZA = Vector((0.0, 0.45, -1.0)).normalized()
LARGO_MAZA = 0.68                                    # de la muñeca a la cara de golpeo
LARGO_PINZA = 0.48                                   # de la muñeca a las puntas de las garras

# piernas (digitígradas): cadera, rodilla (adelantada), tobillo (atrasado y elevado) y apoyo del pie
X_PIERNA = 0.33
CADERA = {s: Vector((s * X_PIERNA, -0.02, 1.00)) for s in (-1, 1)}
RODILLA = {s: Vector((s * X_PIERNA, 0.20, 0.62)) for s in (-1, 1)}
TOBILLO = {s: Vector((s * X_PIERNA, -0.13, 0.30)) for s in (-1, 1)}
PIE = {s: Vector((s * X_PIERNA, 0.04, 0.0)) for s in (-1, 1)}

# chapas del pecho: perfil lateral (y, z) de la chapa doblada; la cara exterior es casi vertical
PERFIL_PECHO = [(0.36, 1.40), (0.43, 1.47), (0.455, 1.62), (0.462, 1.84), (0.432, 1.905), (0.402, 1.905), (0.424, 1.84),
                (0.417, 1.62), (0.392, 1.48), (0.330, 1.425)]
X_PECHO = (0.185, 0.425)                              # |x| de las chapas del pecho a cada lado de la cabeza
# bahía trasera del núcleo
BAHIA = dict(x=0.21, y=-0.16, z0=1.20, z1=1.80)

# ------------------------------------------------------------------------------------------- utilidades


def perno(c, nrm, r=0.014, alto=0.009, zona='acero'):
    return piezas.perno(Vector(c), Vector(nrm), r, alto, zona)


def loft_z(nombre, secciones, zona, tapas=True):
    """Superficie que une secciones horizontales [(z, [(x, y)…])] con el mismo número de puntos."""
    bm = bmesh.new()
    anillos = [[bm.verts.new((x, y, z)) for x, y in pts] for z, pts in secciones]
    n = len(anillos[0])
    for a, b in zip(anillos, anillos[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new([a[i], a[j], b[j], b[i]])
    if tapas:
        bm.faces.new(list(reversed(anillos[0])))
        bm.faces.new(anillos[-1])
    return geo._obj(nombre, bm, zona)


def octo_xy(hx, y0, y1, ch, chf=None):
    """Sección (x, y) de rectángulo con esquinas achaflanadas (ch detrás, chf delante)."""
    chf = ch if chf is None else chf
    return [(-hx + ch, y0), (hx - ch, y0), (hx, y0 + ch), (hx, y1 - chf), (hx - chf, y1), (-hx + chf, y1), (-hx, y1 - chf),
            (-hx, y0 + ch)]


def eje_x(nombre, perfil, y, z, s, zona, n=16):
    """Torneado alrededor de un eje paralelo a X por (y, z); perfil [(r, |x|)] que se refleja con s."""
    return tornear(nombre, [(r, s * t) for r, t in perfil], (y, z), 'x', n, zona)


def marco(u):
    """Base (u, v, X) de un segmento contenido en un plano x = cte; u en el plano YZ, v = u girado 90° hacia arriba."""
    u = Vector((0.0, u.y, u.z)).normalized()
    v = Vector((0.0, -u.z, u.y))
    return Matrix((u, v, X)).transposed(), u, v


def en_marco(ob, origen, base):
    ob.data.transform(Matrix.Translation(Vector(origen)) @ base.to_4x4())
    ob.data.update()
    return ob


def yz(p):
    return (p.y, p.z)


# ------------------------------------------------------------------------------------------- torso
def pelvis():
    piezas_ = []
    pel = piezas.loft('pelvis', [(-0.21, octo(0.235, 0.90, 1.13, 0.06)), (0.13, octo(0.235, 0.90, 1.13, 0.06)),
                                 (0.18, octo(0.19, 0.93, 1.10, 0.05))], 'oscuro')
    piezas_.append(biselar(pel, 0.010, 2, 30))
    for s in (-1, 1):
        c = CADERA[s]
        # alojamiento del eje de la cadera (el cubo del muslo gira por fuera)
        piezas_.append(eje_x('cadera_fija', [(0, 0.20), (0.125, 0.20), (0.135, 0.212), (0.135, 0.236), (0, 0.236)], c.y, c.z, s,
                             'oscuro', 16))
        for a in range(4):
            ang = math.radians(45 + 90 * a)
            piezas_.append(perno((s * 0.236, c.y + 0.10 * math.cos(ang), c.z + 0.10 * math.sin(ang)), (s, 0, 0), 0.011, 0.007))
        # defensa de la cadera (chapa gris por delante)
        defensa = lado_x([(0.10, 0.92), (0.19, 0.95), (0.20, 1.10), (0.12, 1.13), (0.10, 1.10)], s * 0.08, s * 0.19, 'gris')
        piezas_.append(biselar(defensa, 0.008, 2, 30))
    # faldón trasero con pernos
    piezas_.append(biselar(caja('faldon', -0.20, 0.20, -0.25, -0.21, 0.92, 1.12, 'gris'), 0.008, 2, 30))
    for x in (-0.16, 0.16):
        for z in (0.95, 1.09):
            piezas_.append(perno((x, -0.25, z), -Y))
    return piezas_


def columna():
    """Cintura: columna con rodamiento, actuadores de cabeceo y latiguillos."""
    piezas_ = [tornear('columna', [(0, 1.08), (0.16, 1.08), (0.16, 1.30), (0, 1.30)], (0.0, -0.03), 'z', 20, 'oscuro')]
    piezas_.append(tornear('rodamiento', [(0.170, 1.135), (0.182, 1.140), (0.182, 1.172), (0.170, 1.177)], (0.0, -0.03), 'z', 24,
                           'acero', cerrado=True))
    for s in (-1, 1):
        a = Vector((s * 0.15, 0.10, 1.07))
        b = Vector((s * 0.17, 0.20, 1.33))
        piezas_.append(cilindro('act_cintura', a, a.lerp(b, 0.58), [(0, 0), (0.034, 0), (0.034, 0.94), (0.028, 1), (0, 1)], 'gris', 12))
        piezas_.append(barra('vast_cintura', a.lerp(b, 0.5), b, 0.018, 'acero', 10))
        piezas_.append(tubo('lat_cintura', [(s * 0.19, -0.10, 1.10), (s * 0.22, -0.06, 1.20), (s * 0.20, -0.04, 1.30)], 0.020, 'goma', 6))
    return piezas_


def pecho():
    """Cuerpo principal adelantado, con el hueco de la cabeza y la bahía trasera del núcleo."""
    secs = [(1.22, octo_xy(0.30, -0.20, 0.16, 0.08)), (1.30, octo_xy(0.40, -0.26, 0.26, 0.10)),
            (1.55, octo_xy(0.47, -0.32, 0.38, 0.12)), (1.80, octo_xy(0.48, -0.32, 0.405, 0.12)),
            (1.92, octo_xy(0.44, -0.28, 0.385, 0.10)), (1.97, octo_xy(0.37, -0.23, 0.32, 0.08))]
    ob = loft_z('pecho', secs, 'oscuro')
    cort = [caja('hueco_cabeza', -0.175, 0.175, 0.15, 0.70, 1.66, 2.20, 'oscuro'),
            caja('bahia', -BAHIA['x'], BAHIA['x'], -0.70, BAHIA['y'], BAHIA['z0'], BAHIA['z1'], 'oscuro')]
    booleana(ob, unir('cortes', cort))
    zona_unica(ob, 'oscuro')
    piezas_ = [biselar(ob, 0.012, 2, 25)]
    # chapas del pecho: la izquierda lleva el KM-C2; la derecha, franjas de aviso
    for s in (-1, 1):
        x0, x1 = s * X_PECHO[0], s * X_PECHO[1]
        ch = lado_x(PERFIL_PECHO, x0, x1, 'amarillo' if s < 0 else 'franjas')
        piezas_.append(biselar(ch, 0.009, 2, 30))
        for z, y in ((1.52, 0.441), (1.865, 0.452)):
            for x in (s * 0.205, s * 0.405):
                piezas_.append(perno((x, y, z), (0, 1, -0.12)))
        # chapa lateral (costado del pecho, gris) con tornillería
        lat = extruir('costado', [(-0.24, 1.36), (0.30, 1.36), (0.36, 1.46), (0.36, 1.86), (-0.22, 1.88), (-0.28, 1.70)],
                      s * 0.470, s * 0.495, 'x', 'gris')
        piezas_.append(biselar(lat, 0.008, 2, 30))
        for y, z in ((-0.18, 1.45), (0.28, 1.45), (-0.16, 1.82), (0.30, 1.82)):
            piezas_.append(perno((s * 0.495, y, z), (s, 0, 0)))
        # alojamiento del hombro
        h = HOMBRO[s]
        piezas_.append(eje_x('hombro_fijo', [(0, 0.44), (0.16, 0.44), (0.175, 0.46), (0.175, 0.50), (0, 0.50)], h.y, h.z, s, 'oscuro', 20))
    # escudo del vientre bajo la cabeza
    vientre = lado_x([(0.300, 1.30), (0.392, 1.46), (0.412, 1.625), (0.382, 1.625), (0.362, 1.47), (0.270, 1.32)], -0.17, 0.17, 'gris')
    piezas_.append(biselar(vientre, 0.008, 2, 30))
    for x in (-0.13, 0.13):
        piezas_.append(perno((x, 0.393, 1.55), (0, 1, -0.2), 0.012, 0.008))
    # rejilla de ventilación en el escudo del vientre
    marco_r = lado_x([(0.384, 1.47), (0.400, 1.60), (0.414, 1.60), (0.398, 1.47)], -0.10, 0.10, 'oscuro')
    piezas_.append(biselar(marco_r, 0.004, 1, 30))
    for k in range(5):
        z = 1.488 + k * 0.024
        y = 0.386 + (z - 1.47) * 0.123
        piezas_.append(lado_x([(y + 0.010, z), (y + 0.026, z + 0.010), (y + 0.022, z + 0.016), (y + 0.006, z + 0.006)], -0.092, 0.092, 'oscuro'))
    # chapa superior detrás de la cabeza (gola) y su rejilla
    gola = loft_z('gola', [(1.955, octo_xy(0.36, -0.20, 0.15, 0.06)), (1.995, octo_xy(0.33, -0.17, 0.12, 0.05))], 'amarillo')
    piezas_.append(biselar(gola, 0.008, 2, 30))
    for x in (-0.30, 0.30):
        for y in (-0.15, 0.10):
            piezas_.append(perno((x, y, 1.99), Z, 0.012, 0.008))
    # cuello: rótula de la cabeza en el fondo del hueco
    piezas_.append(tornear('cuello', [(0, 0.14), (0.085, 0.14), (0.095, 0.16), (0.095, 0.205), (0, 0.205)], (0.0, PIV_CABEZA.z), 'y', 16,
                           'oscuro'))
    for s in (-1, 1):
        piezas_.append(tubo('cable_cuello', [(s * 0.13, 0.15, 1.92), (s * 0.15, 0.19, 1.95), (s * 0.155, 0.25, 1.93), (s * 0.15, 0.28, 1.88)],
                            0.016, 'goma', 6, tapas=False))
    return piezas_


def espalda():
    """Bahía del núcleo entre dos placas, radiador de aletas, dintel con aviso, chimeneas y jaula."""
    piezas_ = []
    bx, by, z0, z1 = BAHIA['x'], BAHIA['y'], BAHIA['z0'], BAHIA['z1']
    n = NUCLEO
    # fondo de la bahía (oscuro, con nervios)
    piezas_.append(caja('fondo_bahia', -bx, bx, by - 0.02, by + 0.01, z0, z1, 'oscuro'))
    for z in (1.32, 1.68):
        piezas_.append(biselar(caja('nervio', -bx, bx, by - 0.05, by - 0.015, z - 0.02, z + 0.02, 'oscuro'), 0.006, 1, 30))
    # placas laterales que flanquean el núcleo (amarillas, con franjas por detrás)
    for s in (-1, 1):
        perfil = [(-0.14, 1.14), (-0.40, 1.14), (-0.50, 1.24), (-0.50, 1.78), (-0.44, 1.88), (-0.14, 1.88)]
        pl = lado_x(perfil, s * bx, s * (bx + 0.045), 'franjas')
        piezas_.append(biselar(pl, 0.010, 2, 30))
        for y, z in ((-0.20, 1.20), (-0.44, 1.26), (-0.44, 1.78), (-0.20, 1.83)):
            piezas_.append(perno((s * (bx + 0.045), y, z), (s, 0, 0)))
    # abrazaderas del núcleo arriba y abajo, con brazos al fondo
    for zc, sg in ((n.z - NUCLEO_MEDIO_ALTO - 0.02, -1), (n.z + NUCLEO_MEDIO_ALTO + 0.02, 1)):
        piezas_.append(tornear('abrazadera', [(0, zc - 0.035), (0.130, zc - 0.035), (0.142, zc - 0.022), (0.142, zc + 0.022),
                                              (0.130, zc + 0.035), (0, zc + 0.035)], (n.x, n.y), 'z', 20, 'acero'))
        piezas_.append(biselar(caja('brazo_abr', -0.06, 0.06, by - 0.02, n.y - 0.10, zc - 0.03, zc + 0.03, 'oscuro'), 0.006, 1, 30))
        for s in (-1, 1):
            piezas_.append(tubo('refrigerante', [(s * 0.07, n.y - 0.02, zc + sg * 0.03), (s * 0.09, n.y + 0.02, zc + sg * 0.10),
                                                 (s * 0.12, by - 0.02, zc + sg * 0.12)], 0.020, 'goma' if s < 0 else 'cable_naranja', 6,
                                tapas=False))
    # anillo central y dos barras de la jaula (a los lados, para no tapar el núcleo de frente)
    piezas_.append(tornear('anillo_nucleo', [(0.104, n.z - 0.016), (0.114, n.z - 0.012), (0.114, n.z + 0.012), (0.104, n.z + 0.016)],
                           (n.x, n.y), 'z', 20, 'oscuro', cerrado=True))
    for ang in (-55, 55, 180):
        a = math.radians(ang - 90)
        p = Vector((n.x + 0.125 * math.cos(a), n.y + 0.125 * math.sin(a), 0))
        piezas_.append(barra('jaula', (p.x, p.y, n.z - NUCLEO_MEDIO_ALTO), (p.x, p.y, n.z + NUCLEO_MEDIO_ALTO), 0.010, 'acero', 8))
    # radiador superior: bloque con aletas verticales vistas desde atrás y desde arriba
    piezas_.append(biselar(caja('radiador', -bx, bx, -0.30, by, 1.80, 1.955, 'oscuro'), 0.008, 2, 30))
    for k in range(11):
        x = -0.19 + k * 0.038
        piezas_.append(caja('aleta', x - 0.006, x + 0.006, -0.47, -0.29, 1.81, 1.95, 'acero' if k % 5 == 0 else 'oscuro'))
    piezas_.append(biselar(caja('marco_rad', -bx, bx, -0.48, -0.44, 1.795, 1.81, 'gris'), 0.005, 1, 30))
    piezas_.append(biselar(caja('marco_rad2', -bx, bx, -0.48, -0.44, 1.945, 1.962, 'gris'), 0.005, 1, 30))
    # dintel inferior con el aviso del núcleo
    piezas_.append(biselar(caja('dintel', -bx - 0.01, bx + 0.01, -0.445, by, 1.085, 1.215, 'amarillo'), 0.008, 2, 30))
    for x in (-0.19, 0.19):
        piezas_.append(perno((x, -0.445, 1.20), -Y, 0.010, 0.007))
    # chimeneas de escape a los lados del radiador
    for s in (-1, 1):
        cx, cy = s * 0.30, -0.20
        piezas_.append(tornear('chimenea', [(0, 1.88), (0.055, 1.88), (0.055, 2.12), (0.062, 2.125), (0.062, 2.16), (0.045, 2.16),
                                            (0.045, 2.10), (0, 2.10)], (cx, cy), 'z', 14, 'oscuro'))
        piezas_.append(tornear('abraz_chim', [(0.058, 2.00), (0.064, 2.003), (0.064, 2.03), (0.058, 2.033)], (cx, cy), 'z', 14,
                               'acero', cerrado=True))
    # base del testigo
    piezas_.append(tornear('base_testigo', [(0, 1.955), (0.040, 1.955), (0.040, 1.972), (0.034, 1.976), (0, 1.976)],
                           (TESTIGO.x, TESTIGO.y), 'z', 14, 'oscuro'))
    return piezas_


def torso():
    piezas_ = []
    for f in (pelvis, columna, pecho, espalda):
        piezas_ += f()
    return piezas_


def nucleo():
    """Cilindro emisivo con anillos oscuros (sin emisión: siguen oscuros aunque el juego cambie el color del núcleo)."""
    n = NUCLEO
    h = NUCLEO_MEDIO_ALTO
    P = [tornear('nucleo', [(0, n.z - h), (0.080, n.z - h), (NUCLEO_R, n.z - h + 0.02), (NUCLEO_R, n.z + h - 0.02),
                            (0.080, n.z + h), (0, n.z + h)], (n.x, n.y), 'z', 18, 'nucleo')]
    for dz in (-0.15, -0.075, 0.075, 0.15):
        z = n.z + dz
        P.append(tornear('anillo', [(NUCLEO_R - 0.004, z - 0.008), (NUCLEO_R + 0.006, z - 0.006), (NUCLEO_R + 0.006, z + 0.006),
                                    (NUCLEO_R - 0.004, z + 0.008)], (n.x, n.y), 'z', 18, 'oscuro', cerrado=True))
    return P


def testigo():
    t = TESTIGO
    return [tornear('testigo', [(0, t.z), (0.030, t.z), (0.030, t.z + 0.008), (0.027, t.z + 0.024), (0.018, t.z + 0.034),
                                (0, t.z + 0.037)], (t.x, t.y), 'z', 12, 'emisivo_ambar')]


# ------------------------------------------------------------------------------------------- cabeza
def cabeza():
    z0, z1 = 1.700, 1.915
    secs = [(0.17, piezas.rr(0.150, z0, z1, 0.030)), (0.44, piezas.rr(0.150, z0, z1, 0.030)),
            (0.50, piezas.rr(0.128, z0 + 0.016, z1 - 0.014, 0.024))]
    piezas_ = [biselar(piezas.loft('cabeza', secs, 'gris'), 0.008, 2, 40)]
    # visera amarilla que vuela sobre los ojos, con pico romo
    visera = lado_x([(0.18, 1.912), (0.18, 1.945), (0.44, 1.942), (0.545, 1.893), (0.538, 1.876), (0.47, 1.905), (0.30, 1.918)],
                    -0.158, 0.158, 'amarillo')
    cort = []
    for s in (-1, 1):
        c = caja('c', -0.2, 0.2, -0.2, 0.2, 1.80, 2.0, 'amarillo')
        c.data.transform(Matrix.Translation((s * 0.158, 0.47, 0)) @ Matrix.Rotation(s * math.radians(35), 4, 'Z')
                         @ Matrix.Translation((s * 0.2, 0.0, 0)))
        cort.append(c)
    booleana(visera, unir('c', cort))
    zona_unica(visera, 'amarillo')
    piezas_.append(biselar(visera, 0.007, 2, 30))
    for s in (-1, 1):
        piezas_.append(perno((s * 0.12, 0.23, 1.944), Z, 0.011, 0.007))
        piezas_.append(perno((s * 0.11, 0.42, 1.941), (0, 0.05, 1), 0.011, 0.007))
        # mejillas oscuras
        mej = lado_x([(0.20, 1.71), (0.45, 1.715), (0.49, 1.76), (0.48, 1.89), (0.20, 1.90)], s * 0.150, s * 0.172, 'oscuro')
        piezas_.append(biselar(mej, 0.006, 2, 30))
        for y, z in ((0.24, 1.88), (0.44, 1.73)):
            piezas_.append(perno((s * 0.172, y, z), (s, 0, 0), 0.010, 0.006))
        # ojos menores
        c = OJOS_MENORES[s]
        piezas_.append(tornear('ojo_menor', [(0, 0.47), (0.030, 0.47), (0.030, c.y - 0.004), (0.026, c.y), (0.017, c.y), (0.017, c.y - 0.006),
                                            (0, c.y - 0.006)], (c.x, c.z), 'y', 12, 'oscuro'))
        piezas_.append(tornear('lente_menor', [(0, c.y - 0.001), (0.017, c.y - 0.003), (0.017, c.y - 0.006), (0, c.y - 0.006)],
                               (c.x, c.z), 'y', 12, 'sensor'))
    # ojo-cámara principal: barril, cristal oscuro, iris emisivo y anillo
    zc = OJO.z
    piezas_.append(tornear('barril_ojo', [(0, 0.44), (0.078, 0.44), (0.078, 0.515), (0.071, 0.532), (0.060, 0.532), (0.060, 0.512),
                                          (0, 0.512)], (0.0, zc), 'y', 24, 'oscuro'))
    piezas_.append(tornear('lente_ojo', [(0, OJO.y - 0.001), (0.028, OJO.y - 0.002), (0.048, OJO.y - 0.008), (0.060, OJO.y - 0.016),
                                         (0.060, 0.512), (0, 0.512)], (0.0, zc), 'y', 22, 'lente'))
    piezas_.append(tornear('iris', [(0, OJO.y + 0.002), (0.019, OJO.y + 0.0015), (0.021, OJO.y - 0.001), (0, OJO.y - 0.001)], (0.0, zc),
                           'y', 16, 'emisivo_rojo'))
    piezas_.append(tornear('anillo_ojo', [(0.032, OJO.y - 0.005), (0.037, OJO.y - 0.0055), (0.037, OJO.y - 0.008), (0.032, OJO.y - 0.0075)],
                           (0.0, zc), 'y', 20, 'emisivo_rojo', cerrado=True))
    # rejilla del lidar bajo el ojo
    piezas_.append(biselar(caja('lidar_marco', -0.055, 0.055, 0.47, 0.508, 1.712, 1.735, 'oscuro'), 0.004, 1, 30))
    piezas_.append(caja('lidar', -0.045, 0.045, 0.507, 0.511, 1.718, 1.729, 'sensor'))
    return piezas_


# ------------------------------------------------------------------------------------------- rótulos
def _n_pecho():
    (y0, z0), (y1, z1) = PERFIL_PECHO[2], PERFIL_PECHO[3]
    return Vector((0.0, z1 - z0, -(y1 - y0))).normalized()


def rotulos():
    """Rótulos proyectados a escala real: centro, eje u (lectura), eje v (arriba del texto), normal, ancho, alto (m)."""
    r = []
    n = _n_pecho()
    xc = -(X_PECHO[0] + X_PECHO[1]) / 2
    (y0, z0), (y1, z1) = PERFIL_PECHO[2], PERFIL_PECHO[3]
    zc = 1.735
    yc = y0 + (y1 - y0) * (zc - z0) / (z1 - z0)
    r.append(dict(mascara='pecho', tipo='plantilla', c=Vector((xc, yc, zc)), u=-X, v=Vector((0, -n.z, n.y)),
                  n=n, ancho=0.225, alto=0.084, prof=0.012))
    for s in (-1, 1):
        h = HOMBRO[s]
        r.append(dict(mascara='hombro', tipo='plantilla', c=Vector((s * 0.746, h.y, h.z + 0.03)), u=(Y if s > 0 else -Y), v=Z,
                      n=Vector((s, 0, 0)), ancho=0.25, alto=0.167, prof=0.012))
    r.append(dict(mascara='espalda', tipo='aviso', c=Vector((0.0, -0.445, 1.150)), u=X, v=Z, n=-Y, ancho=0.40, alto=0.117, prof=0.010))
    return r
