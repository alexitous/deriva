"""Máscaras de los rótulos del fusil (grabados, marcas del selector, etiqueta de la célula y pantalla).

Se ejecuta con el python3 del sistema (Pillow); fusil.py lo llama antes de montar los materiales:

    python3 tools/armas/rotulos.py <carpeta_salida>

Cada máscara es un PNG a PX_MM píxeles por milímetro. El shader del arma las proyecta sobre la pieza
desde coordenadas del modelo (ver sombreado.py) y el resultado acaba horneado en el atlas.
Fuentes: DejaVu (licencia libre de Bitstream Vera / DejaVu, permite este uso).
Escribe también rotulos.json con el tamaño en milímetros de cada máscara.
"""
import json, os, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

PX_MM = 16
FUENTES = '/usr/share/fonts/truetype/dejavu/'
SALIDA = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '.cache')
os.makedirs(SALIDA, exist_ok=True)
info = {}


def fuente(nombre, alto_mm):
    return ImageFont.truetype(os.path.join(FUENTES, nombre), int(alto_mm * PX_MM * 1.36))


def texto(dib, xy_mm, cadena, nombre, alto_mm, condensado=0.82, valor=255, ancla='ls'):
    """Texto condensado horizontalmente (aspecto industrial). xy en mm; ancla de PIL."""
    f = fuente(nombre, alto_mm)
    caja = f.getbbox(cadena, anchor='ls')
    w, h = caja[2] - caja[0] + 8, caja[3] - caja[1] + 8
    capa = Image.new('L', (w, h), 0)
    ImageDraw.Draw(capa).text((4 - caja[0], 4 - caja[1]), cadena, font=f, fill=valor, anchor='ls')
    capa = capa.resize((max(1, int(w * condensado)), h), Image.LANCZOS)
    x, y = xy_mm[0] * PX_MM, xy_mm[1] * PX_MM
    # 'ls' = izquierda / línea base; 'ms' = centro / línea base
    ox = x - (capa.width / 2 if ancla[0] == 'm' else 0)
    oy = y - (4 - caja[1])
    dib.paste(Image.new('L', capa.size, valor), (int(ox), int(oy)), capa)


def lienzo(nombre, ancho_mm, alto_mm, modo='L'):
    im = Image.new(modo, (int(ancho_mm * PX_MM), int(alto_mm * PX_MM)), 0)
    info[nombre] = dict(archivo=f'{nombre}.png', ancho_mm=ancho_mm, alto_mm=alto_mm)
    return im


def guardar(im, nombre, suavizado=0.6):
    if suavizado:
        im = im.filter(ImageFilter.GaussianBlur(suavizado))
    im.save(os.path.join(SALIDA, f'{nombre}.png'))


# --- grabado del lateral izquierdo: modelo y potencia
im = lienzo('izq_modelo', 64, 11)
texto(im, (1, 5.2), 'M74-A CERBERO', 'DejaVuSans-Bold.ttf', 4.2, 0.78)
texto(im, (1.2, 9.6), 'FUSIL DE FUSIÓN  ·  4,6 MJ  ·  AUTO', 'DejaVuSans.ttf', 2.0, 0.85)
guardar(im, 'izq_modelo')

# --- número de serie (bajo la pantalla, lateral izquierdo trasero)
im = lienzo('izq_serie', 36, 4)
texto(im, (0.5, 3.1), 'Nº KX-0419-27', 'DejaVuSansMono-Bold.ttf', 2.2, 0.9)
guardar(im, 'izq_serie')

# --- lateral derecho: fabricante
im = lienzo('der_fabricante', 62, 9)
texto(im, (1, 3.8), 'ASTILLEROS KEPLER-9', 'DejaVuSans-Bold.ttf', 2.8, 0.8)
texto(im, (1, 7.8), 'ESTACIÓN ORBITAL  ·  LOTE 3  ·  2187', 'DejaVuSans.ttf', 1.9, 0.85)
guardar(im, 'der_fabricante')

# --- marcas del selector de tiro (alrededor del eje del selector, lateral izquierdo)
# R: letras grabadas; G: puntos de pintura (blanco en S, rojo en 1 y A -> el shader decide el color)
im = lienzo('selector', 22, 8.5, 'RGB')
r = Image.new('L', im.size, 0)
g = Image.new('L', im.size, 0)
b = Image.new('L', im.size, 0)
for letra, (x, y) in (('S', (3.0, 4.5)), ('1', (11.0, 2.6)), ('A', (19.0, 4.5))):
    texto(r, (x, y), letra, 'DejaVuSans-Bold.ttf', 2.4, 0.9, ancla='ms')
dg = ImageDraw.Draw(g)
db = ImageDraw.Draw(b)
for (x, y), capa in (((3.0, 6.6), dg), ((11.0, 4.6), db), ((19.0, 6.6), db)):
    capa.ellipse([(x - 0.7) * PX_MM, (y - 0.7) * PX_MM, (x + 0.7) * PX_MM, (y + 0.7) * PX_MM], fill=255)
im = Image.merge('RGB', (r, g, b))
guardar(im, 'selector')

# --- etiqueta de la célula de energía (lateral derecho del cargador)
# R: zona de pintura amarilla; G: tinta negra (franjas y texto)
im = lienzo('celula', 40, 35, 'RGB')
W, H = im.size
r = Image.new('L', im.size, 0)
g = Image.new('L', im.size, 0)
dr, dg = ImageDraw.Draw(r), ImageDraw.Draw(g)
dr.rounded_rectangle([0.5 * PX_MM, 0.5 * PX_MM, W - 0.5 * PX_MM, 13 * PX_MM], radius=PX_MM, fill=255)
# franjas de peligro a 45°
for i in range(-6, 14):
    x0 = i * 4 * PX_MM
    dg.polygon([(x0, 13 * PX_MM), (x0 + 2 * PX_MM, 13 * PX_MM), (x0 + 2 * PX_MM + 8 * PX_MM, 5 * PX_MM), (x0 + 8 * PX_MM, 5 * PX_MM)], fill=255)
dg.rectangle([0, 0, W, 5 * PX_MM], fill=0)
texto(g, (2.0, 3.9), 'NÚCLEO DE FUSIÓN', 'DejaVuSans-Bold.ttf', 2.3, 0.8)
# placa blanca de datos más abajo (R alto + G bajo = amarillo; usamos R=128 para "pintura clara")
dr.rounded_rectangle([0.5 * PX_MM, 16 * PX_MM, W - 0.5 * PX_MM, 34 * PX_MM], radius=PX_MM, fill=128)
texto(g, (2.0, 21.0), 'M74-A  ·  45 DISP.', 'DejaVuSans-Bold.ttf', 2.6, 0.8)
texto(g, (2.0, 25.6), '24 V  ·  1,2 kWh', 'DejaVuSans.ttf', 2.0, 0.85)
texto(g, (2.0, 29.4), 'NO PERFORAR', 'DejaVuSans-Bold.ttf', 2.0, 0.85)
texto(g, (2.0, 32.6), 'LOTE 3-0419', 'DejaVuSansMono.ttf', 1.6, 0.9)
g = Image.composite(g, Image.new('L', im.size, 0), r.point(lambda v: 255 if v > 0 else 0))
im = Image.merge('RGB', (r, g, Image.new('L', im.size, 0)))
guardar(im, 'celula', 0.5)

# --- pantalla de munición: R = segmentos encendidos, G = segmentos apagados (fantasma), B = marco e iconos
ANCHO, ALTO = 34, 15
im = lienzo('pantalla', ANCHO, ALTO, 'RGB')
r = Image.new('L', im.size, 0)
g = Image.new('L', im.size, 0)
b = Image.new('L', im.size, 0)
SEG = {  # segmentos de 7 segmentos: a b c d e f g
    '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc',
    '7': 'abc', '8': 'abcdefg', '9': 'abcfgd',
}


def digito(capa_on, capa_off, x, y, w, h, t, d):
    """Dígito de 7 segmentos con esquinas recortadas y algo de inclinación; x, y, w, h, t en mm."""
    inc = 0.12

    def P(px, py):
        return ((x + px + (h - py) * inc) * PX_MM, (y + py) * PX_MM)
    segs = {
        'a': [(t, 0), (w - t, 0), (w - 1.5 * t, t), (1.5 * t, t)],
        'd': [(1.5 * t, h - t), (w - 1.5 * t, h - t), (w - t, h), (t, h)],
        'g': [(t, h / 2), (1.5 * t, h / 2 - t / 2), (w - 1.5 * t, h / 2 - t / 2), (w - t, h / 2), (w - 1.5 * t, h / 2 + t / 2), (1.5 * t, h / 2 + t / 2)],
        'f': [(0, t), (t, 1.5 * t), (t, h / 2 - t), (0, h / 2 - t / 2)],
        'e': [(0, h / 2 + t / 2), (t, h / 2 + t), (t, h - 1.5 * t), (0, h - t)],
        'b': [(w, t), (w, h / 2 - t / 2), (w - t, h / 2 - t), (w - t, 1.5 * t)],
        'c': [(w, h / 2 + t / 2), (w, h - t), (w - t, h - 1.5 * t), (w - t, h / 2 + t)],
    }
    for s, pts in segs.items():
        capa = capa_on if s in SEG[d] else capa_off
        ImageDraw.Draw(capa).polygon([P(*p) for p in pts], fill=255)


digito(r, g, 3.0, 2.2, 6.6, 10.6, 1.5, '4')
digito(r, g, 11.4, 2.2, 6.6, 10.6, 1.5, '5')
db = ImageDraw.Draw(b)
db.rounded_rectangle([0.4 * PX_MM, 0.4 * PX_MM, (ANCHO - 0.4) * PX_MM, (ALTO - 0.4) * PX_MM], radius=PX_MM, outline=255, width=int(0.35 * PX_MM))
# barra de carga de la célula: 6 bloques, 5 encendidos
for i in range(6):
    x0 = 21.5 + i * 1.75
    capa = ImageDraw.Draw(r if i < 5 else g)
    capa.rectangle([x0 * PX_MM, 9.6 * PX_MM, (x0 + 1.3) * PX_MM, 12.6 * PX_MM], fill=255)
texto(b, (21.5, 5.0), 'AUTO', 'DejaVuSans-Bold.ttf', 2.0, 0.85)
texto(b, (21.5, 8.2), 'NUC 83%', 'DejaVuSansMono.ttf', 1.6, 0.85)
im = Image.merge('RGB', (r, g, b))
guardar(im, 'pantalla', 0.8)
info['pantalla']['digitos'] = '45'

# --- pantalla de estado del núcleo (hexagonal delantera): R = encendido, G = apagado, B = marco y textos
im = lienzo('estado', 34, 11.5, 'RGB')
r = Image.new('L', im.size, 0)
g = Image.new('L', im.size, 0)
b = Image.new('L', im.size, 0)
for i in range(10):
    x0 = 2.0 + i * 3.0
    capa = ImageDraw.Draw(r if i < 8 else g)
    capa.polygon([((x0 + 0.5) * PX_MM, 5.4 * PX_MM), ((x0 + 2.6) * PX_MM, 5.4 * PX_MM), ((x0 + 2.1) * PX_MM, 9.8 * PX_MM),
                  (x0 * PX_MM, 9.8 * PX_MM)], fill=255)
texto(b, (2.0, 3.9), 'NÚCLEO', 'DejaVuSans-Bold.ttf', 2.4, 0.85)
texto(b, (17.0, 3.9), '2,4 MK  OK', 'DejaVuSansMono.ttf', 2.0, 0.85)
im = Image.merge('RGB', (r, g, b))
guardar(im, 'estado', 0.8)

with open(os.path.join(SALIDA, 'rotulos.json'), 'w') as f:
    json.dump(dict(px_mm=PX_MM, mascaras=info), f, indent=1, ensure_ascii=False)
print('rótulos:', ', '.join(info))
