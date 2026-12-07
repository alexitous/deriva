"""Texturas compuestas para el nivel (solo Pillow): atlas de paneles con variantes, rótulos, franjas
de aviso, metal desnudo, goma, tira de luz y pantallas.

Lo usa texturas.py (generar). Las bases fotográficas salen de Poly Haven (CC0) a través de
texturas.mapas(); el resto (tornillos, juntas, rótulos, desgaste) se dibuja aquí con semilla fija.

Convención de los atlas: la celda (i, j) de un atlas n × n ocupa en la imagen las columnas
[i·S/n, (i+1)·S/n) y las filas [(n-1-j)·S/n, (n-j)·S/n): j = 0 es la fila de ABAJO, como la V de Blender.
Las coordenadas que usa la geometría están en estacion.py (ROT, PANT, celda()).
"""
import math
import random
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

FUENTE = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
FUENTE_MONO = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf'


def fuente(t, mono=False):
    try:
        return ImageFont.truetype(FUENTE_MONO if mono else FUENTE, t)
    except OSError:
        return ImageFont.load_default()


# ------------------------------------------------------------------------------------ utilidades
def ruido(w, h, escala, semilla, sigma=60):
    """Ruido de baja frecuencia en L (0-255, media 128): ruido gaussiano pequeño ampliado."""
    random.seed(semilla)
    sw, sh = max(2, w // escala), max(2, h // escala)
    im = Image.new('L', (sw, sh))
    im.putdata([max(0, min(255, int(random.gauss(128, sigma)))) for _ in range(sw * sh)])
    return im.resize((w, h), Image.BICUBIC)


def grunge(base, w, h, contraste=2.0):
    """Máscara de manchas a partir de la luminancia de una foto (paso alto + contraste)."""
    g = ImageOps.grayscale(base).resize((w, h), Image.LANCZOS)
    suave = g.filter(ImageFilter.GaussianBlur(24))
    hp = ImageChops.add(ImageChops.subtract(g, suave, 1, 128), Image.new('L', (w, h), 0))
    return ImageEnhance.Contrast(hp).enhance(contraste)


def umbral(im, t, suave=12):
    """Rampa lineal alrededor de t (L -> L)."""
    return im.point(lambda v: max(0, min(255, int((v - t) * 255 / max(1, suave) + 128))))


def a_normal(alt, fuerza=2.0):
    """Mapa de alturas (L) -> normales OpenGL (verde arriba) en RGB."""
    k = 1.0 / max(1e-3, fuerza)
    r = alt.filter(ImageFilter.Kernel((3, 3), [1, 0, -1, 2, 0, -2, 1, 0, -1], scale=k * 8 / 2, offset=128))
    g = alt.filter(ImageFilter.Kernel((3, 3), [-1, -2, -1, 0, 0, 0, 1, 2, 1], scale=k * 8 / 2, offset=128))
    b = Image.new('L', alt.size, 245)
    return Image.merge('RGB', (r, g, b))


def mezclar_normales(a, b):
    """Suma de las desviaciones de dos mapas de normales (aproximación suficiente para detalle)."""
    ra, ga, ba = a.split()
    rb, gb, _ = b.resize(a.size, Image.LANCZOS).split()
    return Image.merge('RGB', (ImageChops.add(ra, rb, 1, -128), ImageChops.add(ga, gb, 1, -128), ba))


def multiplicar(im, rgb):
    return Image.merge('RGB', [c.point(lambda v, k=k: min(255, int(v * k + 0.5))) for c, k in zip(im.split(), rgb)])


def plano(w, h, rgb):
    return Image.new('RGB', (w, h), tuple(int(v) for v in rgb))


def caja_celda(n, i, j, S):
    c = S // n
    return (i * c, (n - 1 - j) * c, (i + 1) * c, (n - j) * c)


def texto_centrado(d, caja, txt, f, fill):
    x0, y0, x1, y1 = caja
    bb = d.textbbox((0, 0), txt, font=f)
    while (bb[2] - bb[0] > (x1 - x0) * 0.92 or bb[3] - bb[1] > (y1 - y0) * 0.95) and getattr(f, 'size', 0) > 8:
        f = f.font_variant(size=int(f.size * 0.92))
        bb = d.textbbox((0, 0), txt, font=f)
    d.text(((x0 + x1 - (bb[2] - bb[0])) / 2 - bb[0], (y0 + y1 - (bb[3] - bb[1])) / 2 - bb[1]), txt, font=f, fill=fill)


def desgastar(col, mascara, color_debajo):
    """Pinta color_debajo donde la máscara (L) es alta: pintura saltada."""
    return Image.composite(plano(*col.size, color_debajo), col, mascara)


def borde(w, h, ancho):
    """Máscara L que vale 255 en el borde de la imagen y cae a 0 en `ancho` píxeles."""
    m = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(m)
    for k in range(ancho):
        v = int(255 * (1 - k / ancho) ** 1.5)
        d.rectangle((k, k, w - 1 - k, h - 1 - k), outline=v)
    return m


def tornillo(dc, da, cx, cy, r, ang=0.4, color=(150, 150, 152)):
    """Cabeza de tornillo con ranura en color (dc) y en altura (da)."""
    dc.ellipse((cx - r - 2, cy - r - 2, cx + r + 2, cy + r + 2), fill=(40, 40, 42))
    dc.ellipse((cx - r, cy - r, cx + r, cy + r), fill=color)
    da.ellipse((cx - r - 2, cy - r - 2, cx + r + 2, cy + r + 2), fill=90)
    for k in range(r, 0, -1):
        da.ellipse((cx - k, cy - k, cx + k, cy + k), fill=int(170 + 50 * (1 - k / r)))
    dx, dy = math.cos(ang) * r * 0.8, math.sin(ang) * r * 0.8
    dc.line((cx - dx, cy - dy, cx + dx, cy + dy), fill=(35, 35, 38), width=max(2, r // 4))
    da.line((cx - dx, cy - dy, cx + dx, cy + dy), fill=120, width=max(2, r // 4))


def franjas(w, h, periodo, c1, c2, fase=0):
    im = Image.new('RGB', (w, h), c1)
    d = ImageDraw.Draw(im)
    for k in range(-h // periodo - 2, w // periodo + 3):
        x = k * periodo * 2 + fase
        d.polygon([(x, h), (x + periodo, h), (x + periodo + h, 0), (x + h, 0)], fill=c2)
    return im


# ------------------------------------------------------------------------------------ paneles
def celda_panel(base, i, j, semilla, oscuro=False):
    """Una variante de panel de pared (512 × 512): devuelve (color RGB, altura L).
    base: foto de chapa (RGB, 1024) de donde salen manchas y desconchones."""
    S = 512
    rnd = random.Random(semilla)
    # recorte distinto de la foto para cada celda, desaturado
    ox, oy = rnd.randrange(0, 512), rnd.randrange(0, 512)
    foto = base.crop((ox, oy, ox + 512, oy + 512)).resize((S, S), Image.LANCZOS)
    lum = ImageOps.grayscale(foto)
    lum = ImageOps.autocontrast(lum, cutoff=2)
    if oscuro:   # paneles bajos: pintura azul pizarra oscura
        pintura = (88, 98, 112)
        metal = (70, 72, 76)
    else:        # paneles altos: pintura gris claro algo cálida, no blanca
        pintura = (178, 180, 176)
        metal = (96, 96, 100)
    # variación suave de la pintura (manchas de la foto + ruido de baja frecuencia)
    var = ImageChops.add(ImageEnhance.Contrast(lum).enhance(0.35), ruido(S, S, 64, semilla, 30), 2, 0)
    col = Image.merge('RGB', [var.point(lambda v, c=c: max(0, min(255, int(c * (0.8 + 0.4 * v / 255))))) for c in pintura])
    # manchas de óxido / suciedad de la foto (solo las más oscuras)
    man = umbral(ImageOps.invert(lum), 200, 40).filter(ImageFilter.GaussianBlur(1.5))
    col = Image.composite(multiplicar(col, (0.72, 0.68, 0.62)), col, man.point(lambda v: int(v * 0.55)))
    alt = Image.new('L', (S, S), 160)
    dc, da = ImageDraw.Draw(col), ImageDraw.Draw(alt)
    # canto del panel: oscurecido y con la pintura saltada
    b = borde(S, S, 10)
    desc = ImageChops.multiply(umbral(grunge(foto, S, S, 3.0), 150, 30), borde(S, S, 26))
    col = desgastar(col, desc, metal)
    col = Image.composite(multiplicar(col, (0.55, 0.55, 0.57)), col, b)
    alt = ImageChops.subtract(alt, b.point(lambda v: v // 3))
    dc, da = ImageDraw.Draw(col), ImageDraw.Draw(alt)
    v = (i, j)
    if v == (1, 0):       # dos piezas: junta horizontal con tornillos y rejilla estampada
        yj = int(S * 0.58)
        dc.rectangle((0, yj - 3, S, yj + 3), fill=(45, 46, 48))
        da.rectangle((0, yj - 3, S, yj + 3), fill=80)
        for x in range(40, S, 108):
            tornillo(dc, da, x, yj - 16, 7, rnd.random() * 3)
            tornillo(dc, da, x, yj + 16, 7, rnd.random() * 3)
        for k in range(7):               # lamas estampadas abajo
            y = int(S * 0.7) + k * 18
            dc.rectangle((150, y, 362, y + 7), fill=tuple(int(c * 0.6) for c in pintura))
            da.rectangle((150, y, 362, y + 7), fill=120)
            da.line((150, y + 8, 362, y + 8), fill=200, width=2)
    elif v == (0, 1):     # franja de aviso abajo y marcado de estarcido
        fr = franjas(S, 56, 28, (40, 38, 34), (205, 160, 30))
        fr = desgastar(fr, umbral(grunge(foto, S, 56, 3.5), 165, 30), metal)
        col.paste(fr, (0, S - 76))
        da.rectangle((0, S - 76, S, S - 20), fill=165)
        f = fuente(40, mono=True)
        dc.text((40, 60), 'K9-03', font=f, fill=(60, 62, 66))
        dc.text((40, 108), 'P.  %02d' % rnd.randrange(10, 60), font=fuente(26, mono=True), fill=(80, 82, 86))
    elif v == (1, 1) and oscuro:   # panel bajo: chapa de patada de metal desnudo con remaches
        y0 = int(S * 0.62)
        chapa = ImageOps.grayscale(foto.crop((0, 0, S, S - y0))).point(lambda q: int(62 + q * 0.25))
        chapa = Image.merge('RGB', (chapa, chapa, chapa.point(lambda q: min(255, q + 4))))
        col.paste(chapa, (0, y0))
        dc, da = ImageDraw.Draw(col), ImageDraw.Draw(alt)
        da.rectangle((0, y0, S, S), fill=175)
        dc.line((0, y0, S, y0), fill=(30, 30, 32), width=3)
        for x in range(30, S, 64):
            tornillo(dc, da, x, y0 + 18, 5, color=(170, 170, 172))
        for _ in range(40):   # rozaduras de botas
            x, y = rnd.randrange(S), rnd.randrange(y0, S)
            dc.line((x, y, x + rnd.randrange(10, 60), y + rnd.randrange(-4, 4)), fill=(60, 60, 62), width=2)
    elif v == (1, 1):     # rótulo de servicio con placa remachada
        dc.rectangle((60, 80, 452, 200), fill=(28, 52, 92))
        da.rectangle((60, 80, 452, 200), fill=175)
        texto_centrado(dc, (60, 84, 452, 140), 'PRESIÓN', fuente(44), (230, 232, 235))
        texto_centrado(dc, (60, 140, 452, 196), 'NO ABRIR SIN PURGAR', fuente(22), (200, 205, 210))
        for x, y in ((72, 92), (440, 92), (72, 188), (440, 188)):
            tornillo(dc, da, x, y, 5)
        dc.polygon([(230, 300), (282, 300), (282, 360), (306, 360), (256, 410), (206, 360), (230, 360)], fill=(60, 62, 66))
    # tornillos de las esquinas (todas las variantes)
    for x, y in ((24, 24), (S - 24, 24), (24, S - 24), (S - 24, S - 24)):
        tornillo(dc, da, x, y, 9, rnd.random() * 3)
    # arañazos finos y rozaduras a la altura de las manos (mitad inferior de los paneles altos)
    for _ in range(14 if not oscuro else 30):
        x, y = rnd.randrange(S), rnd.randrange(S // 3, S) if oscuro else rnd.randrange(S)
        L = rnd.randrange(10, 70)
        a = rnd.uniform(-0.4, 0.4) if oscuro else rnd.uniform(0, math.pi)
        dc.line((x, y, x + L * math.cos(a), y + L * math.sin(a)), fill=tuple(int(c * 0.75) for c in metal), width=1)
    col = col.filter(ImageFilter.GaussianBlur(0.6))
    return col, alt


def atlas_paneles(base, base_nor, oscuro, semilla):
    col = Image.new('RGB', (1024, 1024))
    alt = Image.new('L', (1024, 1024))
    for i in range(2):
        for j in range(2):
            c, a = celda_panel(base, i, j, semilla + 7 * i + 13 * j, oscuro)
            x0, y0, _, _ = caja_celda(2, i, j, 1024)
            col.paste(c, (x0, y0))
            alt.paste(a, (x0, y0))
    nor = a_normal(alt.filter(ImageFilter.GaussianBlur(0.8)), 3.0).resize((512, 512), Image.LANCZOS)
    det = base_nor.resize((512, 512), Image.LANCZOS)
    det = Image.merge('RGB', [ImageEnhance.Contrast(c).enhance(0.5) for c in det.split()])
    return col, mezclar_normales(nor, det)


# ------------------------------------------------------------------------------------ sencillas
def textura_aviso(base):
    """Franjas de aviso amarillas y negras a 45° (repetibles), con la pintura gastada."""
    S = 1024
    col = franjas(S, S, 128, (34, 32, 30), (214, 164, 28))
    g = grunge(base, S, S, 3.0)
    col = desgastar(col, umbral(g, 170, 26), (82, 80, 78))
    col = Image.composite(multiplicar(col, (0.7, 0.68, 0.64)), col, umbral(ruido(S, S, 128, 5, 60), 150, 60).point(lambda v: v // 2))
    alt = umbral(g, 170, 26).point(lambda v: 160 - v // 6)
    return col, a_normal(alt, 1.5).resize((512, 512), Image.LANCZOS)


def textura_metal(base):
    """Metal desnudo cepillado con arañazos (repetible en horizontal por construcción)."""
    S = 1024
    random.seed(21)
    fila = Image.new('L', (S, 8))
    fila.putdata([max(0, min(255, int(random.gauss(150, 26)))) for _ in range(S * 8)])
    cep = fila.resize((S, S), Image.BICUBIC).transpose(Image.ROTATE_90).resize((S, S))
    cep = ImageChops.add(cep, ruido(S, S, 96, 4, 25), 2, 0)
    col = Image.merge('RGB', [cep.point(lambda v, k=k: int(v * k)) for k in (0.98, 1.0, 1.03)])
    d = ImageDraw.Draw(col)
    rnd = random.Random(8)
    for _ in range(260):
        x, y, L, a = rnd.randrange(S), rnd.randrange(S), rnd.randrange(8, 90), rnd.uniform(0, math.pi)
        c = rnd.choice([(190, 192, 196), (95, 95, 98)])
        d.line((x, y, x + L * math.cos(a), y + L * math.sin(a)), fill=c, width=1)
    man = umbral(ImageOps.invert(grunge(base, S, S, 2.0)), 175, 30)
    col = Image.composite(multiplicar(col, (0.6, 0.57, 0.52)), col, man.point(lambda v: v // 2))
    return col, a_normal(cep, 0.6).resize((512, 512), Image.LANCZOS)


def textura_goma(base):
    """Goma / tejido técnico neutro (gris medio): el color final lo da el tinte de vértice."""
    S = 1024
    g = ImageOps.grayscale(base).resize((S, S), Image.LANCZOS)
    g = ImageEnhance.Contrast(ImageOps.autocontrast(g, 2)).enhance(0.25)
    n = ruido(S, S, 4, 9, 40)
    v = ImageChops.add(g, n, 2, 0).point(lambda x: int(70 + x * 0.25))
    col = Image.merge('RGB', (v, v, v.point(lambda x: min(255, x + 3))))
    return col, a_normal(n, 1.2).resize((512, 512), Image.LANCZOS)


def textura_tira():
    """Difusor de una tira de luz: casi blanco, algo más intenso en el centro (se repite en x)."""
    S = 1024
    col = Image.new('RGB', (S, S))
    d = ImageDraw.Draw(col)
    for y in range(S):
        t = abs(y / S - 0.5) * 2
        v = int(255 - 40 * t ** 2)
        d.line((0, y, S, y), fill=(int(v * 0.93), int(v * 0.98), v))
    return col, Image.new('RGB', (512, 512), (128, 128, 255))


# ------------------------------------------------------------------------------------ rótulos
def _lienzo(asp, fondo, alto=360):
    """Lienzo con la proporción real del cartel (ancho / alto), que luego se encaja en su celda."""
    w = int(alto * asp)
    return Image.new('RGB', (w, alto), fondo)


def _gastar(im, base, fuerza=0.5, semilla=0):
    w, h = im.size
    g = grunge(base.rotate(semilla * 37 % 360), w, h, 3.0)
    m = umbral(g, 175, 30).point(lambda v: int(v * fuerza))
    im = Image.composite(multiplicar(im, (0.55, 0.53, 0.5)), im, m)
    suc = ruido(w, h, 40, semilla + 3, 50)
    return Image.composite(multiplicar(im, (0.8, 0.78, 0.74)), im, umbral(suc, 140, 80).point(lambda v: v // 3))


def textura_rotulos(base):
    """Atlas de rótulos 4 × 4 (1024): placas de sección, carteles, botiquín, extintor, correa, cables."""
    S, c = 1024, 256
    col = Image.new('RGB', (S, S), (40, 40, 40))
    alt = Image.new('L', (S, S), 150)

    def poner(i, j, im, sub=None):
        x0, y0, x1, y1 = caja_celda(4, i, j, S)
        if sub:   # sub = (x0, y0, x1, y1) relativo a la celda, en píxeles
            x0, y0, x1, y1 = x0 + sub[0], y0 + sub[1], x0 + sub[2], y0 + sub[3]
        col.paste(im.resize((x1 - x0, y1 - y0), Image.LANCZOS), (x0, y0))

    amarillo, negro, blanco, rojo, azul = (222, 176, 30), (24, 24, 26), (232, 232, 228), (196, 34, 28), (26, 60, 120)
    # placas de sección C-01 … C-05 (0,2 × 0,2 m)
    for k, (i, j) in enumerate(((0, 3), (1, 3), (2, 3), (3, 3), (0, 2))):
        im = _lienzo(1.0, amarillo)
        d = ImageDraw.Draw(im)
        d.rectangle((10, 10, 349, 349), outline=negro, width=10)
        texto_centrado(d, (0, 30, 360, 110), 'SECCIÓN', fuente(46), negro)
        texto_centrado(d, (0, 110, 360, 300), 'C-%02d' % (k + 1), fuente(118), negro)
        for x, y in ((30, 30), (330, 30), (30, 330), (330, 330)):
            d.ellipse((x - 9, y - 9, x + 9, y + 9), fill=(120, 110, 80))
        poner(i, j, _gastar(im, base, 0.5, k))
    # rótulo del módulo (0,9 × 0,12 m)
    im = _lienzo(7.5, (220, 222, 218), 160)
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 1200, 160), outline=negro, width=8)
    d.rectangle((0, 0, 170, 160), fill=azul)
    texto_centrado(d, (0, 0, 170, 160), '03', fuente(96), blanco)
    texto_centrado(d, (170, 0, 1200, 160), 'MÓDULO CENTRAL · MANDO', fuente(84), negro)
    poner(1, 2, _gastar(im, base, 0.35, 11))
    # botiquín (0,51 × 0,36 m)
    im = _lienzo(1.42, (236, 236, 232))
    d = ImageDraw.Draw(im)
    cx, cy = 256, 150
    d.rectangle((cx - 34, cy - 100, cx + 34, cy + 100), fill=rojo)
    d.rectangle((cx - 100, cy - 34, cx + 100, cy + 34), fill=rojo)
    texto_centrado(d, (0, 270, 511, 345), 'BOTIQUÍN', fuente(56), (60, 60, 62))
    d.rectangle((6, 6, 505, 353), outline=(150, 150, 150), width=6)
    poner(2, 2, _gastar(im, base, 0.3, 12))
    # señal de extintor (cuadrada)
    im = _lienzo(1.0, rojo)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((150, 70, 230, 290), 26, fill=blanco)
    d.rectangle((170, 40, 210, 75), fill=blanco)
    d.line((205, 50, 270, 70, 280, 150), fill=blanco, width=14)
    texto_centrado(d, (0, 295, 360, 355), 'EXTINTOR', fuente(48), blanco)
    poner(3, 2, _gastar(im, base, 0.3, 13))
    # cuerpo del extintor desenrollado (0,47 × 0,58 m): rojo con etiqueta
    im = _lienzo(0.81, (178, 26, 22))
    d = ImageDraw.Draw(im)
    d.rectangle((40, 120, 250, 280), fill=(230, 228, 220))
    texto_centrado(d, (40, 125, 250, 175), 'CO2', fuente(46), negro)
    for k in range(4):
        d.rectangle((60, 190 + k * 20, 60 + random.Random(k).randrange(80, 180), 200 + k * 20), fill=(90, 90, 90))
    d.rectangle((0, 330, 292, 360), fill=(140, 18, 16))
    poner(0, 1, _gastar(im, base, 0.25, 14))
    # peligro alta tensión (1,5 : 1)
    im = _lienzo(1.5, amarillo)
    d = ImageDraw.Draw(im)
    d.polygon([(270, 30), (380, 220), (160, 220)], outline=negro, width=14)
    d.polygon([(285, 80), (250, 150), (275, 150), (255, 205), (305, 130), (278, 130), (300, 80)], fill=negro)
    texto_centrado(d, (0, 240, 540, 300), 'PELIGRO', fuente(52), negro)
    texto_centrado(d, (0, 300, 540, 350), 'ALTA TENSIÓN', fuente(40), negro)
    poner(1, 1, _gastar(im, base, 0.45, 15))
    # correa de carga: cincha naranja con el tejido a lo largo de u
    im = Image.new('RGB', (360, 360), (226, 104, 20))
    d = ImageDraw.Draw(im)
    for y in range(0, 360, 6):
        d.line((0, y, 360, y), fill=(196, 86, 16), width=2)
    d.rectangle((0, 0, 360, 24), fill=(170, 70, 12))
    d.rectangle((0, 336, 360, 360), fill=(170, 70, 12))
    poner(2, 1, _gastar(im, base, 0.35, 16))
    # celda (3, 1): franjas de color de cables (64 px arriba) y tres placas de identificación
    for k, rgb in enumerate(((170, 30, 26), (30, 70, 150), (210, 170, 30), (40, 120, 50))):
        poner(3, 1, plano(64, 64, rgb), (k * 64, 0, (k + 1) * 64, 64))
    for k, (txt, fondo, tinta) in enumerate((('K9-03 · MANDO', (220, 220, 214), negro), ('MANT. 04', (30, 30, 32), amarillo),
                                             ('SUMINISTROS', azul, blanco))):
        im = Image.new('RGB', (512, 128), fondo)
        d = ImageDraw.Draw(im)
        d.rectangle((4, 4, 507, 123), outline=tinta, width=5)
        texto_centrado(d, (0, 0, 512, 128), txt, fuente(58, mono=True), tinta)
        poner(3, 1, _gastar(im, base, 0.3, 20 + k), (0, 64 + 64 * k, 256, 128 + 64 * k))
    # armero (0,8 × 0,14 m)
    im = _lienzo(5.7, (30, 30, 32), 180)
    d = ImageDraw.Draw(im)
    fr = franjas(1026, 30, 15, amarillo, negro)
    im.paste(fr, (0, 0))
    im.paste(fr, (0, 150))
    texto_centrado(d, (0, 30, 1026, 150), 'ARMERO · ACCESO RESTRINGIDO', fuente(64), amarillo)
    poner(0, 0, _gastar(im, base, 0.35, 17))
    # escotilla (0,6 × 0,14 m)
    im = _lienzo(4.3, rojo, 180)
    d = ImageDraw.Draw(im)
    texto_centrado(d, (0, 10, 774, 100), 'ESCLUSA 2', fuente(72), blanco)
    texto_centrado(d, (0, 100, 774, 170), 'SELLADA · NO OPERAR', fuente(46), blanco)
    poner(1, 0, _gastar(im, base, 0.35, 18))
    # número grande de estarcido (pintado en la pared)
    im = _lienzo(1.0, (176, 178, 174))
    d = ImageDraw.Draw(im)
    texto_centrado(d, (0, 0, 360, 300), '03', fuente(250), (40, 42, 46))
    d.rectangle((40, 300, 320, 318), fill=(40, 42, 46))
    im = _gastar(im, base, 0.6, 19)
    poner(2, 0, im)
    # celda (3, 0): flecha de suelo (0,43 × 0,8 m) arriba y franja amarilla lisa abajo
    im = _lienzo(0.54, (196, 156, 30))
    d = ImageDraw.Draw(im)
    w = im.size[0]
    d.polygon([(w // 2, 20), (w - 20, 120), (w // 2 + 30, 120), (w // 2 + 30, 230), (w // 2 - 30, 230), (w // 2 - 30, 120), (20, 120)], fill=negro)
    texto_centrado(d, (0, 250, w, 300), 'SECCIÓN', fuente(30), negro)
    texto_centrado(d, (0, 300, w, 345), 'C · 03', fuente(36), negro)
    poner(3, 0, _gastar(im, base, 0.75, 22), (2, 2, 254, 194))
    poner(3, 0, _gastar(plano(512, 64, (200, 160, 32)), base, 0.8, 23), (0, 200, 256, 256))
    nor = a_normal(alt, 1.0).resize((512, 512), Image.LANCZOS)
    return col, nor


# ------------------------------------------------------------------------------------ pantallas
def textura_pantallas():
    """Atlas 2 × 2 de interfaces: mapa táctico, terminal de suministros, sensores y estado de la puerta."""
    rnd = random.Random(3)
    S, c = 1024, 512
    im = Image.new('RGB', (S, S), (4, 14, 18))
    d = ImageDraw.Draw(im)
    fg, dim, warn, ambar = (90, 230, 210), (36, 110, 108), (240, 90, 60), (240, 170, 60)
    f_s, f_m = fuente(22, True), fuente(30, True)
    # (0, 1) mapa táctico: plano de la estación con el módulo y el pasillo
    x0, y0, x1, y1 = caja_celda(2, 0, 1, S)
    d.rectangle((x0 + 8, y0 + 8, x1 - 8, y1 - 8), outline=dim, width=3)
    for k in range(0, 512, 32):
        d.line((x0 + k, y0 + 50, x0 + k, y1 - 10), fill=(10, 34, 38))
        d.line((x0 + 10, y0 + k, x1 - 10, y0 + k), fill=(10, 34, 38))
    d.text((x0 + 24, y0 + 18), 'KEPLER-9 · PLANTA 2', font=f_s, fill=fg)
    d.rectangle((x0 + 150, y0 + 260, x0 + 362, y0 + 420), outline=fg, width=4)
    d.rectangle((x0 + 236, y0 + 70, x0 + 276, y0 + 260), outline=fg, width=4)
    d.rectangle((x0 + 236, y0 + 70, x0 + 276, y0 + 110), fill=warn)
    d.text((x0 + 175, y0 + 330), 'MANDO', font=f_m, fill=fg)
    d.text((x0 + 290, y0 + 80), 'C-05', font=f_s, fill=warn)
    for k in range(5):
        px, py = x0 + rnd.randrange(160, 350), y0 + rnd.randrange(270, 410)
        d.ellipse((px - 5, py - 5, px + 5, py + 5), fill=ambar)
    # (1, 1) terminal de suministros
    x0, y0, x1, y1 = caja_celda(2, 1, 1, S)
    d.rectangle((x0 + 8, y0 + 8, x1 - 8, y1 - 8), outline=dim, width=3)
    d.rectangle((x0 + 8, y0 + 8, x1 - 8, y0 + 60), fill=(12, 46, 50))
    d.text((x0 + 24, y0 + 22), 'SUMINISTROS', font=f_m, fill=fg)
    y = y0 + 80
    for k in range(9):
        d.text((x0 + 24, y), ['MUNICIÓN', 'BLINDAJE', 'MED-KIT', 'O2', 'CÉLULAS', 'FILTRO', 'BENGALA', 'SELLADOR', 'RACIÓN'][k], font=f_s, fill=fg)
        d.rectangle((x0 + 220, y + 6, x0 + 220 + rnd.randrange(60, 250), y + 18), fill=fg if rnd.random() < 0.75 else warn)
        y += 34
    d.rectangle((x0 + 24, y1 - 90, x0 + 230, y1 - 30), outline=fg, width=3)
    d.text((x0 + 60, y1 - 75), 'COMPRAR', font=f_m, fill=fg)
    # (0, 0) sensores: radar y medidores
    x0, y0, x1, y1 = caja_celda(2, 0, 0, S)
    cx, cy = x0 + 256, y0 + 230
    for r in (60, 120, 180):
        d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=dim, width=2)
    d.line((cx - 190, cy, cx + 190, cy), fill=dim)
    d.line((cx, cy - 190, cx, cy + 190), fill=dim)
    d.pieslice((cx - 180, cy - 180, cx + 180, cy + 180), 300, 340, fill=(20, 90, 70))
    for k in range(4):
        a, r = rnd.uniform(0, 6.28), rnd.uniform(40, 170)
        d.ellipse((cx + r * math.cos(a) - 6, cy + r * math.sin(a) - 6, cx + r * math.cos(a) + 6, cy + r * math.sin(a) + 6), fill=ambar if k else warn)
    for k in range(3):
        bx = x0 + 40 + k * 160
        d.rectangle((bx, y1 - 70, bx + 130, y1 - 30), outline=fg, width=2)
        d.rectangle((bx + 4, y1 - 66, bx + 4 + rnd.randrange(30, 122), y1 - 34), fill=fg if k != 1 else ambar)
    # (1, 0) estado de la puerta, en rojo
    x0, y0, x1, y1 = caja_celda(2, 1, 0, S)
    d.rectangle((x0, y0, x1, y1), fill=(38, 6, 6))
    d.rectangle((x0 + 40, y0 + 50, x1 - 40, y0 + 160), fill=warn)
    texto_centrado(d, (x0 + 40, y0 + 50, x1 - 40, y0 + 160), 'BLOQUEADA', fuente(64), (40, 6, 6))
    for k in range(5):
        d.rectangle((x0 + 40, y0 + 200 + k * 52, x0 + 40 + rnd.randrange(140, 400), y0 + 222 + k * 52), fill=(200, 60, 40))
    im = im.filter(ImageFilter.GaussianBlur(1.0))
    a = Image.new('L', (1, 4))
    a.putdata([255, 255, 205, 205])
    lineas = a.resize((S, S // 2)).resize((S, S), Image.NEAREST)
    im = Image.composite(im, Image.new('RGB', (S, S), (0, 0, 0)), lineas)
    return im, Image.new('RGB', (512, 512), (128, 128, 255))
