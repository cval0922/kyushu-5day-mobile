#!/usr/bin/env python3
"""Localize Wikimedia Commons photos as WebP; use Commons search when legacy filenames are missing."""
from __future__ import annotations
import hashlib, html, io, re
from pathlib import Path
from urllib.parse import urlparse, unquote, quote
import requests
from PIL import Image, ImageOps
from html.parser import HTMLParser

ROOT=Path(__file__).resolve().parents[1]
HTML_FILE=ROOT/"index.html"
OUT=ROOT/"assets"/"photos"
OUT.mkdir(parents=True,exist_ok=True)
ATTR=OUT/"ATTRIBUTION.md"
text=HTML_FILE.read_text(encoding="utf-8")
srcs=re.findall(r'\bsrc=["\']([^"\']+)["\']',text,flags=re.I)
urls=[]
for raw in srcs:
    u=html.unescape(raw)
    if "commons.wikimedia.org/wiki/Special:FilePath/" in u and u not in urls:
        urls.append(u)
print(f"Found {len(urls)} remaining Wikimedia image URLs")
session=requests.Session()
session.headers.update({"User-Agent":"KyushuTravelPWA/1.1 (personal travel handbook; contact repository owner)"})
converted={}
failed=[]
new_attr=[]
old_attr=[]
if ATTR.exists():
    old_text=ATTR.read_text(encoding="utf-8")
    old_attr=[line for line in old_text.splitlines() if line.startswith("- [")]
def safe_text(value):
    return re.sub(r"<[^>]+>","",html.unescape(str(value or ""))).strip()
def get_commons_image(filename):
    # Try exact file path first.
    direct="https://commons.wikimedia.org/wiki/Special:FilePath/"+quote(filename)+"?width=1400"
    try:
        r=session.get(direct,timeout=45); r.raise_for_status()
        return r.content, filename, None
    except Exception as direct_error:
        # Legacy gallery filenames may not exist. Search Commons by the meaningful title.
        terms=re.sub(r"[_\-.]+"," ",Path(filename).stem)
        terms=re.sub(r"\b(01|2010|2015|2016|2019|japan|miyazaki)\b"," ",terms,flags=re.I)
        tokens=[t.lower() for t in terms.split() if len(t)>2]
        if len(tokens)<2:
            raise RuntimeError("Search terms too broad; avoid an unrelated replacement image")
        params={"action":"query","list":"search","srnamespace":6,"srsearch":terms,"srlimit":5,"format":"json"}
        data=session.get("https://commons.wikimedia.org/w/api.php",params=params,timeout=45).json()
        candidates=data.get("query",{}).get("search",[])
        for candidate in candidates:
            title=candidate.get("title","")
            info_params={"action":"query","titles":title,"prop":"imageinfo","iiprop":"url|extmetadata","iiurlwidth":1400,"format":"json"}
            payload=session.get("https://commons.wikimedia.org/w/api.php",params=info_params,timeout=45).json()
            pages=payload.get("query",{}).get("pages",{})
            for page in pages.values():
                infos=page.get("imageinfo",[])
                if not infos: continue
                info=infos[0]
                thumb=info.get("thumburl") or info.get("url")
                if not thumb: continue
                image_response=session.get(thumb,timeout=45); image_response.raise_for_status()
                meta=info.get("extmetadata",{})
                artist=safe_text(meta.get("Artist",{}).get("value",""))
                license_name=safe_text(meta.get("LicenseShortName",{}).get("value",""))
                license_url=safe_text(meta.get("LicenseUrl",{}).get("value",""))
                credit=safe_text(meta.get("Credit",{}).get("value",""))
                return image_response.content,title,{"artist":artist,"license":license_name,"license_url":license_url,"credit":credit}
        raise RuntimeError(f"Direct file not found; Commons search had no usable result: {direct_error}")
for source in urls:
    parsed=urlparse(source)
    filename=unquote(parsed.path.split("/Special:FilePath/",1)[-1]).split("/")[-1]
    if not filename:
        failed.append((source,"missing filename")); continue
    key=filename.lower()
    target_name=hashlib.sha1(key.encode("utf-8")).hexdigest()[:16]+".webp"
    target=OUT/target_name
    try:
        metadata=None
        if not target.exists():
            raw,actual_title,metadata=get_commons_image(filename)
            image=ImageOps.exif_transpose(Image.open(io.BytesIO(raw)))
            if image.width>1400:
                h=round(image.height*1400/image.width)
                image=image.resize((1400,h),Image.Resampling.LANCZOS)
            if image.mode not in ("RGB","RGBA"):
                image=image.convert("RGBA" if "transparency" in image.info else "RGB")
            image.save(target,"WEBP",quality=82,method=6)
        else:
            actual_title=filename
        converted[source]="assets/photos/"+target_name
        title=actual_title.replace("File:","")
        commons_link="https://commons.wikimedia.org/wiki/"+quote(title.replace(" ","_"),safe=":/()")
        if metadata:
            new_attr.append(f"- [{title}]({commons_link}) → `{target_name}`; 作者：{metadata['artist'] or '請見原始頁'}；授權：{metadata['license'] or '請見原始頁'} {metadata['license_url'] or ''}; {metadata['credit']}")
        else:
            new_attr.append(f"- [{filename}]({commons_link}) → `{target_name}` (請以原始 Commons 檔案頁所列授權與作者資訊為準)")
        print(f"[OK] {filename} -> {target_name} ({title})")
    except Exception as exc:
        failed.append((source,str(exc)))
        print(f"[WARN] {filename}: {exc}")
for source,local in converted.items():
    text=text.replace(source,local)
HTML_FILE.write_text(text,encoding="utf-8")
all_attr=list(dict.fromkeys(old_attr+new_attr))
report=["# 九州行程照片來源與授權","","已下載並轉為 WebP 的景點照片。各圖作者與授權資訊依 Commons 原始檔案頁為準。",""]+all_attr
if failed:
    report += ["","## 尚未成功本地化、保留原始外部圖片網址",""]+[f"- {u}: {err}" for u,err in failed]
else:
    report += ["","目前 HTML 中沒有剩餘的 Wikimedia Special:FilePath 圖片網址。"]
ATTR.write_text("\n".join(report)+"\n",encoding="utf-8")
print(f"Localized {len(converted)} URL variants; {len(set(converted.values()))} new/used WebP targets; {len(failed)} failed.")

# Generate raster PWA icons so Android/Chrome and iOS have standard install icons.
from PIL import ImageDraw
for size in (192,512):
    icon=Image.new("RGB",(size,size),(27,54,93))
    draw=ImageDraw.Draw(icon)
    draw.ellipse((size*.15,size*.15,size*.85,size*.85),fill=(250,247,242))
    draw.polygon([(size*.5,size*.22),(size*.73,size*.59),(size*.27,size*.59)],fill=(200,75,49))
    draw.rectangle((size*.18,size*.63,size*.82,size*.70),fill=(45,90,39))
    draw.ellipse((size*.44,size*.47,size*.56,size*.59),fill=(197,155,39))
    draw.text((size*.5,size*.79),"九州5日",fill=(27,54,93),anchor="mm",stroke_width=max(1,size//180))
    icon.save(ROOT/"assets"/f"icon-{size}.png",format="PNG",optimize=True)
print("Generated PWA icons: 192px and 512px")

# Vendor Tailwind's browser build locally so the layout still renders offline.
vendor=ROOT/"assets"/"vendor"
vendor.mkdir(parents=True,exist_ok=True)
tailwind_file=vendor/"tailwindcss.js"
if not tailwind_file.exists():
    try:
        response=session.get("https://cdn.tailwindcss.com",timeout=60)
        response.raise_for_status()
        tailwind_file.write_bytes(response.content)
        print(f"Downloaded local Tailwind runtime ({len(response.content)} bytes)")
    except Exception as exc:
        print(f"[WARN] Could not vendor Tailwind runtime: {exc}")
text=HTML_FILE.read_text(encoding="utf-8")
text=text.replace('<script src="https://cdn.tailwindcss.com"></script>','<script src="./assets/vendor/tailwindcss.js"></script>')
text=re.sub(r'<link[^>]+fonts\.googleapis\.com[^>]*>','',text,flags=re.I)
HTML_FILE.write_text(text,encoding="utf-8")
