#!/usr/bin/env python3
"""Gera os botões de janela do xfwm4 do tema Doors em "bolinhas" coloridas
(fechar vermelho, minimizar amarelo, maximizar verde), desenhadas aqui mesmo
(arte original do Doors OS, CC0).
Uso: python3 -I branding/gerar-botoes-xfwm4.py packages/doors-os/artwork/themes/Doors/xfwm4

Como o xfwm4 monta cada botão: carrega o XPM e cola o PNG de mesmo nome por cima.
- XPM: só o pedaço da barra de título (contorno em cima, brilho, fundo da cor do tema
  GTK "active_color_2"), assim o Doors Aparência continua recolorindo o contorno e
  trocando o brilho no modo escuro sem saber dos botões.
- PNG: o mesmo degradê branco da barra (title-*.png) + a bolinha com borda suave.
  O símbolo (x, -, +) só aparece com o mouse em cima, como nos botões em bolinha.
Janela sem foco: bolinhas cinza. Menu da janela (à esquerda) e demais botões ficam como estão.
"""
import os
import sys

from PIL import Image, ImageDraw

X = sys.argv[1]
L, A = 18, 24          # largura e altura de cada botão (altura = barra de título)
T = 2                  # espessura do contorno de cima (igual ao gerar-bordas-xfwm4.py)
CX, CY, R = 9, 13, 7   # centro e raio da bolinha (diâmetro 14)
S = 8                  # superamostragem para a borda ficar lisa
BORDA = {"active": "#2f78b5", "inactive": "#a8a8a8"}
CORES = {  # (preenchimento, aro) de cada botão
    "close": ("#e5534b", "#c4413a"),
    "hide": ("#f2b437", "#d49a22"),
    "maximize": ("#45b05a", "#33924a"),
}
CINZA = ("#c2c2c2", "#a6a6a6")
SIMBOLO = (60, 20, 15, 190)  # símbolo escuro e meio transparente


def hexrgb(h, a=255):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) + (a,)


def escurecer(h, f=0.82):
    r, g, b, _ = hexrgb(h)
    return "#%02x%02x%02x" % (int(r * f), int(g * f), int(b * f))


def xpm(nome, borda):
    # mesmos caracteres das peças da barra (gerar-bordas-xfwm4.py): "." contorno, "+" brilho,
    # "@" fundo; assim o Doors Aparência recolore o contorno e apaga o brilho no modo escuro
    linhas = ["." * L] * T + ["+" * L] + ["@" * L] * (A - T - 1)
    cab = [f'"{L} {A} 3 1"', f'".\tc {borda}"', '"+\tc #FFFFFF"', '"@\tc #DEDEDE s active_color_2"']
    corpo = [f'"{l}"' for l in linhas]
    return f"/* XPM */\nstatic char * {nome.replace('-', '_')}_xpm[] = {{\n" + ",\n".join(cab + corpo) + "};\n"


def degrade():
    """alfa do degradê branco por linha, lido da barra de título do próprio tema"""
    im = Image.open(os.path.join(X, "title-1-active.png")).convert("RGBA")
    return [im.getpixel((0, y))[3] for y in range(im.size[1])]


def simbolo(d, botao, toggled):
    """desenha o símbolo na escala S (centro em CX, CY)"""
    c = lambda x, y: ((CX + x) * S, (CY + y) * S)
    w = int(1.4 * S)
    if botao == "close":
        d.line([c(-2.6, -2.6), c(2.6, 2.6)], fill=SIMBOLO, width=w)
        d.line([c(-2.6, 2.6), c(2.6, -2.6)], fill=SIMBOLO, width=w)
    elif botao == "hide":
        d.line([c(-3.2, 0), c(3.2, 0)], fill=SIMBOLO, width=w)
    elif toggled:  # restaurar: quadradinho vazado
        d.rectangle([c(-2.6, -2.6), c(2.6, 2.6)], outline=SIMBOLO, width=w)
    else:  # maximizar: +
        d.line([c(-3.2, 0), c(3.2, 0)], fill=SIMBOLO, width=w)
        d.line([c(0, -3.2), c(0, 3.2)], fill=SIMBOLO, width=w)


def png(nome, alfa, cor, aro, com_simbolo, botao, toggled):
    fundo = Image.new("RGBA", (L, A), (0, 0, 0, 0))
    for y in range(T, A):
        for x in range(L):
            fundo.putpixel((x, y), (255, 255, 255, alfa[y] if y < len(alfa) else 0))
    grande = Image.new("RGBA", (L * S, A * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(grande)
    caixa = [(CX - R) * S, (CY - R) * S, (CX + R) * S, (CY + R) * S]
    d.ellipse(caixa, fill=hexrgb(aro))
    d.ellipse([v + (S if i < 2 else -S) for i, v in enumerate(caixa)], fill=hexrgb(cor))
    if com_simbolo:
        simbolo(d, botao, toggled)
    bola = grande.resize((L, A), Image.LANCZOS)
    Image.alpha_composite(fundo, bola).save(os.path.join(X, nome + ".png"))


ALFA = degrade()
for botao, (cor, aro) in CORES.items():
    for toggled in ([False, True] if botao == "maximize" else [False]):
        base = botao + ("-toggled" if toggled else "")
        estados = {
            "active": (cor, aro, False, "active"),
            "inactive": (CINZA[0], CINZA[1], False, "inactive"),
            "prelight": (cor, aro, True, "active"),
            "pressed": (escurecer(cor), escurecer(aro), True, "active"),
        }
        for estado, (c, a, sim, borda) in estados.items():
            nome = f"{base}-{estado}"
            with open(os.path.join(X, nome + ".xpm"), "w") as f:
                f.write(xpm(nome, BORDA[borda]))
            png(nome, ALFA, c, a, sim, botao, toggled)
print("botões em bolinha do xfwm4 gerados")
