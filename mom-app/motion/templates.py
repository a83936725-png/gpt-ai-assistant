"""易家做媽媽 固定動畫範本（Manim Community, MIT）。

版面、配色、字級和動畫節奏都固定在這裡；文字與數字只從內容檔（content/*.json）代入。
不要直接執行這個檔案：用 render.py，它會先檢查內容（欄位、字數、核准狀態）再交給 Manim。

三種範本：
  BigNumber  數字：一個大數字從 0 數上去，加上標題、單位、一句說明和來源
  Steps      流程：3–6 個步驟依序出現在一條時間軸上，可標出重點步驟
  Facts      知識：一個標題，2–4 個重點依序出現，最後是來源

畫面是 1080×1920 直式（IG／FB 限時動態、LINE 都能用）。
"""
import json
import os

from manim import (
    BOLD, DOWN, LEFT, ORIGIN, RIGHT, UP, Circle, Create, FadeIn, FadeOut, Line, RoundedRectangle, Scene, Text,
    ValueTracker, VGroup, Write, config, linear, smooth,
)

# ---- 固定的品牌樣式（跟 App 的 css/base.css 同一組顏色）----
C = {
    'bg': '#FAF7F4', 'surface': '#FFFFFF', 'text': '#2B2231', 'muted': '#6B6070',
    'primary': '#5A2873', 'primary_soft': '#F2E9F6', 'accent': '#EE8B6F', 'accent_ink': '#B0502F', 'rule': '#E7E0E9',
}
FONT = 'Noto Sans CJK TC'

config.pixel_width = 1080
config.pixel_height = 1920
config.frame_height = 16
config.frame_width = 9
config.frame_rate = 30
config.background_color = C['bg']

ITEM = json.loads(os.environ.get('MOTION_ITEM', '{}'))
DRAFT = os.environ.get('MOTION_DRAFT') == '1'


def t(s, size, color=C['text'], weight='NORMAL'):
    return Text(s, font=FONT, font_size=size, color=color, weight=BOLD if weight == 'BOLD' else 'NORMAL')


W = 7.6  # usable width inside the 0.7 side margins


def fit(m, maxw=W, maxh=None):
    """A slot never overflows: anything wider (or taller) than its slot is scaled down to fit."""
    if m.width > maxw:
        m.scale_to_fit_width(maxw)
    if maxh and m.height > maxh:
        m.scale_to_fit_height(maxh)
    return m


class Base(Scene):
    """共用的頁首（品牌名）、頁尾（來源）和草稿浮水印。"""

    def header(self):
        brand = t(ITEM.get('brand', '易家做媽媽'), 30, C['primary'], 'BOLD').to_edge(UP, buff=0.9).to_edge(LEFT, buff=0.7)
        bar = Line(LEFT * 3.8, RIGHT * 3.8, color=C['rule'], stroke_width=2).next_to(brand, DOWN, buff=0.35).align_to(brand, LEFT)
        self.add(brand, bar)
        if DRAFT:  # 還沒核准：右上角一個標籤，畫面中間一層淡淡的斜字，截圖也去不掉
            tag_text = t('草稿・未核准', 26, '#FFFFFF', 'BOLD')
            tag = RoundedRectangle(corner_radius=0.2, width=tag_text.width + 0.5, height=tag_text.height + 0.3, stroke_width=0,
                                   fill_color=C['accent_ink'], fill_opacity=1)
            tag_text.move_to(tag)
            VGroup(tag, tag_text).to_edge(UP, buff=0.8).to_edge(RIGHT, buff=0.7)
            mark = t('草稿・未核准', 90, C['accent_ink'], 'BOLD').rotate(0.5).set_opacity(0.10)
            self.add(mark)  # behind the content, so it never hides a number
            self.add_foreground_mobjects(tag, tag_text)

    def footer(self):
        src = ITEM.get('source', '')
        lines = VGroup(t(f'資料來源：{src}', 22, C['muted']))
        if ITEM.get('note'):
            lines.add(t(ITEM['note'], 22, C['muted']))
        fit(lines.arrange(DOWN, aligned_edge=LEFT, buff=0.15)).to_edge(DOWN, buff=0.9).to_edge(LEFT, buff=0.7)
        self.play(FadeIn(lines, shift=UP * 0.1), run_time=0.6)


class BigNumber(Base):
    def construct(self):
        self.header()
        title = fit(t(ITEM['title'], 54, C['text'], 'BOLD')).move_to(UP * 4.2)
        self.play(FadeIn(title, shift=UP * 0.15), run_time=0.7)
        target = ITEM['number']
        dec = 0 if float(target).is_integer() else 1
        tracker = ValueTracker(0)

        unit = t(ITEM['unit'], 72, C['primary'], 'BOLD')
        # one size for the whole count-up, chosen so the final number and its unit fit the width
        final = t(f'{target:,.{dec}f}', 300, C['primary'], 'BOLD')
        k = min(1.0, (W - 0.2) / (final.width + 0.25 + unit.width))
        size = 300 * k
        unit.scale(k)

        def num():  # the number and its unit stay centred together while the number grows
            n = t(f'{tracker.get_value():,.{dec}f}', size, C['primary'], 'BOLD')
            n.move_to(UP * 0.9 + LEFT * (unit.width + 0.25 * k) / 2)
            unit.next_to(n, RIGHT, buff=0.25 * k).align_to(n, DOWN).shift(UP * 0.35 * k)
            return n
        number = num()
        number.add_updater(lambda m: m.become(num()))
        self.add(number, unit)
        self.play(tracker.animate.set_value(target), run_time=1.8, rate_func=smooth)
        number.clear_updaters()
        ring = Circle(radius=0.12, color=C['accent'], fill_opacity=1).move_to([0, number.get_bottom()[1] - 0.8, 0])
        caption = fit(t(ITEM['caption'], 40, C['text'])).move_to([0, ring.get_y() - 0.75, 0])
        self.play(FadeIn(ring, scale=0.5), FadeIn(caption, shift=UP * 0.1), run_time=0.8)
        self.footer()
        self.wait(2.2)


class Steps(Base):
    def construct(self):
        self.header()
        title = fit(t(ITEM['title'], 54, C['text'], 'BOLD')).move_to(UP * 5.3)
        self.play(FadeIn(title, shift=UP * 0.15), run_time=0.7)
        steps = ITEM['steps']
        n = len(steps)
        top, bottom = 3.9, -4.6
        gap = (top - bottom) / max(n - 1, 1)
        x = -2.7
        axis = Line([x, top, 0], [x, bottom, 0], color=C['rule'], stroke_width=6)
        self.play(Create(axis), run_time=0.6, rate_func=linear)
        for i, s in enumerate(steps):
            y = top - i * gap
            key = s.get('highlight', False)
            dot = Circle(radius=0.2, color=C['accent'] if key else C['primary'], fill_opacity=1, stroke_width=0).move_to([x, y, 0])
            when = t(s['when'], 34, C['accent_ink'] if key else C['primary'], 'BOLD')
            what = t(s['what'], 32, C['text'])
            label = fit(VGroup(when, what).arrange(DOWN, aligned_edge=LEFT, buff=0.12), 5.6).next_to(dot, RIGHT, buff=0.45)
            if key:
                box = RoundedRectangle(corner_radius=0.18, width=label.width + 0.6, height=label.height + 0.4,
                                       stroke_width=0, fill_color=C['primary_soft'], fill_opacity=1).move_to(label)
                self.play(FadeIn(box), FadeIn(dot, scale=0.4), FadeIn(label, shift=LEFT * 0.15), run_time=0.6)
            else:
                self.play(FadeIn(dot, scale=0.4), FadeIn(label, shift=LEFT * 0.15), run_time=0.45)
            self.wait(0.25)
        self.footer()
        self.wait(2.2)


class Facts(Base):
    def construct(self):
        self.header()
        title = fit(t(ITEM['title'], 56, C['text'], 'BOLD')).move_to(UP * 4.9)
        sub = fit(t(ITEM['subtitle'], 34, C['muted'])).next_to(title, DOWN, buff=0.35) if ITEM.get('subtitle') else None
        self.play(FadeIn(title, shift=UP * 0.15), *( [FadeIn(sub)] if sub else []), run_time=0.7)
        cards = VGroup()
        for i, f in enumerate(ITEM['facts']):
            head = t(f['head'], 40, C['primary'], 'BOLD')
            body = t(f['body'], 32, C['text'])
            inner = fit(VGroup(head, body).arrange(DOWN, aligned_edge=LEFT, buff=0.2), W - 1.6)
            card = RoundedRectangle(corner_radius=0.25, width=7.6, height=inner.height + 0.8, stroke_color=C['rule'], stroke_width=2,
                                    fill_color=C['surface'], fill_opacity=1)
            num = t(str(i + 1), 36, C['accent_ink'], 'BOLD')
            inner.move_to(card).align_to(card, LEFT).shift(RIGHT * 1.1)
            num.move_to(card).align_to(card, LEFT).shift(RIGHT * 0.45)
            cards.add(VGroup(card, inner, num))
        cards.arrange(DOWN, buff=0.4).next_to(sub or title, DOWN, buff=0.7)
        room = (sub or title).get_bottom()[1] - 0.7 - (-5.7)  # down to just above the source lines
        if cards.height > room:
            cards.scale_to_fit_height(room).next_to(sub or title, DOWN, buff=0.7)
        for c in cards:
            self.play(FadeIn(c, shift=UP * 0.2), run_time=0.6)
            self.wait(0.9)
        self.footer()
        self.wait(2.2)
