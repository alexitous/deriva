"""Geometría del escupidor KS-12 (se ejecuta dentro de Blender, ver escupidor.py).

Mismas coordenadas de construcción que el reptador (piezas.py): X derecha del dron, Y hacia delante,
Z arriba, metros, origen en el suelo bajo el centro del cuerpo. El exportador glTF las convierte en las
del juego: x = X, y = Z, z = -Y (el dron mira hacia -z). Las patas se modelan en el marco local
(u, v, w) de piezas.py: u = dirección horizontal de la pata hacia fuera, v = arriba, w = eje de bisagra.

Silueta (lo que lo separa del reptador a 15 m y en penumbra): alto y estrecho, sobre cuatro zancos casi
verticales; cuerpo compacto a 0,55 m del suelo, torreta con un cañón corto y grueso y, a la espalda, un
depósito vertical que brilla en ámbar y sobresale por encima de todo.

Medidas de la simulación (src/sim/datos/enemigos.ts): radio 0,40 m, altura 0,90 m, boca a 0,70 m.
"""
import math
from mathutils import Vector, Matrix
import geo
from geo import extruir, caja, tornear, biselar, booleana, unir, zona_unica
from piezas import loft, tubo, cilindro, barra, perno, capsula, rr, octo, estrechar, lado_x, a_mundo

X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))

# ------------------------------------------------------------------------------------------- medidas
PIV_CUERPO = Vector((0.0, 0.0, 0.530))
Z_CUBIERTA = 0.597                                   # techo del casco
PIV_TORRETA = Vector((0.0, 0.020, 0.607))           # eje de guiñada (vertical) sobre el aro fijo
PIV_CANON = Vector((0.0, 0.125, 0.700))             # muñones del cañón (eje X)
BOCA = Vector((0.0, 0.346, 0.700))                  # salida del proyectil, dirección +Y
DIR_BOCA = Vector((0.0, 1.0, 0.0))
R_ANIMA = 0.0215
OJO = Vector((-0.084, 0.1795, 0.722))
CENTRO_OJO = (-0.084, 0.722)                        # (x, z) del eje del ojo
DEP_XY = (0.0, -0.177)                              # eje del depósito (vertical)
DEP_Z = (0.628, 0.868)                              # tapas del depósito (abajo, arriba)
LIQ_Z = (0.652, 0.844)                              # tubo de líquido
R_LIQ = 0.055
PIV_DEPOSITO = Vector((DEP_XY[0], DEP_XY[1], DEP_Z[0]))
PIV_LIQUIDO = Vector((DEP_XY[0], DEP_XY[1], LIQ_Z[0]))
TESTIGO = Vector((0.088, -0.160, Z_CUBIERTA))
RETROCESO = 0.028                                    # m, a lo largo del cañón hacia atrás

# patas: montaje en las esquinas del casco, a 40° de la transversal; alcances desde el eje de la coxa
X_COXA, Y_COXA, Z_COXA = 0.115, 0.105, 0.500
ANG_PATA = 40.0
LARGO_COXA = 0.055
RODILLA = (0.160, 0.100)       # (alcance, altura) de la rodilla
ALCANCE_PIE = 0.215


def datos_pata(i):
    """Pata i: 0 delantera izquierda, 1 delantera derecha, 2 trasera izquierda, 3 trasera derecha."""
    s = -1.0 if i % 2 == 0 else 1.0
    f = 1.0 if i < 2 else -1.0
    a = math.radians(ANG_PATA)
    d = Vector((s * math.cos(a), f * math.sin(a), 0.0))
    t = d.cross(Z).normalized()                      # ángulo positivo = levantar (como en el reptador)
    C = Vector((s * X_COXA, f * Y_COXA, Z_COXA))
    F = C + d * LARGO_COXA
    K = C + d * RODILLA[0] + Z * RODILLA[1]
    P = C + d * ALCANCE_PIE
    P.z = 0.0
    return dict(i=i, lado=('izquierda' if s < 0 else 'derecha'), fila=('delantera' if f > 0 else 'trasera'), s=s, f=f,
                d=d, t=t, C=C, F=F, K=K, P=P, base=Matrix((d, Z, t)).transposed())


PATAS = [datos_pata(i) for i in range(4)]


def gota(x, y, z0, largo, r=0.0042):
    """Gota de sellante colgando desde z0 (cuello fino y bulbo abajo)."""
    perfil = [(r * 0.8, z0 + 0.002), (r * 0.62, z0 - largo * 0.30), (r * 0.85, z0 - largo * 0.66), (r * 1.25, z0 - largo * 0.86),
              (r * 1.0, z0 - largo * 0.96), (0, z0 - largo)]
    return tornear('gota', perfil, (x, y), 'z', 7, 'sellante')


# ------------------------------------------------------------------------------------------- cuerpo
def casco():
    secs = [(-0.186, octo(0.090, 0.468, 0.580, 0.022)), (-0.171, octo(0.113, 0.455, 0.592, 0.030)),
            (0.140, octo(0.113, 0.455, 0.592, 0.030)), (0.168, octo(0.088, 0.470, 0.578, 0.022))]
    piezas = [biselar(loft('casco', secs, 'oscuro'), 0.003, 2, 25)]
    # cubierta amarilla con las esquinas achaflanadas
    plan = [(-0.096, -0.176), (0.096, -0.176), (0.118, -0.150), (0.118, 0.118), (0.090, 0.150), (-0.090, 0.150),
            (-0.118, 0.118), (-0.118, -0.150)]
    piezas.append(biselar(extruir('cubierta', plan, Z_CUBIERTA - 0.010, Z_CUBIERTA, 'z', 'amarillo'), 0.0025, 2, 30))
    for x, y in ((-0.100, -0.158), (0.100, -0.158), (-0.104, 0.110), (0.104, 0.110)):
        piezas.append(perno(Vector((x, y, Z_CUBIERTA)), Z, 0.0034, 0.0024))
    # morro: cuña amarilla inclinada y defensa con la rendija del lidar
    morro = lado_x([(0.128, Z_CUBIERTA), (0.150, Z_CUBIERTA), (0.197, 0.550), (0.197, 0.522), (0.128, 0.522)], -0.090, 0.090,
                   'amarillo')
    piezas.append(biselar(morro, 0.0025, 2, 30))
    for s in (-1, 1):
        piezas.append(perno(Vector((s * 0.070, 0.176, 0.5745)), Vector((0, 0.74, 0.67)), 0.0032, 0.0022))
    piezas.append(biselar(caja('defensa', -0.082, 0.082, 0.168, 0.206, 0.474, 0.522, 'oscuro'), 0.0025, 2, 30))
    piezas.append(biselar(caja('lidar_marco', -0.040, 0.040, 0.204, 0.2105, 0.488, 0.506, 'oscuro'), 0.0012, 1, 30))
    piezas.append(caja('lidar', -0.033, 0.033, 0.2095, 0.2115, 0.4935, 0.5005, 'sensor'))
    for s in (-1, 1):       # faros de trabajo a los lados del morro (apagados, cristal oscuro)
        piezas.append(tornear('faro', [(0, 0.200), (0.011, 0.200), (0.011, 0.2075), (0, 0.2075)], (s * 0.062, 0.497), 'y', 10, 'oscuro'))
        piezas.append(tornear('faro_lente', [(0, 0.2085), (0.008, 0.2080), (0.008, 0.2070), (0, 0.2070)], (s * 0.062, 0.497), 'y', 10,
                              'lente'))
    return piezas


def costados():
    """Paneles grises entre las patas, con ranuras de ventilación y tornillería."""
    piezas = []
    for s in (-1, 1):
        perfil = [(-0.070, 0.468), (0.070, 0.468), (0.076, 0.476), (0.076, 0.584), (-0.076, 0.584), (-0.076, 0.476)]
        p = lado_x(perfil, s * 0.111, s * 0.121, 'gris')
        piezas.append(biselar(p, 0.0018, 1, 30))
        # rejilla: marco oscuro con lamas grises en relieve (sin booleanas, para ahorrar triángulos)
        piezas.append(lado_x([(-0.056, 0.478), (0.064, 0.478), (0.064, 0.516), (-0.056, 0.516)], s * 0.119, s * 0.1235, 'oscuro'))
        for k in range(5):
            y = -0.050 + k * 0.022
            piezas.append(lado_x([(y, 0.481), (y + 0.012, 0.481), (y + 0.012, 0.513), (y, 0.513)], s * 0.1235, s * 0.1270, 'gris'))
        for y in (-0.064, 0.064):
            for z in (0.575,):
                piezas.append(perno(Vector((s * 0.121, y, z)), Vector((s, 0, 0)), 0.0030, 0.0020))
    return piezas


def montajes():
    """Alojamientos fijos de las coxas, orejetas al casco y latiguillos."""
    piezas = []
    for p in PATAS:
        C, s, f = p['C'], p['s'], p['f']
        z0 = C.z - 0.047
        piezas.append(tornear('alojamiento', [(0, z0), (0.031, z0), (0.035, z0 + 0.005), (0.035, z0 + 0.028), (0.032, z0 + 0.032),
                                              (0, z0 + 0.032)], (C.x, C.y), 'z', 12, 'oscuro'))
        piezas.append(biselar(caja('oreja', min(s * 0.085, C.x), max(s * 0.085, C.x), C.y - 0.024, C.y + 0.024, z0 + 0.004,
                                   z0 + 0.028, 'oscuro'), 0.002, 1, 30))
        a = Vector((s * 0.100, C.y - f * 0.040, 0.540))
        b = Vector((s * 0.112, C.y - f * 0.042, 0.470))
        c = Vector((C.x - s * 0.004, C.y - f * 0.030, z0 + 0.012))
        piezas.append(tubo('latiguillo', [a, a + Vector((s * 0.014, 0.0, -0.022)), b, c], 0.0045, 'goma', 5, tapas=False))
    return piezas


def aro_fijo():
    """Aro de rodadura de la torreta (fijo en el casco) con su tornillería."""
    cx, cy = PIV_TORRETA.x, PIV_TORRETA.y
    piezas = [tornear('aro_fijo', [(0, Z_CUBIERTA - 0.002), (0.106, Z_CUBIERTA - 0.002), (0.106, PIV_TORRETA.z - 0.002),
                                   (0.102, PIV_TORRETA.z), (0, PIV_TORRETA.z)], (cx, cy), 'z', 20, 'oscuro')]
    for k in range(8):
        a = math.radians(22.5 + 45 * k)
        piezas.append(perno(Vector((cx + 0.098 * math.cos(a), cy + 0.098 * math.sin(a), PIV_TORRETA.z)), Z, 0.0028, 0.0018))
    return piezas


def popa():
    perfil = [(-0.084, 0.466), (0.084, 0.466), (0.100, 0.482), (0.100, 0.574), (0.088, 0.586), (-0.088, 0.586),
              (-0.100, 0.574), (-0.100, 0.482)]
    piezas = [biselar(extruir('popa', perfil, -0.199, -0.185, 'y', 'franjas'), 0.0025, 2, 30)]
    for x in (-0.086, 0.086):
        for z in (0.478, 0.574):
            piezas.append(perno(Vector((x, -0.199, z)), -Y, 0.0034, 0.0024))
    piezas.append(biselar(caja('defensa_popa', -0.070, 0.070, -0.208, -0.186, 0.456, 0.470, 'oscuro'), 0.002, 2, 30))
    return piezas


def vientre():
    """Bomba de sellante bajo el casco y su tubería (solo se ve desde abajo y de perfil)."""
    piezas = [biselar(caja('quilla', -0.062, 0.062, -0.160, 0.130, 0.446, 0.456, 'oscuro'), 0.002, 1, 30)]
    piezas.append(cilindro('bomba', (0.0, -0.120, 0.428), (0.0, 0.070, 0.428),
                           [(0, 0), (0.024, 0), (0.026, 0.06), (0.026, 0.94), (0.024, 1), (0, 1)], 'gris', 12))
    for y in (-0.080, 0.040):
        piezas.append(cilindro('abrazadera', (0.0, y - 0.006, 0.428), (0.0, y + 0.006, 0.428),
                               [(0, 0), (0.0285, 0), (0.0285, 1), (0, 1)], 'oscuro', 12))
    piezas.append(tubo('tuberia', [(0.020, 0.072, 0.430), (0.034, 0.100, 0.440), (0.040, 0.120, 0.458)], 0.0055, 'cobre', 6,
                       tapas=False))
    return piezas


def lomo():
    """Rejilla trasera de la cubierta y base del testigo."""
    piezas = [biselar(caja('marco_rejilla', -0.100, -0.040, -0.172, -0.120, Z_CUBIERTA - 0.002, Z_CUBIERTA + 0.004, 'oscuro'),
                      0.0012, 1, 30)]
    for k in range(6):
        y = -0.168 + k * 0.0078
        piezas.append(caja('lama', -0.096, -0.044, y, y + 0.0030, Z_CUBIERTA + 0.002, Z_CUBIERTA + 0.0065, 'oscuro'))
    piezas.append(tornear('base_testigo', [(0, Z_CUBIERTA - 0.001), (0.0150, Z_CUBIERTA - 0.001), (0.0150, Z_CUBIERTA + 0.006),
                                           (0.0125, Z_CUBIERTA + 0.007), (0, Z_CUBIERTA + 0.007)], (TESTIGO.x, TESTIGO.y), 'z', 14,
                          'oscuro'))
    return piezas


def cuerpo():
    piezas = []
    for f in (casco, costados, montajes, aro_fijo, popa, vientre, lomo):
        piezas += f()
    return piezas


def testigo():
    z = Z_CUBIERTA + 0.006
    return [tornear('testigo', [(0, z), (0.0105, z), (0.0105, z + 0.003), (0.0092, z + 0.008), (0.0062, z + 0.0115), (0, z + 0.013)],
                    (TESTIGO.x, TESTIGO.y), 'z', 12, 'emisivo_ambar')]


# ------------------------------------------------------------------------------------------- torreta
Y_FRENTE_TORRETA = 0.075
X_MEJILLA = (0.062, 0.106)
Z_TECHO = 0.772


def torreta():
    cx, cy, z0 = PIV_TORRETA.x, PIV_TORRETA.y, PIV_TORRETA.z
    piezas = [tornear('aro_giro', [(0, z0), (0.100, z0), (0.100, z0 + 0.014), (0.096, z0 + 0.020), (0, z0 + 0.020)], (cx, cy), 'z',
                      20, 'oscuro')]
    zb = z0 + 0.020                                   # base de la caja de la torreta
    secs = [(-0.100, rr(0.090, zb, 0.748, 0.018)), (-0.086, rr(0.104, zb, 0.762, 0.022)),
            (0.060, rr(0.104, zb, 0.762, 0.022)), (Y_FRENTE_TORRETA, rr(0.092, zb + 0.006, 0.752, 0.018))]
    piezas.append(biselar(loft('caja_torreta', secs, 'gris'), 0.0025, 2, 30))
    # techo amarillo que vuela sobre el cañón como una visera
    plan = [(-0.096, -0.096), (0.096, -0.096), (0.108, -0.082), (0.108, 0.112), (0.078, 0.146), (-0.078, 0.146),
            (-0.108, 0.112), (-0.108, -0.082)]
    piezas.append(biselar(extruir('techo', plan, 0.761, Z_TECHO, 'z', 'amarillo'), 0.0025, 2, 30))
    for x, y in ((-0.094, -0.084), (0.094, -0.084), (-0.094, 0.100), (0.094, 0.100)):
        piezas.append(perno(Vector((x, y, Z_TECHO)), Z, 0.0032, 0.0022))
    # escotilla de inspección en el techo, detrás del número
    piezas.append(biselar(caja('escotilla', -0.050, 0.050, -0.090, -0.050, Z_TECHO - 0.001, Z_TECHO + 0.004, 'gris'), 0.0012, 1, 30))
    for x in (-0.042, 0.042):
        piezas.append(perno(Vector((x, -0.070, Z_TECHO + 0.004)), Z, 0.0026, 0.0018))
    # mejillas que sujetan los muñones del cañón
    a, b = X_MEJILLA
    for s in (-1, 1):
        m = lado_x([(0.040, zb + 0.008), (0.132, 0.640), (0.156, 0.668), (0.156, 0.760), (0.040, 0.761)], s * a, s * b, 'oscuro')
        piezas.append(biselar(m, 0.0020, 1, 30))
        # junta rotativa de la manguera, coaxial con los muñones
        piezas.append(tornear('junta', [(0, s * b), (0.020, s * b), (0.020, s * (b + 0.010)), (0.016, s * (b + 0.016)),
                                        (0, s * (b + 0.016))], (PIV_CANON.y, PIV_CANON.z), 'x', 14, 'acero'))
        piezas.append(cilindro('codo', (s * (b + 0.008), PIV_CANON.y - 0.008, PIV_CANON.z - 0.004),
                               (s * (b + 0.008), PIV_CANON.y - 0.030, PIV_CANON.z - 0.012),
                               [(0, 0), (0.0095, 0), (0.0095, 1), (0, 1)], 'acero', 8))
        for y, z in ((0.060, 0.650), (0.140, 0.672), (0.060, 0.748)):
            piezas.append(perno(Vector((s * b, y, z)), Vector((s, 0, 0)), 0.0028, 0.0018))
    # sensor secundario (telémetro) en la mejilla derecha
    cxs, czs = 0.084, 0.735
    piezas.append(tornear('telemetro', [(0, 0.150), (0.011, 0.150), (0.011, 0.166), (0.009, 0.168), (0, 0.168)], (cxs, czs), 'y', 10,
                          'oscuro'))
    piezas.append(tornear('telemetro_lente', [(0, 0.1690), (0.0068, 0.1686), (0.0068, 0.1676), (0, 0.1676)], (cxs, czs), 'y', 10,
                          'lente'))
    # ojo-cámara en la mejilla izquierda, junto al cañón (barril, cristal, iris y anillo como el reptador)
    piezas += ojo()
    # soporte trasero del depósito
    piezas.append(biselar(caja('soporte_dep', -0.034, 0.034, -0.112, -0.098, 0.680, 0.740, 'oscuro'), 0.0018, 1, 30))
    # antena
    piezas.append(biselar(caja('base_antena', -0.098, -0.078, -0.060, -0.040, Z_TECHO, Z_TECHO + 0.010, 'oscuro'), 0.0012, 1, 30))
    piezas.append(barra('antena', (-0.088, -0.050, Z_TECHO + 0.008), (-0.088, -0.056, 0.888), 0.0022, 'acero', 6))
    piezas.append(tornear('punta_antena', [(0, 0.884), (0.0038, 0.885), (0.0038, 0.890), (0, 0.891)], (-0.088, -0.0562), 'z', 6,
                          'goma'))
    # mangueras del depósito a las juntas rotativas (por fuera de la caja de la torreta)
    for s, zona in ((-1, 'cable_naranja'), (1, 'goma')):
        bx = s * (b + 0.008)
        pts = [(s * 0.040, -0.140, 0.650), (s * 0.078, -0.116, 0.648), (s * 0.114, -0.070, 0.652), (s * 0.122, 0.000, 0.660),
               (bx, 0.060, 0.668), (bx, PIV_CANON.y - 0.040, PIV_CANON.z - 0.016), (bx, PIV_CANON.y - 0.028, PIV_CANON.z - 0.012)]
        piezas.append(tubo('manguera', pts, 0.0080, zona, 7, tapas=False))
        for y in (-0.040, 0.030):     # abrazaderas de la manguera a la caja
            piezas.append(biselar(caja('grapa', min(s * 0.102, s * 0.133), max(s * 0.102, s * 0.133), y - 0.006, y + 0.006,
                                       0.648, 0.676, 'oscuro'), 0.0012, 1, 30, False))
    return piezas


def ojo():
    cx, cz = CENTRO_OJO
    y0 = 0.152
    piezas = [tornear('barril_ojo', [(0, y0), (0.0200, y0), (0.0200, y0 + 0.020), (0.0182, y0 + 0.0255), (0.0152, y0 + 0.0255),
                                     (0.0152, y0 + 0.018), (0, y0 + 0.018)], (cx, cz), 'y', 16, 'oscuro')]
    piezas.append(tornear('lente_ojo', [(0, y0 + 0.0255), (0.007, y0 + 0.0251), (0.012, y0 + 0.0238), (0.0152, y0 + 0.0212),
                                        (0.0152, y0 + 0.018), (0, y0 + 0.018)], (cx, cz), 'y', 16, 'lente'))
    piezas.append(tornear('iris', [(0, OJO.y), (0.0050, OJO.y - 0.0002), (0.0055, OJO.y - 0.0010), (0, OJO.y - 0.0010)], (cx, cz), 'y',
                          14, 'emisivo_rojo'))
    piezas.append(tornear('anillo_ojo', [(0.0088, y0 + 0.0243), (0.0100, y0 + 0.0240), (0.0100, y0 + 0.0232), (0.0088, y0 + 0.0236)],
                          (cx, cz), 'y', 14, 'emisivo_rojo', cerrado=True))
    return piezas


# ------------------------------------------------------------------------------------------- cañón
def canon():
    py, pz = PIV_CANON.y, PIV_CANON.z
    # rótula del mantelete (esférica alrededor de los muñones: no choca con la torreta al cabecear)
    piezas = [tornear('rotula', [(0, py - 0.050), (0.026, py - 0.044), (0.040, py - 0.030), (0.048, py - 0.012), (0.050, py + 0.004),
                                 (0.047, py + 0.020), (0.042, py + 0.032), (0, py + 0.032)], (0, pz), 'y', 16, 'oscuro')]
    for s in (-1, 1):
        piezas.append(tornear('munon', [(0, s * 0.040), (0.016, s * 0.040), (0.016, s * X_MEJILLA[0]), (0, s * X_MEJILLA[0])],
                              (py, pz), 'x', 12, 'acero'))
    # caña gruesa con collarín amarillo y aletas de refrigeración
    piezas.append(tornear('cana', [(0, py + 0.028), (0.041, py + 0.028), (0.041, 0.300), (0, 0.300)], (0, pz), 'y', 18, 'gris'))
    piezas.append(biselar(tornear('collarin', [(0, 0.156), (0.0445, 0.156), (0.0445, 0.184), (0, 0.184)], (0, pz), 'y', 18, 'amarillo'),
                          0.0015, 1, 30))
    for k in range(3):
        y = 0.200 + k * 0.030
        piezas.append(tornear('aleta', [(0.0405, y), (0.0490, y), (0.0490, y + 0.0050), (0.0405, y + 0.0050)], (0, pz), 'y', 16,
                              'oscuro'))
    # tobera ennegrecida con el ánima y el sellante al rojo al fondo
    piezas.append(tornear('tobera', [(0.0395, 0.294), (0.0455, 0.300), (0.0455, 0.322), (0.0415, 0.338), (0.0320, BOCA.y),
                                     (R_ANIMA + 0.0005, BOCA.y), (R_ANIMA, BOCA.y - 0.008), (R_ANIMA, 0.312), (0, 0.312)],
                          (0, pz), 'y', 18, 'acero'))
    piezas.append(tornear('fondo_anima', [(0, 0.3125), (R_ANIMA - 0.0005, 0.3125), (R_ANIMA - 0.0005, 0.3135), (0, 0.3135)],
                          (0, pz), 'y', 14, 'sellante'))
    # tubo de alimentación bajo la caña con dos bridas
    zt = pz - 0.050
    piezas.append(barra('alimentacion', (0, py + 0.030, zt), (0, 0.292, zt), 0.0060, 'acero', 8))
    for y in (0.170, 0.262):
        piezas.append(biselar(caja('brida', -0.010, 0.010, y - 0.004, y + 0.004, zt - 0.008, pz - 0.038, 'oscuro'), 0.0010, 1, 30))
    # sellante goteando de la boca (y un churrete en la última aleta)
    zl = pz - 0.0425
    piezas.append(gota(0.006, 0.334, zl + 0.002, 0.026))
    piezas.append(gota(-0.016, 0.330, zl + 0.006, 0.014, 0.0034))
    piezas.append(gota(-0.004, 0.2655, pz - 0.0480, 0.008, 0.0026))
    return piezas


# ------------------------------------------------------------------------------------------- depósito
def deposito():
    x0, y0 = DEP_XY
    za, zb = DEP_Z
    piezas = [biselar(tornear('tapa_inf', [(0, za), (0.060, za), (0.066, za + 0.006), (0.066, za + 0.024), (0.058, za + 0.030),
                                           (0, za + 0.030)], DEP_XY, 'z', 18, 'amarillo'), 0.0015, 1, 60)]
    piezas.append(biselar(tornear('tapa_sup', [(0, zb - 0.030), (0.058, zb - 0.030), (0.066, zb - 0.024), (0.066, zb - 0.006),
                                               (0.060, zb), (0, zb)], DEP_XY, 'z', 18, 'amarillo'), 0.0015, 1, 60))
    piezas.append(tornear('valvula', [(0, zb), (0.016, zb), (0.016, zb + 0.010), (0.020, zb + 0.012), (0.020, zb + 0.020), (0, zb + 0.020)],
                          DEP_XY, 'z', 10, 'acero'))
    piezas.append(barra('asa', (x0 - 0.010, y0 - 0.012, zb + 0.020), (x0 + 0.010, y0 + 0.012, zb + 0.020), 0.0032, 'cable_rojo', 6))
    # tirantes y abrazadera central
    for k in range(4):
        a = math.radians(45 + 90 * k)
        x, y = x0 + 0.0615 * math.cos(a), y0 + 0.0615 * math.sin(a)
        piezas.append(barra('tirante', (x, y, za + 0.026), (x, y, zb - 0.026), 0.0042, 'acero', 6))
    zc = 0.702
    piezas.append(tornear('abrazadera', [(0.0545, zc), (0.0605, zc), (0.0605, zc + 0.016), (0.0545, zc + 0.016)], DEP_XY, 'z', 16,
                          'oscuro', cerrado=True))
    piezas.append(biselar(caja('brazo_dep', -0.026, 0.026, y0 + 0.056, -0.1125, zc - 0.002, zc + 0.018, 'oscuro'), 0.0015, 1, 30))
    for s in (-1, 1):
        piezas.append(perno(Vector((s * 0.018, -0.1125, zc + 0.008)), Y, 0.0028, 0.0018))
    # placa de datos atornillada a los tirantes traseros
    yp = y0 - 0.064
    piezas.append(biselar(caja('placa_dep', -0.030, 0.030, yp, yp + 0.004, 0.748, 0.792, 'gris'), 0.0010, 1, 30))
    for x in (-0.026, 0.026):
        for z in (0.752, 0.788):
            piezas.append(perno(Vector((x, yp, z)), -Y, 0.0020, 0.0012))
    # racores de salida hacia las mangueras
    for s in (-1, 1):
        piezas.append(cilindro('racor', (s * 0.030, y0 + 0.030, za + 0.018), (s * 0.046, y0 + 0.040, za + 0.022),
                               [(0, 0), (0.0105, 0), (0.0105, 1), (0, 1)], 'acero', 8))
    return piezas


def liquido():
    """Tubo de cristal lleno de sellante (parte aparte: el juego la escala en altura para vaciarla)."""
    a, b = LIQ_Z
    return [tornear('liquido', [(0, a), (R_LIQ, a), (R_LIQ, b), (0, b)], DEP_XY, 'z', 22, 'liquido')]


# ------------------------------------------------------------------------------------------- patas
def coxa(p):
    C, base = p['C'], p['base']
    piezas = [tornear('giro_coxa', [(0, -0.016), (0.030, -0.016), (0.030, 0.007), (0.026, 0.010), (0, 0.010)], (C.x, C.y), 'z', 12,
                      'oscuro')]
    piezas[0].data.transform(Matrix.Translation((0, 0, C.z)))
    brazo = extruir('coxa', [(0.012, -0.015), (0.038, -0.015), (0.048, -0.020), (0.060, -0.011), (0.060, 0.011), (0.050, 0.017),
                             (0.012, 0.013)], -0.0150, 0.0150, 'z', 'gris')
    piezas.append(a_mundo(biselar(brazo, 0.0018, 1, 50), C, base))
    for w0, w1 in ((0.0150, 0.0210), (-0.0210, -0.0150)):
        hq = extruir('horquilla', capsula((0.022, 0.0), 0.014, (LARGO_COXA, 0.0), 0.021, 3), w0, w1, 'z', 'oscuro')
        piezas.append(a_mundo(hq, C, base))
    for w in (0.0210, -0.0210):
        sg = 1 if w > 0 else -1
        piezas.append(a_mundo(tornear('pasador', [(0.0085, 0), (0.0085, sg * 0.0025), (0.0060, sg * 0.0040), (0, sg * 0.0040)],
                                      (LARGO_COXA, 0.0), 'z', 6, 'acero'), C, base))
        piezas[-1].data.transform(Matrix.Translation(p['t'] * w))
    for k in (-1, 1):
        piezas.append(perno(C + p['d'] * 0.032 + Z * 0.0130 + p['t'] * k * 0.008, Z, 0.0026, 0.0018))
    return piezas


def femur(p):
    F, K, base = p['F'], p['K'], p['base']
    k = Vector(((K - F).dot(p['d']), (K - F).z))
    L = k.length
    e = k / L
    nb = Vector((-e.y, e.x))                     # lado superior de la viga
    r0, r1 = 0.0170, 0.0140
    piezas = [a_mundo(tornear('cubo_cadera', [(0, -0.0150), (0.0170, -0.0150), (0.0170, 0.0150), (0, 0.0150)], (0, 0), 'z', 12,
                              'acero'), F, base)]
    viga = extruir('femur', capsula((0, 0), r0, k, r1, 4), -0.0120, 0.0120, 'z', 'oscuro')
    piezas.append(a_mundo(biselar(viga, 0.0018, 1, 50), F, base))

    def q(f, off):
        return e * L * f + nb * (r0 + (r1 - r0) * f + off)
    # blindaje amarillo encima de la viga (el reptador lo lleva gris: aquí da la nota amarilla alta)
    bl = [q(0.14, -0.003), q(0.88, -0.003), q(0.85, 0.005), q(0.62, 0.0080), q(0.18, 0.0070)]
    blind = extruir('blindaje', [tuple(v) for v in bl], -0.0160, 0.0160, 'z', 'amarillo')
    piezas.append(a_mundo(biselar(blind, 0.0016, 1, 50), F, base))
    for f in (0.50,):
        c = q(f, 0.0066)
        piezas.append(a_mundo(perno(Vector((c.x, c.y, 0.0105)), Vector((nb.x, nb.y, 0)), 0.0026, 0.0018), F, base))

    def qa(f, off):
        v = q(f, 0) - nb * (2 * (r0 + (r1 - r0) * f) + off)
        return Vector((v.x, v.y, 0.0))
    a, b = qa(0.10, 0.008), qa(0.94, 0.006)
    piezas.append(a_mundo(cilindro('hidr_fem', a, a.lerp(b, 0.60), [(0, 0), (0.0072, 0), (0.0072, 0.93), (0.0058, 1), (0, 1)],
                                   'gris', 8), F, base))
    piezas.append(a_mundo(barra('vast_fem', a.lerp(b, 0.55), b, 0.0038, 'acero', 6), F, base))
    h = [q(0.08, -0.004), q(0.5, -0.006), q(0.92, -0.004)]
    piezas.append(a_mundo(tubo('lat_fem', [Vector((v.x, v.y, 0.0145)) for v in h], 0.0030, 'goma', 5), F, base))
    return piezas


def tibia(p):
    """Zanco largo: manguito gris con rodillera amarilla, vástago de amortiguador cromado y pie de goma."""
    K, P, base = p['K'], p['P'], p['base']
    k = Vector(((P - K).dot(p['d']), (P - K).z))
    L = k.length
    e = k / L
    nb = Vector((-e.y, e.x))                     # hacia fuera de la pata
    E3 = Vector((e.x, e.y, 0.0))
    piezas = [a_mundo(tornear('rodilla', [(0, -0.0195), (0.0170, -0.0195), (0.0195, -0.0170), (0.0195, 0.0170), (0.0170, 0.0195),
                                          (0, 0.0195)], (0, 0), 'z', 12, 'oscuro'), K, base)]
    for w in (0.0195, -0.0195):
        sg = 1 if w > 0 else -1
        piezas.append(a_mundo(tornear('tapa_rodilla', [(0.0095, w), (0.0095, w + sg * 0.0022), (0.0065, w + sg * 0.0034),
                                                        (0, w + sg * 0.0034)], (0, 0), 'z', 6, 'acero'), K, base))
    fq = 0.56                                      # fin del manguito
    Q = e * L * fq
    viga = extruir('tibia', capsula((0, 0), 0.0150, Q, 0.0105, 4), -0.0105, 0.0105, 'z', 'gris')
    estrechar(viga, Vector((0, 0, 0)), E3, 1.0, 0.80, L * fq, 2)
    piezas.append(a_mundo(biselar(viga, 0.0016, 1, 50), K, base))

    def q(f, off):
        return e * L * f + nb * (0.0150 + (0.0105 - 0.0150) * f / fq + off)
    # rodillera amarilla por fuera, asomando sobre la rodilla y acabada en pico
    rod = [(-e * 0.024 + nb * 0.006), (-e * 0.008 + nb * 0.021), q(0.04, 0.004), q(0.17, 0.0035), q(0.21, -0.002),
           q(0.14, -0.0030), (e * 0.010 + nb * 0.007)]
    rd = extruir('rodillera', [tuple(v) for v in rod], -0.0135, 0.0135, 'z', 'amarillo')
    estrechar(rd, Vector((0, 0, 0)), E3, 1.0, 0.78, L * 0.21, 2)
    piezas.append(a_mundo(biselar(rd, 0.0014, 1, 50), K, base))
    for f in (0.11,):
        c = q(f, 0.0035)
        piezas.append(a_mundo(perno(Vector((c.x, c.y, 0.0)), Vector((nb.x, nb.y, 0)), 0.0024, 0.0016), K, base))
    # franja de aviso negra y amarilla al pie del manguito (se ve a ras de suelo)
    Qv = Vector((Q.x, Q.y, 0.0))
    piezas.append(a_mundo(cilindro('virola', Qv - E3 * 0.022, Qv + E3 * 0.004,
                                   [(0, 0), (0.0122, 0), (0.0128, 0.15), (0.0128, 1), (0, 1)], 'oscuro', 10), K, base))
    # vástago cromado del amortiguador, tobillo y pie
    T = e * L * 0.935
    Tv = Vector((T.x, T.y, 0.0))
    piezas.append(a_mundo(barra('vastago', Qv, Tv, 0.0072, 'acero', 10), K, base))
    piezas.append(a_mundo(cilindro('guarda_polvo', Qv + E3 * 0.002, Qv + E3 * 0.030,
                                   [(0, 0), (0.0100, 0), (0.0094, 0.5), (0.0100, 1), (0, 1)], 'goma', 10), K, base))
    piezas.append(a_mundo(cilindro('tobillo', Tv - E3 * 0.012, Tv + E3 * 0.004, [(0, 0), (0.0110, 0), (0.0110, 1), (0, 1)], 'oscuro', 10),
                          K, base))
    # pie: rótula y zapata de goma apoyada en el suelo (en coordenadas del modelo, horizontal en reposo)
    Pm = P
    tob = K + base @ Vector((T.x, T.y, 0.0))
    piezas.append(tornear('rotula_pie', [(0, tob.z - 0.006), (0.0090, tob.z - 0.004), (0.0105, tob.z + 0.004), (0.0080, tob.z + 0.010),
                                         (0, tob.z + 0.012)], (tob.x, tob.y), 'z', 10, 'acero'))
    piezas.append(tornear('zapata', [(0, 0.0), (0.0215, 0.0), (0.0215, 0.010), (0.0150, 0.018), (0, 0.018)], (Pm.x, Pm.y), 'z', 10,
                          'goma'))
    piezas.append(cilindro('cuello_pie', Vector((Pm.x, Pm.y, 0.018)), tob, [(0, 0), (0.0085, 0), (0.0070, 1), (0, 1)], 'oscuro', 8))
    return piezas


# ------------------------------------------------------------------------------------------- todo
def construir():
    """Devuelve {parte: [objetos]} en coordenadas del modelo y pose de reposo (padres antes que hijos)."""
    partes = dict(cuerpo=cuerpo(), torreta=torreta(), canon=canon(), deposito=deposito(), deposito_liquido=liquido(),
                  testigo=testigo())
    for p in PATAS:
        i = p['i']
        partes[f'pata{i}_coxa'] = coxa(p)
        partes[f'pata{i}_femur'] = femur(p)
        partes[f'pata{i}_tibia'] = tibia(p)
    return partes


def _rotulos():
    r = []
    # número en el techo de la torreta, legible para quien tiene delante al dron (pie del texto hacia el cañón)
    r.append(dict(mascara='esc_techo', tipo='plantilla', c=Vector((0.0, 0.020, Z_TECHO)), u=-X, v=-Y, n=Z, ancho=0.070, alto=0.046,
                  prof=0.004))
    for s in (-1, 1):
        n = Vector((s, 0, 0))
        u = Z.cross(n)          # a la derecha se lee hacia delante, a la izquierda hacia atrás
        r.append(dict(mascara='esc_lado', tipo='plantilla', c=Vector((s * 0.104, -0.012, 0.723)), u=u, v=Z, n=n, ancho=0.096,
                      alto=0.030, prof=0.004))
        r.append(dict(mascara='esc_casco', tipo='plantilla', c=Vector((s * 0.121, 0.0, 0.551)), u=u, v=Z, n=n, ancho=0.060, alto=0.022,
                      prof=0.003))
    r.append(dict(mascara='esc_popa', tipo='aviso', c=Vector((0.0, -0.199, 0.526)), u=X, v=Z, n=-Y, ancho=0.120, alto=0.034,
                  prof=0.003))
    r.append(dict(mascara='esc_deposito', tipo='etiqueta', c=Vector((0.0, DEP_XY[1] - 0.064, 0.770)), u=X, v=Z, n=-Y, ancho=0.056,
                  alto=0.040, prof=0.003))
    return r


ROTULOS = _rotulos()
