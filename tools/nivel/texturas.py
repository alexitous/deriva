"""Texturas PBR CC0 de Poly Haven para el nivel.

Uso (con el python3 del sistema, que trae Pillow con WebP):
    python3 tools/nivel/texturas.py hoja [id ...]   # hoja de contactos de candidatas -> tools/nivel/prueba/hoja_texturas.jpg
    python3 tools/nivel/texturas.py                 # descarga las elegidas y escribe public/nivel/tex/

Descarga por la API pública (https://api.polyhaven.com) los mapas de 2K en JPG, los guarda en
tools/nivel/.cache/ (no se versiona) y los recomprime a WebP: color a 1024 px y normales (convención
OpenGL, verde hacia arriba, la que usa three.js) a 512 px. También escribe tools/nivel/.cache/medias.json
con el color medio lineal de cada textura, que generar.py usa como albedo en el bake del lightmap.
"""
import json, os, sys, time, urllib.request
import random
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageStat

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, '..', '..'))
CACHE = os.path.join(AQUI, '.cache')
SALIDA = os.path.join(RAIZ, 'public', 'nivel', 'tex')
UA = {'User-Agent': 'deriva-nivel/1.0'}

# material del juego -> (id de Poly Haven, multiplicador RGB, saturación). Elegidas mirando
# tools/nivel/prueba/hoja_texturas.jpg (criterio en el README). 'pantalla' no viene de Poly Haven:
# se dibuja aquí (interfaz de terminal), y por eso no tiene id.
ELEGIDAS = {
    'suelo_metal': ('metal_plate', (1.0, 1.0, 1.0), 0.35),
    'pared_panel': ('rusty_metal_sheet', (0.98, 1.0, 1.03), 0.25),
    'pared_baja': ('painted_concrete_02', (0.62, 0.66, 0.72), 0.8),
    'estructura': ('green_metal_rust', (1.0, 1.0, 1.0), 0.12),
    'techo': ('painted_metal_shutter', (0.9, 0.9, 0.9), 1.0),
    'conducto': ('corrugated_iron_02', (1.0, 1.0, 1.0), 0.6),
    'tuberia': ('rusty_painted_metal', (1.0, 1.0, 1.0), 0.75),
    'puerta': ('blue_metal_plate', (1.0, 1.0, 1.0), 0.8),
    'plastico': ('weathered_pvc_tank', (0.85, 0.86, 0.86), 0.35),
    'fondo': ('concrete_tile_facade', (0.35, 0.35, 0.35), 1.0),
    'luz_techo': ('weathered_pvc_tank', (1.0, 1.0, 1.0), 0.0),
    'luz_tenue': ('weathered_pvc_tank', (1.0, 1.0, 1.0), 0.0),
    'luz_emergencia': ('weathered_pvc_tank', (1.0, 0.22, 0.16), 0.0),
    'pantalla': (None, None, None),
}

CANDIDATAS = [
    'blue_metal_plate', 'metal_plate', 'metal_plate_02', 'green_metal_rust', 'painted_metal_shutter',
    'rusty_metal_02', 'rusty_painted_metal', 'rusty_metal_grid', 'metal_grate_rusty', 'dashed_anti_skid_tiles',
    'anti_skid_tiles', 'rubberized_track', 'weathered_pvc_tank', 'container_side', 'painted_concrete',
    'painted_concrete_02', 'concrete_tile_facade', 'rusty_metal_sheet', 'rusty_metal_04', 'worn_shutter',
    'dirty_tiles', 'large_floor_tiles_02', 'concrete_wall_004', 'factory_wall', 'corrugated_iron_02',
    'rusty_metal_05', 'rusty_metal_shutter', 'interior_tiles',
]


def _json(url):
    return json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60))


def _bajar(url, ruta):
    if os.path.exists(ruta) and os.path.getsize(ruta) > 0:
        return ruta
    os.makedirs(os.path.dirname(ruta), exist_ok=True)
    for intento in range(5):
        try:
            datos = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read()
            break
        except OSError as e:
            print('reintento', intento + 1, url, e, flush=True)
            time.sleep(3 + 3 * intento)
    else:
        raise RuntimeError('no se pudo descargar ' + url)
    with open(ruta + '.tmp', 'wb') as f:
        f.write(datos)
    os.replace(ruta + '.tmp', ruta)
    return ruta


def mapas(ident, res='2k'):
    """Descarga color y normal (GL) de un asset; devuelve (ruta_col, ruta_nor, info)."""
    fic = _json('https://api.polyhaven.com/files/' + ident)
    info_ruta = os.path.join(CACHE, ident + '_info.json')
    if not os.path.exists(info_ruta):
        json.dump(_json('https://api.polyhaven.com/info/' + ident), open(info_ruta, 'w'))
    info = json.load(open(info_ruta))
    col = _bajar(fic['Diffuse'][res]['jpg']['url'], os.path.join(CACHE, f'{ident}_col_{res}.jpg'))
    nor = _bajar(fic['nor_gl'][res]['jpg']['url'], os.path.join(CACHE, f'{ident}_nor_{res}.jpg')) if 'nor_gl' in fic else None
    return col, nor, info


def hoja(ids):
    """Hoja de contactos: el color de cada candidata repetido 2x2 (para ver si el mosaico se nota)."""
    cel, cab = 300, 22
    cols = 6
    filas = (len(ids) + cols - 1) // cols
    im = Image.new('RGB', (cols * cel, filas * (cel + cab)), (20, 20, 20))
    dib = ImageDraw.Draw(im)
    for i, ident in enumerate(ids):
        fic = _json('https://api.polyhaven.com/files/' + ident)
        ruta = _bajar(fic['Diffuse']['1k']['jpg']['url'], os.path.join(CACHE, f'{ident}_col_1k.jpg'))
        t = Image.open(ruta).convert('RGB').resize((cel // 2, cel // 2), Image.LANCZOS)
        x, y = (i % cols) * cel, (i // cols) * (cel + cab)
        for dx in (0, cel // 2):
            for dy in (0, cel // 2):
                im.paste(t, (x + dx, y + cab + dy))
        dib.text((x + 4, y + 4), ident, fill=(255, 255, 255))
        print('hoja', ident, flush=True)
    os.makedirs(os.path.join(AQUI, 'prueba'), exist_ok=True)
    destino = os.path.join(AQUI, 'prueba', 'hoja_texturas.jpg')
    im.save(destino, quality=85)
    print('escrita', destino)


def _lineal(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def pantalla():
    """Textura de pantalla de terminal: fondo verde azulado oscuro, líneas de texto, una gráfica y
    líneas de barrido. Toda la imagen vale para la pantalla grande; el cuarto inferior derecho
    (u 0.55-0.95, v 0.05-0.5) se usa en los cuadros pequeños."""
    rnd = random.Random(3)
    S = 1024
    im = Image.new('RGB', (S, S), (6, 22, 26))
    d = ImageDraw.Draw(im)
    fg, dim, warn = (90, 230, 210), (40, 120, 115), (240, 90, 60)
    d.rectangle((24, 24, S - 24, S - 24), outline=dim, width=4)
    d.rectangle((24, 24, S - 24, 110), fill=(14, 52, 56))
    d.text((48, 48), 'KEPLER-9  //  SUMINISTROS', fill=fg)
    y = 150
    for i in range(14):                       # líneas de "texto" como bloques
        x = 48
        while x < 520:
            w = rnd.randint(18, 90)
            d.rectangle((x, y, x + w, y + 14), fill=fg if rnd.random() < 0.8 else warn)
            x += w + rnd.randint(10, 22)
        y += 34
    # gráfica
    d.rectangle((560, 150, S - 48, 520), outline=dim, width=3)
    pts = [(560 + i * 8, 420 - int(120 * abs(((i * 37) % 23) / 23 - 0.5) + 40 * (i % 3))) for i in range((S - 48 - 560) // 8)]
    d.line(pts, fill=fg, width=3)
    # botones
    for k in range(4):
        x0 = 48 + k * 240
        d.rectangle((x0, 640, x0 + 210, 760), outline=fg, width=4)
        d.rectangle((x0 + 20, 690, x0 + 150, 706), fill=fg)
    # cuadro pequeño (abajo a la derecha): estado de la puerta, en rojo
    d.rectangle((563, 520, 973, 973), fill=(40, 6, 6))
    d.rectangle((600, 560, 936, 640), fill=warn)
    for k in range(5):
        d.rectangle((600, 680 + k * 52, 600 + rnd.randint(120, 330), 700 + k * 52), fill=(200, 60, 40))
    im = im.filter(ImageFilter.GaussianBlur(1.2))
    a = Image.new('L', (1, 4))
    a.putdata([255, 255, 200, 200])
    lineas = a.resize((S, S // 2)).resize((S, S), Image.NEAREST)
    im = Image.composite(im, Image.new('RGB', (S, S), (0, 0, 0)), lineas)
    n = Image.new('RGB', (512, 512), (128, 128, 255))
    return im, n


def generar():
    os.makedirs(SALIDA, exist_ok=True)
    medias, creditos = {}, {}
    for mat, (ident, tinte, sat) in ELEGIDAS.items():
        if ident is None:
            c, n = pantalla()
            creditos[mat] = dict(id=None, nombre='Interfaz de terminal (generada por texturas.py)', licencia='CC0 (propia)')
        else:
            col, nor, info = mapas(ident)
            c = Image.open(col).convert('RGB').resize((1024, 1024), Image.LANCZOS)
            if sat != 1.0:
                c = ImageEnhance.Color(c).enhance(sat)
            if tinte != (1.0, 1.0, 1.0):
                c = Image.merge('RGB', [b.point(lambda v, k=k: min(255, int(v * k + 0.5))) for b, k in zip(c.split(), tinte)])
            n = Image.open(nor).convert('RGB').resize((512, 512), Image.LANCZOS)
            creditos[mat] = dict(id=ident, nombre=info.get('name'), autores=list(info.get('authors', {}).keys()),
                                 tamano_mm=info.get('dimensions'), url='https://polyhaven.com/a/' + ident, licencia='CC0')
        c.save(os.path.join(SALIDA, f'{mat}_col.webp'), quality=82, method=6)
        n.save(os.path.join(SALIDA, f'{mat}_nor.webp'), quality=88, method=6)
        m = ImageStat.Stat(c.resize((64, 64), Image.BOX)).mean
        medias[mat] = [round(_lineal(v), 4) for v in m]
        print('textura', mat, '<-', ident, medias[mat], flush=True)
    json.dump(dict(medias=medias, creditos=creditos), open(os.path.join(CACHE, 'medias.json'), 'w'), indent=1)
    json.dump(creditos, open(os.path.join(AQUI, 'creditos_texturas.json'), 'w'), indent=1, ensure_ascii=False)


if __name__ == '__main__':
    os.makedirs(CACHE, exist_ok=True)
    if len(sys.argv) > 1 and sys.argv[1] == 'hoja':
        hoja(sys.argv[2:] or CANDIDATAS)
    else:
        generar()
