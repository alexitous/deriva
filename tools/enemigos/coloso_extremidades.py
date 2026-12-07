"""Geometría de brazos y piernas del coloso KM-C2 (se ejecuta dentro de Blender; medidas en coloso_geo.py).

Cada segmento de brazo y de pierna vive en un plano x = cte (las bisagras de codo, rodilla y tobillo son
paralelas a X), así que la cinemática inversa es plana. Los segmentos se modelan en un marco local (u, v, w):
u a lo largo del segmento, v perpendicular hacia arriba en el plano YZ y w = X, con origen en la articulación.
Las herramientas (maza y pinza) se modelan a lo largo de su eje (local z) y se llevan a la muñeca.
"""
import math
from mathutils import Vector, Matrix
from geo import extruir, caja, tornear, biselar
from piezas import tubo, cilindro, barra, capsula, lado_x
from coloso_geo import (X, Y, Z, HOMBRO, CODO, MUNECA, DIR_MAZA, DIR_PINZA, LARGO_MAZA, LARGO_PINZA, CADERA, RODILLA, TOBILLO,
                        X_PIERNA, perno, eje_x, marco, en_marco, yz)


def herramienta(ob, origen, d):
    """Malla construida a lo largo de +Z (x local = X del modelo) -> eje d de la herramienta, en origen."""
    b = d.cross(X).normalized()
    ob.data.transform(Matrix.Translation(Vector(origen)) @ Matrix((X, b, d)).transposed().to_4x4())
    ob.data.update()
    return ob


def arco(c, r, a0, a1, n):
    """Puntos (y, z) de un arco alrededor de c; ángulo 0 = +Y (delante), 90 = arriba."""
    return [(c[0] + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), c[1] + r * math.sin(math.radians(a0 + (a1 - a0) * i / n)))
            for i in range(n + 1)]


def concha(c, r0, r1, a0, a1, n=8):
    """Perfil de una chapa curva (corona entre r0 y r1) alrededor de c."""
    return arco(c, r1, a0, a1, n) + list(reversed(arco(c, r0, a0, a1, n)))


def a_lo_largo(p0, p1):
    """Funciones de posición a lo largo de un segmento p0 -> p1 del plano YZ: q(f, desplazamiento normal)."""
    a, b = Vector(yz(p0)), Vector(yz(p1))
    L = (b - a).length
    e = (b - a) / L
    nb = Vector((-e.y, e.x))
    return (lambda f, off: a + e * (L * f) + nb * off), e, nb, L


# ------------------------------------------------------------------------------------------- brazos
def brazo_hombro(s):
    H, E = HOMBRO[s], CODO[s]
    P = [eje_x('cubo_hombro', [(0, 0.50), (0.150, 0.50), (0.162, 0.515), (0.162, 0.635), (0.150, 0.650), (0, 0.650)], H.y, H.z, s,
               'oscuro', 20)]
    # hombrera: concha amarilla sobre el hombro y tapa lateral con el número
    c = (H.y, H.z + 0.03)
    P.append(biselar(lado_x(concha(c, 0.236, 0.282, -42, 222, 5), s * 0.505, s * 0.726, 'amarillo'), 0.012, 2, 30))
    tapa = arco(c, 0.262, -42, 222, 5)
    P.append(biselar(lado_x(tapa, s * 0.712, s * 0.746, 'amarillo'), 0.010, 2, 30))
    for ang in (-15, 38, 91, 144, 197):
        a = math.radians(ang)
        P.append(perno((s * 0.746, c[0] + 0.225 * math.cos(a), c[1] + 0.225 * math.sin(a)), (s, 0, 0)))
    # nervio de izado sobre la hombrera
    P.append(biselar(lado_x([(-0.06, H.z + 0.29), (0.06, H.z + 0.29), (0.045, H.z + 0.325), (-0.045, H.z + 0.325)], s * 0.56, s * 0.66,
                            'oscuro'), 0.006, 1, 30))
    P.append(eje_x('ojo_izado', [(0.020, 0.57), (0.034, 0.57), (0.034, 0.65), (0.020, 0.65)], H.y, H.z + 0.315, s, 'acero', 10))
    # brazo superior: viga, chapa exterior y cilindro hidráulico por delante
    P.append(biselar(lado_x(capsula(yz(H), 0.135, yz(E), 0.115, 5), s * 0.505, s * 0.655, 'oscuro'), 0.008, 2, 40))
    q, e, nb, L = a_lo_largo(H, E)
    chapa = [tuple(q(0.30, 0.115)), tuple(q(0.85, 0.10)), tuple(q(0.92, 0.0)), tuple(q(0.85, -0.10)), tuple(q(0.30, -0.115)),
             tuple(q(0.25, 0.0))]
    P.append(biselar(lado_x(chapa, s * 0.655, s * 0.677, 'gris'), 0.006, 2, 30))
    for f in (0.36, 0.80):
        p = q(f, 0.0)
        P.append(perno((s * 0.677, p.x, p.y), (s, 0, 0), 0.012, 0.008))
    a = q(0.18, 0.185)
    b = q(0.95, 0.165)
    a3, b3 = Vector((s * 0.58, a.x, a.y)), Vector((s * 0.58, b.x, b.y))
    P.append(cilindro('act_hombro', a3, a3.lerp(b3, 0.6), [(0, 0), (0.040, 0), (0.040, 0.95), (0.032, 1), (0, 1)], 'gris', 12))
    P.append(barra('vast_hombro', a3.lerp(b3, 0.55), b3, 0.021, 'acero', 10))
    for p3 in (a3, b3):
        P.append(eje_x('orejeta', [(0, 0.535), (0.034, 0.535), (0.034, 0.625), (0, 0.625)], p3.y, p3.z, s, 'oscuro', 10))
    # latiguillo por detrás
    P.append(tubo('lat_hombro', [(s * 0.60, H.y - 0.10, H.z - 0.05), (s * 0.64, H.y - 0.15, H.z - 0.25), (s * 0.62, E.y - 0.12, E.z + 0.08)],
                  0.020, 'goma', 6))
    return P


def brazo_antebrazo(s):
    E, W = CODO[s], MUNECA[s]
    base, u, v = marco(W - E)
    L = Vector(yz(W - E)).length
    maza = s < 0
    r0, r1, w = (0.170, 0.145, 0.120) if maza else (0.122, 0.100, 0.095)
    rc = 0.150 if maza else 0.128
    P = [eje_x('cubo_codo', [(0, 0.46), (rc - 0.008, 0.46), (rc, 0.472), (rc, 0.688), (rc - 0.008, 0.70), (0, 0.70)], E.y, E.z, s, 'oscuro', 18)]
    P.append(eje_x('tapa_codo', [(0, 0.70), (0.07, 0.70), (0.07, 0.712), (0, 0.712)], E.y, E.z, s, 'acero', 10))
    viga = extruir('antebrazo', capsula((0, 0), r0, (L, 0), r1, 5), -w, w, 'z', 'oscuro')
    P.append(en_marco(biselar(viga, 0.008, 2, 40), E, base))
    if maza:
        # blindaje de la maza: concha con franjas encima y dos cilindros a los lados
        bl = [(0.04, r0 - 0.014), (L - 0.05, r1 - 0.014), (L - 0.09, r1 + 0.045), (0.11, r0 + 0.055)]
        P.append(en_marco(biselar(extruir('blindaje', bl, -0.135, 0.135, 'z', 'franjas'), 0.010, 2, 30), E, base))
        for sw in (-1, 1):          # dos cilindros por debajo
            a, b = Vector((0.05, -r0 - 0.030, sw * 0.062)), Vector((L - 0.03, -r1 - 0.030, sw * 0.062))
            P.append(en_marco(cilindro('hidr_ante', a, a.lerp(b, 0.55), [(0, 0), (0.040, 0), (0.040, 0.95), (0.033, 1), (0, 1)], 'gris', 12),
                              E, base))
            P.append(en_marco(barra('vast_ante', a.lerp(b, 0.5), b, 0.021, 'acero', 10), E, base))
        for f in (0.30, 0.75):
            for sw in (-1, 1):
                P.append(en_marco(perno((L * f, r0 + 0.046 - (r0 - r1) * f, sw * 0.10), (0, 1, 0), 0.012, 0.008), E, base))
    else:
        # pinza: blindaje gris encima, placa de carga por fuera, un cilindro por debajo
        bl = [(0.06, r0 - 0.010), (L - 0.06, r1 - 0.010), (L - 0.09, r1 + 0.034), (0.11, r0 + 0.040)]
        P.append(en_marco(biselar(extruir('blindaje', bl, -0.108, 0.108, 'z', 'amarillo'), 0.009, 2, 30), E, base))
        pl = extruir('placa', [(0.105, -0.068), (0.355, -0.068), (0.355, 0.068), (0.105, 0.068)], s * w, s * (w + 0.012), 'z', 'gris')
        P.append(en_marco(biselar(pl, 0.003, 1, 30), E, base))
        for uu in (0.117, 0.343):
            for vv in (-0.056, 0.056):
                P.append(en_marco(perno((uu, vv, s * (w + 0.012)), (0, 0, s), 0.006, 0.004), E, base))
        a, b = Vector((0.07, -r0 - 0.035, 0.0)), Vector((L - 0.04, -r1 - 0.030, 0.0))
        P.append(en_marco(cilindro('hidr_ante', a, a.lerp(b, 0.55), [(0, 0), (0.032, 0), (0.032, 0.95), (0.026, 1), (0, 1)], 'gris', 12),
                          E, base))
        P.append(en_marco(barra('vast_ante', a.lerp(b, 0.5), b, 0.017, 'acero', 10), E, base))
    # cubo de la muñeca
    P.append(eje_x('cubo_muneca', [(0, 0.48), (0.098, 0.48), (0.106, 0.49), (0.106, 0.67), (0.098, 0.68), (0, 0.68)], W.y, W.z, s,
                   'oscuro', 16))
    # latiguillos a lo largo del antebrazo, por fuera
    h = [Vector((0.02, -0.02, s * (w + 0.02))), Vector((L * 0.5, -0.05, s * (w + 0.03))), Vector((L - 0.02, -0.06, s * (w + 0.02)))]
    P.append(en_marco(tubo('lat_ante', h, 0.018, 'goma' if maza else 'cable_naranja', 6), E, base))
    return P


def _horquilla(W, d, ancho):
    """Dos chapas a los lados del cubo de la muñeca que sujetan la herramienta."""
    P = []
    for sx in (-1, 1):
        ch = extruir('horquilla', capsula((0.0, 0.0), 0.075, (0.0, 0.13), 0.085, 4), sx * ancho, sx * (ancho + 0.022), 'x', 'oscuro')
        # el perfil de capsula está en (y, z) local: llevarlo al eje de la herramienta
        P.append(herramienta(biselar(ch, 0.005, 1, 30), W, d))
    return P


def brazo_maza():
    s = -1
    W, d = MUNECA[s], DIR_MAZA
    P = _horquilla(W, d, 0.122)
    def T(ob):
        return herramienta(ob, W, d)
    P.append(T(tornear('cuerpo_maza', [(0, 0.05), (0.122, 0.05), (0.140, 0.08), (0.140, 0.40), (0.125, 0.42), (0, 0.42)], (0, 0), 'z', 18,
                       'gris')))
    P.append(T(tornear('banda', [(0.139, 0.12), (0.150, 0.125), (0.150, 0.165), (0.139, 0.17)], (0, 0), 'z', 18, 'oscuro', cerrado=True)))
    P.append(T(tornear('collar', [(0.139, 0.27), (0.151, 0.275), (0.151, 0.355), (0.139, 0.36)], (0, 0), 'z', 18, 'franjas', cerrado=True)))
    P.append(T(tornear('vastago', [(0, 0.41), (0.070, 0.41), (0.070, 0.50), (0, 0.50)], (0, 0), 'z', 14, 'acero')))
    P.append(T(biselar(caja('cabeza_maza', -0.168, 0.168, -0.180, 0.180, 0.49, LARGO_MAZA - 0.026, 'oscuro'), 0.018, 2, 30)))
    P.append(T(biselar(caja('cara', -0.150, 0.150, -0.162, 0.162, LARGO_MAZA - 0.026, LARGO_MAZA, 'acero'), 0.009, 2, 30)))
    for sy in (-1, 1):              # nervios de la cabeza
        P.append(T(biselar(caja('nervio_maza', -0.176, 0.176, sy * 0.06 - 0.02, sy * 0.06 + 0.02, 0.50, LARGO_MAZA - 0.05, 'gris'), 0.006, 1, 30)))
    for sx in (-1, 1):
        P.append(T(barra('guia', (sx * 0.158, 0, 0.07), (sx * 0.158, 0, 0.50), 0.020, 'acero', 8)))
        for sy in (-1, 1):
            P.append(T(perno((sx * 0.176, sy * 0.13, 0.57), (sx, 0, 0), 0.013, 0.008)))
    # racores y mangueras de la maza hacia el antebrazo
    for sx, zona in ((-1, 'goma'), (1, 'cable_rojo')):
        P.append(T(tubo('manguera_maza', [(sx * 0.07, -0.12, 0.22), (sx * 0.08, -0.17, 0.10), (sx * 0.07, -0.18, -0.02)], 0.019, zona, 6)))
    return P


def brazo_pinza():
    s = 1
    W, d = MUNECA[s], DIR_PINZA
    P = _horquilla(W, d, 0.100)
    def T(ob):
        return herramienta(ob, W, d)
    P.append(T(tornear('rotor', [(0, 0.07), (0.100, 0.07), (0.100, 0.17), (0, 0.17)], (0, 0), 'z', 16, 'oscuro')))
    P.append(T(biselar(tornear('palma', [(0, 0.165), (0.172, 0.165), (0.172, 0.235), (0, 0.235)], (0, 0), 'z', 6, 'gris', ang0=math.pi / 6),
                       0.009, 2, 30)))
    perfil = [(0.085, 0.22), (0.172, 0.22), (0.205, 0.30), (0.192, 0.385), (0.138, 0.455), (0.072, LARGO_PINZA), (0.058, LARGO_PINZA - 0.014),
              (0.095, 0.445), (0.130, 0.385), (0.136, 0.33), (0.112, 0.26)]
    for k in range(3):
        phi = math.radians(90 + 120 * k)
        rd = Vector((math.cos(phi), math.sin(phi), 0))
        td = Vector((-math.sin(phi), math.cos(phi), 0))
        M = Matrix((rd, Z, -td)).transposed().to_4x4()
        g = extruir('garra', perfil, -0.036, 0.036, 'z', 'gris')
        biselar(g, 0.006, 2, 30)
        g.data.transform(M)
        P.append(T(g))
        # pasador del nudillo y cilindro de la garra
        c = rd * 0.140 + Z * 0.235
        P.append(T(barra('pasador', c - td * 0.046, c + td * 0.046, 0.022, 'acero', 8)))
        a, b = rd * 0.12 + Z * 0.18, rd * 0.172 + Z * 0.30
        P.append(T(barra('cil_garra', a, b, 0.013, 'acero', 6)))
    P.append(T(tubo('manguera_pinza', [(0.08, -0.06, 0.12), (0.10, -0.12, 0.05), (0.07, -0.14, -0.04)], 0.016, 'cable_naranja', 6)))
    return P


# ------------------------------------------------------------------------------------------- piernas
def pierna_muslo(s):
    C, K = CADERA[s], RODILLA[s]
    P = [eje_x('cubo_cadera', [(0, 0.240), (0.135, 0.240), (0.148, 0.255), (0.148, 0.415), (0.135, 0.430), (0, 0.430)], C.y, C.z, s,
               'oscuro', 18)]
    P.append(eje_x('tapa_cadera', [(0, 0.43), (0.075, 0.43), (0.075, 0.445), (0.06, 0.452), (0, 0.452)], C.y, C.z, s, 'acero', 12))
    P.append(biselar(lado_x(capsula(yz(C), 0.138, yz(K), 0.105, 5), s * 0.250, s * 0.410, 'oscuro'), 0.008, 2, 40))
    q, e, nb, L = a_lo_largo(C, K)
    bl = [tuple(q(0.20, 0.120)), tuple(q(0.80, 0.092)), tuple(q(0.87, 0.0)), tuple(q(0.80, -0.092)), tuple(q(0.24, -0.125)),
          tuple(q(0.14, 0.0))]
    P.append(biselar(lado_x(bl, s * 0.410, s * 0.440, 'amarillo'), 0.009, 2, 30))
    for f, off in ((0.28, 0.08), (0.28, -0.08), (0.74, 0.06), (0.74, -0.06)):
        p = q(f, off)
        P.append(perno((s * 0.440, p.x, p.y), (s, 0, 0), 0.012, 0.008))
    # cilindro hidráulico por delante del muslo
    a, b = q(0.10, 0.19), q(0.93, 0.15)
    a3, b3 = Vector((s * X_PIERNA, a.x, a.y)), Vector((s * X_PIERNA, b.x, b.y))
    P.append(cilindro('hidr_muslo', a3, a3.lerp(b3, 0.6), [(0, 0), (0.042, 0), (0.042, 0.95), (0.034, 1), (0, 1)], 'gris', 12))
    P.append(barra('vast_muslo', a3.lerp(b3, 0.55), b3, 0.022, 'acero', 10))
    for p3 in (a3, b3):
        P.append(eje_x('orejeta', [(0, 0.29), (0.036, 0.29), (0.036, 0.37), (0, 0.37)], p3.y, p3.z, s, 'oscuro', 10))
    h = [q(0.05, -0.155), q(0.5, -0.135), q(0.92, -0.115)]
    P.append(tubo('lat_muslo', [Vector((s * 0.36, p.x, p.y)) for p in h], 0.019, 'goma', 6))
    return P


def pierna_tibia(s):
    K, A = RODILLA[s], TOBILLO[s]
    P = [eje_x('cubo_rodilla', [(0, 0.235), (0.098, 0.235), (0.106, 0.248), (0.106, 0.412), (0.098, 0.425), (0, 0.425)], K.y, K.z, s,
               'oscuro', 18)]
    P.append(eje_x('tapa_rodilla', [(0, 0.425), (0.055, 0.425), (0.055, 0.437), (0, 0.437)], K.y, K.z, s, 'acero', 10))
    # rodillera con franjas sobre la rodilla
    P.append(biselar(lado_x(concha(yz(K), 0.112, 0.148, -55, 95, 8), s * 0.25, s * 0.41, 'franjas'), 0.008, 2, 30))
    P.append(biselar(lado_x(capsula(yz(K), 0.102, yz(A), 0.080, 5), s * 0.262, s * 0.398, 'gris'), 0.008, 2, 40))
    q, e, nb, L = a_lo_largo(K, A)        # nb apunta hacia delante y abajo (cara frontal de la espinilla)
    def r(f):
        return 0.102 + (0.080 - 0.102) * f
    esp = [tuple(q(0.18, r(0.18) - 0.012)), tuple(q(0.84, r(0.84) - 0.012)), tuple(q(0.88, r(0.88) + 0.020)),
           tuple(q(0.80, r(0.80) + 0.036)), tuple(q(0.24, r(0.24) + 0.040)), tuple(q(0.16, r(0.16) + 0.020))]
    P.append(biselar(lado_x(esp, s * 0.255, s * 0.405, 'amarillo'), 0.009, 2, 30))
    for f in (0.30, 0.74):
        p = q(f, r(f) + 0.040)
        for x in (0.28, 0.38):
            P.append(perno((s * x, p.x, p.y), (0, nb.x, nb.y), 0.012, 0.008))
    # chapa lateral (lleva el KM-C2)
    lat = [tuple(q(0.17, 0.075)), tuple(q(0.84, 0.062)), tuple(q(0.88, 0.0)), tuple(q(0.84, -0.062)), tuple(q(0.17, -0.075)),
           tuple(q(0.13, 0.0))]
    P.append(biselar(lado_x(lat, s * 0.395, s * 0.418, 'amarillo'), 0.006, 2, 30))
    # cilindro por detrás de la espinilla
    a, b = q(0.08, -0.140), q(0.90, -0.115)
    a3, b3 = Vector((s * X_PIERNA, a.x, a.y)), Vector((s * X_PIERNA, b.x, b.y))
    P.append(cilindro('hidr_tibia', a3, a3.lerp(b3, 0.6), [(0, 0), (0.036, 0), (0.036, 0.95), (0.030, 1), (0, 1)], 'gris', 12))
    P.append(barra('vast_tibia', a3.lerp(b3, 0.55), b3, 0.019, 'acero', 10))
    for p3 in (a3, b3):
        P.append(eje_x('orejeta', [(0, 0.30), (0.032, 0.30), (0.032, 0.36), (0, 0.36)], p3.y, p3.z, s, 'oscuro', 10))
    return P


def pierna_pie(s):
    A = TOBILLO[s]
    xc = s * X_PIERNA
    P = [eje_x('cubo_tobillo', [(0, 0.245), (0.080, 0.245), (0.088, 0.256), (0.088, 0.404), (0.080, 0.415), (0, 0.415)], A.y, A.z, s,
               'oscuro', 16)]
    P.append(biselar(lado_x(capsula(yz(A), 0.072, (0.06, 0.135), 0.085, 5), s * 0.272, s * 0.388, 'oscuro'), 0.008, 2, 40))
    planta = [(-0.150, -0.14), (0.150, -0.14), (0.170, -0.08), (0.170, 0.200), (0.125, 0.252), (-0.125, 0.252), (-0.170, 0.200),
              (-0.170, -0.08)]
    P.append(biselar(extruir('planta', [(xc + x, y) for x, y in planta], 0.024, 0.115, 'z', 'gris'), 0.010, 2, 30))
    P.append(extruir('suela', [(xc + x * 0.96, y * 0.97 + 0.003) for x, y in planta], 0.0, 0.026, 'z', 'goma'))
    puntera = [(0.04, 0.112), (0.236, 0.112), (0.256, 0.090), (0.264, 0.108), (0.248, 0.138), (0.07, 0.152)]
    P.append(biselar(lado_x(puntera, xc - 0.162, xc + 0.162, 'amarillo'), 0.008, 2, 30))
    for x in (-0.12, 0.12):
        P.append(perno((xc + x, 0.10, 0.148), (0, -0.08, 1), 0.011, 0.007))
    # garras de anclaje: tres delante abiertas en abanico y un espolón detrás
    dedo = [(0.200, 0.030), (0.255, 0.100), (0.330, 0.078), (0.378, 0.022), (0.392, 0.0), (0.350, 0.0), (0.300, 0.030)]
    for k, ang in ((-1, -13), (0, 0), (1, 13)):
        g = lado_x(dedo, -0.026, 0.026, 'acero')
        biselar(g, 0.005, 2, 30)
        g.data.transform(Matrix.Translation((xc + k * 0.105, 0.20, 0)) @ Matrix.Rotation(math.radians(-ang), 4, 'Z')
                         @ Matrix.Translation((0, -0.20, 0)))
        P.append(g)
    espolon = [(-0.10, 0.040), (-0.125, 0.100), (-0.205, 0.062), (-0.255, 0.0), (-0.215, 0.0), (-0.145, 0.020)]
    P.append(biselar(lado_x(espolon, xc - 0.032, xc + 0.032, 'acero'), 0.005, 2, 30))
    # pistón del tobillo por fuera
    a3, b3 = Vector((s * 0.41, A.y + 0.06, A.z - 0.01)), Vector((s * 0.41, 0.17, 0.14))
    P.append(cilindro('hidr_pie', a3, a3.lerp(b3, 0.6), [(0, 0), (0.026, 0), (0.026, 1), (0, 1)], 'gris', 10))
    P.append(barra('vast_pie', a3.lerp(b3, 0.55), b3, 0.014, 'acero', 8))
    return P


# ------------------------------------------------------------------------------------------- rótulos
def rotulos():
    r = []
    for s in (-1, 1):
        K, A = RODILLA[s], TOBILLO[s]
        q, e, nb, L = a_lo_largo(K, A)
        n = Vector((s, 0, 0))
        v = Vector((0, nb.x, nb.y)) * -1          # arriba del texto: hacia atrás y arriba
        u = v.cross(n)
        p = q(0.50, 0.0)
        r.append(dict(mascara='pierna', tipo='plantilla', c=Vector((s * 0.418, p.x, p.y)), u=u, v=v, n=n, ancho=0.31, alto=0.088,
                      prof=0.010))
    E, W = CODO[1], MUNECA[1]
    base, u, v = marco(W - E)
    c = E + base @ Vector((0.23, 0.0, 0.095 + 0.012))
    r.append(dict(mascara='placa', tipo='etiqueta', c=c, u=u, v=v, n=X, ancho=0.20, alto=0.125, prof=0.008))
    return r


def construir():
    """{parte: [objetos]} de brazos y piernas, en coordenadas del modelo y pose de reposo."""
    p = {}
    p['brazo_i_hombro'] = brazo_hombro(-1)
    p['brazo_i_antebrazo'] = brazo_antebrazo(-1)
    p['brazo_i_maza'] = brazo_maza()
    p['brazo_d_hombro'] = brazo_hombro(1)
    p['brazo_d_antebrazo'] = brazo_antebrazo(1)
    p['brazo_d_pinza'] = brazo_pinza()
    for s, l in ((-1, 'i'), (1, 'd')):
        p[f'pierna_{l}_muslo'] = pierna_muslo(s)
        p[f'pierna_{l}_tibia'] = pierna_tibia(s)
        p[f'pierna_{l}_pie'] = pierna_pie(s)
    return p
