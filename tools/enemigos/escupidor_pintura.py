"""Materiales del escupidor KS-12: las zonas del reptador (pintura.py) más las propias de este dron.

pintura.py se importa y no se modifica. Este módulo:

- añade dos zonas a sus tablas: `liquido` (sellante ámbar del depósito, visto a través del cristal) y
  `sellante` (gotas y fondo del ánima, al rojo);
- deriva su clase Zona para sumar efectos que dependen de la forma del escupidor: hollín alrededor de
  la boca del cañón (dentro del ánima, negro del todo), costra de sellante requemado que gotea bajo la
  boca con un rescoldo tenue, chorretones de suciedad a la altura de su cuerpo (el reptador los pone
  por debajo de 0,36 m) y el brillo del líquido (más vivo abajo, burbujas, manchas en el cristal);
- deriva Horno para que construya esas zonas.
"""
import pintura
from pintura import Zona, Horno, ZONA, EMISION, PINTADAS, SUCIEDAD, HOLLIN

ZONA['liquido'] = dict(base=(0.30, 0.095, 0.006), gastado=(0.30, 0.095, 0.006), rug=0.05, rug_g=0.05, metal=0.0, metal_g=0.0,
                       desgaste=0.0)
ZONA['sellante'] = dict(base=(0.22, 0.040, 0.008), gastado=(0.22, 0.040, 0.008), rug=0.28, rug_g=0.28, metal=0.0, metal_g=0.0,
                        desgaste=0.0)
EMISION['liquido'] = (0.46, 0.105, 0.004)
EMISION['sellante'] = (0.62, 0.060, 0.003)
CON_SUCIEDAD = PINTADAS + ('oscuro', 'acero')
COSTRA = (0.15, 0.045, 0.010)      # sellante requemado sobre el metal
RESCOLDO = (0.11, 0.014, 0.002)    # emisión de la costra más caliente (× intensidad emisiva)


class ZonaEscupidor(Zona):
    BOCA = (0.0, 0.346, 0.700)
    LIQ_Z = (0.652, 0.844)

    def __init__(self, mat, nombre, img_borde, img_ao, mascaras, rotulos, boca):
        ZonaEscupidor.BOCA = tuple(boca)
        super().__init__(mat, nombre, img_borde, img_ao, mascaras, rotulos, boca)
        N = self.N
        pos = self.pos
        sep = N.nodo('ShaderNodeSeparateXYZ')
        N._con(sep.inputs[0], pos)
        px, py, pz = sep.outputs['X'], sep.outputs['Y'], sep.outputs['Z']
        bx, by, bz = self.BOCA
        if nombre == 'liquido':
            self._liquido(pos, pz)
            return
        if nombre == 'sellante':
            # más vivo en el fondo del ánima y en el bulbo de las gotas, más oscuro donde ya se enfría
            frio = N.suave(N.ruido(pos, 900.0, 2.0), 0.45, 0.75)
            led = EMISION['sellante']
            self.emision = N.mezcla(N.math('MULTIPLY', frio, 0.55), led, tuple(c * 0.35 for c in led))
            self.color = N.mezcla(frio, self.color, (0.08, 0.020, 0.006))
            return
        if nombre in CON_SUCIEDAD + ('gris',):
            # chorretones de suciedad que bajan por el casco y la torreta (más intensos abajo)
            ch = N.ruido(N.vmath('MULTIPLY', pos, (80.0, 80.0, 5.0)), 1.0, 3.0)
            ch = N.math('MULTIPLY', N.suave(ch, 0.54, 0.74), N.suave(pz, 0.80, 0.46))
            ch = N.math('MULTIPLY', ch, 0.45)
            self.color = N.mezcla(ch, self.color, SUCIEDAD)
            self.rug = N.mf(ch, self.rug, 0.80)
            self.metal = N.mf(ch, self.metal, 0.0)
        if nombre in CON_SUCIEDAD + ('gris', 'goma'):
            dist = N.vmath('DISTANCE', pos, tuple(self.BOCA))
            n = N.ruido(pos, 140.0, 3.0)
            # hollín: anillo negro alrededor de la boca, que se pierde a lo largo de la caña
            h = N.suave(N.math('ADD', dist, N.math('MULTIPLY', N.math('SUBTRACT', n, 0.5), 0.030)), 0.080, 0.022)
            self.color = N.mezcla(h, self.color, HOLLIN)
            self.rug = N.mf(h, self.rug, 0.86)
            self.metal = N.mf(h, self.metal, 0.0)
            # costra de sellante: churretes bajo la boca y por la panza de la caña
            ch = N.ruido(N.vmath('MULTIPLY', pos, (160.0, 22.0, 30.0)), 1.0, 3.0)
            debajo = N.suave(pz, bz - 0.012, bz - 0.040)
            cerca = N.suave(dist, 0.110, 0.030)
            c = N.math('MULTIPLY', N.math('MULTIPLY', N.suave(ch, 0.48, 0.62), debajo), cerca)
            c = N.math('MAXIMUM', c, N.math('MULTIPLY', N.suave(dist, 0.030, 0.012), N.suave(n, 0.35, 0.55)))
            self.color = N.mezcla(c, self.color, COSTRA)
            self.rug = N.mf(c, self.rug, 0.35)
            self.metal = N.mf(c, self.metal, 0.0)
            self.altura = N.math('ADD', self.altura, N.math('MULTIPLY', c, 0.12))
            # rescoldo: solo la costra más cercana a la boca sigue al rojo
            r = N.math('MULTIPLY', c, N.suave(dist, 0.045, 0.012))
            self.emision = N.mezcla(r, self.emision, RESCOLDO)

    def _liquido(self, pos, pz):
        N = self.N
        a, b = self.LIQ_Z
        t = N.math('DIVIDE', N.math('SUBTRACT', pz, a), b - a)
        led = EMISION['liquido']
        # el líquido brilla más en el fondo (allí se calienta) y se apaga hacia arriba
        em = N.mezcla(N.suave(t, 0.05, 1.0), led, tuple(c * 0.55 for c in led))
        # corrientes verticales y burbujas brillantes
        corr = N.ruido(N.vmath('MULTIPLY', pos, (60.0, 60.0, 8.0)), 1.0, 3.0)
        em = N.mezcla(N.math('MULTIPLY', N.suave(corr, 0.4, 0.7), 0.35), em, tuple(c * 0.70 for c in led))
        burb = N.suave(N.ruido(pos, 420.0, 1.0), 0.70, 0.78)
        em = N.mezcla(N.math('MULTIPLY', burb, 0.8), em, (0.70, 0.24, 0.025))
        # cristal: manchas de sellante seco y suciedad que tapan el brillo y lo vuelven rugoso
        mancha = N.math('MULTIPLY', N.suave(N.ruido(pos, 34.0, 4.0, 0.65), 0.56, 0.70), 0.85)
        mancha = N.math('MAXIMUM', mancha, N.math('MULTIPLY', N.suave(t, 0.88, 1.0), 0.7))
        self.emision = N.mezcla(mancha, em, tuple(c * 0.12 for c in led))
        self.color = N.mezcla(mancha, self.color, (0.05, 0.030, 0.012))
        self.rug = N.mf(mancha, N.math('ADD', 0.04, N.math('MULTIPLY', corr, 0.04)), 0.55)
        self.altura = N.math('MULTIPLY', mancha, 0.04)


class HornoEscupidor(Horno):
    def construir(self, img_borde=None, img_ao=None):
        self.zonas, self.destino = {}, {}
        for z, m in self.materiales.items():
            try:
                m.use_nodes = True
            except Exception:
                pass
            self.zonas[z] = ZonaEscupidor(m, z, img_borde, img_ao, self.mascaras, self.rotulos, self.punta)
            dst = self.zonas[z].N.nodo('ShaderNodeTexImage')
            self.zonas[z].N.nt.nodes.active = dst
            self.destino[z] = dst


Nodos = pintura.Nodos
cargar_mascaras = pintura.cargar_mascaras
INTENSIDAD_EMISIVA = pintura.INTENSIDAD_EMISIVA
