"""Texturas PBR CC0 de Poly Haven para el nivel.

Uso (con el python3 del sistema, que trae Pillow con WebP):
    python3 tools/nivel/texturas.py hoja [id ...]   # hoja de contactos de candidatas -> tools/nivel/prueba/hoja_texturas.jpg
    python3 tools/nivel/texturas.py                 # descarga las elegidas y escribe public/nivel/tex/

Descarga por la API pública (https://api.polyhaven.com) los mapas de 2K en JPG, los guarda en
tools/nivel/.cache/ (no se versiona) y los recomprime a WebP: color a 1024 px y normales (convención
OpenGL, verde hacia arriba, la que usa three.js) a 512 px. Los materiales de COMPUESTAS (atlas de paneles,
rótulos, franjas, metal, goma, tira de luz, pantallas) se dibujan en atlas.py sobre una foto base.

    python3 tools/nivel/texturas.py rotulos aviso    # rehace solo esos materiales
"""
import json, os, sys, time, urllib.request
import random
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageStat
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import atlas  # noqa: E402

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

    'estructura': ('green_metal_rust', (1.0, 1.0, 1.0), 0.12),
    'techo': ('painted_metal_shutter', (1.0, 1.0, 1.0), 0.8),
    'conducto': ('corrugated_iron_02', (1.0, 1.0, 1.0), 0.6),
    'tuberia': ('rusty_painted_metal', (1.0, 1.0, 1.0), 0.75),
    'puerta': ('blue_metal_plate', (1.0, 1.0, 1.0), 0.8),
    'plastico': ('weathered_pvc_tank', (0.85, 0.86, 0.86), 0.35),
    'fondo': ('concrete_tile_facade', (0.35, 0.35, 0.35), 1.0),
    'luz_techo': ('weathered_pvc_tank', (1.0, 1.0, 1.0), 0.0),
    'luz_tenue': ('weathered_pvc_tank', (1.0, 1.0, 1.0), 0.0),
    'luz_emergencia': ('weathered_pvc_tank', (1.0, 0.22, 0.16), 0.0),
}
# materiales compuestos en atlas.py: material -> (foto base de Poly Haven o None, función)
COMPUESTAS = {
    'pared_panel': ('rusty_metal_sheet', lambda c, n: atlas.atlas_paneles(c, n, False, 31)),
    'pared_baja': ('rusty_metal_sheet', lambda c, n: atlas.atlas_paneles(c, n, True, 57)),
    'aviso': ('rusty_painted_metal', lambda c, n: atlas.textura_aviso(c)),
    'rotulos': ('rusty_metal_sheet', lambda c, n: atlas.textura_rotulos(c)),
    'metal_desnudo': ('rusty_metal_sheet', lambda c, n: atlas.textura_metal(c)),
    'goma': ('rubberized_track', lambda c, n: atlas.textura_goma(c)),
    'tira_luz': (None, lambda c, n: atlas.textura_tira()),
    'pantalla': (None, lambda c, n: atlas.textura_pantallas()),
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


def generar(solo=None):
    """Escribe public/nivel/tex/. solo: lista de materiales a rehacer (por defecto, todos)."""
    os.makedirs(SALIDA, exist_ok=True)
    ruta_cred = os.path.join(AQUI, 'creditos_texturas.json')
    creditos = json.load(open(ruta_cred)) if os.path.exists(ruta_cred) else {}
    for mat in list(ELEGIDAS) + list(COMPUESTAS):
        if solo and mat not in solo:
            continue
        if mat in COMPUESTAS:
            ident, fn = COMPUESTAS[mat]
            if ident:
                col, nor, info = mapas(ident)
                c, n = fn(Image.open(col).convert('RGB').resize((1024, 1024), Image.LANCZOS),
                          Image.open(nor).convert('RGB') if nor else Image.new('RGB', (512, 512), (128, 128, 255)))
                creditos[mat] = dict(id=ident, nombre=f'{info.get("name")} (base) + detalle propio de atlas.py',
                                     autores=list(info.get('authors', {}).keys()), url='https://polyhaven.com/a/' + ident,
                                     licencia='CC0')
            else:
                c, n = fn(None, None)
                creditos[mat] = dict(id=None, nombre='Generada por atlas.py', licencia='CC0 (propia)')
        else:
            ident, tinte, sat = ELEGIDAS[mat]
            col, nor, info = mapas(ident)
            c = Image.open(col).convert('RGB').resize((1024, 1024), Image.LANCZOS)
            if sat != 1.0:
                c = ImageEnhance.Color(c).enhance(sat)
            if tinte != (1.0, 1.0, 1.0):
                c = Image.merge('RGB', [b.point(lambda v, k=k: min(255, int(v * k + 0.5))) for b, k in zip(c.split(), tinte)])
            n = Image.open(nor).convert('RGB').resize((512, 512), Image.LANCZOS)
            creditos[mat] = dict(id=ident, nombre=info.get('name'), autores=list(info.get('authors', {}).keys()),
                                 tamano_mm=info.get('dimensions'), url='https://polyhaven.com/a/' + ident, licencia='CC0')
        c.save(os.path.join(SALIDA, f'{mat}_col.webp'), quality=84, method=6)
        n.save(os.path.join(SALIDA, f'{mat}_nor.webp'), quality=88, method=6)
        print('textura', mat, flush=True)
    for viejo in [k for k in creditos if k not in ELEGIDAS and k not in COMPUESTAS]:
        del creditos[viejo]
    json.dump(creditos, open(ruta_cred, 'w'), indent=1, ensure_ascii=False)


if __name__ == '__main__':
    os.makedirs(CACHE, exist_ok=True)
    if len(sys.argv) > 1 and sys.argv[1] == 'hoja':
        hoja(sys.argv[2:] or CANDIDATAS)
    else:
        generar(sys.argv[1:] or None)
