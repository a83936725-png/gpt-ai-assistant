"""把內容檔代入固定範本，輸出 MP4（和一張封面 PNG）。

  python render.py content/prenatal-14.json            # 已核准：輸出正式版
  python render.py content/*.json --draft              # 還沒核准也可以先看，但畫面會有「草稿・未核准」浮水印
  python render.py content/*.json --check              # 只檢查內容，不輸出

規則（擋下來就不輸出）：
  - 正式版一定要有 approved.by（核准人）和 approved.date（YYYY-MM-DD），以及 source（資料來源）。
  - 每個欄位有字數上限：範本的版面是固定的，超過就擋下來請改短（在上限內，字太長的那一格會自動縮小，不會超出畫面）。
  - 數字一定要是數字；步驟 3–6 個、重點 2–4 個。
  - 不能出現療效或保證類字眼（食品安全衛生管理法第 28 條）。
輸出在 out/（不進版本控制）。
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / 'out'
TEMPLATES = {'number': 'BigNumber', 'steps': 'Steps', 'facts': 'Facts'}
BANNED = re.compile(r'療效|治癒|根治|治療|藥效|保證|神效|百分之百|100%有效|改善體質|增強免疫')
LIMITS = {'title': 12, 'subtitle': 16, 'caption': 16, 'unit': 3, 'source': 24, 'note': 24, 'when': 8, 'what': 13, 'head': 10, 'body': 16}


def width(s):
    """字數：中文、全形算 1，英數算 0.5。"""
    return sum(1 if ord(ch) > 0x2E7F else 0.5 for ch in str(s))


def check(item, draft):
    errs = []
    kind = item.get('template')
    if kind not in TEMPLATES:
        return [f'template 要是 {", ".join(TEMPLATES)} 其中一個']
    if not item.get('source'):
        errs.append('缺少 source（資料來源）')
    ap = item.get('approved') or {}
    if not draft:
        if not ap.get('by') or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(ap.get('date', ''))):
            errs.append('還沒核准：請填 approved.by 和 approved.date（YYYY-MM-DD），或用 --draft 先看草稿')

    def field(key, value, where=''):
        if value is None:
            return
        if width(value) > LIMITS[key]:
            errs.append(f'{where}{key} 太長（{width(value):g} 字，上限 {LIMITS[key]}）：{value}')
        if BANNED.search(str(value)):
            errs.append(f'{where}{key} 有療效或保證類字眼：{value}')

    for k in ('title', 'subtitle', 'caption', 'unit', 'source', 'note'):
        field(k, item.get(k))
    if not item.get('title'):
        errs.append('缺少 title')
    if kind == 'number':
        if not isinstance(item.get('number'), (int, float)) or isinstance(item.get('number'), bool) or item['number'] < 0:
            errs.append('number 要是 0 以上的數字')
        for k in ('unit', 'caption'):
            if not item.get(k):
                errs.append(f'缺少 {k}')
    if kind == 'steps':
        steps = item.get('steps') or []
        if not 3 <= len(steps) <= 6:
            errs.append(f'steps 要 3–6 個（現在 {len(steps)} 個）')
        for i, s in enumerate(steps, 1):
            for k in ('when', 'what'):
                if not s.get(k):
                    errs.append(f'第 {i} 步缺少 {k}')
                field(k, s.get(k), f'第 {i} 步 ')
    if kind == 'facts':
        facts = item.get('facts') or []
        if not 2 <= len(facts) <= 4:
            errs.append(f'facts 要 2–4 個（現在 {len(facts)} 個）')
        for i, f in enumerate(facts, 1):
            for k in ('head', 'body'):
                if not f.get(k):
                    errs.append(f'第 {i} 個重點缺少 {k}')
                field(k, f.get(k), f'第 {i} 個重點 ')
    return errs


def render(path, item, draft, quality):
    name = Path(path).stem + ('-草稿' if draft and not (item.get('approved') or {}).get('by') else '')
    env = {**os.environ, 'MOTION_ITEM': json.dumps(item, ensure_ascii=False), 'MOTION_DRAFT': '1' if draft and not (item.get('approved') or {}).get('by') else '0'}
    media = OUT / '.media'
    cmd = [sys.executable, '-m', 'manim', 'render', f'-q{quality}', '--disable_caching', '--progress_bar', 'none', '--media_dir', str(media),
           '-o', name, str(HERE / 'templates.py'), TEMPLATES[item['template']]]
    subprocess.run(cmd, env=env, check=True, cwd=HERE, stdout=subprocess.DEVNULL)
    found = next(media.rglob(f'{name}.mp4'))
    OUT.mkdir(exist_ok=True)
    mp4 = OUT / f'{name}.mp4'
    shutil.move(str(found), mp4)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-sseof', '-0.5', '-i', str(mp4), '-frames:v', '1', str(OUT / f'{name}.png')], check=True)
    return mp4


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('files', nargs='+')
    ap.add_argument('--draft', action='store_true', help='還沒核准的也輸出，加上草稿浮水印')
    ap.add_argument('--check', action='store_true', help='只檢查，不輸出')
    ap.add_argument('--quality', default='h', choices=['l', 'm', 'h'], help='l 快速預覽／h 正式（1080×1920）')
    a = ap.parse_args()
    bad = 0
    for f in a.files:
        item = json.loads(Path(f).read_text(encoding='utf-8'))
        errs = check(item, a.draft)
        if errs:
            bad += 1
            print(f'✗ {f}'); [print(f'    {e}') for e in errs]
            continue
        if a.check:
            print(f'✓ {f}'); continue
        print(f'✓ {f} → {render(f, item, a.draft, a.quality)}')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
