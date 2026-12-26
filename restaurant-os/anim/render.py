"""產生動畫影片：把核准過的資料代入固定範本（templates.py）。

  python3 restaurant-os/anim/render.py restaurant-os/anim/data/2026-12-05.json            正式影片（要先核准）
  python3 restaurant-os/anim/render.py restaurant-os/anim/data/2026-12-05.json --draft    草稿（還沒核准也能看，畫面上有「草稿」浮水印）
  選項：--quality l|m|h（480p／720p／1080p，預設 m）  --only waterfall,why-prime

規則：
  1. 正式影片只用核准過的內容：核准紀錄裡的 SHA-256 要跟資料檔一模一樣，改過一個字就要重新核准。
  2. 產生前再對一次帳：瀑布圖加減要剛好等於淨利、每個金額照系統的格式寫出來要跟資料裡的字一樣。
  3. 範本裡沒有店家的文字或數字；每段影片右下角標出資料來源和核准人。
需要：pip install manim（MIT 授權）、系統有 Noto Sans CJK TC 字型、ffmpeg。
"""
import hashlib
import json
import os
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def fail(msg):
    print(msg, file=sys.stderr)
    sys.exit(1)


def money(v, fmt):
    return f"{fmt['prefix']}{int(v):,}".replace(",", fmt["group"])


def recheck(data):
    """產生影片前再對一次帳（跟 export.cjs 的對帳獨立，兩邊都要過）"""
    errs = []
    fmt = data["money"]
    for s in data["scenes"]:
        if s["template"] == "Waterfall":
            rows = s["rows"]
            start = next(r["value"] for r in rows if r["kind"] == "start")
            total = next(r["value"] for r in rows if r["kind"] == "total")
            minus = sum(r["value"] for r in rows if r["kind"] == "minus")
            if start - minus != total:
                errs.append(f"{s['id']}：{start} − {minus} ≠ {total}")
            for r in rows:
                if money(r["value"], fmt) != r["text"]:
                    errs.append(f"{s['id']}：{r['label']} 的數字 {r['value']} 跟顯示的「{r['text']}」不一致")
        if s["template"] == "Why" and not any(s["value"] in c for c in s.get("calc", [])):
            errs.append(f"{s['id']}：算式裡找不到 {s['value']}")
    if any(not c["ok"] for c in data.get("checks", [])):
        errs.append("匯出時的對帳有沒通過的項目")
    return errs


def main():
    argv = sys.argv[1:]
    files = [a for a in argv if a.endswith(".json")]
    if not files:
        fail(__doc__)
    path = Path(files[0]).resolve()
    draft = "--draft" in argv
    quality = argv[argv.index("--quality") + 1] if "--quality" in argv else "m"
    only = set(argv[argv.index("--only") + 1].split(",")) if "--only" in argv else None

    body = path.read_bytes()
    data = json.loads(body.decode("utf-8"))
    if data.get("format") != "restaurant-os/anim@1":
        fail("這不是 export.cjs 產生的動畫資料檔")
    errs = recheck(data)
    if errs:
        fail("數字對不上，不產生影片：\n  " + "\n  ".join(errs))

    ap = path.with_name(path.stem + ".approval.json")
    approval = json.loads(ap.read_text("utf-8")) if ap.exists() else None
    sha = hashlib.sha256(body).hexdigest()
    approved = bool(approval and approval.get("sha256") == sha)
    if not approved and not draft:
        why = "還沒核准" if not approval else "資料檔在核准之後被改過（內容跟核准時不同）"
        fail(f"{why}，不能產生正式影片。\n先看過內容再核准：node restaurant-os/anim/approve.cjs {files[0]} --by 你的名字\n或先看草稿：加上 --draft")

    src = data["source"]
    who = f"已核准：{approval['by']}・{approval['at'][:10]}" if approved else "草稿・尚未核准"
    stamp = f"{src['store']}・{src['from']}・{src['date']} {src['time']}・{who}"
    meta = {"fmt": data["money"], "stamp": stamp, "watermark": None if approved else "草稿・未核准"}

    from manim import config, tempconfig  # 放在檢查之後：沒核准就不用載入 Manim
    sys.path.insert(0, str(HERE))
    from templates import TEMPLATES

    size = {"l": (854, 480, 15), "m": (1280, 720, 30), "h": (1920, 1080, 30)}[quality]
    kind = "final" if approved else "draft"
    out = HERE / "out" / kind
    cache = HERE / "out" / ".cache"
    out.mkdir(parents=True, exist_ok=True)
    made = []
    for s in data["scenes"]:
        if only and s["id"] not in only:
            continue
        cls = TEMPLATES[s["template"]]
        name = f"{src['date']}-{s['id']}"
        opts = {
            "pixel_width": size[0], "pixel_height": size[1], "frame_rate": size[2],
            "media_dir": str(cache), "video_dir": str(cache / "video"), "partial_movie_dir": str(cache / "partial" / name),
            "images_dir": str(cache / "img"), "output_file": name, "disable_caching": True, "verbosity": "WARNING",
            "progress_bar": "none",
        }
        with tempconfig(opts):
            scene = type(f"{cls.__name__}_{s['id'].replace('-', '_')}", (cls,), {"data": s, "meta": meta})()
            scene.render()
            mp4 = Path(scene.renderer.file_writer.movie_file_path)
        dst = out / f"{name}.mp4"
        shutil.copyfile(mp4, dst)
        made.append(dst)
        print(f"  {kind}：{dst.relative_to(Path.cwd()) if dst.is_relative_to(Path.cwd()) else dst}（{dst.stat().st_size // 1024} KB）")
    print(f"完成 {len(made)} 段{'正式影片' if approved else '草稿'}")


if __name__ == "__main__":
    main()
