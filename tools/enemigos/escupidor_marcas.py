"""Máscaras de los rótulos del escupidor KS-12 (numeración, avisos de la torreta y placa del depósito).

Se ejecuta con el python3 del sistema (Pillow); escupidor.py lo llama antes de montar los materiales:

    python3 tools/enemigos/escupidor_marcas.py <carpeta_salida> [unidad]

Reutiliza las herramientas de marcas.py (texto condensado, puentes de plantilla, desconchado) sin
modificarlo: marcas.py escribe al importarse las máscaras del reptador, así que se le apunta a una
subcarpeta desechable y luego se redirigen su carpeta de salida y su índice a los del escupidor.
Mismos tipos que el reptador (ver pintura.py): `plantilla`, `aviso` y `etiqueta`.
"""
import json, os, sys
from PIL import Image, ImageDraw

AQUI = os.path.dirname(os.path.abspath(__file__))
SALIDA = sys.argv[1] if len(sys.argv) > 1 else os.path.join(AQUI, '.cache', 'escupidor', 'marcas')
UNIDAD = sys.argv[2] if len(sys.argv) > 2 else '12'
os.makedirs(SALIDA, exist_ok=True)

_argv = sys.argv
sys.argv = [_argv[0], os.path.join(SALIDA, '_reptador'), '07']
sys.path.insert(0, AQUI)
import marcas      # noqa: E402  (escribe las del reptador en la subcarpeta desechable)
sys.argv = _argv
marcas.SALIDA = SALIDA
marcas.info = {}
PX_MM = marcas.PX_MM
texto, lienzo, guardar, desconchar = marcas.texto, marcas.lienzo, marcas.guardar, marcas.desconchar

# --- número en el techo de la torreta (visto desde arriba, el cañón hacia arriba de la imagen)
im = lienzo('esc_techo', 70, 46)
texto(im, (35, 38), UNIDAD, 'DejaVuSans-Bold.ttf', 30, 0.78, ancla='m')
d = ImageDraw.Draw(im)
d.rectangle([0, 40.5 * PX_MM, 70 * PX_MM, 43 * PX_MM], fill=255)
d.rectangle([33.8 * PX_MM, 0, 36.2 * PX_MM, 46 * PX_MM], fill=0)          # puente de plantilla entre cifras
guardar(desconchar(im, 12, 0.05), 'esc_techo')

# --- costados de la torreta: KS-12 y servicio
im = lienzo('esc_lado', 96, 30)
texto(im, (2, 17), f'KS-{UNIDAD}', 'DejaVuSans-Bold.ttf', 15, 0.80)
texto(im, (2, 25.5), 'SELLADO · KEPLER-9', 'DejaVuSans-Bold.ttf', 4.6, 0.80)
d = ImageDraw.Draw(im)
for k in range(3):               # flechas de elevación
    x = 70 + k * 7.5
    d.polygon([(x * PX_MM, 15 * PX_MM), ((x + 2.6) * PX_MM, 9 * PX_MM), ((x + 5.2) * PX_MM, 15 * PX_MM)], fill=255)
guardar(desconchar(im, 21, 0.04), 'esc_lado')

# --- costados del casco: número de la unidad a plantilla, más pequeño
im = lienzo('esc_casco', 60, 22)
texto(im, (2, 15), f'KS-{UNIDAD}', 'DejaVuSans-Bold.ttf', 12, 0.80)
guardar(desconchar(im, 31, 0.05), 'esc_casco')

# --- popa del casco: aviso sobre las franjas
im = lienzo('esc_popa', 120, 34)
d = ImageDraw.Draw(im)
d.rectangle([14 * PX_MM, 7 * PX_MM, 106 * PX_MM, 27 * PX_MM], fill=128)
texto(im, (60, 16), 'PELIGRO', 'DejaVuSans-Bold.ttf', 7.5, 0.85, valor=255, ancla='m')
texto(im, (60, 24), 'PROYECCIÓN DE SELLANTE', 'DejaVuSans-Bold.ttf', 4.4, 0.85, valor=255, ancla='m')
guardar(im, 'esc_popa', 0.6)

# --- placa del depósito (en la abrazadera trasera): R = amarillo (255) / blanco (128), G = tinta
im = lienzo('esc_deposito', 56, 40, 'RGB')
W, H = im.size
r = Image.new('L', im.size, 0)
g = Image.new('L', im.size, 0)
dr, dg = ImageDraw.Draw(r), ImageDraw.Draw(g)
dr.rounded_rectangle([1 * PX_MM, 1 * PX_MM, W - 1 * PX_MM, 16 * PX_MM], radius=PX_MM, fill=255)
for i in range(-8, 16):          # franjas de peligro a 45° en la cabecera
    x0 = i * 6 * PX_MM
    dg.polygon([(x0, 16 * PX_MM), (x0 + 3 * PX_MM, 16 * PX_MM), (x0 + 11 * PX_MM, 8 * PX_MM), (x0 + 8 * PX_MM, 8 * PX_MM)], fill=255)
dg.rectangle([0, 0, W, 8 * PX_MM], fill=0)
# pictograma de corrosivo: gota sobre una mano (simplificado: gota y barra)
dg.polygon([(c[0] * PX_MM, c[1] * PX_MM) for c in ((6.5, 1.8), (8.6, 4.6), (8.2, 6.4), (6.5, 7.2), (4.8, 6.4), (4.4, 4.6))], fill=255)
texto(g, (11, 6.4), 'CORROSIVO', 'DejaVuSans-Bold.ttf', 4.4, 0.80)
dr.rounded_rectangle([1 * PX_MM, 19 * PX_MM, W - 1 * PX_MM, 39 * PX_MM], radius=PX_MM, fill=128)
texto(g, (3, 25), 'SELLANTE K-9 · 180 °C', 'DejaVuSans-Bold.ttf', 3.6, 0.80)
texto(g, (3, 30), f'UNIDAD KS-{UNIDAD}', 'DejaVuSans-Bold.ttf', 3.6, 0.80)
texto(g, (3, 35), 'NO ABRIR EN CALIENTE', 'DejaVuSans.ttf', 3.0, 0.82)
g = Image.composite(g, Image.new('L', im.size, 0), r.point(lambda v: 255 if v > 0 else 0))
im = Image.merge('RGB', (r, g, Image.new('L', im.size, 0)))
guardar(im, 'esc_deposito', 0.5)

with open(os.path.join(SALIDA, 'marcas.json'), 'w') as f:
    json.dump(dict(px_mm=PX_MM, unidad=UNIDAD, mascaras=marcas.info), f, indent=1, ensure_ascii=False)
print('marcas del escupidor:', ', '.join(marcas.info))
