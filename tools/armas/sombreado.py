"""Materiales procedurales del fusil por zonas y su horneado al atlas (se ejecuta dentro de Blender).

Cada zona (polímero, pavonado, acero, goma, emisivo, pantalla) es un material de Cycles que calcula
color, rugosidad, metal, emisión y altura a partir de:

- `borde`: máscara de cantos horneada antes con el nodo Bevel (normal redondeada frente a la real).
- `ao`: oclusión ambiental horneada antes (tipo AO de Cycles).
- ruido procedural en coordenadas del modelo y rótulos proyectados (máscaras de rotulos.py).

El desgaste aparece en cantos convexos (borde alto y AO alto) y la suciedad en huecos (AO bajo).
Luego cada canal se hornea con un pase EMIT y la altura + el redondeo del Bevel con un pase NORMAL.
"""
import os
import bpy

# ------------------------------------------------------------------------------------ ayudas de nodos


class Nodos:
    def __init__(self, mat):
        self.mat = mat
        self.nt = mat.node_tree
        self.nt.nodes.clear()
        self.salida = self.nt.nodes.new('ShaderNodeOutputMaterial')

    def nodo(self, tipo, **props):
        n = self.nt.nodes.new(tipo)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def _con(self, entrada, valor):
        if valor is None:
            return
        if isinstance(valor, bpy.types.NodeSocket):
            self.nt.links.new(valor, entrada)
        else:
            if isinstance(valor, (int, float)) and entrada.type in ('RGBA', 'VECTOR'):
                valor = (valor,) * (4 if entrada.type == 'RGBA' else 3)
            if entrada.type == 'RGBA' and len(valor) == 3:
                valor = tuple(valor) + (1.0,)
            entrada.default_value = valor

    def math(self, op, a, b=None, c=None, clamp=False):
        n = self.nodo('ShaderNodeMath', operation=op, use_clamp=clamp)
        for i, v in enumerate((a, b, c)):
            self._con(n.inputs[i], v)
        return n.outputs[0]

    def vmath(self, op, a, b=None, escala=None):
        n = self.nodo('ShaderNodeVectorMath', operation=op)
        self._con(n.inputs[0], a)
        if b is not None:
            self._con(n.inputs[1], b)
        if escala is not None:
            self._con(n.inputs['Scale'], escala)
        return n.outputs['Value'] if op in ('DOT_PRODUCT', 'LENGTH', 'DISTANCE') else n.outputs['Vector']

    def mezcla(self, fac, a, b, tipo='RGBA'):
        n = self.nodo('ShaderNodeMix', data_type=tipo, clamp_factor=True)
        ent = [i for i in n.inputs if i.type == ('RGBA' if tipo == 'RGBA' else 'VALUE')]
        self._con(n.inputs[0], fac)
        aa = [i for i in n.inputs if i.name == 'A' and i.type == ('RGBA' if tipo == 'RGBA' else 'VALUE')][0]
        bb = [i for i in n.inputs if i.name == 'B' and i.type == ('RGBA' if tipo == 'RGBA' else 'VALUE')][0]
        self._con(aa, a)
        self._con(bb, b)
        del ent
        return [o for o in n.outputs if o.type == ('RGBA' if tipo == 'RGBA' else 'VALUE')][0]

    def mf(self, fac, a, b):
        return self.mezcla(fac, a, b, 'FLOAT')

    def suave(self, v, a, b):
        """smoothstep(a, b, v)."""
        n = self.nodo('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP', clamp=True)
        self._con(n.inputs['Value'], v)
        n.inputs['From Min'].default_value = a
        n.inputs['From Max'].default_value = b
        return n.outputs['Result']

    def ruido(self, vec, escala, detalle=4.0, rugosidad=0.55):
        n = self.nodo('ShaderNodeTexNoise')
        self._con(n.inputs['Vector'], vec)
        n.inputs['Scale'].default_value = escala
        n.inputs['Detail'].default_value = detalle
        n.inputs['Roughness'].default_value = rugosidad
        return n.outputs['Fac']

    def imagen(self, img, vec=None, extension='REPEAT', interp='Linear'):
        n = self.nodo('ShaderNodeTexImage', extension=extension, interpolation=interp)
        n.image = img
        if vec is not None:
            self._con(n.inputs['Vector'], vec)
        return n

    def rgb(self, c):
        n = self.nodo('ShaderNodeRGB')
        n.outputs[0].default_value = tuple(c) + (1.0,)
        return n.outputs[0]

    def separar(self, color):
        n = self.nodo('ShaderNodeSeparateColor')
        self._con(n.inputs[0], color)
        return n.outputs[0], n.outputs[1], n.outputs[2]

    def xyz(self, x, y, z):
        n = self.nodo('ShaderNodeCombineXYZ')
        for i, v in enumerate((x, y, z)):
            self._con(n.inputs[i], v)
        return n.outputs[0]


# ------------------------------------------------------------------------------------ zonas
# color base lineal, color desgastado, rugosidad base, rugosidad desgastada, metal, intensidad del desgaste
ZONA = {
    'polimero': dict(base=(0.036, 0.037, 0.039), gastado=(0.085, 0.085, 0.082), rug=0.62, rug_g=0.45, metal=0.0, desgaste=0.55),
    'pavonado': dict(base=(0.062, 0.066, 0.072), gastado=(0.46, 0.46, 0.45), rug=0.42, rug_g=0.26, metal=1.0, desgaste=0.8),
    'blindaje': dict(base=(0.105, 0.112, 0.124), gastado=(0.48, 0.48, 0.47), rug=0.44, rug_g=0.27, metal=1.0, desgaste=0.85),
    'acero': dict(base=(0.33, 0.34, 0.35), gastado=(0.62, 0.62, 0.61), rug=0.34, rug_g=0.20, metal=1.0, desgaste=0.8),
    'goma': dict(base=(0.034, 0.034, 0.036), gastado=(0.070, 0.070, 0.068), rug=0.86, rug_g=0.70, metal=0.0, desgaste=0.4),
    'emisivo': dict(base=(0.03, 0.12, 0.20), gastado=(0.03, 0.12, 0.20), rug=0.25, rug_g=0.25, metal=0.0, desgaste=0.0),
    'emisivo_rojo': dict(base=(0.22, 0.02, 0.02), gastado=(0.22, 0.02, 0.02), rug=0.25, rug_g=0.25, metal=0.0, desgaste=0.0),
    'cable_rojo': dict(base=(0.30, 0.018, 0.015), gastado=(0.36, 0.05, 0.04), rug=0.48, rug_g=0.40, metal=0.0, desgaste=0.2),
    'cable_azul': dict(base=(0.015, 0.06, 0.26), gastado=(0.04, 0.10, 0.32), rug=0.48, rug_g=0.40, metal=0.0, desgaste=0.2),
    'pantalla': dict(base=(0.008, 0.009, 0.010), gastado=(0.008, 0.009, 0.010), rug=0.12, rug_g=0.12, metal=0.0, desgaste=0.0),
}
SUCIEDAD = (0.040, 0.036, 0.030)
LED = (0.035, 0.30, 1.0)
LED_ROJO = (1.0, 0.035, 0.02)              # emisión de los indicadores de la célula (antes de la intensidad)
AMBAR = (0.05, 0.38, 1.0)             # emisión de la pantalla de munición
INTENSIDAD_EMISIVA = 3.0             # multiplicador lineal: emisión = textura emisiva (lineal) × esto
PROF_GRABADO = 0.10                  # mm


class Zona:
    """Construye el árbol de nodos de una zona y guarda los enchufes de cada canal."""

    def __init__(self, mat, nombre, img_borde, img_ao, mascaras, rotulos):
        self.N = N = Nodos(mat)
        p = ZONA[nombre]
        geo = N.nodo('ShaderNodeNewGeometry')
        pos, nor = geo.outputs['Position'], geo.outputs['True Normal']
        self.pos, self.nor = pos, nor
        # canales horneados previamente (si ya existen)
        borde = N.separar(N.imagen(img_borde).outputs['Color'])[0] if img_borde else 0.0
        ao = N.separar(N.imagen(img_ao).outputs['Color'])[0] if img_ao else 1.0
        n1 = N.ruido(pos, 38.0, 3.0)                 # manchas grandes
        n2 = N.ruido(pos, 420.0, 2.0)                # grano fino
        n3 = N.ruido(pos, 140.0, 6.0, 0.7)           # irregularidad del borde gastado
        # arañazos: ruido muy estirado en dos direcciones, umbral fino
        ar1 = N.ruido(N.vmath('MULTIPLY', pos, (60.0, 900.0, 60.0)), 1.0, 2.0)
        ar2 = N.ruido(N.vmath('MULTIPLY', pos, (700.0, 40.0, 700.0)), 1.0, 2.0)
        aranazo = N.math('MAXIMUM', N.suave(N.math('ABSOLUTE', N.math('SUBTRACT', ar1, 0.5)), 0.012, 0.0),
                         N.suave(N.math('ABSOLUTE', N.math('SUBTRACT', ar2, 0.5)), 0.008, 0.0))
        aranazo = N.math('MULTIPLY', aranazo, N.suave(n1, 0.45, 0.7))
        # desgaste: cantos convexos (borde alto, sin oclusión), roto por ruido
        convexo = N.math('MULTIPLY', borde, N.suave(ao, 0.55, 0.9))
        w = N.suave(N.math('ADD', convexo, N.math('MULTIPLY', N.math('SUBTRACT', n3, 0.5), 0.5)), 0.45, 0.70)
        w = N.math('MULTIPLY', N.math('MAXIMUM', w, N.math('MULTIPLY', aranazo, 0.35)), p['desgaste'])
        # suciedad en huecos
        d = N.math('MULTIPLY', N.suave(N.math('SUBTRACT', 1.0, ao), 0.12, 0.55), N.math('ADD', 0.45, N.math('MULTIPLY', n1, 0.7)))
        d = N.math('MINIMUM', d, 0.85)
        # hollín en la bocacha y la funda (Y de construcción > 0,44)
        sep = N.nodo('ShaderNodeSeparateXYZ')
        N._con(sep.inputs[0], pos)
        hollin = N.math('MULTIPLY', N.suave(sep.outputs['Y'], 0.555, 0.625), N.math('ADD', 0.4, N.math('MULTIPLY', n2, 0.6)))

        base = N.mezcla(N.math('MULTIPLY', N.math('SUBTRACT', n1, 0.5), 0.5), p['base'], tuple(c * 1.6 for c in p['base']))
        base = N.mezcla(N.math('MULTIPLY', N.math('SUBTRACT', n2, 0.5), 0.35), base, tuple(c * 0.6 for c in p['base']))
        color = N.mezcla(w, base, p['gastado'])
        color = N.mezcla(d, color, SUCIEDAD)
        if nombre in ('acero', 'pavonado', 'blindaje'):
            color = N.mezcla(N.math('MULTIPLY', hollin, 0.35), color, (0.018, 0.016, 0.015))
        rug = N.math('ADD', p['rug'], N.math('MULTIPLY', N.math('SUBTRACT', n1, 0.5), 0.16))
        rug = N.math('ADD', rug, N.math('MULTIPLY', N.math('SUBTRACT', n2, 0.5), 0.10))
        rug = N.mf(w, rug, p['rug_g'])
        rug = N.mf(d, rug, 0.88)
        metal = N.mf(d, p['metal'], p['metal'] * 0.35)
        if nombre in ('acero', 'pavonado', 'blindaje'):
            rug = N.mf(hollin, rug, 0.75)
        altura = 0.0
        if nombre == 'polimero':      # textura granulada de molde
            altura = N.math('MULTIPLY', N.ruido(pos, 900.0, 1.0), 0.035)
        elif nombre == 'goma':        # moleteado en rombos (periodo 2,4 mm) en el plano lateral
            k = 6.2832 / 0.0024
            s1 = N.math('SINE', N.math('MULTIPLY', N.math('ADD', sep.outputs['Y'], sep.outputs['Z']), k))
            s2 = N.math('SINE', N.math('MULTIPLY', N.math('SUBTRACT', sep.outputs['Y'], sep.outputs['Z']), k))
            altura = N.math('MULTIPLY', N.math('MULTIPLY', s1, s2), 0.22)
        else:
            altura = N.math('MULTIPLY', aranazo, -0.015)
        emision = (0.0, 0.0, 0.0)
        if nombre.startswith('emisivo'):
            led = LED_ROJO if nombre == 'emisivo_rojo' else LED
            emision = N.mezcla(N.math('MULTIPLY', n2, 0.3), led, tuple(c * 0.8 for c in led))
        self.color, self.rug, self.metal, self.emision, self.altura = color, rug, metal, emision, altura

        # rótulos proyectados
        for r in rotulos:
            if r['tipo'] == 'pantalla' and nombre != 'pantalla':
                continue
            if r['tipo'] == 'etiqueta' and nombre != 'polimero':
                continue
            self.rotulo(r, mascaras[r['mascara']], nombre)

        self.borde_mask = None
        self.N.salida.location = (1200, 0)

    def rotulo(self, r, img, nombre):
        N = self.N
        dlt = N.vmath('SUBTRACT', self.pos, tuple(r['c']))
        uu = N.math('ADD', N.math('DIVIDE', N.vmath('DOT_PRODUCT', dlt, tuple(r['u'])), r['ancho']), 0.5)
        vv = N.math('ADD', N.math('DIVIDE', N.vmath('DOT_PRODUCT', dlt, tuple(r['v'])), r['alto']), 0.5)
        mira = N.math('GREATER_THAN', N.vmath('DOT_PRODUCT', self.nor, tuple(r['n'])), 0.8)
        cerca = N.math('LESS_THAN', N.math('ABSOLUTE', N.vmath('DOT_PRODUCT', dlt, tuple(r['n']))), 0.0025)
        k = N.math('MULTIPLY', mira, cerca)
        R, G, B = N.separar(N.imagen(img, N.xyz(uu, vv, 0.0), 'CLIP').outputs['Color'])
        R, G, B = (N.math('MULTIPLY', c, k) for c in (R, G, B))
        if r['tipo'] == 'grabado':
            claro = (0.30, 0.30, 0.30) if nombre == 'pavonado' else (0.16, 0.16, 0.16)
            self.color = N.mezcla(N.math('MULTIPLY', R, 0.8), self.color, claro)
            self.rug = N.mf(R, self.rug, 0.5)
            self.altura = N.math('SUBTRACT', self.altura, N.math('MULTIPLY', R, PROF_GRABADO))
        elif r['tipo'] == 'selector':
            self.color = N.mezcla(N.math('MULTIPLY', R, 0.8), self.color, (0.30, 0.30, 0.30))
            self.altura = N.math('SUBTRACT', self.altura, N.math('MULTIPLY', R, PROF_GRABADO))
            self.color = N.mezcla(G, self.color, (0.70, 0.70, 0.66))
            self.color = N.mezcla(B, self.color, (0.55, 0.035, 0.025))
            pint = N.math('MAXIMUM', G, B)
            self.rug = N.mf(pint, self.rug, 0.6)
            self.metal = N.mf(pint, self.metal, 0.0)
        elif r['tipo'] == 'etiqueta':
            amarillo = N.suave(R, 0.6, 0.8)
            blanco = N.math('MULTIPLY', N.suave(R, 0.2, 0.4), N.math('SUBTRACT', 1.0, amarillo))
            pintura = N.math('MAXIMUM', amarillo, blanco)
            # pintura gastada en el canto y en los roces
            self.color = N.mezcla(amarillo, self.color, (0.62, 0.42, 0.04))
            self.color = N.mezcla(blanco, self.color, (0.52, 0.52, 0.48))
            self.color = N.mezcla(G, self.color, (0.015, 0.015, 0.015))
            self.rug = N.mf(pintura, self.rug, 0.55)
            self.altura = N.math('ADD', self.altura, N.math('MULTIPLY', pintura, 0.03))
        elif r['tipo'] == 'pantalla':
            em = N.mezcla(R, N.mezcla(B, N.mezcla(G, (0, 0, 0), tuple(c * 0.010 for c in AMBAR)),
                                         tuple(c * 0.55 for c in AMBAR)), AMBAR)
            self.emision = N.mezcla(k, self.emision, em)
            self.color = N.mezcla(N.math('MAXIMUM', R, B), self.color, (0.008, 0.022, 0.05))


# ------------------------------------------------------------------------------------ pases
class Horno:
    """Gestiona los materiales de zona y los cambia de salida para cada pase de horneado."""

    def __init__(self, materiales, mascaras, rotulos):
        self.materiales = materiales        # zona -> material
        self.mascaras = mascaras
        self.rotulos = rotulos
        self.zonas = {}
        self.destino = {}

    def construir(self, img_borde=None, img_ao=None):
        for z, m in self.materiales.items():
            if z == 'cristal':
                continue
            try:
                m.use_nodes = True
            except Exception:
                pass
            self.zonas[z] = Zona(m, z, img_borde, img_ao, self.mascaras, self.rotulos)
            dst = self.zonas[z].N.nodo('ShaderNodeTexImage')
            self.zonas[z].N.nt.nodes.active = dst
            self.destino[z] = dst

    def apuntar(self, img):
        for d in self.destino.values():
            d.image = img

    def salida_emision(self, canal):
        for z, Z in self.zonas.items():
            N = Z.N
            em = N.nodo('ShaderNodeEmission')
            N._con(em.inputs['Color'], getattr(Z, canal))
            em.inputs['Strength'].default_value = 1.0
            N.nt.links.new(em.outputs[0], N.salida.inputs['Surface'])

    def salida_borde(self, radio=0.0018):
        for z, Z in self.zonas.items():
            N = Z.N
            bev = N.nodo('ShaderNodeBevel', samples=16)
            bev.inputs['Radius'].default_value = radio
            d = N.vmath('DOT_PRODUCT', bev.outputs['Normal'], Z.nor)
            e = N.math('MULTIPLY', N.math('SUBTRACT', 1.0, d), 7.0, clamp=True)
            em = N.nodo('ShaderNodeEmission')
            N._con(em.inputs['Color'], e)
            N.nt.links.new(em.outputs[0], N.salida.inputs['Surface'])

    def salida_normal(self, radio=0.0010):
        for z, Z in self.zonas.items():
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
