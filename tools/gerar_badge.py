"""Gera o ícone pequeno da barra de notificações (gota branca em fundo transparente).

O Android pinta esse ícone de uma cor só, por isso ele é branco com transparência.
Uso:  python tools/gerar_badge.py
"""
import zlib, struct, os, math

def inside(x, y, s):
    # gota: círculo embaixo + ponta em cima
    cx, cy, r, tip = .5 * s, .6 * s, .27 * s, .1 * s
    if math.hypot(x - cx, y - cy) <= r:
        return True
    if tip <= y <= cy:
        # meia largura cresce da ponta até encostar no círculo (tangente)
        t = (y - tip) / (cy - tip)
        return abs(x - cx) <= r * math.sin(math.acos(1 - t)) * t ** .35
    return False

def png(path, s, ss=4):
    rows = []
    for j in range(s):
        row = bytearray([0])
        for i in range(s):
            n = sum(inside(i + (a + .5) / ss, j + (b + .5) / ss, s) for a in range(ss) for b in range(ss))
            row += bytes([255, 255, 255, round(255 * n / (ss * ss))])
        rows.append(bytes(row))
    raw = zlib.compress(b''.join(rows), 9)
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', s, s, 8, 6, 0, 0, 0)) + chunk(b'IDAT', raw) + chunk(b'IEND', b'')
    open(path, 'wb').write(data)

here = os.path.dirname(os.path.abspath(__file__))
png(os.path.join(here, '..', 'icons', 'badge-96.png'), 96)
print('ok')
