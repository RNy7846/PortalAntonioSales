"""Gerador de fotografias SINTÉTICAS de cartões preenchidos (somente para testes).

Usa os PDFs gerados pelo próprio app (testes/gerar-fixtures.test.ts) e a geometria exportada em JSON.
Simula marcações (caneta azul/preta, lápis, dupla, fraca, incompleta, rasura, X) e condições de
captura (perspectiva, rotação, pouca luz, sombra, papel amassado, desfoque, baixa resolução, ruído/JPEG).

Uso:  python testes/py/sintetico.py     (grava em testes/fixtures/img/)
Não substitui fotos reais: serve para medir e evitar regressões no algoritmo.
"""
from __future__ import annotations

import json
import sys
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
import pymupdf


class B:
    def __init__(self, d):
        self.cx, self.cy, self.r = d["cx"], d["cy"], d["r"]


def render_pdf_page(pdf: bytes, page: int = 0, dpi: int = 200) -> np.ndarray:
    doc = pymupdf.open(stream=pdf, filetype="pdf")
    pix = doc[page].get_pixmap(dpi=dpi)
    img = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, pix.n)
    img = img[:, :, :3][:, :, ::-1].copy()  # RGB -> BGR
    return img


@dataclass
class MarkSpec:
    kind: str  # fill | blank | double | weak | partial | erasure | x
    letters: str = ""  # letras afetadas (ex.: "B" ou "BD")
    ink: str = "pen_blue"  # pen_blue | pen_black | pencil

    @property
    def expected(self) -> str:
        if self.kind in ("fill",):
            return self.letters
        if self.kind == "double":
            return ",".join(sorted(self.letters))
        if self.kind == "blank":
            return ""
        if self.kind == "erasure":
            return self.letters[0]  # a primeira letra é a resposta mantida
        return self.letters  # weak/partial/x: intenção do estudante

    @property
    def ambiguous(self) -> bool:
        """Casos em que a revisão manual é o comportamento correto."""
        return self.kind in ("double", "weak", "partial", "erasure", "x")


def _ink_color(ink: str, rng: np.random.Generator, strength: float = 1.0):
    if ink == "pen_blue":
        base = np.array([150, 55, 25], np.float32)
    elif ink == "pen_black":
        base = np.array([35, 35, 35], np.float32)
    else:
        v = rng.uniform(70, 110)
        base = np.array([v, v, v], np.float32)
    white = np.array([250, 250, 250], np.float32)
    c = white + (base - white) * strength
    return tuple(int(x) for x in c)


def _fill_circle(img, cx, cy, r, color, rng, coverage=1.0, texture=0.0):
    pad = int(r) + 3
    x0, y0 = max(0, int(cx) - pad), max(0, int(cy) - pad)
    x1, y1 = min(img.shape[1], int(cx) + pad + 1), min(img.shape[0], int(cy) + pad + 1)
    roi = img[y0:y1, x0:x1]
    mask = np.zeros(roi.shape[:2], np.uint8)
    c = (int(cx) - x0, int(cy) - y0)
    if coverage >= 0.999:
        cv2.circle(mask, c, int(r), 255, -1, cv2.LINE_AA)
    else:
        # preenchimento parcial: setor aleatório
        start = rng.uniform(0, 360)
        cv2.ellipse(mask, c, (int(r), int(r)), 0, start, start + 360 * coverage, 255, -1, cv2.LINE_AA)
    alpha = mask.astype(np.float32) / 255.0
    if texture > 0:
        alpha = np.clip(alpha * rng.normal(1.0, texture, mask.shape).astype(np.float32), 0, 1)
    col = np.array(color, np.float32)
    roi[:] = (roi.astype(np.float32) * (1 - alpha[..., None]) + col * alpha[..., None]).astype(np.uint8)


def apply_marks(img: np.ndarray, lay: dict, marks: dict[int, MarkSpec], dpi: int, rng) -> None:
    s = dpi / 25.4
    for q, spec in marks.items():
        bubbles = {b["letter"]: B(b) for b in lay["bubbles"] if b["q"] == q}
        if spec.kind == "blank":
            continue
        for idx, letter in enumerate(spec.letters):
            b = bubbles[letter]
            cx = b.cx * s + rng.normal(0, 0.25) * s
            cy = b.cy * s + rng.normal(0, 0.25) * s
            r = b.r * s * rng.uniform(0.9, 1.12)
            tex = 0.25 if spec.ink == "pencil" else 0.05
            if spec.kind in ("fill", "double"):
                _fill_circle(img, cx, cy, r, _ink_color(spec.ink, rng, rng.uniform(0.85, 1.0)), rng, 1.0, tex)
            elif spec.kind == "weak":
                _fill_circle(img, cx, cy, r, _ink_color("pencil", rng, rng.uniform(0.28, 0.38)), rng, 1.0, 0.3)
            elif spec.kind == "partial":
                _fill_circle(img, cx, cy, r, _ink_color(spec.ink, rng, 0.95), rng, rng.uniform(0.3, 0.45), tex)
            elif spec.kind == "x":
                col = _ink_color(spec.ink, rng, 0.95)
                d = r * 0.75
                th = max(1, int(0.35 * s))
                cv2.line(img, (int(cx - d), int(cy - d)), (int(cx + d), int(cy + d)), col, th, cv2.LINE_AA)
                cv2.line(img, (int(cx - d), int(cy + d)), (int(cx + d), int(cy - d)), col, th, cv2.LINE_AA)
            elif spec.kind == "erasure":
                if idx == 0:
                    _fill_circle(img, cx, cy, r, _ink_color(spec.ink, rng, 0.95), rng, 1.0, tex)
                else:  # marca apagada: borrão claro
                    _fill_circle(img, cx, cy, r, _ink_color("pencil", rng, rng.uniform(0.25, 0.4)), rng, 1.0, 0.4)


@dataclass
class Capture:
    name: str
    perspective: float = 0.0  # fração do tamanho deslocada nos cantos
    rotation: float = 0.0  # graus
    light_gradient: float = 0.0  # 0..0.6
    shadow: float = 0.0  # 0..0.6
    noise: float = 0.0  # desvio padrão
    blur: float = 0.0  # sigma
    jpeg: int = 92
    scale: float = 1.0  # fator de redução de resolução
    crumple: float = 0.0  # amplitude em px (na resolução de renderização)
    dark: float = 1.0  # multiplicador de brilho global


def capture(img: np.ndarray, cap: Capture, rng: np.random.Generator) -> bytes:
    h, w = img.shape[:2]
    out = img.copy()
    if cap.crumple > 0:
        gx = cv2.GaussianBlur(rng.normal(0, 1, (h // 8, w // 8)).astype(np.float32), (0, 0), 4)
        gy = cv2.GaussianBlur(rng.normal(0, 1, (h // 8, w // 8)).astype(np.float32), (0, 0), 4)
        gx = cv2.resize(gx / (np.abs(gx).max() + 1e-6), (w, h)) * cap.crumple
        gy = cv2.resize(gy / (np.abs(gy).max() + 1e-6), (w, h)) * cap.crumple
        mx, my = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
        out = cv2.remap(out, mx + gx, my + gy, cv2.INTER_LINEAR, borderValue=(250, 250, 250))
        # vincos: variação de brilho ao longo do relevo
        shade = 1.0 + 0.08 * cv2.resize(cv2.GaussianBlur(rng.normal(0, 1, (h // 16, w // 16)).astype(np.float32), (0, 0), 2), (w, h))
        out = np.clip(out.astype(np.float32) * shade[..., None], 0, 255).astype(np.uint8)

    # coloca a folha sobre uma mesa e aplica perspectiva + rotação
    pad = int(0.12 * max(h, w))
    H2, W2 = h + 2 * pad, w + 2 * pad
    table = np.full((H2, W2, 3), (90, 110, 130), np.uint8)
    table = np.clip(table.astype(np.float32) + rng.normal(0, 8, table.shape), 0, 255).astype(np.uint8)
    src = np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float32)
    jitter = rng.uniform(-cap.perspective, cap.perspective, (4, 2)) * np.array([w, h])
    dst = src + pad + jitter.astype(np.float32)
    center = np.array([W2 / 2, H2 / 2], np.float32)
    ang = np.deg2rad(cap.rotation)
    R = np.array([[np.cos(ang), -np.sin(ang)], [np.sin(ang), np.cos(ang)]], np.float32)
    dst = ((dst - center) @ R.T + center).astype(np.float32)
    M = cv2.getPerspectiveTransform(src, dst)
    xs, ys = dst[:, 0], dst[:, 1]
    bw = int(max(xs.max(), W2) - min(xs.min(), 0)) + 2
    bh = int(max(ys.max(), H2) - min(ys.min(), 0)) + 2
    shift = np.array([[1, 0, -min(xs.min(), 0)], [0, 1, -min(ys.min(), 0)], [0, 0, 1]], np.float32)
    M = shift @ M
    table = cv2.resize(table, (bw, bh))
    warped = cv2.warpPerspective(out, M, (bw, bh), borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0))
    mask = cv2.warpPerspective(np.full((h, w), 255, np.uint8), M, (bw, bh))
    res = np.where(mask[..., None] > 0, warped, table).astype(np.float32)

    # iluminação
    yy, xx = np.mgrid[0:bh, 0:bw].astype(np.float32)
    if cap.light_gradient > 0:
        a = rng.uniform(0, 2 * np.pi)
        g = (np.cos(a) * xx / bw + np.sin(a) * yy / bh)
        g = (g - g.min()) / (g.max() - g.min() + 1e-6)
        res *= (1 - cap.light_gradient * g)[..., None]
    if cap.shadow > 0:
        poly = np.array([[rng.uniform(0, bw), 0], [rng.uniform(0, bw), 0], [rng.uniform(0, bw), bh], [rng.uniform(0, bw), bh]], np.int32)
        poly = cv2.convexHull(poly)
        sm = np.zeros((bh, bw), np.float32)
        cv2.fillConvexPoly(sm, poly, 1.0)
        sm = cv2.GaussianBlur(sm, (0, 0), 25)
        res *= (1 - cap.shadow * sm)[..., None]
    res *= cap.dark
    if cap.noise > 0:
        res += rng.normal(0, cap.noise, res.shape)
    res = np.clip(res, 0, 255).astype(np.uint8)
    if cap.blur > 0:
        res = cv2.GaussianBlur(res, (0, 0), cap.blur)
    if cap.scale != 1.0:
        res = cv2.resize(res, None, fx=cap.scale, fy=cap.scale, interpolation=cv2.INTER_AREA)
    ok, enc = cv2.imencode(".jpg", res, [cv2.IMWRITE_JPEG_QUALITY, cap.jpeg])
    assert ok
    return enc.tobytes()


CAPTURES = [
    Capture("frontal"),
    Capture("inclinada", perspective=0.06, rotation=4),
    Capture("rotacionada_90", rotation=90, perspective=0.02),
    Capture("invertida_180", rotation=180, perspective=0.03),
    Capture("perspectiva_forte", perspective=0.12, rotation=-8),
    Capture("baixa_iluminacao", dark=0.45, noise=6, light_gradient=0.3),
    Capture("sombra", shadow=0.55, light_gradient=0.2),
    Capture("amassado", crumple=5, perspective=0.04),
    Capture("amassado_forte", crumple=9, perspective=0.04),
    Capture("desfocada", blur=2.0, perspective=0.03),
    Capture("baixa_resolucao", scale=0.42, perspective=0.03, jpeg=75),
    Capture("ruido_jpeg", noise=10, jpeg=55, perspective=0.03),
]


def random_marks(nq: int, nalt: int, rng: np.random.Generator, hard: bool = True) -> dict[int, MarkSpec]:
    letters = "ABCDEFGH"[:nalt]
    marks: dict[int, MarkSpec] = {}
    kinds = ["fill"] * 10 + ["blank"] * 2
    if hard:
        kinds += ["double", "weak", "partial", "erasure", "x"]
    for q in range(1, nq + 1):
        kind = kinds[rng.integers(len(kinds))]
        ink = ["pen_blue", "pen_black", "pencil"][rng.integers(3)]
        if kind in ("double", "erasure"):
            pair = rng.choice(list(letters), 2, replace=False)
            marks[q] = MarkSpec(kind, "".join(pair), ink)
        elif kind == "blank":
            marks[q] = MarkSpec("blank", "", ink)
        else:
            marks[q] = MarkSpec(kind, letters[rng.integers(nalt)], ink)
    return marks


def main():
    root = Path(__file__).resolve().parents[1] / "fixtures"
    out = root / "img"
    out.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(2026)
    manifest = []
    dpi = 200
    jobs = [("q40_a5", CAPTURES, 2), ("q10_a5", [c for c in CAPTURES if c.name in ("frontal", "inclinada", "sombra", "amassado")], 3), ("q90_a4", [CAPTURES[0], CAPTURES[1]], 1)]
    for name, caps, per in jobs:
        pdf = (root / "pdf" / f"{name}.pdf").read_bytes()
        meta = json.loads((root / "pdf" / f"{name}.json").read_text(encoding="utf-8"))
        lay = meta["layout"]
        page = 0
        for cap in caps:
            for _ in range(per):
                if page >= len(meta["tokens"]):
                    page = 0
                img = render_pdf_page(pdf, page, dpi)
                marks = random_marks(lay["numQuestions"], lay["numAlternatives"], rng, hard=True)
                apply_marks(img, lay, marks, dpi, rng)
                data = capture(img, cap, rng)
                fname = f"{name}_{cap.name}_{page:02d}.jpg"
                (out / fname).write_bytes(data)
                manifest.append({
                    "file": fname, "condition": cap.name, "layout": name, "token": meta["tokens"][page],
                    "numQuestions": lay["numQuestions"], "numAlternatives": lay["numAlternatives"],
                    "marks": {str(q): {"kind": m.kind, "letters": m.letters, "expected": m.expected, "ambiguous": m.ambiguous} for q, m in marks.items()},
                })
                page += 1
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")
    print(f"{len(manifest)} imagens geradas em {out}")


if __name__ == "__main__":
    main()
