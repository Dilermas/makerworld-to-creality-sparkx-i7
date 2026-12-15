#!/usr/bin/env python3
"""Gera os icones da extensao: marca do Creality Print em cima, "3MF -> cubo" embaixo.

    python3 tools/gerar_icone.py [pasta_de_saida]

Precisa do Creality Print instalado (a marca vem de dentro dele) e do Pillow.
"""
import os, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFont

SVG = '/Applications/Creality Print.app/Contents/Resources/images/CrealityPrint.svg'
out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'icons')
tmp = tempfile.mkdtemp()
subprocess.run(['qlmanage', '-t', '-s', '1024', '-o', tmp, SVG], capture_output=True)
src = Image.open(os.path.join(tmp, 'CrealityPrint.svg.png')).convert('RGB')

# fundo branco -> transparente
mark = Image.new('RGBA', src.size)
px, mp = src.load(), mark.load()
for y in range(src.height):
    for x in range(src.width):
        r, g, b = px[x, y]
        a = min(1.0, (255 - min(r, g, b)) / 70.0)
        if a <= 0:
            continue
        un = lambda c: max(0, min(255, int(round((c - 255 * (1 - a)) / a))))
        mp[x, y] = (un(r), un(g), un(b), int(round(a * 255)))
mark = mark.crop(mark.getbbox())

N = 1024
img = Image.new('RGBA', (N, N), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
d.rounded_rectangle([0, 0, N - 1, N - 1], radius=200, fill=(16, 20, 18, 255))
H = 440
m = mark.resize((int(mark.width * H / mark.height), H), Image.LANCZOS)
img.alpha_composite(m, ((N - m.width) // 2, 85))

F = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
big = ImageFont.truetype(F, 270); small = ImageFont.truetype(F, 82)
y0 = 610; fx = 90; fw = 230; fh = 290; c = 70; W = (255, 255, 255, 255)
d.polygon([(fx, y0), (fx + fw - c, y0), (fx + fw, y0 + c), (fx + fw, y0 + fh), (fx, y0 + fh)], fill=W)
d.polygon([(fx + fw - c, y0), (fx + fw, y0 + c), (fx + fw - c, y0 + c)], fill=(150, 150, 150, 255))
d.text((fx + fw / 2, y0 + fh - 70), '3MF', font=small, fill=(0, 0, 0, 255), anchor='mm')
ay = y0 + fh / 2
d.line([(360, ay), (500, ay)], fill=W, width=44); d.polygon([(480, ay - 75), (570, ay), (480, ay + 75)], fill=W)
# cubo (a extensao serve varios modelos da marca)
import math
cx, cy, R = 775, ay, 150
P = [(cx + R * math.cos(math.radians(a)), cy + R * math.sin(math.radians(a))) for a in (-90, -30, 30, 90, 150, 210)]
d.line(P + [P[0]], fill=W, width=34, joint='curve')
for q in (P[1], P[3], P[5]):
    d.line([(cx, cy), q], fill=W, width=34)
for q in P + [(cx, cy)]:
    d.ellipse([q[0] - 17, q[1] - 17, q[0] + 17, q[1] + 17], fill=W)

os.makedirs(out, exist_ok=True)
if len(sys.argv) > 2:
    img.save(sys.argv[2])       # icone grande, para as imagens da loja
for s in (16, 32, 48, 128):
    img.resize((s, s), Image.LANCZOS).save(os.path.join(out, f'icon{s}.png'))
sh = Image.new('RGB', (760, 540), (60, 62, 66)); a = img.resize((512, 512), Image.LANCZOS); sh.paste(a, (14, 14), a)
for s, y in ((128, 14), (48, 170), (32, 240), (16, 300)):
    im = Image.open(os.path.join(out, f'icon{s}.png')); sh.paste(im, (560, y), im)
sh.save(os.path.join(out, 'previa-icone.png'))
print('icones em', os.path.abspath(out))
