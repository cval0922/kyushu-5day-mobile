#!/usr/bin/env python3
"""Download Commons photos referenced by index.html, convert to WebP, and localize URLs."""
from __future__ import annotations
import hashlib, html, io, re, sys, time
from pathlib import Path
from urllib.parse import urlparse, unquote, quote
import requests
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
HTML_FILE = ROOT / "index.html"
OUT = ROOT / "assets" / "photos"
OUT.mkdir(parents=True, exist_ok=True)
text = HTML_FILE.read_text(encoding="utf-8")
srcs = re.findall(r'\bsrc=["\']([^"\']+)["\']', text, flags=re.I)
urls = []
for raw in srcs:
    u = html.unescape(raw)
    if "commons.wikimedia.org/wiki/Special:FilePath/" in u:
        if u not in urls: urls.append(u)
print(f"Found {len(urls)} unique Wikimedia image URLs")
session = requests.Session()
session.headers.update({"User-Agent":"KyushuTravelPWA/1.0 (personal travel handbook; contact: repository owner)"})
converted = {}
attributions = []
failed = []
for index, source in enumerate(urls, 1):
    parsed = urlparse(source)
    filename = unquote(parsed.path.split("/Special:FilePath/",1)[-1])
    filename = filename.split("/")[-1]
    if not filename:
        failed.append((source,"missing filename")); continue
    key = filename.lower()
    target_name = hashlib.sha1(key.encode("utf-8")).hexdigest()[:16] + ".webp"
    target = OUT / target_name
    if not target.exists():
        fetch_url = "https://commons.wikimedia.org/wiki/Special:FilePath/" + quote(filename) + "?width=1400"
        try:
            response = session.get(fetch_url, timeout=60)
            response.raise_for_status()
            image = Image.open(io.BytesIO(response.content))
            image = ImageOps.exif_transpose(image)
            if image.width > 1400:
                height = round(image.height * 1400 / image.width)
                image = image.resize((1400,height),Image.Resampling.LANCZOS)
            if image.mode not in ("RGB","RGBA"):
                image = image.convert("RGBA" if "transparency" in image.info else "RGB")
            image.save(target, "WEBP", quality=82, method=6)
        except Exception as exc:
            failed.append((source,str(exc)))
            print(f"[WARN] {filename}: {exc}")
            continue
    converted[source] = "assets/photos/" + target_name
    attributions.append(f"- [{filename}](https://commons.wikimedia.org/wiki/File:{quote(filename)}) → `{target_name}` (請以原始 Commons 檔案頁所列授權與作者資訊為準)")
for source, local in converted.items():
    text = text.replace(source, local)
HTML_FILE.write_text(text, encoding="utf-8")
(OUT / "ATTRIBUTION.md").write_text(
    "# 九州行程照片來源與授權\n\n以下照片由 Wikimedia Commons 下載並轉為 WebP。各檔案的作者、授權條款與署名要求請以原始檔案頁為準。\n\n" +
    "\n".join(dict.fromkeys(attributions)) + "\n\n"
    + ("## 下載失敗、仍保留原始外部來源\n" + "\n".join(f"- {u}: {e}" for u,e in failed) if failed else "所有圖片來源均已成功轉換。"),
    encoding="utf-8"
)
print(f"Converted {len(converted)} image URL variants; {len(set(converted.values()))} unique WebP files; {len(failed)} failed.")
if not converted:
    print("No images were localized; keeping remote image URLs.")
