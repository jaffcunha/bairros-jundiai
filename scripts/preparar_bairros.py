"""Gera data/bairros.geojson a partir da malha de bairros do IBGE (Censo 2022).

Fonte: espelho do IBGE mantido pelo projeto geobr (Ipea) em releases do GitHub.
A área do município que não pertence a nenhum bairro (a Serra do Japi) vira uma
74ª área, marcada como reserva.

Uso (da raiz do repo):
    .venv/bin/python scripts/preparar_bairros.py
"""

from __future__ import annotations

import json
import unicodedata
import urllib.request
from pathlib import Path

import geopandas as gpd
import shapely

RAIZ = Path(__file__).resolve().parent.parent
CACHE = RAIZ / "data" / "tmp"
SAIDA = RAIZ / "data" / "bairros.geojson"

BASE = "https://github.com/ipea/geobr_prep_data/releases/download/v2.0.0/"
BAIRROS = "neighborhoods_2022.parquet"
MUNICIPIOS = "municipalities_2022.parquet"

COD_JUNDIAI = 3525904
UTM = 31983  # SIRGAS 2000 / UTM 23S, em metros
TOLERANCIA_M = 6  # simplificação das bordas, em metros
MIN_FIAPO_M2 = 50_000  # restos de borda menores que isso são descartados
N_CORES = 6


def baixar(nome: str) -> Path:
    CACHE.mkdir(parents=True, exist_ok=True)
    destino = CACHE / nome
    if not destino.exists():
        print(f"baixando {nome}…")
        urllib.request.urlretrieve(BASE + nome, destino)
    return destino


def slug(nome: str) -> str:
    s = unicodedata.normalize("NFKD", nome).encode("ascii", "ignore").decode().lower()
    return "-".join("".join(c if c.isalnum() else " " for c in s).split())


def colorir(vizinhos: dict[str, list[str]]) -> dict[str, int]:
    """Coloração gulosa: vizinhos nunca têm a mesma cor."""
    cor: dict[str, int] = {}
    for b in sorted(vizinhos, key=lambda k: -len(vizinhos[k])):
        usadas = {cor[v] for v in vizinhos[b] if v in cor}
        cor[b] = next(i for i in range(N_CORES) if i not in usadas)
    return cor


def ponto_rotulo(g) -> shapely.Point:
    """Centro do maior círculo inscrito na maior parte: o rótulo cai bem dentro da área."""
    maior = max(getattr(g, "geoms", [g]), key=lambda p: p.area)
    return shapely.Point(shapely.maximum_inscribed_circle(maior, 1).coords[0])


def main() -> None:
    b = gpd.read_parquet(baixar(BAIRROS))
    b = b[b.code_muni == COD_JUNDIAI].to_crs(UTM)
    m = gpd.read_parquet(baixar(MUNICIPIOS))
    m = m[m.code_muni == COD_JUNDIAI].to_crs(UTM)

    linhas = [
        {"nome": r.name_neighborhood, "tipo": "bairro", "codigo": str(int(r.code_neighborhood)), "geom": r.geometry}
        for r in b.itertuples()
    ]

    resto = m.union_all().difference(b.union_all())
    partes = [p for p in getattr(resto, "geoms", [resto]) if p.area >= MIN_FIAPO_M2]
    if partes:
        linhas.append({"nome": "Serra do Japi", "tipo": "reserva", "codigo": "", "geom": shapely.union_all(partes)})

    # Simplifica como uma cobertura: bordas compartilhadas continuam idênticas.
    geoms = shapely.coverage_simplify([l["geom"] for l in linhas], TOLERANCIA_M)
    for l, g in zip(linhas, geoms):
        l["geom"] = shapely.make_valid(g)
        l["id"] = slug(l["nome"])

    # Vizinhança: bordas compartilhadas por mais de 20 m.
    vizinhos: dict[str, list[str]] = {l["id"]: [] for l in linhas}
    for i, a in enumerate(linhas):
        for c in linhas[i + 1 :]:
            if a["geom"].boundary.intersection(c["geom"].boundary).length > 20:
                vizinhos[a["id"]].append(c["id"])
                vizinhos[c["id"]].append(a["id"])
    cores = colorir(vizinhos)

    gdf = gpd.GeoDataFrame(linhas, geometry="geom", crs=UTM)
    gdf["area_km2"] = (gdf.area / 1e6).round(2)
    rotulo = gpd.GeoSeries([ponto_rotulo(g) for g in gdf.geom], crs=UTM)
    gdf = gdf.to_crs(4326)
    rotulo = rotulo.to_crs(4326)

    feats = []
    for (_, r), p in zip(gdf.iterrows(), rotulo):
        geo = json.loads(shapely.to_geojson(shapely.set_precision(r.geom, 1e-5)))
        feats.append(
            {
                "type": "Feature",
                "properties": {
                    "id": r["id"],
                    "nome": r["nome"],
                    "tipo": r["tipo"],
                    "codigo_ibge": r["codigo"],
                    "area_km2": float(r["area_km2"]),
                    "rotulo": [round(p.x, 5), round(p.y, 5)],
                    "vizinhos": sorted(vizinhos[r["id"]]),
                    "cor": cores[r["id"]],
                },
                "geometry": geo,
            }
        )
    feats.sort(key=lambda f: f["properties"]["id"])
    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    SAIDA.write_text(json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False, separators=(",", ":")))
    print(f"{len(feats)} áreas → {SAIDA.relative_to(RAIZ)} ({SAIDA.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
