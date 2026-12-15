#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
构建「词间 · 雅思词汇真经」在线/离线统一增强数据包、CI 校验门禁与可分发离线 ZIP (build-offline.py)。

功能：
1. 调用 scripts/enrich-lexicon.py 生成全书 22 章 · 3,623 词增强词库与四维知识图谱：
   - 生成 app/lexicon-data.json   （供 HTTP/HTTPS 在线模式高速 fetch）
   - 生成 app/offline-data.js     （供 file:// 双击直开及本地离线模式加载 window.CIJIAN_OFFLINE_DATA）
   - 同步 app/phrases.json        （与 collocations[0] 保持 100% 一致）
2. 生成 app/zh-audio-manifest.js  （精简中文云扬音频与均衡美音清单，运行时无损还原 window.CijianChineseAudioManifest）
3. 单一真相源同步 vocabulary-data.js（同步 22 章标题、精校美式 IPA、英美双拼写 alt、chapter-review 词性释义 senses、
   含 image-versions.json ?v=N 缓存戳的全量 images 映射、以及 app/personal-edits.js 个人笔记 edits）
4. 生成 app/sounds/sfx-bundle.js  （内联 manifest.json + 实录按键 WAV 采样，供 file:// 与离线兜底）
5. 生成 app/fonts-inline.css      （仅内联核心 inter-latin + inter-italic-latin + cijian-ipa）
6. --check                        （只读快速 CI 门禁：媒体完整性、IPA/字库 cmap、Cloze 100% 命中、四维图谱纯净度、多产物同步）
7. --zip                          （构建字节级可复现、零冗余的可分发离线 ZIP：dist/词间-雅思词汇真经-离线版.zip）

用法：
  python scripts/build-offline.py          # 刷新在线/离线数据与资源产物
  python scripts/build-offline.py --check  # 只读全量质量与同步门禁（CI Gate）
  python scripts/build-offline.py --zip    # 刷新产物并生成去冗余可复现离线 ZIP
"""

from __future__ import annotations

import argparse
import base64
import importlib.util
import json
import os
import re
import sys
import time
import unicodedata
import zipfile
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.dont_write_bytecode = True

ROOT = Path(__file__).resolve().parent.parent

PRECOMPRESSED_EXTS = {".webp", ".png", ".jpg", ".jpeg", ".gif", ".ico", ".mp3", ".mp4", ".woff2", ".woff", ".zip"}
DETERMINISTIC_ZIP_TIME = (2026, 1, 1, 0, 0, 0)

# Core fonts needed for 100% of English + IPA rendering in file:// offline mode
INLINE_FONT_ALLOWLIST = {"inter-latin.woff2", "inter-italic-latin.woff2", "cijian-ipa.woff2"}

# Clean runtime files included in the distributable offline ZIP
ZIP_ROOT_FILES = [
    "index.html",
    "gallery.html",
    "vocabulary.html",
    "vocabulary.css",
    "vocabulary.js",
    "vocabulary-data.js",
    "创建桌面快捷方式.cmd",
    "离线使用说明.txt",
    "IPA-LICENSES.txt",
    "README.md",
]

# Active runtime files in assets/ (excludes unreferenced legacy landing glacier media & svg)
ZIP_ASSETS_FILES = [
    "cijian.ico",
]

# Active runtime files in v30/assets/ (excludes redundant 1 MB chinese-audio-manifest.js & retired cijian-motion.js)
ZIP_V30_ASSETS_FILES = [
    "chapter-review.js",
    "export-personal-meanings.js",
    "word-notes-store.js",
    "simple-meanings-store.js",
    "chinese-audio.js",
    "site-design.css",
    "cijian-theme.js",
    "icon-192.png",
    "icon-512.png",
]

# Redundant / HTTP-only files under app/ excluded from the file:// offline ZIP
# (offline-data.js serves both file:// and HTTP fallback; sfx-bundle.js inlines WAVs; fonts-inline.css inlines core fonts)
ZIP_EXCLUDED_APP_PATHS = {
    "app/lexicon-data.json",
    "app/web-lexicon-1.json",
    "app/web-lexicon-2.json",
    "app/web-lexicon-3.json",
    "app/illustrations/picture-preview.webp",
    "app/illustrations/study-preview.webp",
    "app/illustrations/plants-picture-preview.webp",
    "app/illustrations/plants-study-preview.webp",
    "app/illustrations/ch03-picture-preview.webp",
    "app/illustrations/ch03-study-preview.webp",
    "app/illustrations/ch04-picture-preview.webp",
    "app/illustrations/ch04-study-preview.webp",
    "app/phrases.json",
    "app/image-versions.json",
    "app/fonts/inter-latin-ext.woff2",
    "app/sounds/ui.wav",
    "app/sounds/topre.wav",
    "app/sounds/cherry.wav",
}

# Build-time reference dictionaries in v30/uploads excluded from end-user offline ZIP
EXCLUDED_UPLOADS_FILES = {
    "curated-ipa-cmu.json",
    "word-atlas-reference.json",
    "ecdict-reference.json",
    "ECDICT_LICENSE.txt",
    "WORDNET_LICENSE.txt",
    "rounded-photo-frames.json",
    "course-phrases.json",
    "tatoeba-examples.json",
    "tatoeba-english-examples.json",
    "wordnet-examples.json",
    "wiktionary-definitions.json",
    "wordnet-definitions.json",
}


def js_safe_json(obj: object) -> str:
    raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    return (
        raw.replace("</", "<\\/")
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )


def load_enrich_module():
    enrich_path = ROOT / "scripts" / "enrich-lexicon.py"
    spec = importlib.util.spec_from_file_location("enrich_lexicon", enrich_path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Cannot load {enrich_path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def load_personal_edits() -> dict:
    pe_path = ROOT / "app" / "personal-edits.js"
    raw = pe_path.read_text(encoding="utf-8")
    _, tail = raw.split("window.CIJIAN_PERSONAL_EDITS =", 1)
    return json.loads(tail.strip().rstrip(";"))


def load_chapter_review() -> dict:
    cr_txt = (ROOT / "v30" / "assets" / "chapter-review.js").read_text(encoding="utf-8")
    return json.loads(cr_txt.split("window.cijianChapterReview =", 1)[1].strip().rstrip(";"))


def web_lexicon_parts(payload: dict) -> dict[Path, str]:
    """Three independent transfers. Columns compress repeated metadata well on Pages."""
    words = payload["course"]["words"]
    result = {}
    for i in range(3):
        batch = words[len(words) * i // 3:len(words) * (i + 1) // 3]
        keys = sorted(set().union(*(w.keys() for w in batch)))
        # Keep the full list of examples. Only omit the duplicated primary pair if identical.
        if all(w.get("examples") and w["examples"][0] == [w.get("exampleEn"), w.get("exampleZh")] for w in batch):
            keys.remove("exampleEn")
            keys.remove("exampleZh")
        content = {"part": i + 1, "total": len(words),
                   "columns": {k: [w.get(k) for w in batch] for k in keys}}
        if not i:
            content.update(chapters=payload["course"]["chapters"], imageVersions=payload["imageVersions"])
        path = ROOT / "app" / f"web-lexicon-{i + 1}.json"
        result[path] = json.dumps(content, ensure_ascii=False, separators=(",", ":")) + "\n"
    return result


def build_lexicon_bundles() -> tuple[dict, Path, Path]:
    enrich_mod = load_enrich_module()
    t0 = time.perf_counter()
    enriched = enrich_mod.build_enriched_lexicon()
    elapsed = time.perf_counter() - t0

    contract_payload = {
        "version": 2,
        "course": enriched["course"],
        "imageVersions": enriched["imageVersions"],
    }

    # 1. Write app/lexicon-data.json (for HTTP/HTTPS fetch)
    lex_path = ROOT / "app" / "lexicon-data.json"
    lex_json = json.dumps(contract_payload, ensure_ascii=False, separators=(",", ":")) + "\n"
    lex_path.write_text(lex_json, encoding="utf-8", newline="\n")
    for path, text in web_lexicon_parts(contract_payload).items():
        path.write_text(text, encoding="utf-8", newline="\n")
    words_cnt = len(contract_payload["course"]["words"])
    print(f"[OK] {lex_path.relative_to(ROOT)} ({lex_path.stat().st_size / 1024:.1f} KB, {words_cnt} words, {elapsed:.2f}s)")

    # 2. Write app/offline-data.js (for file:// & offline fallback; self-hydrates d.phrases for backward compatibility)
    off_path = ROOT / "app" / "offline-data.js"
    off_content = (
        "/* Auto-generated by scripts/enrich-lexicon.py / scripts/build-offline.py — do not edit by hand */\n"
        "window.CIJIAN_OFFLINE_DATA=(function(d){"
        "if(!d.phrases){d.phrases={};var ws=d.course&&d.course.words||[];"
        "for(var i=0;i<ws.length;i++){var c=ws[i].collocations;if(c&&c[0])d.phrases[ws[i].id]=c[0];}}"
        "return d;})("
        + js_safe_json(contract_payload)
        + ");\n"
    )
    off_path.write_text(off_content, encoding="utf-8", newline="\n")
    print(f"[OK] {off_path.relative_to(ROOT)} ({off_path.stat().st_size / 1024:.1f} KB, {words_cnt} words)")

    # 3. Sync app/phrases.json with collocations[0]
    phr_path = ROOT / "app" / "phrases.json"
    phr_path.write_text(
        json.dumps(enriched["phrases"], ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    print(f"[OK] {phr_path.relative_to(ROOT)} ({phr_path.stat().st_size / 1024:.1f} KB, {len(enriched['phrases'])} phrases)")
    return enriched, lex_path, off_path


def build_zh_audio_manifest() -> tuple[dict, Path]:
    src_path = ROOT / "v30" / "assets" / "chinese-audio-manifest.js"
    raw_txt = src_path.read_text(encoding="utf-8")
    src_doc = json.loads(raw_txt.split("window.CijianChineseAudioManifest=", 1)[1].strip().rstrip(";"))

    zh_prefix = "/uploads/chinese-yunyang/"
    en_prefix = "/uploads/pronunciation-jenny-balanced/"

    compact_clips: list[list[str]] = []
    for clip in src_doc.get("clips") or []:
        u = clip["url"]
        if u.startswith(zh_prefix) and u.endswith(".mp3"):
            stem = u[len(zh_prefix) : -4]
        else:
            stem = u
        compact_clips.append([clip["text"], stem])

    std_en_ids: list[str] = []
    extra_en_map: dict[str, str] = {}
    for wid, u in (src_doc.get("english") or {}).items():
        if u == f"{en_prefix}{wid}.mp3":
            std_en_ids.append(wid)
        else:
            extra_en_map[wid] = u

    compact_payload = {
        "h": src_doc.get("chapters") or [],
        "w": src_doc.get("wordCount", 3623),
        "e": std_en_ids,
        "x": extra_en_map,
        "c": compact_clips,
    }

    out_path = ROOT / "app" / "zh-audio-manifest.js"
    js_code = (
        "/* Auto-generated by scripts/build-offline.py — compact Chinese & balanced-English audio manifest */\n"
        "window.CijianChineseAudioManifest=(function(d){"
        "var zp='/uploads/chinese-yunyang/',ep='/uploads/pronunciation-jenny-balanced/',e={},c=new Array(d.c.length);"
        "for(var i=0;i<d.e.length;i++){var id=d.e[i];e[id]=ep+id+'.mp3';}"
        "for(var k in d.x)if(Object.prototype.hasOwnProperty.call(d.x,k))e[k]=d.x[k];"
        "for(var j=0;j<d.c.length;j++){var r=d.c[j],s=r[1];c[j]={text:r[0],url:s.charAt(0)==='/'?s:zp+s+'.mp3'};}"
        "return{version:1,voice:'zh-CN-YunyangNeural',baseSpeed:1,targetLufs:-20,"
        "scope:'all-simple-defaults-and-saved-meanings',personalVariantsComplete:true,"
        "chapters:d.h,wordCount:d.w,clips:c,english:e,"
        "speechTextPolicy:'ignore-parenthesis-marks-keep-content-v1'};"
        "})("
        + js_safe_json(compact_payload)
        + ");\n"
    )
    out_path.write_text(js_code, encoding="utf-8", newline="\n")
    saved_pct = (1.0 - out_path.stat().st_size / src_path.stat().st_size) * 100
    print(
        f"[OK] {out_path.relative_to(ROOT)} ({out_path.stat().st_size / 1024:.1f} KB, "
        f"{len(compact_clips)} zh clips + {len(std_en_ids) + len(extra_en_map)} balanced en, -{saved_pct:.1f}%)"
    )
    return src_doc, out_path


def _senses_from_chapter_review(cr_entry: dict, fallback_zh: str) -> list[dict]:
    senses: list[dict] = []
    for g in (cr_entry.get("groups") or []):
        pos = (g.get("pos") or "").strip()
        glosses: list[str] = []
        for gl in (g.get("glosses") or []):
            t = (gl if isinstance(gl, str) else gl.get("text", "")).strip()
            if t and t not in glosses:
                glosses.append(t)
        if glosses:
            senses.append({"pos": pos, "meaning": "；".join(glosses)})
    if not senses and fallback_zh:
        senses.append({"pos": "", "meaning": fallback_zh})
    return senses


def build_vocabulary_payload(enriched: dict, zh_manifest_doc: dict) -> tuple[dict, dict, dict]:
    chapter_review = load_chapter_review()
    personal_edits = load_personal_edits()
    balanced_en = zh_manifest_doc.get("english") or {}
    img_versions = enriched.get("imageVersions") or {}

    chapters = [
        {"id": c["id"], "name": c["name"], "en": c["en"]}
        for c in enriched["course"]["chapters"]
    ]

    words_out: list[dict] = []
    images_out: dict[str, str] = {}
    for ew in enriched["course"]["words"]:
        wid = ew["id"]
        col0 = ew["collocations"][0] if ew.get("collocations") else ["", ""]
        bal_rel = balanced_en.get(wid)
        if bal_rel:
            audio_path = "./v30" + bal_rel
        else:
            audio_path = "./v30" + ew["audioUrl"] if ew["audioUrl"].startswith("/uploads/") else ew["audioUrl"]

        senses = _senses_from_chapter_review(chapter_review.get(wid, {}), ew.get("meaningZh", ""))
        rec = {
            "id": wid,
            "chapter": ew["chapter"],
            "word": ew["word"],
            "ipa": ew["ipa"],
            "audio": audio_path,
            "senses": senses,
            "phrase": {"en": col0[0], "zh": col0[1]},
        }
        if ew.get("alt"):
            rec["alt"] = ew["alt"]
        words_out.append(rec)

        # Single-source image map with image-versions.json ?v=N cache-busting stamps
        raw_img = ew["imageUrl"]
        rel_img = "./v30" + raw_img if raw_img.startswith("/uploads/") else raw_img
        ver = img_versions.get(raw_img)
        images_out[wid] = f"{rel_img}?v={ver}" if ver else rel_img

    vd_main = {"chapters": chapters, "words": words_out}
    return vd_main, personal_edits, images_out


def update_vocabulary_data(enriched: dict, zh_manifest_doc: dict) -> Path:
    vd_path = ROOT / "vocabulary-data.js"
    vd_main, vd_edits, vd_images = build_vocabulary_payload(enriched, zh_manifest_doc)

    out_txt = (
        "window.CIJIAN_VOCABULARY = " + js_safe_json(vd_main) + ";\n"
        "window.CIJIAN_VOCABULARY.edits = " + js_safe_json(vd_edits) + ";\n"
        "window.CIJIAN_VOCABULARY.images = " + js_safe_json(vd_images) + ";\n"
    )
    vd_path.write_text(out_txt, encoding="utf-8", newline="\n")
    v_cnt = sum(1 for u in vd_images.values() if "?v=" in u)
    print(
        f"[OK] {vd_path.relative_to(ROOT)} ({vd_path.stat().st_size / 1024:.1f} KB, "
        f"synced IPA/senses/phrases/chapters/alt, {v_cnt} versioned images, {len(vd_edits)} edits)"
    )
    return vd_path


def _render_sfx_bundle() -> tuple[str, int]:
    sounds_dir = ROOT / "app" / "sounds"
    manifest_path = sounds_dir / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    rel_files = []
    if manifest.get("ui", {}).get("file"):
        rel_files.append(manifest["ui"]["file"])
    for pack in (manifest.get("packs") or {}).values():
        if isinstance(pack, dict) and pack.get("file"):
            rel_files.append(pack["file"])

    files_b64 = {}
    for rel in sorted(set(rel_files)):
        fpath = ROOT / "app" / rel
        if not fpath.is_file():
            raise FileNotFoundError(f"Missing sound file: {fpath}")
        files_b64[rel] = base64.b64encode(fpath.read_bytes()).decode("ascii")

    content = (
        "/* Auto-generated by scripts/build-offline.py — do not edit by hand */\n"
        "window.CIJIAN_SFX_BUNDLE="
        + js_safe_json({"manifest": manifest, "files": files_b64})
        + ";\n"
    )
    return content, len(files_b64)


def build_sfx_bundle() -> Path:
    out_path = ROOT / "app" / "sounds" / "sfx-bundle.js"
    content, n_wavs = _render_sfx_bundle()
    out_path.write_text(content, encoding="utf-8", newline="\n")
    print(f"[OK] {out_path.relative_to(ROOT)} ({out_path.stat().st_size / 1024:.1f} KB, {n_wavs} wav sprites)")
    return out_path


def _render_inline_fonts() -> tuple[str, int]:
    fonts_css_path = ROOT / "app" / "fonts.css"
    css = fonts_css_path.read_text(encoding="utf-8")

    kept_blocks: list[str] = []
    for block in re.findall(r"@font-face\s*\{[^}]+\}", css, flags=re.S):
        m = re.search(r"url\(([^)]+\.woff2)\)", block)
        if not m:
            continue
        rel = m.group(1).strip("'\"")
        fname = Path(rel).name
        if fname not in INLINE_FONT_ALLOWLIST:
            continue
        font_path = ROOT / "app" / rel
        if not font_path.is_file():
            raise FileNotFoundError(f"Missing font file: {font_path}")
        b64 = base64.b64encode(font_path.read_bytes()).decode("ascii")
        inlined_block = re.sub(
            r"url\([^)]+\.woff2\)",
            f'url("data:font/woff2;base64,{b64}")',
            block,
        )
        kept_blocks.append(inlined_block)

    header = "/* Auto-generated by scripts/build-offline.py — core inline WOFF2 fonts for file:// offline mode */\n"
    return header + "\n".join(kept_blocks) + "\n", len(kept_blocks)


def build_inline_fonts() -> Path:
    out_path = ROOT / "app" / "fonts-inline.css"
    content, n_fonts = _render_inline_fonts()
    out_path.write_text(content, encoding="utf-8", newline="\n")
    print(f"[OK] {out_path.relative_to(ROOT)} ({out_path.stat().st_size / 1024:.1f} KB, {n_fonts} core fonts)")
    return out_path


def _superseded_jenny_relpaths() -> set[str]:
    """Identify raw pronunciation-jenny MP3s that are 100% superseded by pronunciation-jenny-balanced."""
    lex_path = ROOT / "app" / "lexicon-data.json"
    zh_path = ROOT / "v30" / "assets" / "chinese-audio-manifest.js"
    if not lex_path.is_file() or not zh_path.is_file():
        return set()
    lex = json.loads(lex_path.read_text(encoding="utf-8"))
    zh_raw = zh_path.read_text(encoding="utf-8")
    zh_doc = json.loads(zh_raw.split("window.CijianChineseAudioManifest=", 1)[1].strip().rstrip(";"))
    bal_ids = set((zh_doc.get("english") or {}).keys())
    superseded: set[str] = set()
    for w in lex["course"]["words"]:
        if w["id"] in bal_ids and w.get("audioUrl", "").startswith("/uploads/pronunciation-jenny/"):
            superseded.add("v30" + w["audioUrl"])
    return superseded


def collect_zip_entries() -> list[tuple[Path, str]]:
    entries: list[tuple[Path, str]] = []
    seen: set[str] = set()
    superseded_audio = _superseded_jenny_relpaths()

    def add_file(path: Path, rel: str | None = None) -> None:
        if not path.is_file():
            return
        arc = (rel or path.relative_to(ROOT).as_posix()).lstrip("/")
        if arc.startswith("app/illustrations/cards/"):  # File builds display local originals directly.
            return
        if arc in seen or arc in ZIP_EXCLUDED_APP_PATHS or arc in superseded_audio:
            return
        seen.add(arc)
        entries.append((path, arc))

    def add_dir(folder: Path, skip_names: set[str] | None = None) -> None:
        if not folder.is_dir():
            return
        skip = skip_names or set()
        for dirpath, dirnames, filenames in os.walk(folder):
            dirnames[:] = sorted(d for d in dirnames if d not in skip and not d.startswith("."))
            for fn in sorted(filenames):
                if fn in skip or fn in {".DS_Store", "Thumbs.db", "desktop.ini"}:
                    continue
                add_file(Path(dirpath) / fn)

    for fn in ZIP_ROOT_FILES:
        add_file(ROOT / fn)

    add_dir(ROOT / "app")
    for fn in ZIP_ASSETS_FILES:
        add_file(ROOT / "assets" / fn)

    # Note: root audio/ (17.88 MB) duplicates v30/uploads/pronunciation-jenny/,
    # and 533 superseded raw MP3s are replaced by pronunciation-jenny-balanced/ (saving ~20.5 MB total).
    add_dir(ROOT / "v30" / "uploads", skip_names=EXCLUDED_UPLOADS_FILES)
    for fn in ZIP_V30_ASSETS_FILES:
        add_file(ROOT / "v30" / "assets" / fn)

    return entries


def build_zip(out_path: Path, folder_name: str) -> Path:
    t0 = time.time()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_suffix(".zip.tmp")
    entries = collect_zip_entries()

    with zipfile.ZipFile(tmp_path, "w", allowZip64=True) as zf:
        for src, rel in entries:
            arcname = f"{folder_name}/{rel}"
            compress = zipfile.ZIP_STORED if src.suffix.lower() in PRECOMPRESSED_EXTS else zipfile.ZIP_DEFLATED
            zi = zipfile.ZipInfo(arcname, date_time=DETERMINISTIC_ZIP_TIME)
            zi.compress_type = compress
            zi.create_system = 3  # Unix permissions metadata for cross-platform consistency
            zi.external_attr = 0o644 << 16
            zf.writestr(
                zi,
                src.read_bytes(),
                compress_type=compress,
                compresslevel=6 if compress == zipfile.ZIP_DEFLATED else None,
            )

    if out_path.exists():
        out_path.unlink()
    tmp_path.rename(out_path)
    elapsed = time.time() - t0
    size_mb = out_path.stat().st_size / (1024 * 1024)
    print(f"[OK] {out_path.relative_to(ROOT)} ({size_mb:.1f} MB, {len(entries)} files, {elapsed:.1f}s, deterministic)")
    return out_path


# ================= FAST READ-ONLY CI VERIFICATION GATE (--check) =================
def _read_head(p: Path, n: int = 16) -> bytes:
    with p.open("rb") as f:
        return f.read(n)


def _is_valid_mp3(p: Path) -> bool:
    b = _read_head(p, 16)
    if len(b) < 4:
        return False
    return b[:3] == b"ID3" or (b[0] == 0xFF and (b[1] & 0xE0) == 0xE0)


def _parse_unicode_range(range_str: str) -> set[int]:
    cps: set[int] = set()
    for part in range_str.split(","):
        part = part.strip()
        if not part.upper().startswith("U+"):
            continue
        body = part[2:]
        if "-" in body:
            a, b = body.split("-", 1)
            cps.update(range(int(a, 16), int(b, 16) + 1))
        else:
            cps.add(int(body, 16))
    return cps


def _speech_text_zh(value: str) -> str:
    s = unicodedata.normalize("NFC", value).strip()
    s = re.sub(r"\s+", " ", s)
    s = re.sub(r"[()（）]", "", s)
    s = re.sub(r"[，,]\s*[；;]", "；", s)
    s = re.sub(r"…+", "…", s)
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", s).strip())


def run_check() -> int:
    t0 = time.perf_counter()
    errors: list[str] = []

    def assert_ok(cond: bool, label: str, detail: str = "") -> None:
        if cond:
            print(f"  [PASS] {label}")
        else:
            msg = f"{label}: {detail}" if detail else label
            print(f"  [FAIL] {msg}")
            errors.append(msg)

    print("[build-offline --check] Running corpus, media, IPA, Cloze, 4D graph & bundle sync gate...")

    # 1. Load & verify bundle sync
    enrich_mod = load_enrich_module()
    live = enrich_mod.build_enriched_lexicon()
    expected_lex = {"version": 2, "course": live["course"], "imageVersions": live["imageVersions"]}

    lex_path = ROOT / "app" / "lexicon-data.json"
    off_path = ROOT / "app" / "offline-data.js"
    phr_path = ROOT / "app" / "phrases.json"
    vd_path = ROOT / "vocabulary-data.js"
    zh_app_path = ROOT / "app" / "zh-audio-manifest.js"
    zh_v30_path = ROOT / "v30" / "assets" / "chinese-audio-manifest.js"

    lex_disk = json.loads(lex_path.read_text(encoding="utf-8"))
    assert_ok(lex_disk == expected_lex, "app/lexicon-data.json synced with scripts/enrich-lexicon.py")

    for path, text in web_lexicon_parts(expected_lex).items():
        assert_ok(path.read_text(encoding="utf-8") == text, f"{path.name} matches full lexicon")

    off_txt = off_path.read_text(encoding="utf-8")
    _, off_tail = off_txt.split("return d;})(", 1)
    off_disk = json.loads(off_tail.rstrip()[:-2].replace("<\\/", "</"))
    assert_ok(off_disk == expected_lex, "app/offline-data.js payload == app/lexicon-data.json")

    phr_disk = json.loads(phr_path.read_text(encoding="utf-8"))
    assert_ok(phr_disk == live["phrases"], "app/phrases.json synced with collocations[0]")

    zh_v30 = json.loads(zh_v30_path.read_text(encoding="utf-8").split("window.CijianChineseAudioManifest=", 1)[1].strip().rstrip(";"))
    zh_app_txt = zh_app_path.read_text(encoding="utf-8")
    zh_app_d = json.loads(zh_app_txt.split("speechTextPolicy:'ignore-parenthesis-marks-keep-content-v1'};})(", 1)[1].rstrip()[:-2].replace("<\\/", "</"))
    zp, ep = "/uploads/chinese-yunyang/", "/uploads/pronunciation-jenny-balanced/"
    zh_app_clips = [(r[0], r[1] if r[1].startswith("/") else f"{zp}{r[1]}.mp3") for r in zh_app_d["c"]]
    zh_v30_clips = [(c["text"], c["url"]) for c in zh_v30["clips"]]
    zh_app_en = {**{wid: f"{ep}{wid}.mp3" for wid in zh_app_d["e"]}, **(zh_app_d.get("x") or {})}
    assert_ok(zh_app_clips == zh_v30_clips and zh_app_en == zh_v30["english"], "app/zh-audio-manifest.js lossless sync")

    # Check vocabulary-data.js exact sync (chapters, words, senses, images+?v=, edits==personal-edits.js)
    vd_txt = vd_path.read_text(encoding="utf-8")
    dec = json.JSONDecoder()
    pos, vd_objs = 0, {}
    while pos < len(vd_txt):
        m = re.search(r"([A-Za-z0-9_.$]+)\s*=\s*([{\[])", vd_txt[pos:])
        if not m:
            break
        obj, end_idx = dec.raw_decode(vd_txt, pos + m.start(2))
        vd_objs[m.group(1)] = obj
        pos = end_idx
    exp_vd_main, exp_vd_edits, exp_vd_images = build_vocabulary_payload(live, zh_v30)
    assert_ok(
        vd_objs.get("window.CIJIAN_VOCABULARY") == exp_vd_main
        and vd_objs.get("window.CIJIAN_VOCABULARY.edits") == exp_vd_edits
        and vd_objs.get("window.CIJIAN_VOCABULARY.images") == exp_vd_images,
        "vocabulary-data.js 100% synced (chapters, IPA, senses, 85 versioned images, personal-edits)",
    )

    words = lex_disk["course"]["words"]
    n_words = len(words)
    assert_ok(n_words == 3623 and len(lex_disk["course"]["chapters"]) == 22, "Corpus count = 22 chapters / 3,623 words")

    # 2. Media integrity on disk (parallel 16-byte header check across all WebPs & MP3s)
    seen_imgs: list[Path] = []
    seen_img_u: set[str] = set()
    en_paths: list[Path] = []
    for w in words:
        for fld in ("imageUrl", "imageZoomUrl"):
            u = w.get(fld)
            if u and u not in seen_img_u:
                seen_img_u.add(u)
                seen_imgs.append(ROOT / "v30" / u.lstrip("/"))
        en_paths.append(ROOT / "v30" / w["audioUrl"].lstrip("/"))
    bal_paths = [ROOT / "v30" / u.lstrip("/") for u in zh_app_en.values()]
    zh_paths = [ROOT / "v30" / u.lstrip("/") for _, u in zh_app_clips]

    def _chk_webp(p: Path) -> int:
        try:
            if p.stat().st_size == 0:
                return 1
            hd = _read_head(p, 12)
            return 0 if (hd[:4] == b"RIFF" and hd[8:12] == b"WEBP") else 1
        except OSError:
            return 1

    def _chk_mp3(p: Path) -> int:
        try:
            return 0 if (p.stat().st_size > 0 and _is_valid_mp3(p)) else 1
        except OSError:
            return 1

    with ThreadPoolExecutor(max_workers=8) as pool:
        bad_imgs = sum(pool.map(_chk_webp, seen_imgs))
        bad_en = sum(pool.map(_chk_mp3, en_paths))
        bad_bal = sum(pool.map(_chk_mp3, bal_paths))
        bad_zh = sum(pool.map(_chk_mp3, zh_paths))
    assert_ok(bad_imgs == 0, f"All {len(seen_imgs)} referenced .webp images intact", f"{bad_imgs} broken")
    assert_ok(bad_en == 0 and bad_bal == 0 and bad_zh == 0, f"All EN ({n_words}) + Balanced ({len(zh_app_en)}) + ZH ({len(zh_app_clips)}) MP3s intact", f"en={bad_en} bal={bad_bal} zh={bad_zh}")

    # 3. IPA & Font cmap check
    fonts_css = (ROOT / "app" / "fonts.css").read_text(encoding="utf-8")
    ipa_range_m = re.search(r'font-family:\s*"Cijian IPA".*?unicode-range:\s*([^;]+);', fonts_css, flags=re.S)
    ipa_cps = _parse_unicode_range(ipa_range_m.group(1)) if ipa_range_m else set()
    try:
        from fontTools.ttLib import TTFont
        woff2_cps = set(TTFont(str(ROOT / "app/fonts/cijian-ipa.woff2")).getBestCmap().keys())
        ipa_cps = ipa_cps & woff2_cps
    except Exception:
        pass
    bad_ipa_syms = [w["id"] for w in words if not w["ipa"] or any(c in w["ipa"] for c in "ɛɚɝɒ':g")]
    missing_glyphs = [w["id"] for w in words if any(ord(c) not in ipa_cps for c in w["ipa"])]
    assert_ok(not bad_ipa_syms, "0 KK remnants / ASCII IPA errors across 3,623 words", str(bad_ipa_syms[:5]))
    assert_ok(not missing_glyphs, "0 IPA glyphs outside cijian-ipa.woff2 cmap", str(missing_glyphs[:5]))

    # 4. Cloze containment, text hygiene, meaningZh vs chapter-review & ZH audio clip coverage
    cr = load_chapter_review()
    bundled_zh = {_speech_text_zh(txt): url for txt, url in zh_app_clips}
    fallbacks = {
        "ielts-00043|烟气；有害气体；生气": "烟气；有害气体",
        "ielts-00053|景观；风景；形势": "风景；地貌",
        "ielts-00795|余数；剩余部分": "余数",
    }
    zh_misses, mzh_contradict, circ_defs, tom_exs, nbsp_cnt, dot_cnt = 0, 0, 0, 0, 0, 0
    ex_seen: set[str] = set()
    dup_exs = 0
    cloze_ex_miss, cloze_col_miss = 0, 0
    irreg_map = {
        "goose": ["geese"], "foot": ["feet"], "tooth": ["teeth"], "mouse": ["mice"], "man": ["men"],
        "woman": ["women"], "child": ["children"], "ox": ["oxen"], "person": ["people"],
        "datum": ["data"], "medium": ["media"], "criterion": ["criteria"], "criteria": ["criterion"],
        "phenomenon": ["phenomena"], "fungus": ["fungi"], "alga": ["algae"], "cactus": ["cacti"],
        "radius": ["radii"], "nucleus": ["nuclei"], "syllabus": ["syllabi"], "focus": ["foci"],
        "stimulus": ["stimuli"], "alumnus": ["alumni"], "analysis": ["analyses"], "basis": ["bases"],
        "crisis": ["crises"], "thesis": ["theses"], "hypothesis": ["hypotheses"], "axis": ["axes"],
        "oasis": ["oases"], "die": ["dying"], "lie": ["lying", "lain", "lay"], "tie": ["tying"],
        "volcano": ["volcanic"], "tribe": ["tribal"],
        "arise": ["arose", "arisen"], "bear": ["bore", "borne", "born"], "begin": ["began", "begun"],
        "bend": ["bent"], "bind": ["bound"], "bite": ["bit", "bitten"], "bleed": ["bled"],
        "blow": ["blew", "blown"], "break": ["broke", "broken"], "breed": ["bred"], "bring": ["brought"],
        "build": ["built"], "burn": ["burnt"], "buy": ["bought"], "catch": ["caught"], "choose": ["chose", "chosen"],
        "cling": ["clung"], "come": ["came"], "overcome": ["overcame"], "creep": ["crept"], "deal": ["dealt"],
        "dig": ["dug"], "draw": ["drew", "drawn"], "withdraw": ["withdrew", "withdrawn"], "drink": ["drank", "drunk"],
        "drive": ["drove", "driven"], "eat": ["ate", "eaten"], "fall": ["fell", "fallen"], "feed": ["fed"],
        "feel": ["felt"], "fight": ["fought"], "find": ["found"], "flee": ["fled"], "fling": ["flung"],
        "fly": ["flew", "flown"], "forbid": ["forbade", "forbidden"], "forget": ["forgot", "forgotten"],
        "forgive": ["forgave", "forgiven"], "forsake": ["forsook", "forsaken"], "freeze": ["froze", "frozen"],
        "get": ["got", "gotten"], "give": ["gave", "given"], "go": ["went", "gone"], "undergo": ["underwent", "undergone"],
        "grind": ["ground"], "grow": ["grew", "grown"], "hang": ["hung"], "hear": ["heard"], "hide": ["hid", "hidden"],
        "hold": ["held"], "keep": ["kept"], "kneel": ["knelt"], "know": ["knew", "known"], "lay": ["laid"],
        "lead": ["led"], "mislead": ["misled"], "leap": ["leapt"], "leave": ["left"], "lend": ["lent"],
        "light": ["lit"], "lose": ["lost"], "make": ["made"], "mean": ["meant"], "meet": ["met"],
        "mistake": ["mistook", "mistaken"], "overtake": ["overtook", "overtaken"], "pay": ["paid"], "repay": ["repaid"],
        "ride": ["rode", "ridden"], "ring": ["rang", "rung"], "rise": ["rose", "risen"], "run": ["ran"],
        "say": ["said"], "see": ["saw", "seen"], "foresee": ["foresaw", "foreseen"], "seek": ["sought"],
        "sell": ["sold"], "send": ["sent"], "shake": ["shook", "shaken"], "shine": ["shone"], "shoot": ["shot"],
        "show": ["shown"], "shrink": ["shrank", "shrunk"], "sing": ["sang", "sung"], "sink": ["sank", "sunk"],
        "sit": ["sat"], "sleep": ["slept"], "slide": ["slid"], "speak": ["spoke", "spoken"], "speed": ["sped"],
        "spend": ["spent"], "spin": ["spun"], "spit": ["spat"], "spring": ["sprang", "sprung"], "stand": ["stood"],
        "understand": ["understood"], "withstand": ["withstood"], "steal": ["stole", "stolen"], "stick": ["stuck"],
        "sting": ["stung"], "stride": ["strode"], "strike": ["struck", "stricken"], "string": ["strung"],
        "strive": ["strove", "striven"], "swear": ["swore", "sworn"], "sweep": ["swept"], "swell": ["swollen"],
        "swim": ["swam", "swum"], "swing": ["swung"], "take": ["took", "taken"], "undertake": ["undertook", "undertaken"],
        "teach": ["taught"], "tear": ["tore", "torn"], "tell": ["told"], "think": ["thought"], "thrive": ["throve"],
        "throw": ["threw", "thrown"], "tread": ["trod", "trodden"], "wake": ["woke", "woken"], "wear": ["wore", "worn"],
        "weave": ["wove", "woven"], "weep": ["wept"], "win": ["won"], "wind": ["wound"], "write": ["wrote", "written"],
    }

    def cloze_matches(text: str, w: dict) -> bool:
        pats = []
        for v in [w["word"]] + (w.get("alt") or []):
            vl = v.strip().lower()
            if " " in vl or "-" in vl:
                pats.append(r"[\s\-]+".join(re.escape(p) for p in re.split(r"[\s\-]+", vl)) + r"(?:s|es|d|ed|ing|'s)?")
            else:
                pats.append(re.escape(vl) + r"(?:s|es|d|ed|ing|er|ers|est|ly|'s|s')?")
                for alt in irreg_map.get(vl, ()):
                    pats.append(re.escape(alt) + r"(?:s|'s)?")
                if len(vl) >= 3:
                    if re.search(r"[bdfgklmnprstvz]$", vl):
                        pats.append(re.escape(vl + vl[-1]) + r"(?:ed|ing|er|ers|est|y)")
                    if re.search(r"[^aeiou]y$", vl):
                        pats.append(re.escape(vl[:-1]) + r"i(?:es|ed|er|ers|est|ly)")
                    if vl.endswith("c"):
                        pats.append(re.escape(vl) + r"k(?:ed|ing|er|ers)")
                    if len(vl) >= 4 and vl.endswith("e") and not re.search(r"(?:ee|oe|ye)$", vl):
                        pats.append(re.escape(vl[:-1]) + r"(?:ing|ed|es|er|ers|est|or|ors|ly|able|ible)")
                    if vl.endswith("f"):
                        pats.append(re.escape(vl[:-1]) + r"ves")
                    if vl.endswith("fe"):
                        pats.append(re.escape(vl[:-2]) + r"ves")
                    if len(vl) >= 4 and vl.endswith("man"):
                        pats.append(re.escape(vl[:-3]) + r"men")
        return bool(re.search(r"\b(?:" + "|".join(pats) + r")\b", text, re.I))

    for w in words:
        wid = w["id"]
        st = _speech_text_zh(w["meaningZh"])
        if st not in bundled_zh and fallbacks.get(f"{wid}|{st}", "") not in bundled_zh:
            zh_misses += 1
        c1 = {c for c in w["meaningZh"] if "\u4e00" <= c <= "\u9fff"}
        cr_txt_all = " ".join((gl if isinstance(gl, str) else gl.get("text", "")) for g in (cr.get(wid, {}).get("groups") or []) for gl in (g.get("glosses") or []))
        c2 = {c for c in cr_txt_all if "\u4e00" <= c <= "\u9fff"}
        if c1 and c2 and not (c1 & c2):
            mzh_contradict += 1
        if re.search(rf"\b{re.escape(w['word'])}\b", w["definitionEn"], re.I):
            circ_defs += 1
        for ex in w["examples"]:
            if not cloze_matches(ex[0], w):
                cloze_ex_miss += 1
            if re.search(r"\b(?:Tom|Mary|Sami|Layla)\b", ex[0]):
                tom_exs += 1
            if "\u202f" in ex[0] or "\u00a0" in ex[0]:
                nbsp_cnt += 1
            ek = ex[0].lower()
            if ek in ex_seen:
                dup_exs += 1
            ex_seen.add(ek)
        for col in w["collocations"]:
            if not cloze_matches(col[0], w):
                cloze_col_miss += 1
            if re.search(r"\s+\.{3}$", col[0]):
                dot_cnt += 1

    assert_ok(zh_misses == 0, f"Chinese audio clip hit = {n_words - zh_misses}/{n_words}", f"{zh_misses} misses")
    assert_ok(mzh_contradict == 0, "0 meaningZh vs chapter-review.js contradictions", f"{mzh_contradict} mismatches")
    assert_ok(cloze_ex_miss == 0 and cloze_col_miss == 0, "100% Cloze containment on all examples & collocations", f"ex_miss={cloze_ex_miss}, col_miss={cloze_col_miss}")
    assert_ok(circ_defs == 0 and dup_exs == 0 and tom_exs == 0 and nbsp_cnt == 0 and dot_cnt == 0, "0 circular defs / dup examples / Tatoeba stock names / nbsp / trailing '...'", f"circ={circ_defs} dup={dup_exs} tom={tom_exs} nbsp={nbsp_cnt} dot={dot_cnt}")

    # 5. 4D Knowledge Graph invariants
    dims = ("f", "s", "a", "c")
    cjk_stop = set("的了着过地得使把被让与和或及在向从对为由之者性化度员家学品物人事时处某种一二三大小上下内外")
    g_oob, g_self, g_dup, g_overlap, c_hi_cjk = 0, 0, 0, 0, 0
    covered = 0
    for i, w in enumerate(words):
        rel = w["rel"]
        if any(rel[d] for d in dims):
            covered += 1
        sets = {}
        for d in dims:
            arr = rel[d]
            if len(arr) != len(set(arr)):
                g_dup += 1
            for j in arr:
                if not isinstance(j, int) or j < 0 or j >= n_words:
                    g_oob += 1
                elif j == i:
                    g_self += 1
            sets[d] = set(arr)
        for a in range(4):
            for b in range(a + 1, 4):
                if sets[dims[a]] & sets[dims[b]]:
                    g_overlap += 1
        c1 = {c for c in w["meaningZh"] if "\u4e00" <= c <= "\u9fff" and c not in cjk_stop}
        for j in sets["c"]:
            c2 = {c for c in words[j]["meaningZh"] if "\u4e00" <= c <= "\u9fff" and c not in cjk_stop}
            if len(c1 & c2) >= 2:
                c_hi_cjk += 1
    cov_pct = covered / n_words * 100
    assert_ok(g_oob == 0 and g_self == 0 and g_dup == 0 and g_overlap == 0, "4D graph structural integrity (0 oob/self/dup/overlap)", f"oob={g_oob} self={g_self} dup={g_dup} overlap={g_overlap}")
    assert_ok(c_hi_cjk == 0, "0 high-CJK confusable quiz-distractor leaks", f"{c_hi_cjk} pairs")
    assert_ok(cov_pct >= 88.0, f"4D graph coverage = {covered}/{n_words} ({cov_pct:.1f}% >= 88.0%)")

    # 6. sw.js (CORE + OPTIONAL), inline assets freshness & .cmd hygiene check
    sw_txt = (ROOT / "sw.js").read_text(encoding="utf-8")
    sw_blocks = re.findall(r"(?:CORE_SHELL_URLS|OPTIONAL_SHELL_URLS|SHELL_URLS)\s*=\s*\[(.*?)\];", sw_txt, flags=re.S)
    sw_urls = [u for blk in sw_blocks for u in re.findall(r"'\./([^']+)'", blk)]
    sw_missing = [u for u in sw_urls if not (ROOT / u.split("?")[0]).is_file()]
    assert_ok(bool(sw_urls) and not sw_missing, f"sw.js precache URLs exist on disk ({len(sw_urls)} checked)", str(sw_missing[:5]))

    exp_sfx, _ = _render_sfx_bundle()
    sfx_disk = (ROOT / "app" / "sounds" / "sfx-bundle.js").read_text(encoding="utf-8")
    assert_ok(sfx_disk == exp_sfx, "app/sounds/sfx-bundle.js matches manifest.json + WAV sprites")

    exp_fonts, _ = _render_inline_fonts()
    fonts_disk = (ROOT / "app" / "fonts-inline.css").read_text(encoding="utf-8")
    assert_ok(fonts_disk == exp_fonts, "app/fonts-inline.css matches app/fonts.css + core WOFF2s")

    cmd_bad = []
    for fn in ("创建桌面快捷方式.cmd", "打包离线版.cmd"):
        raw = (ROOT / fn).read_bytes()
        if raw.startswith(b"\xef\xbb\xbf") or (raw.count(b"\n") != raw.count(b"\r\n")):
            cmd_bad.append(fn)
    assert_ok(not cmd_bad, "Windows .cmd scripts are UTF-8 no-BOM with CRLF", str(cmd_bad))

    elapsed = time.perf_counter() - t0
    if errors:
        print(f"\n[FAIL] {len(errors)} check(s) failed in {elapsed:.2f}s.")
        return 1
    print(f"\n[PASS] All corpus, media, IPA, Cloze, 4D graph & packaging checks passed in {elapsed:.2f}s!")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Build Cijian enriched online/offline bundles, run CI checks, and build optional ZIP")
    parser.add_argument("--check", action="store_true", help="Run fast read-only corpus/media/sync/graph verification gate")
    parser.add_argument("--zip", action="store_true", help="Also build deterministic, zero-redundancy distributable offline ZIP package")
    parser.add_argument(
        "--out",
        default="dist/词间-雅思词汇真经-离线版.zip",
        help="Output ZIP path relative to repo root",
    )
    parser.add_argument(
        "--folder",
        default="词间-雅思词汇真经-离线版",
        help="Top-level directory name inside the ZIP archive",
    )
    args = parser.parse_args()

    if args.check and not args.zip:
        return run_check()

    enriched, _, _ = build_lexicon_bundles()
    zh_doc, _ = build_zh_audio_manifest()
    update_vocabulary_data(enriched, zh_doc)
    build_sfx_bundle()
    build_inline_fonts()

    if args.zip:
        build_zip(ROOT / args.out, args.folder)
    if args.check:
        return run_check()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
