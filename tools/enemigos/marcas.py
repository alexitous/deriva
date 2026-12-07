"""Máscaras de los rótulos del reptador (numeración de unidad, avisos y placa de la batería).

Se ejecuta con el python3 del sistema (Pillow); reptador.py lo llama antes de montar los materiales:

    python3 tools/enemigos/marcas.py <carpeta_salida> [unidad]

Cada máscara es un PNG a PX_MM píxeles por milímetro. El shader las proyecta sobre el modelo desde
coordenadas del modelo (ver pintura.py) y el resultado acaba horneado en el atlas.

- tipo `plantilla` (pintura a plantilla): R = pintura. El color depende de la zona en la que cae
  (negro sobre amarillo, blanco roto sobre gris u oscuro).
- tipo `etiqueta` (placa adhesiva): R = fondo amarillo (255) o blanco (128), G = tinta negra.

Fuentes: DejaVu (licencia libre de Bitstream Vera / DejaVu, permite este uso).
Escribe también marcas.json con el tamaño en milímetros de cada máscara.
"""
import json, os, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

PX_MM = 8
FUENTES = '/usr/share/fonts/truetype/dejavu/'
SALIDA = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '.cache', 'marcas')
UNIDAD = sys.argv[2] if len(sys.argv) > 2 else '07'
os.makedirs(SALIDA, exist_ok=True)
info = {}


def fuente(nombre, alto_mm):
    return ImageFont.truetype(os.path.join(FUENTES, nombre), int(alto_mm * PX_MM * 1.36))


def texto(capa, xy_mm, cadena, nombre, alto_mm, condensado=0.82, valor=255, ancla='l'):
    """Texto condensado (aspecto industrial). xy = (x, línea base) en mm; ancla 'l' izquierda o 'm' centro."""
    f = fuente(nombre, alto_mm)
    caja = f.getbbox(cadena, anchor='ls')
    w, h = caja[2] - caja[0] + 8, caja[3] - caja[1] + 8
    t = Image.new('L', (w, h), 0)
    ImageDraw.Draw(t).text((4 - caja[0], 4 - caja[1]), cadena, font=f, fill=valor, anchor='ls')
    t = t.resize((max(1, int(w * condensado)), h), Image.LANCZOS)
    x, y = xy_mm[0] * PX_MM, xy_mm[1] * PX_MM
    ox = x - (t.width / 2 if ancla == 'm' else 0)
    oy = y - (4 - caja[1])
    capa.paste(Image.new('L', t.size, valor), (int(ox), int(oy)), t)
    return t.width / PX_MM


def puentes(capa, x0_mm, x1_mm, y0_mm, y1_mm, paso_mm, ancho_mm=0.9):
    """Puentes verticales de plantilla: cortes finos que interrumpen los trazos cada `paso_mm`."""
    d = ImageDraw.Draw(capa)
    x = x0_mm
    while x < x1_mm:
        d.rectangle([x * PX_MM, y0_mm * PX_MM, (x + ancho_mm) * PX_MM, y1_mm * PX_MM], fill=0)
        x += paso_mm


def lienzo(nombre, ancho_mm, alto_mm, modo='L'):
    im = Image.new(modo, (int(ancho_mm * PX_MM), int(alto_mm * PX_MM)), 0)
    info[nombre] = dict(archivo=f'{nombre}.png', ancho_mm=ancho_mm, alto_mm=alto_mm)
    return im


def guardar(im, nombre, suavizado=0.7):
    if suavizado:
        im = im.filter(ImageFilter.GaussianBlur(suavizado))
    im.save(os.path.join(SALIDA, f'{nombre}.png'))


def desconchar(im, semilla, densidad=0.10):
    """Pintura a plantilla saltada: quita manchas irregulares (ruido de baja frecuencia con semilla)."""
    import random
    rnd = random.Random(semilla)
    m = Image.new('L', (max(1, im.width // 6), max(1, im.height // 6)), 255)
    px = m.load()
    for y in range(m.height):
        for x in range(m.width):
            px[x, y] = 0 if rnd.random() < densidad else 255
    m = m.resize(im.size, Image.BILINEAR).filter(ImageFilter.GaussianBlur(PX_MM * 0.35)).point(lambda v: 255 if v > 110 else 0)
    return Image.composite(im, Image.new('L', im.size, 0), m)


# --- número grande en el lomo (visto desde arriba)
im = lienzo('lomo', 90, 60)
texto(im, (45, 50), UNIDAD, 'DejaVuSans-Bold.ttf', 40, 0.78, ancla='m')
d = ImageDraw.Draw(im)
d.rectangle([0, 52.5 * PX_MM, 90 * PX_MM, 55.5 * PX_MM], fill=255)          # raya bajo el número
d.rectangle([43.5 * PX_MM, 0, 46.5 * PX_MM, 60 * PX_MM], fill=0)            # puente de plantilla entre cifras
guardar(desconchar(im, 7, 0.05), 'lomo')

# --- costados: KM-07 y servicio
im = lienzo('lado', 120, 36)
ancho = texto(im, (2, 21), f'KM-{UNIDAD}', 'DejaVuSans-Bold.ttf', 19, 0.80)
texto(im, (2, 31), 'MANTENIMIENTO · KEPLER-9', 'DejaVuSans-Bold.ttf', 5.2, 0.80)
d = ImageDraw.Draw(im)
for k in range(5):               # flechas de elevación (puntos de enganche)
    x = 84 + k * 7
    d.polygon([(x * PX_MM, 18 * PX_MM), ((x + 2.5) * PX_MM, 12 * PX_MM), ((x + 5) * PX_MM, 18 * PX_MM)], fill=255)
guardar(desconchar(im, 11, 0.04), 'lado')

# --- popa: aviso sobre las franjas (se pinta en negro sobre el amarillo y deja el negro tal cual)
im = lienzo('popa', 150, 40)
d = ImageDraw.Draw(im)
d.rectangle([28 * PX_MM, 9 * PX_MM, 122 * PX_MM, 31 * PX_MM], fill=128)      # recuadro claro
texto(im, (75, 19), 'PELIGRO', 'DejaVuSans-Bold.ttf', 8.5, 0.85, valor=255, ancla='m')
texto(im, (75, 28), 'PIEZAS EN MOVIMIENTO', 'DejaVuSans-Bold.ttf', 5.0, 0.85, valor=255, ancla='m')
guardar(im, 'popa', 0.6)

# --- placa de la batería: R = amarillo (255) / blanco (128), G = tinta
im = lienzo('bateria', 70, 50, 'RGB')
W, H = im.size
r = Image.new('L', im.size, 0)
g = Image.new('L', im.size, 0)
dr, dg = ImageDraw.Draw(r), ImageDraw.Draw(g)
dr.rounded_rectangle([1 * PX_MM, 1 * PX_MM, W - 1 * PX_MM, 20 * PX_MM], radius=PX_MM, fill=255)
for i in range(-8, 20):         # franjas de peligro a 45°
    x0 = i * 6 * PX_MM
    dg.polygon([(x0, 20 * PX_MM), (x0 + 3 * PX_MM, 20 * PX_MM), (x0 + 15 * PX_MM, 8 * PX_MM), (x0 + 12 * PX_MM, 8 * PX_MM)], fill=255)
dg.rectangle([0, 0, W, 8 * PX_MM], fill=0)
# rayo de alta tensión
dg.polygon([(c[0] * PX_MM, c[1] * PX_MM) for c in ((6, 1.8), (10, 1.8), (8, 4.2), (10.5, 4.2), (5.5, 7.4), (7, 4.9), (4.8, 4.9))], fill=255)
texto(g, (13, 6.4), 'ALTA TENSIÓN', 'DejaVuSans-Bold.ttf', 4.4, 0.80)
dr.rounded_rectangle([1 * PX_MM, 23 * PX_MM, W - 1 * PX_MM, 49 * PX_MM], radius=PX_MM, fill=128)
texto(g, (3.5, 30), 'BATERÍA 48 V · 2,1 kWh', 'DejaVuSans-Bold.ttf', 4.0, 0.80)
texto(g, (3.5, 36), f'UNIDAD KM-{UNIDAD}', 'DejaVuSans-Bold.ttf', 4.0, 0.80)
texto(g, (3.5, 41.5), 'DESCONECTAR ANTES DE ABRIR', 'DejaVuSans.ttf', 3.3, 0.82)
texto(g, (3.5, 46.5), 'ASTILLEROS KEPLER-9 · LOTE 4', 'DejaVuSansMono.ttf', 2.8, 0.9)
g = Image.composite(g, Image.new('L', im.size, 0), r.point(lambda v: 255 if v > 0 else 0))
im = Image.merge('RGB', (r, g, Image.new('L', im.size, 0)))
guardar(im, 'bateria', 0.5)

with open(os.path.join(SALIDA, 'marcas.json'), 'w') as f:
    json.dump(dict(px_mm=PX_MM, unidad=UNIDAD, mascaras=info), f, indent=1, ensure_ascii=False)
print('marcas:', ', '.join(info))
