"""動畫範本（Manim，MIT 授權）：固定的版面與動態，文字和數字全部從核准過的資料檔代入。

這個檔案裡不寫任何店家的文字或數字：標題、項目名稱、金額、說明，都來自 export.cjs 產生、
approve.cjs 核准的 JSON。要換內容就重新匯出、重新核准，不改這個檔。

三種範本：
  Waterfall  數字：一段段扣到淨利的瀑布圖，金額從 0 數上去
  Flow       流程：一個點沿著步驟走，每到一步亮起來、顯示件數
  Why        知識：一個數字從哪些數字來、怎麼算、代表什麼
"""
from manim import (BOLD, DOWN, LEFT, RIGHT, UP, AnimationGroup, Arrow, Create, DashedLine, Dot, FadeIn, FadeOut,
                   GrowFromEdge, LaggedStart, Line, RoundedRectangle, Scene, Text, ValueTracker, VGroup, VMobject,
                   always_redraw, linear, smooth)
import numpy as np

# ---- 版面常數（跟系統深色模式同一組顏色） ----
FONT = "Noto Sans CJK TC"
BG = "#141110"
SF = "#1e1917"
SF2 = "#2a2321"
LINE = "#352d2a"
INK = "#f4efec"
MUTE = "#ab9f99"
RED = "#ff6b5e"
GREEN = "#6cc58f"
AMBER = "#f0b44c"
FC = "#3a312e"
W = 14.222  # 畫面寬（Manim 單位）
H = 8.0


def txt(s, size=24, color=INK, bold=False):
    return Text(str(s), font=FONT, font_size=size, color=color, weight=BOLD if bold else "NORMAL")


def fit(m, maxw):
    if m.width > maxw:
        m.scale_to_fit_width(maxw)
    return m


def money(v, fmt):
    """跟系統的 OS.money 同一個寫法：NT$ + 千分位（負數是 NT$-1,234）"""
    return f"{fmt['prefix']}{int(v):,}".replace(",", fmt["group"])


class Base(Scene):
    data = None     # 這一段的資料（render.py 放進來）
    meta = None     # {source, fmt, stamp, watermark}

    def setup(self):
        self.camera.background_color = BG

    def header(self, title, subtitle=None, kind=None, note=None):
        g = VGroup()
        t = fit(txt(title, 40, INK, True), W - 1.6)
        t.to_corner(UP + LEFT, buff=0.55)
        g.add(t)
        if kind:
            k = txt(kind, 18, RED, True)
            box = RoundedRectangle(corner_radius=0.12, width=k.width + 0.36, height=k.height + 0.22, stroke_width=1.5, stroke_color=RED, fill_opacity=0)
            box.move_to(k)
            tag = VGroup(box, k).next_to(t, RIGHT, buff=0.3).align_to(t, DOWN).shift(UP * 0.04)
            g.add(tag)
        if subtitle:
            s = fit(txt(subtitle, 22, MUTE), W - 1.6).next_to(t, DOWN, buff=0.18).align_to(t, LEFT)
            g.add(s)
        if note:  # 附註（例如今天還沒日結）：放在標題區，不跟底下的內容擠
            n = fit(txt(note, 17, AMBER), W - 1.6).next_to(g, DOWN, buff=0.14).align_to(t, LEFT)
            g.add(n)
        return g

    def stamp(self):
        """右下角：資料來源與核准紀錄，每一段影片都看得到數字是哪來的、誰核准的"""
        s = fit(txt(self.meta["stamp"], 14, MUTE), W - 1.2)
        s.to_corner(DOWN + RIGHT, buff=0.3)
        return s

    def watermark(self):
        if not self.meta.get("watermark"):
            return None
        w = txt(self.meta["watermark"], 96, RED, True).set_opacity(0.18).rotate(0.35)
        return w

    def intro(self, head):
        self.play(LaggedStart(*[FadeIn(m, shift=DOWN * 0.15) for m in head], lag_ratio=0.25), run_time=1.0)
        self.add(self.stamp())
        wm = self.watermark()
        if wm:
            self.add(wm)
            self.add_foreground_mobject(wm)


class Waterfall(Base):
    def construct(self):
        d, fmt = self.data, self.meta["fmt"]
        rows = d["rows"]
        self.intro(self.header(d["title"], d.get("subtitle"), d.get("kind"), d.get("note")))

        # 每一列的區間 [lo, hi]
        run = 0
        spans = []
        for r in rows:
            v = r["value"]
            if r["kind"] == "start":
                run = v
                spans.append((0, v))
            elif r["kind"] == "minus":
                spans.append((run - v, run))
                run -= v
            else:  # sub / total：從 0 畫到目前剩下的
                spans.append((min(0, v), max(0, v)))
        lo = min(0, min(a for a, _ in spans))
        hi = max(b for _, b in spans)
        X0, X1 = -2.3, 3.75          # 長條區
        VX = 6.55                     # 金額靠右
        LX = -6.55                    # 名稱靠左
        top, step = (1.62 if d.get("note") else 1.9), 0.6

        def px(v):
            return X0 + (v - lo) / (hi - lo) * (X1 - X0)

        if lo < 0:  # 虧損：0 的位置畫一條線
            zl = DashedLine([px(0), top + 0.35, 0], [px(0), top - step * (len(rows) - 1) - 0.35, 0], color=MUTE, stroke_width=1.5, dash_length=0.08)
            self.play(Create(zl), run_time=0.4)

        prev = None
        net_row = None
        for i, r in enumerate(rows):
            y = top - i * step
            a, b = spans[i]
            k = r["kind"]
            color = {"start": INK, "minus": RED, "sub": MUTE, "total": GREEN if r["value"] >= 0 else RED}[k]
            name = txt(r["label"], 22, INK, k in ("start", "total"))
            name.move_to([LX + name.width / 2, y + 0.1, 0])
            sub = fit(txt(r["sub"], 14, MUTE), 3.7)
            sub.move_to([LX + sub.width / 2, y - 0.16, 0])
            track = Line([X0, y, 0], [X1, y, 0], color=SF2, stroke_width=2)
            bar = RoundedRectangle(corner_radius=0.07, width=max(0.04, px(b) - px(a)), height=0.3, fill_color=color, fill_opacity=0.9 if k != "sub" else 0.55, stroke_width=0)
            bar.move_to([(px(a) + px(b)) / 2, y, 0])
            edge = RIGHT if (k == "minus" or (k == "total" and r["value"] < 0)) else LEFT
            sign = r.get("sign", "")
            mark = txt(sign, 22, MUTE).move_to([X0 - 0.35, y, 0]) if sign else VMobject()

            tr = ValueTracker(0)
            target = r["value"]

            def make(tr=tr, y=y, k=k):
                t = txt(money(round(tr.get_value()), fmt), 26, INK, k in ("start", "total"))
                return t.move_to([VX - t.width / 2, y, 0])

            num = always_redraw(make)
            anims = [FadeIn(name, shift=RIGHT * 0.12), FadeIn(sub), FadeIn(track), FadeIn(mark), GrowFromEdge(bar, edge), tr.animate.set_value(target)]
            if prev is not None and k == "minus":
                # 從上一段的左端往下接一條虛線：扣的錢從剩下的地方扣
                pa = prev
                link = DashedLine([pa, y + step - 0.17, 0], [pa, y + 0.17, 0], color=MUTE, stroke_width=1.2, dash_length=0.05)
                anims.append(Create(link))
            self.add(num)
            self.play(*anims, run_time=0.95 if k != "total" else 1.3, rate_func=smooth)
            self.remove(num)
            final = txt(r["text"], 26, INK, k in ("start", "total"))
            final.move_to([VX - final.width / 2, y, 0])
            self.add(final)
            prev = px(a)
            if k == "total":
                net_row = VGroup(name, bar, final)
            self.wait(0.15)

        if net_row is not None:
            box = RoundedRectangle(corner_radius=0.12, width=W - 1.0, height=0.62, stroke_color=GREEN if rows[-1]["value"] >= 0 else RED, stroke_width=2.5, fill_opacity=0)
            box.move_to([0, net_row.get_center()[1], 0])
            self.play(Create(box), run_time=0.6)
        if d.get("foot"):
            foot = fit(txt(d["foot"], 22, INK), W - 1.4).move_to([0, top - step * (len(rows) - 1) - 0.62, 0])
            self.play(FadeIn(foot, shift=UP * 0.15), run_time=0.7)
        self.wait(2.2)


class Flow(Base):
    def construct(self):
        d = self.data
        steps = d["steps"]
        self.intro(self.header(d["title"], d.get("subtitle"), d.get("kind")))
        n = len(steps)
        cols = 3
        cw, ch, gap = 3.9, 1.75, 0.62
        xs = [-(cw + gap), 0, cw + gap]
        ys = [0.95, -1.55]
        cards = []
        pos = []
        for i, s in enumerate(steps):
            r, c = divmod(i, cols)
            if r % 2 == 1:
                c = cols - 1 - c  # 第二排從右往左走（蛇形）
            x, y = xs[c], ys[r]
            pos.append(np.array([x, y, 0]))
            box = RoundedRectangle(corner_radius=0.16, width=cw, height=ch, fill_color=SF, fill_opacity=1, stroke_color=LINE, stroke_width=2)
            box.move_to([x, y, 0])
            num = txt(str(i + 1), 18, MUTE, True)
            num.move_to([x - cw / 2 + 0.32, y + ch / 2 - 0.3, 0])
            label = fit(txt(s["label"], 24, INK, True), cw - 1.0)
            label.move_to([x - cw / 2 + 0.6 + label.width / 2, y + ch / 2 - 0.32, 0])
            value = fit(txt(s["value"], 40, INK, True), cw - 0.5)
            value.move_to([x, y - 0.05, 0])
            note = fit(txt(s["note"], 16, MUTE), cw - 0.35)
            note.move_to([x, y - ch / 2 + 0.3, 0])
            cards.append((box, num, label, value, note))

        # 先把空的卡片和箭頭畫出來
        arrows = []
        for i in range(n - 1):
            a, b = pos[i], pos[i + 1]
            if abs(a[1] - b[1]) < 0.01:
                dirn = 1 if b[0] > a[0] else -1
                st = a + np.array([dirn * cw / 2, 0, 0])
                en = b - np.array([dirn * cw / 2, 0, 0])
            else:
                st = a + np.array([0, -ch / 2, 0])
                en = b + np.array([0, ch / 2, 0])
            arrows.append(Arrow(st, en, buff=0.06, color=FC, stroke_width=4, max_tip_length_to_length_ratio=0.35, tip_length=0.18))
        self.play(LaggedStart(*[AnimationGroup(FadeIn(c[0]), FadeIn(c[1]), FadeIn(c[2])) for c in cards], lag_ratio=0.12), run_time=1.2)
        self.play(LaggedStart(*[Create(a) for a in arrows], lag_ratio=0.1), run_time=0.6)

        dot = Dot(pos[0] + np.array([-cw / 2 - 0.25, 0, 0]), radius=0.1, color=RED)
        self.play(FadeIn(dot, scale=0.5), run_time=0.3)
        for i, c in enumerate(cards):
            box, num, label, value, note = c
            target = box.get_corner(UP + LEFT) + np.array([0.32, -0.3, 0])  # 停在步驟編號上
            self.play(dot.animate.move_to(target), run_time=0.45, rate_func=smooth)
            self.play(box.animate.set_stroke(RED, 3), num.animate.set_color(RED), FadeIn(value, scale=1.25), run_time=0.45)
            self.play(FadeIn(note, shift=UP * 0.08), arrows[i].animate.set_color(MUTE) if i < len(arrows) else FadeIn(VMobject()), run_time=0.35)
            self.play(box.animate.set_stroke(LINE, 2), num.animate.set_color(MUTE), run_time=0.2)
        self.play(FadeOut(dot), run_time=0.3)
        if d.get("foot"):
            foot = fit(txt(d["foot"], 20, INK), W - 1.4).move_to([0, -3.1, 0])
            self.play(FadeIn(foot, shift=UP * 0.15), run_time=0.6)
        self.wait(2.2)


class Why(Base):
    def construct(self):
        d = self.data
        self.intro(self.header(d["title"], None, d.get("kind")))
        # 中間偏右：這個數字
        big = txt(d["value"], 88, INK, True)
        big.move_to([2.6, 1.35, 0])
        ring = RoundedRectangle(corner_radius=0.25, width=max(big.width + 0.9, 3.6), height=big.height + 0.7, stroke_color=RED, stroke_width=3, fill_color=SF, fill_opacity=1)
        ring.move_to(big)
        # 左邊：它從哪些數字來
        src = d.get("from", [])
        cards = VGroup()
        gap, hh = (1.1, 0.86) if len(src) <= 3 else (1.0, 0.82) if len(src) == 4 else (0.84, 0.72)
        ys = np.linspace(1.75, 1.75 - gap * (len(src) - 1), len(src)) if src else []
        for s, y in zip(src, ys):
            box = RoundedRectangle(corner_radius=0.12, width=3.7, height=hh, fill_color=SF, fill_opacity=1, stroke_color=LINE, stroke_width=1.5)
            box.move_to([-4.6, y, 0])
            lab = fit(txt(s["label"], 17, MUTE), 3.3).move_to([-4.6, y + hh * 0.21, 0])
            val = fit(txt(s["value"], 26, INK, True), 3.3).move_to([-4.6, y - hh * 0.19, 0])
            cards.add(VGroup(box, lab, val))
        arrows = VGroup(*[Arrow(c[0].get_right(), ring.get_left(), buff=0.12, color=FC, stroke_width=3, tip_length=0.16) for c in cards])
        self.play(LaggedStart(*[FadeIn(c, shift=RIGHT * 0.2) for c in cards], lag_ratio=0.2), run_time=1.0)
        self.play(LaggedStart(*[Create(a) for a in arrows], lag_ratio=0.15), run_time=0.8)
        self.play(FadeIn(ring), FadeIn(big, scale=0.7), arrows.animate.set_color(MUTE), run_time=0.8)
        # 下面：怎麼算（一行一行出來）
        lines = VGroup()
        calc = d.get("calc", [])
        size, dy, y0 = (24, 0.58, -0.5) if len(calc) <= 3 else (21, 0.5, -0.3)
        y = y0
        for c in calc:
            t = fit(txt(c, size, INK), 8.3)
            t.move_to([-1.75 + t.width / 2, y, 0])
            lines.add(t)
            y -= dy
        if len(lines):
            bar = Line([-2.05, y0 + 0.22, 0], [-2.05, y + 0.36, 0], color=RED, stroke_width=4)
            self.play(Create(bar), run_time=0.3)
            for t in lines:
                self.play(FadeIn(t, shift=RIGHT * 0.15), run_time=0.55)
                self.wait(0.25)
        # 最下面：代表什麼
        for w in d.get("why", []):
            t = fit(txt(w, 22, INK), W - 2.0)
            box = RoundedRectangle(corner_radius=0.14, width=t.width + 0.7, height=t.height + 0.42, fill_color=SF2, fill_opacity=1, stroke_width=0)
            g = VGroup(box, t.move_to(box)).move_to([0, -2.95, 0])
            accent = Line(box.get_corner(UP + LEFT) + np.array([0.06, -0.1, 0]), box.get_corner(DOWN + LEFT) + np.array([0.06, 0.1, 0]), color=AMBER, stroke_width=5)
            self.play(FadeIn(g, shift=UP * 0.15), Create(accent), run_time=0.7)
        self.wait(2.4)


TEMPLATES = {"Waterfall": Waterfall, "Flow": Flow, "Why": Why}
