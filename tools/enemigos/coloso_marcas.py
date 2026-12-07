"""Máscaras de los rótulos del coloso KM-C2 (numeración, avisos del núcleo y placa de carga).

Se ejecuta con el python3 del sistema (Pillow); coloso.py lo llama antes de montar los materiales:

    python3 tools/enemigos/coloso_marcas.py <carpeta_salida> [unidad]

Reutiliza las utilidades de marcas.py (texto condensado, puentes de plantilla, desconchado). marcas.py
genera al importarse las máscaras del reptador en la misma carpeta; no molestan (coloso.py solo carga las
que lista coloso_marcas.json). Mismos tipos que el reptador: `plantilla` (R = pintura), `aviso`
(R = 128 recuadro claro, 255 tinta negra) y `etiqueta` (R = fondo amarillo 255 / blanco 128, G = tinta).
"""
import json, os, sys
from PIL import Image, ImageDraw

SALIDA = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '.cache', 'coloso', 'marcas')
UNIDAD = sys.argv[2] if len(sys.argv) > 2 else 'C2'
os.makedirs(SALIDA, exist_ok=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.argv = [sys.argv[0], SALIDA, '07']
import marcas  # noqa: E402  (escribe las del reptador y deja sus funciones a mano)
from marcas import PX_MM, texto, lienzo, guardar, desconchar  # noqa: E402

marcas.info.clear()
info = marcas.info

# --- pecho: KM-C2 grande a plantilla con raya inferior y flechas de elevación
im = lienzo('pecho', 150, 56)
texto(im, (75, 36), f'KM-{UNIDAD}', 'DejaVuSans-Bold.ttf', 30, 0.80, ancla='m')
d = ImageDraw.Draw(im)
d.rectangle([8 * PX_MM, 41 * PX_MM, 142 * PX_MM, 44 * PX_MM], fill=255)
texto(im, (75, 53), 'CARGA Y DEMOLICIÓN · KEPLER-9', 'DejaVuSans-Bold.ttf', 6.0, 0.80, ancla='m')
guardar(desconchar(im, 21, 0.06), 'pecho')

# --- hombreras: número de unidad y flechas de enganche (vistas desde arriba y de lado)
im = lienzo('hombro', 90, 60)
texto(im, (45, 44), UNIDAD, 'DejaVuSans-Bold.ttf', 36, 0.78, ancla='m')
d = ImageDraw.Draw(im)
for k in range(4):
    x = 17 + k * 15
    d.polygon([(x * PX_MM, 56 * PX_MM), ((x + 5) * PX_MM, 49 * PX_MM), ((x + 10) * PX_MM, 56 * PX_MM)], fill=255)
d.rectangle([43.6 * PX_MM, 0, 46.4 * PX_MM, 47 * PX_MM], fill=0)
guardar(desconchar(im, 23, 0.05), 'hombro')

# --- espalda: aviso sobre el núcleo (recuadro claro con texto negro)
im = lienzo('espalda', 150, 44)
d = ImageDraw.Draw(im)
d.rectangle([4 * PX_MM, 4 * PX_MM, 146 * PX_MM, 40 * PX_MM], fill=128)
d.rectangle([4 * PX_MM, 4 * PX_MM, 146 * PX_MM, 15 * PX_MM], fill=255)
texto(im, (75, 30), 'NÚCLEO DE REFRIGERACIÓN', 'DejaVuSans-Bold.ttf', 7.2, 0.82, valor=255, ancla='m')
texto(im, (75, 37.5), 'NO ABRIR CON LA UNIDAD EN MARCHA', 'DejaVuSans-Bold.ttf', 5.0, 0.85, valor=255, ancla='m')
d.rectangle([5.5 * PX_MM, 5.5 * PX_MM, 144.5 * PX_MM, 13.5 * PX_MM], fill=128)
texto(im, (75, 12.6), 'PELIGRO', 'DejaVuSans-Bold.ttf', 7.0, 0.85, valor=255, ancla='m')
guardar(im, 'espalda', 0.6)

# --- espinilleras: número vertical (se lee de abajo arriba al girar el lienzo)
im = lienzo('pierna', 120, 34)
w = texto(im, (4, 27), f'KM-{UNIDAD}', 'DejaVuSans-Bold.ttf', 21, 0.80)
d = ImageDraw.Draw(im)
for k in range(3):
    x = 4 + w + 3 + k * 8
    d.polygon([(x * PX_MM, 26 * PX_MM), ((x + 3.2) * PX_MM, 18 * PX_MM), ((x + 6.4) * PX_MM, 26 * PX_MM)], fill=255)
guardar(desconchar(im, 29, 0.05), 'pierna')

# --- placa de carga en el antebrazo de la pinza: R = amarillo (255) / blanco (128), G = tinta
im = lienzo('placa', 80, 50, 'RGB')
W, H = im.size
r = Image.new('L', im.size, 0)
g = Image.new('L', im.size, 0)
dr, dg = ImageDraw.Draw(r), ImageDraw.Draw(g)
dr.rounded_rectangle([1 * PX_MM, 1 * PX_MM, W - 1 * PX_MM, 17 * PX_MM], radius=PX_MM, fill=255)
for i in range(-8, 24):
    x0 = i * 6 * PX_MM
    dg.polygon([(x0, 17 * PX_MM), (x0 + 3 * PX_MM, 17 * PX_MM), (x0 + 12 * PX_MM, 8 * PX_MM), (x0 + 9 * PX_MM, 8 * PX_MM)], fill=255)
dg.rectangle([0, 0, W, 8 * PX_MM], fill=0)
texto(g, (4, 6.6), 'CARGA SUSPENDIDA', 'DejaVuSans-Bold.ttf', 4.6, 0.80)
dr.rounded_rectangle([1 * PX_MM, 20 * PX_MM, W - 1 * PX_MM, 49 * PX_MM], radius=PX_MM, fill=128)
texto(g, (4, 27), 'CARGA MÁX. 4.000 kg', 'DejaVuSans-Bold.ttf', 4.4, 0.80)
texto(g, (4, 33), f'UNIDAD KM-{UNIDAD} · PINZA P3', 'DejaVuSans-Bold.ttf', 4.0, 0.80)
texto(g, (4, 39), 'PRESIÓN 210 bar', 'DejaVuSans.ttf', 3.6, 0.82)
texto(g, (4, 45.5), 'ASTILLEROS KEPLER-9 · LOTE 1', 'DejaVuSansMono.ttf', 3.0, 0.9)
g = Image.composite(g, Image.new('L', im.size, 0), r.point(lambda v: 255 if v > 0 else 0))
im = Image.merge('RGB', (r, g, Image.new('L', im.size, 0)))
guardar(im, 'placa', 0.5)

with open(os.path.join(SALIDA, 'coloso_marcas.json'), 'w') as f:
    json.dump(dict(px_mm=PX_MM, unidad=UNIDAD, mascaras=info), f, indent=1, ensure_ascii=False)
print('marcas del coloso:', ', '.join(info))
