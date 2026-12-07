"""Materiales procedurales del reptador por zonas y su horneado al atlas (se ejecuta dentro de Blender).

Misma técnica que tools/armas/sombreado.py (de donde se importa la clase Nodos), con zonas propias
de un dron industrial:

- pintura amarilla de seguridad y gris sobre acero: en los cantos convexos y los arañazos salta la
  pintura y aparece el metal (metal = 1 allí);
- franjas de aviso negras y amarillas en la popa;
- quemaduras (hollín y ampollas) en manchas grandes, chorretones de suciedad hacia abajo, suciedad en
  los huecos (oclusión baja);
- rótulos a plantilla y placas proyectados desde coordenadas del modelo (máscaras de marcas.py).

Canales horneados previamente: `borde` (nodo Bevel frente a la normal real) y `ao` (oclusión).
Cada canal se hornea con un pase EMIT y la altura + el redondeo del Bevel con un pase NORMAL.
"""
import os
import bpy
from sombreado import Nodos      # tools/armas/sombreado.py (solo se importa, no se modifica)

# color base lineal, color desgastado (metal al descubierto), rugosidades, metal base y desgastado, intensidad del desgaste
ZONA = {
    'amarillo': dict(base=(0.56, 0.30, 0.010), gastado=(0.36, 0.355, 0.345), rug=0.52, rug_g=0.30, metal=0.0, metal_g=1.0, desgaste=1.0),
    'franjas': dict(base=(0.56, 0.30, 0.010), gastado=(0.36, 0.355, 0.345), rug=0.52, rug_g=0.30, metal=0.0, metal_g=1.0, desgaste=1.0),
    'gris': dict(base=(0.105, 0.110, 0.115), gastado=(0.38, 0.375, 0.365), rug=0.55, rug_g=0.30, metal=0.0, metal_g=1.0, desgaste=0.9),
    'oscuro': dict(base=(0.045, 0.046, 0.050), gastado=(0.30, 0.30, 0.29), rug=0.48, rug_g=0.30, metal=1.0, metal_g=1.0, desgaste=0.7),
    'acero': dict(base=(0.40, 0.40, 0.39), gastado=(0.62, 0.62, 0.60), rug=0.34, rug_g=0.20, metal=1.0, metal_g=1.0, desgaste=0.8),
    'cobre': dict(base=(0.55, 0.26, 0.13), gastado=(0.75, 0.42, 0.25), rug=0.38, rug_g=0.25, metal=1.0, metal_g=1.0, desgaste=0.6),
    'goma': dict(base=(0.030, 0.030, 0.032), gastado=(0.065, 0.065, 0.063), rug=0.80, rug_g=0.65, metal=0.0, metal_g=0.0, desgaste=0.4),
    'cable_rojo': dict(base=(0.26, 0.020, 0.015), gastado=(0.33, 0.06, 0.04), rug=0.50, rug_g=0.42, metal=0.0, metal_g=0.0, desgaste=0.3),
    'cable_naranja': dict(base=(0.42, 0.10, 0.010), gastado=(0.48, 0.18, 0.05), rug=0.50, rug_g=0.42, metal=0.0, metal_g=0.0, desgaste=0.3),
    'lente': dict(base=(0.010, 0.004, 0.004), gastado=(0.010, 0.004, 0.004), rug=0.06, rug_g=0.06, metal=0.0, metal_g=0.0, desgaste=0.0),
    'emisivo_rojo': dict(base=(0.30, 0.02, 0.015), gastado=(0.30, 0.02, 0.015), rug=0.20, rug_g=0.20, metal=0.0, metal_g=0.0, desgaste=0.0),
    'sensor': dict(base=(0.20, 0.02, 0.015), gastado=(0.20, 0.02, 0.015), rug=0.20, rug_g=0.20, metal=0.0, metal_g=0.0, desgaste=0.0),
    'emisivo_ambar': dict(base=(0.45, 0.22, 0.03), gastado=(0.45, 0.22, 0.03), rug=0.25, rug_g=0.25, metal=0.0, metal_g=0.0, desgaste=0.0),
}
PINTADAS = ('amarillo', 'franjas', 'gris')
SUCIEDAD = (0.030, 0.027, 0.023)
HOLLIN = (0.012, 0.011, 0.010)
EMISION = {'emisivo_rojo': (1.0, 0.012, 0.006), 'sensor': (0.45, 0.006, 0.003), 'emisivo_ambar': (1.0, 0.30, 0.015)}
INTENSIDAD_EMISIVA = 3.0       # emisión lineal = textura emisiva (lineal) × esto
PERIODO_FRANJAS = 0.034        # m


class Zona:
    """Construye el árbol de nodos de una zona y guarda los enchufes de cada canal."""

    def __init__(self, mat, nombre, img_borde, img_ao, mascaras, rotulos, punta_soldador):
        self.N = N = Nodos(mat)
        p = ZONA[nombre]
        geo = N.nodo('ShaderNodeNewGeometry')
        pos, nor = geo.outputs['Position'], geo.outputs['True Normal']
        self.pos, self.nor = pos, nor
        sep = N.nodo('ShaderNodeSeparateXYZ')
        N._con(sep.inputs[0], pos)
        px, py, pz = sep.outputs['X'], sep.outputs['Y'], sep.outputs['Z']
        borde = N.separar(N.imagen(img_borde).outputs['Color'])[0] if img_borde else 0.0
        ao = N.separar(N.imagen(img_ao).outputs['Color'])[0] if img_ao else 1.0
        n1 = N.ruido(pos, 9.0, 3.0)                   # manchas grandes
        n2 = N.ruido(pos, 260.0, 2.0)                 # grano fino
        n3 = N.ruido(pos, 70.0, 6.0, 0.7)             # irregularidad del borde desconchado
        n4 = N.ruido(N.vmath('ADD', pos, (3.1, 7.7, 1.3)), 4.5, 4.0, 0.6)   # dónde hay quemaduras
        # arañazos: ruido muy estirado en dos direcciones (largo del dron y en vertical), umbral fino
        ar1 = N.ruido(N.vmath('MULTIPLY', pos, (28.0, 420.0, 28.0)), 1.0, 2.0)
        ar2 = N.ruido(N.vmath('MULTIPLY', pos, (380.0, 30.0, 60.0)), 1.0, 2.0)
        aranazo = N.math('MAXIMUM', N.suave(N.math('ABSOLUTE', N.math('SUBTRACT', ar1, 0.5)), 0.010, 0.0),
                         N.suave(N.math('ABSOLUTE', N.math('SUBTRACT', ar2, 0.5)), 0.007, 0.0))
        aranazo = N.math('MULTIPLY', aranazo, N.suave(n1, 0.40, 0.65))
        # desgaste en cantos convexos, roto por ruido; los arañazos levantan pintura
        convexo = N.math('MULTIPLY', borde, N.suave(ao, 0.5, 0.9))
        w = N.suave(N.math('ADD', convexo, N.math('MULTIPLY', N.math('SUBTRACT', n3, 0.5), 0.6)), 0.42, 0.66)
        w = N.math('MULTIPLY', N.math('MAXIMUM', w, N.math('MULTIPLY', aranazo, 0.9)), p['desgaste'])
        # suciedad en huecos y chorretones que bajan (ruido estirado en Z), más abajo más sucio
        d = N.math('MULTIPLY', N.suave(N.math('SUBTRACT', 1.0, ao), 0.10, 0.50), N.math('ADD', 0.5, N.math('MULTIPLY', n1, 0.7)))
        chorro = N.ruido(N.vmath('MULTIPLY', pos, (90.0, 90.0, 6.0)), 1.0, 3.0)
        chorro = N.math('MULTIPLY', N.suave(chorro, 0.52, 0.72), N.suave(pz, 0.36, 0.12))
        d = N.math('MINIMUM', N.math('MAXIMUM', d, N.math('MULTIPLY', chorro, 0.55)), 0.85)
        # quemaduras: manchas grandes de hollín con borde marrón (solo en pintura y metal)
        q = N.suave(n4, 0.60, 0.70)
        q_borde = N.math('SUBTRACT', N.suave(n4, 0.55, 0.62), q)
        q = N.math('MULTIPLY', q, N.math('ADD', 0.55, N.math('MULTIPLY', n2, 0.45)))

        base = N.mezcla(N.math('MULTIPLY', N.math('SUBTRACT', n1, 0.5), 0.6), p['base'], tuple(c * 1.35 for c in p['base']))
        base = N.mezcla(N.math('MULTIPLY', N.math('SUBTRACT', n2, 0.5), 0.35), base, tuple(c * 0.7 for c in p['base']))
        if nombre in PINTADAS:
            # pintura descolorida por el uso: algo más pálida y sucia en las manchas grandes
            base = N.mezcla(N.math('MULTIPLY', N.suave(n1, 0.45, 0.8), 0.35), base, (0.30, 0.24, 0.12) if nombre != 'gris' else (0.13, 0.13, 0.13))
        if nombre == 'franjas':
            # franjas a 45° en el plano de la popa (x, z)
            k = 6.2832 / PERIODO_FRANJAS
            f = N.math('SINE', N.math('MULTIPLY', N.math('ADD', px, pz), k))
            negro = N.suave(f, -0.08, 0.08)
            base = N.mezcla(negro, base, (0.016, 0.016, 0.017))
        color = N.mezcla(w, base, p['gastado'])
        color = N.mezcla(d, color, SUCIEDAD)
        metal = N.mf(w, p['metal'], p['metal_g'])
        rug = N.math('ADD', p['rug'], N.math('MULTIPLY', N.math('SUBTRACT', n1, 0.5), 0.18))
        rug = N.math('ADD', rug, N.math('MULTIPLY', N.math('SUBTRACT', n2, 0.5), 0.10))
        rug = N.mf(w, rug, p['rug_g'])
        rug = N.mf(d, rug, 0.85)
        metal = N.mf(d, metal, N.math('MULTIPLY', metal, 0.4))
        if nombre in PINTADAS or nombre in ('oscuro', 'acero'):
            color = N.mezcla(N.math('MULTIPLY', q_borde, 0.6), color, (0.10, 0.05, 0.02))
            color = N.mezcla(q, color, HOLLIN)
            rug = N.mf(q, rug, 0.80)
            metal = N.mf(q, metal, 0.0)
        if nombre == 'cobre':
            # coloración por calor hacia la punta del soldador: cobre -> pajizo -> azulado -> negro
            dist = N.vmath('DISTANCE', pos, tuple(punta_soldador))
            t = N.suave(dist, 0.030, 0.002)
            color = N.mezcla(N.suave(t, 0.0, 0.4), color, (0.45, 0.30, 0.12))
            color = N.mezcla(N.suave(t, 0.35, 0.7), color, (0.06, 0.07, 0.14))
            color = N.mezcla(N.suave(t, 0.7, 1.0), color, HOLLIN)
            rug = N.mf(t, rug, 0.6)
        # altura (mm): la pintura tiene grosor, los desconchones y arañazos se hunden; ampollas en las quemaduras
        if nombre in PINTADAS:
            altura = N.math('MULTIPLY', w, -0.10)
            altura = N.math('ADD', altura, N.math('MULTIPLY', N.math('MULTIPLY', q, N.ruido(pos, 600.0, 2.0)), 0.08))
        elif nombre == 'goma':
            altura = N.math('MULTIPLY', N.ruido(pos, 700.0, 1.0), 0.03)
        else:
            altura = N.math('MULTIPLY', aranazo, -0.03)
        emision = (0.0, 0.0, 0.0)
        if nombre in EMISION:
            led = EMISION[nombre]
            emision = N.mezcla(N.math('MULTIPLY', n2, 0.25), led, tuple(c * 0.85 for c in led))
        self.color, self.rug, self.metal, self.emision, self.altura, self.w = color, rug, metal, emision, altura, w

        for r in rotulos:
            if r['tipo'] == 'etiqueta' and nombre != 'gris':
                continue
            if r['tipo'] in ('plantilla', 'aviso') and nombre not in PINTADAS + ('oscuro',):
                continue
            self.rotulo(r, mascaras[r['mascara']], nombre)
        self.N.salida.location = (1400, 0)

    def rotulo(self, r, img, nombre):
        N = self.N
        dlt = N.vmath('SUBTRACT', self.pos, tuple(r['c']))
        uu = N.math('ADD', N.math('DIVIDE', N.vmath('DOT_PRODUCT', dlt, tuple(r['u'])), r['ancho']), 0.5)
        vv = N.math('ADD', N.math('DIVIDE', N.vmath('DOT_PRODUCT', dlt, tuple(r['v'])), r['alto']), 0.5)
        mira = N.math('GREATER_THAN', N.vmath('DOT_PRODUCT', self.nor, tuple(r['n'])), 0.8)
        cerca = N.math('LESS_THAN', N.math('ABSOLUTE', N.vmath('DOT_PRODUCT', dlt, tuple(r['n']))), r.get('prof', 0.003))
        k = N.math('MULTIPLY', mira, cerca)
        R, G, B = N.separar(N.imagen(img, N.xyz(uu, vv, 0.0), 'CLIP').outputs['Color'])
        R, G = N.math('MULTIPLY', R, k), N.math('MULTIPLY', G, k)
        viva = N.math('SUBTRACT', 1.0, N.math('MINIMUM', N.math('MULTIPLY', self.w, 1.4), 1.0))   # la pintura salta con el desgaste
        if r['tipo'] == 'plantilla':
            tinta = (0.014, 0.014, 0.015) if nombre in ('amarillo', 'franjas') else (0.50, 0.49, 0.44)
            a = N.math('MULTIPLY', R, viva)
            self.color = N.mezcla(a, self.color, tinta)
            self.rug = N.mf(a, self.rug, 0.62)
            self.metal = N.mf(a, self.metal, 0.0)
            self.altura = N.math('ADD', self.altura, N.math('MULTIPLY', a, 0.02))
        elif r['tipo'] == 'aviso':
            claro = N.math('MULTIPLY', N.suave(R, 0.25, 0.45), viva)
            negro = N.math('MULTIPLY', N.suave(R, 0.75, 0.9), viva)
            self.color = N.mezcla(claro, self.color, (0.50, 0.48, 0.42))
            self.color = N.mezcla(negro, self.color, (0.014, 0.014, 0.015))
            self.rug = N.mf(claro, self.rug, 0.6)
            self.metal = N.mf(claro, self.metal, 0.0)
        elif r['tipo'] == 'etiqueta':
            amarillo = N.suave(R, 0.6, 0.8)
            blanco = N.math('MULTIPLY', N.suave(R, 0.2, 0.4), N.math('SUBTRACT', 1.0, amarillo))
            pint = N.math('MULTIPLY', N.math('MAXIMUM', amarillo, blanco), viva)
            self.color = N.mezcla(N.math('MULTIPLY', amarillo, viva), self.color, (0.60, 0.40, 0.03))
            self.color = N.mezcla(N.math('MULTIPLY', blanco, viva), self.color, (0.50, 0.50, 0.46))
            self.color = N.mezcla(N.math('MULTIPLY', G, viva), self.color, (0.015, 0.015, 0.015))
            self.rug = N.mf(pint, self.rug, 0.5)
            self.metal = N.mf(pint, self.metal, 0.0)
            self.altura = N.math('ADD', self.altura, N.math('MULTIPLY', pint, 0.03))


class Horno:
    """Gestiona los materiales de zona y los cambia de salida para cada pase de horneado."""

    def __init__(self, materiales, mascaras, rotulos, punta_soldador):
        self.materiales = materiales
        self.mascaras = mascaras
        self.rotulos = rotulos
        self.punta = punta_soldador
        self.zonas = {}
        self.destino = {}

    def construir(self, img_borde=None, img_ao=None):
        self.zonas, self.destino = {}, {}
        for z, m in self.materiales.items():
            try:
                m.use_nodes = True
            except Exception:
                pass
            self.zonas[z] = Zona(m, z, img_borde, img_ao, self.mascaras, self.rotulos, self.punta)
            dst = self.zonas[z].N.nodo('ShaderNodeTexImage')
            self.zonas[z].N.nt.nodes.active = dst
            self.destino[z] = dst

    def apuntar(self, img):
        for d in self.destino.values():
            d.image = img

    def salida_emision(self, canal):
        for Z in self.zonas.values():
            N = Z.N
            em = N.nodo('ShaderNodeEmission')
            N._con(em.inputs['Color'], getattr(Z, canal))
            em.inputs['Strength'].default_value = 1.0
            N.nt.links.new(em.outputs[0], N.salida.inputs['Surface'])

    def salida_borde(self, radio=0.004):
        for Z in self.zonas.values():
            N = Z.N
            bev = N.nodo('ShaderNodeBevel', samples=16)
            bev.inputs['Radius'].default_value = radio
            d = N.vmath('DOT_PRODUCT', bev.outputs['Normal'], Z.nor)
            e = N.math('MULTIPLY', N.math('SUBTRACT', 1.0, d), 7.0, clamp=True)
            em = N.nodo('ShaderNodeEmission')
            N._con(em.inputs['Color'], e)
            N.nt.links.new(em.outputs[0], N.salida.inputs['Surface'])

    def salida_normal(self, radio=0.0018):
        for Z in self.zonas.values():
            N = Z.N
            bev = N.nodo('ShaderNodeBevel', samples=12)
            bev.inputs['Radius'].default_value = radio
            bump = N.nodo('ShaderNodeBump')
            bump.inputs['Strength'].default_value = 1.0
            bump.inputs['Distance'].default_value = 0.001     # altura en milímetros
            N._con(bump.inputs['Height'], Z.altura)
            N.nt.links.new(bev.outputs['Normal'], bump.inputs['Normal'])
            bsdf = N.nodo('ShaderNodeBsdfPrincipled')
            N.nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
            N.nt.links.new(bsdf.outputs[0], N.salida.inputs['Surface'])


def cargar_mascaras(carpeta, info):
    out = {}
    for nombre, d in info['mascaras'].items():
        img = bpy.data.images.load(os.path.join(carpeta, d['archivo']), check_existing=True)
        img.colorspace_settings.name = 'Non-Color'
        out[nombre] = img
    return out
