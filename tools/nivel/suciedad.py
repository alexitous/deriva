"""Mapa de suciedad y desgaste por téxel del lightmap (UV1). Solo numpy.

calcular(pos, nrm, ao, mask, E) -> (H, W, 2) float32:
  [..., 0] multiplicador del albedo (1 = limpio; baja en esquinas, juntas, chorretones, quemado)
  [..., 1] desgaste (0-1): pintura gastada / metal que asoma (cantos biselados, altura de las manos, suelo pisado)

pos y nrm en coordenadas de juego (Y arriba), ao de 0 (ocluido) a 1 (abierto). E es la Escena de
estacion.py: de ella salen los chorretones (E.goteos) y las marcas de quemado (E.quemados).
"""
import numpy as np


def _hash(ix, iy, iz, semilla):
    h = (ix.astype(np.int64) * 73856093) ^ (iy.astype(np.int64) * 19349663) ^ (iz.astype(np.int64) * 83492791) ^ (semilla * 2654435761)
    h = h & 0xFFFFFFFF
    h = (h ^ (h >> 13)) * 1274126177 & 0xFFFFFFFF
    h = h ^ (h >> 16)
    return (h & 0xFFFFFF).astype(np.float32) / float(0xFFFFFF)


def ruido(p, semilla=0):
    """Ruido de valor 3D suavizado en [0, 1). p: (N, 3)."""
    i = np.floor(p)
    f = (p - i).astype(np.float32)
    f = f * f * (3 - 2 * f)
    i = i.astype(np.int64)
    r = 0.0
    for dx in (0, 1):
        wx = f[:, 0] if dx else 1 - f[:, 0]
        for dy in (0, 1):
            wy = f[:, 1] if dy else 1 - f[:, 1]
            for dz in (0, 1):
                wz = f[:, 2] if dz else 1 - f[:, 2]
                r = r + wx * wy * wz * _hash(i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz, semilla)
    return r


def fbm(p, octavas=4, semilla=0):
    a, s, tot = 0.5, 1.0, 0.0
    r = 0.0
    for k in range(octavas):
        r = r + a * ruido(p * s, semilla + k)
        tot += a
        a *= 0.5
        s *= 2.03
    return r / tot


def suave(x, a, b):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def _trozo(p, n, ao, E, canto):
    N = len(p)
    y = p[:, 1]
    ny = n[:, 1]
    vertical = np.abs(ny) < 0.5
    suelo = (ny > 0.7) & (y < 0.06)
    techo = ny < -0.7
    sucio = np.zeros(N, np.float32)
    desg = np.zeros(N, np.float32)
    # mugre general a dos escalas
    g1 = fbm(p * 1.3, 3, 1)
    g2 = fbm(p * 7.0, 2, 5)
    sucio += 0.10 * suave(g1, 0.35, 0.8) + 0.06 * g2
    # esquinas y juntas: oclusión
    sucio += 0.62 * np.clip(1 - ao, 0, 1) ** 1.3
    # mugre que sube del suelo por las paredes y los muebles
    sucio += vertical * np.exp(-np.maximum(y, 0) / 0.22) * (0.22 + 0.2 * g2)
    # techo: hollín alrededor de lo que sobresale (ya lo da la oclusión) y algo de mugre extra
    sucio += techo * 0.06 * g1
    # suelo: zonas de paso más limpias y pulidas; bordes y rincones, más sucios
    abierto = np.clip(ao, 0, 1) ** 4
    rayas = ruido(p * np.array([2.5, 2.5, 18.0]), 11) * ruido(p * np.array([18.0, 2.5, 2.5]), 12)
    desg += suelo * abierto * (0.35 + 0.5 * suave(fbm(p * 2.2, 3, 7), 0.4, 0.7))
    sucio += suelo * (0.08 * (1 - abierto) + 0.25 * suave(rayas, 0.35, 0.6) * abierto)
    # rozaduras a la altura de las manos (0,8-1,4 m) y de las botas (0-0,3 m) en superficies verticales
    manos = suave(y, 0.75, 0.9) * (1 - suave(y, 1.3, 1.45))
    roce = suave(ruido(p * np.array([22.0, 70.0, 22.0]), 21), 0.68, 0.85) * suave(fbm(p * 3.0, 2, 22), 0.45, 0.65)
    desg += vertical * manos * roce * 0.55
    sucio += vertical * manos * 0.06 * roce
    botas = (1 - suave(y, 0.08, 0.25)) * suave(ruido(p * np.array([30.0, 90.0, 30.0]), 23), 0.7, 0.88)
    desg += vertical * botas * 0.4
    sucio += vertical * botas * 0.12
    # cantos biselados y cilindros (normal no alineada con un eje): pintura gastada
    desg += canto * suave(fbm(p * 14.0, 2, 31), 0.45, 0.65) * 0.7
    # chorretones bajo rejillas y tuberías
    for k, g in enumerate(E.goteos):
        if g.get('largo', 0) <= 0.05:
            continue
        o, gn, gr = np.array(g['p'], np.float32), np.array(g['n'], np.float32), np.array(g['r'], np.float32)
        d = p - o
        cerca = (np.abs(d @ gn) < 0.06) & ((n @ gn) > 0.8)
        lat = d @ gr
        baja = o[1] - p[:, 1]
        dentro = cerca & (np.abs(lat) < g['ancho'] / 2) & (baja > -0.01)
        if not dentro.any():
            continue
        c = np.zeros(N, np.float32)
        li = lat[dentro]
        # columnas de chorretón: ruido 1D a lo largo de la anchura, con longitudes distintas
        col = ruido(np.stack([li * 22.0, np.zeros_like(li), np.full_like(li, k * 3.1)], 1), 41 + k)
        col2 = ruido(np.stack([li * 5.0, np.zeros_like(li), np.full_like(li, k * 1.7)], 1), 61 + k)
        largo = g['largo'] * (0.25 + 0.75 * col2)
        t = np.clip(baja[dentro] / np.maximum(largo, 1e-3), 0, 1)
        fuerza = 0.45 if g.get('tuberia') else 0.35
        c[dentro] = fuerza * suave(col, 0.45, 0.75) * (1 - t) ** 1.4 * (baja[dentro] < largo)
        # mancha difusa justo debajo de la fuente
        c[dentro] += 0.12 * np.exp(-np.maximum(baja[dentro], 0) / 0.06)
        sucio += c
    # quemado junto a la puerta del fondo
    quem = np.zeros(N, np.float32)
    for q in E.quemados:
        o = np.array(q['p'], np.float32)
        d = (p - o) * np.array([1.0, 0.8, 1.6], np.float32)
        r = np.sqrt((d * d).sum(1))
        ang = fbm(p * 3.0, 3, 77)
        quem = np.maximum(quem, np.clip(1 - r / (q['radio'] * (0.55 + 0.7 * ang)), 0, 1) ** 1.2)
    mult = np.clip(1.0 - sucio, 0.3, 1.0) * (1 - 0.82 * quem)
    desg = np.clip(desg, 0, 1) * (1 - quem)
    return mult, desg


def calcular(pos, nrm, ao, mask, E, canto, trozo=600_000):
    H, W = mask.shape
    out = np.zeros((H, W, 2), np.float32)
    out[..., 0] = 1.0
    idx = np.flatnonzero(mask.ravel())
    P = pos.reshape(-1, 3)
    Nn = nrm.reshape(-1, 3)
    A = ao.reshape(-1)
    C = canto.reshape(-1)
    o = out.reshape(-1, 2)
    for k in range(0, len(idx), trozo):
        ii = idx[k:k + trozo]
        n = Nn[ii]
        n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)
        m, d = _trozo(P[ii].astype(np.float32), n.astype(np.float32), A[ii], E, C[ii].astype(np.float32))
        o[ii, 0] = m
        o[ii, 1] = d
    # los téxeles de margen (fuera de las cartas) copian el valor de su vecino dentro: dilatación simple
    for _ in range(3):
        vacio = ~mask
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            src = np.roll(np.roll(out, dy, 0), dx, 1)
            sm = np.roll(np.roll(mask, dy, 0), dx, 1)
            sel = vacio & sm
            out[sel] = src[sel]
            mask = mask | sel
            vacio = ~mask
    return out
