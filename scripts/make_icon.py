"""Pincers 图标：原创像素吸血鬼蟹。改配色或像素后运行 python scripts/make_icon.py（要装 Pillow），重新导出 build/ 里的图标。"""
from pathlib import Path
from PIL import Image, ImageColor

P = dict(k="#1B0A2E",  # 描边
         c="#5A2D91", h="#7E49BF", a="#401E6B",  # 蟹壳：中/亮/暗
         j="#7443B8",  # 腿
         m="#B93BB0", l="#DB62CC", s="#842A93",  # 钳：中/亮/暗
         t="#FBE3F7", d="#FFC4F0",  # 钳尖、颗粒
         y="#FFC933", w="#FFFFFF")  # 金眼、高光和小虎牙

# 只画左半边，右半边镜像
BIG = """
................
................
................
..tt............
.lll............
.lll...t........
.lll...m........
.ldl...mm.......
.lll...mm..yy...
.llll.mmm.yyyy..
.ldllmmmm.ykky..
.lllmmmdm.ykky..
.mmmmmmm...yy...
..smmmms...cc...
...ssss....cc...
....sss..hhhhhhh
.....mmmhhhccccc
.......hcccccccc
.......ccccccccc
....jjjccccccccc
..jj....cccckccc
.j.....jacccckkk
.j...jj..aaccwcc
.j..j....jaaaaaa
....j....j......
...j....j.......
...j....j.......
...j...j........
.......j........
................
................
................
""".split()

# 16px 单独重画，避免缩小后糊成一团
SMALL = """
........
.t......
ll.t.yy.
ll.m.yk.
llmm.yy.
mmmm..c.
.ss.hhhh
..shhccc
..cccccc
.j.ccckk
j..ccwcc
j.j.aaaa
..j.j...
.j..j...
........
........
""".split()


def render(half, fixes, outline):
    n = len(half)
    assert all(len(r) == n // 2 for r in half)
    g = [list(r + r[::-1]) for r in half]
    for y, x, ch in fixes:
        g[y][x] = ch
    src = [r[:] for r in g]
    img = Image.new("RGBA", (n, n))
    for y in range(n):
        for x in range(n):
            ch = src[y][x]
            near = ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1))
            if outline and ch == "." and any(0 <= v < n and 0 <= u < n and src[v][u] != "." for v, u in near):
                ch = "k"
            if ch != ".":
                img.putpixel((x, y), ImageColor.getcolor(P.get(ch, P["k"]), "RGBA"))
    return img


big = render(BIG, [(9, 11, "w"), (9, 19, "w")], True)
small = render(SMALL, [(3, 9, "y"), (3, 10, "k")], False)
out = Path(__file__).resolve().parent.parent / "build"


def up(img, s):
    return img.resize((s, s), Image.NEAREST)


def soft(s):  # 非整数倍尺寸用面积平均
    return up(big, 32 * s).resize((s, s), Image.BOX)


icons = {16: small, 24: soft(24), 32: big, 48: soft(48),
         64: up(big, 64), 128: up(big, 128), 256: up(big, 256)}
icons[256].save(out / "pincers.ico", sizes=[(s, s) for s in icons],
                append_images=[i for s, i in icons.items() if s != 256])
up(big, 512).save(out / "icon.png")


def svg(img, name):
    px, n = img.load(), img.width
    rects = "".join(
        f'<rect x="{x}" y="{y}" width="1" height="1" fill="#{px[x, y][0]:02x}{px[x, y][1]:02x}{px[x, y][2]:02x}"/>'
        for y in range(n) for x in range(n) if px[x, y][3])
    (out / name).write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {n} {n}" width="512" height="512" shape-rendering="crispEdges">{rects}</svg>')


svg(big, "icon.svg")
svg(small, "icon-16.svg")  # 标题栏等小尺寸用
