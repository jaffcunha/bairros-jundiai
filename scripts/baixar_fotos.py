"""Baixa, uma vez, fotos fixas de cada bairro para fotos/<id>/ e escreve data/fotos.json.

Fontes, nesta ordem:
1. Wikimedia Commons: fotos com coordenada dentro do bairro (licenças livres, crédito ao autor).
2. Mapillary: fotos de rua, para completar bairros com poucas fotos do Commons. Precisa de um
   token de cliente em MAPILLARY_TOKEN (https://www.mapillary.com/dashboard/developers).

Só biblioteca padrão do Python. Uso:
    python3 scripts/baixar_fotos.py            # todos os bairros
    python3 scripts/baixar_fotos.py centro     # só alguns
Bairros já baixados são mantidos; apague fotos/<id>/ para refazer.
"""
import json, os, re, sys, time, urllib.parse, urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
POR_BAIRRO = 6
LARGURA = 640  # o carrossel mostra no máximo 340 px de largura (680 em tela retina)
UA = 'bairros-jundiai/1.0 (https://github.com/jaffcunha/bairros-jundiai)'
RUIM = re.compile(r'\b(mapa|map|brasão|bras[aã]o|logo|bandeira|flag|planta|diagram|locator|localiza[cç][aã]o|svg)\b', re.I)


def pedir(url, tentativas=5):
    for i in range(tentativas):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=60) as r:
                return r.read()
        except Exception as e:  # 429 / rede: espera e tenta de novo
            if i == tentativas - 1:
                raise
            time.sleep(5 * (i + 1))


def json_de(url):
    for i in range(6):
        d = json.loads(pedir(url))
        if 'error' not in d:
            return d
        time.sleep(10 * (i + 1))  # Commons limitando a taxa
    raise RuntimeError(d['error'])


def dentro(lng, lat, geom):
    def no_anel(anel):
        d = False
        for (x1, y1), (x2, y2) in zip(anel, anel[1:] + anel[:1]):
            if (y1 > lat) != (y2 > lat) and lng < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
                d = not d
        return d
    polis = geom['coordinates'] if geom['type'] == 'MultiPolygon' else [geom['coordinates']]
    return any(no_anel(p[0]) and not any(no_anel(b) for b in p[1:]) for p in polis)


def caixa(geom):
    pts = [c for p in (geom['coordinates'] if geom['type'] == 'MultiPolygon' else [geom['coordinates']]) for a in p for c in a]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return min(xs), min(ys), max(xs), max(ys)


def limpar(html):
    return re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', html or '')).strip()


BOM = re.compile(r'rua|avenida|\bav\.|pra[cç]a|largo|igreja|catedral|capela|esta[cç][aã]o|parque|bosque|vista|panor|wiki takes|jundia|bairro|centro|ponte|rio |museu|teatro|pal[aá]cio|solar|casa|pr[eé]dio|edif|fachada|escola|mercado|shopping|serra|mata|lago|represa', re.I)
FLICKR = re.compile(r'\(\d{9,}\)$')


def nota(f, nome):
    t = f['titulo']
    return (3 if nome.lower() in t.lower() else 0) + (2 if BOM.search(t) else 0) - (3 if FLICKR.search(t) else 0)


def commons(geom, nome=''):
    x0, y0, x1, y1 = caixa(geom)
    achados, vistos = [], set()
    # a geosearch aceita caixa de até ~10 km; bairros grandes (Serra do Japi) são divididos em blocos
    nx, ny = max(1, int((x1 - x0) / 0.05) + 1), max(1, int((y1 - y0) / 0.05) + 1)
    for i in range(nx):
        for j in range(ny):
            bx0, by0 = x0 + i * (x1 - x0) / nx, y0 + j * (y1 - y0) / ny
            bx1, by1 = bx0 + (x1 - x0) / nx, by0 + (y1 - y0) / ny
            q = urllib.parse.urlencode({'action': 'query', 'list': 'geosearch', 'gsbbox': f'{by1}|{bx0}|{by0}|{bx1}',
                                        'gsnamespace': 6, 'gslimit': 500, 'format': 'json'})
            for g in json_de('https://commons.wikimedia.org/w/api.php?' + q).get('query', {}).get('geosearch', []):
                if g['title'] not in vistos and dentro(g['lon'], g['lat'], geom):
                    vistos.add(g['title']); achados.append(g)
            time.sleep(1)
    candidatos = [g for g in achados if re.search(r'\.jpe?g$', g['title'], re.I) and not RUIM.search(g['title'])]
    fotos = []
    for k in range(0, len(candidatos), 40):
        lote = candidatos[k:k + 40]
        q = urllib.parse.urlencode({'action': 'query', 'titles': '|'.join(g['title'] for g in lote), 'prop': 'imageinfo',
                                    'iiprop': 'url|size|extmetadata', 'iiurlwidth': LARGURA, 'format': 'json'})
        for p in json_de('https://commons.wikimedia.org/w/api.php?' + q).get('query', {}).get('pages', {}).values():
            ii = (p.get('imageinfo') or [{}])[0]
            m = ii.get('extmetadata', {})
            if not ii.get('thumburl') or ii.get('width', 0) < 800 or ii.get('width', 0) < ii.get('height', 1) * 0.9:
                continue  # pequenas ou em pé ficam ruins no carrossel
            fotos.append({'url': ii['thumburl'], 'pagina': ii.get('descriptionurl'), 'fonte': 'Wikimedia Commons',
                          'titulo': limpar(m.get('ObjectName', {}).get('value')) or p['title'][5:].rsplit('.', 1)[0],
                          'autor': limpar(m.get('Artist', {}).get('value')) or 'autor desconhecido',
                          'licenca': limpar(m.get('LicenseShortName', {}).get('value')),
                          'data': limpar(m.get('DateTimeOriginal', {}).get('value'))[:10],
                          'px': ii.get('width', 0) * ii.get('height', 0)})
        time.sleep(1)
    # variedade: as maiores primeiro, no máximo 2 fotos com o mesmo começo de nome (mesma série)
    fotos.sort(key=lambda f: (-nota(f, nome), -f['px']))
    escolha, series = [], {}
    for f in fotos:
        s = re.sub(r'[\d_ ()-]+$', '', f['titulo'])[:25].lower()
        if series.get(s, 0) < 2:
            series[s] = series.get(s, 0) + 1; escolha.append(f)
        if len(escolha) == POR_BAIRRO:
            break
    return escolha


def mapillary(geom, faltam, token):
    x0, y0, x1, y1 = caixa(geom)
    q = urllib.parse.urlencode({'access_token': token, 'bbox': f'{x0},{y0},{x1},{y1}', 'limit': 500,
                                'fields': 'id,geometry,thumb_1024_url,captured_at,creator,is_pano'})
    dados = json_de('https://graph.mapillary.com/images?' + q).get('data', [])
    dados = [d for d in dados if not d.get('is_pano') and d.get('thumb_1024_url') and dentro(*d['geometry']['coordinates'], geom)]
    dados.sort(key=lambda d: -d.get('captured_at', 0))  # mais recentes
    escolha, usados = [], []
    for d in dados:  # espalha pelo bairro: pelo menos ~250 m entre fotos
        lng, lat = d['geometry']['coordinates']
        if all(abs(lng - a) + abs(lat - b) > 0.0025 for a, b in usados):
            usados.append((lng, lat))
            escolha.append({'url': d['thumb_1024_url'], 'pagina': f"https://www.mapillary.com/app/?pKey={d['id']}",
                            'fonte': 'Mapillary', 'titulo': 'Rua do bairro',
                            'autor': (d.get('creator') or {}).get('username') or 'usuário do Mapillary',
                            'licenca': 'CC BY-SA 4.0',
                            'data': time.strftime('%Y-%m-%d', time.gmtime(d.get('captured_at', 0) / 1000))})
        if len(escolha) == faltam:
            break
    return escolha


def main():
    token = os.environ.get('MAPILLARY_TOKEN')
    geo = json.loads((RAIZ / 'data/bairros.geojson').read_text())
    saida = RAIZ / 'data/fotos.json'
    indice = json.loads(saida.read_text()) if saida.exists() else {}
    so = set(sys.argv[1:])
    for f in geo['features']:
        p = f['properties']; bid = p['id']
        if so and bid not in so:
            continue
        pasta = RAIZ / 'fotos' / bid
        atuais = indice.get(bid, [])
        precisa_rua = token and len(atuais) < 3 and not any(a['fonte'] == 'Mapillary' for a in atuais)
        if atuais and not precisa_rua and not so:
            continue
        lista = atuais if (atuais and not so) else commons(f['geometry'], p['nome'])
        if token and len(lista) < 3:
            lista += mapillary(f['geometry'], 3 - len(lista) + 1, token)
        pasta.mkdir(parents=True, exist_ok=True)
        final = []
        for n, foto in enumerate(lista, 1):
            arq = pasta / f'{n}.jpg'
            if not foto.get('arquivo'):
                arq.write_bytes(pedir(foto['url']))
                time.sleep(0.5)
            foto = {k: v for k, v in foto.items() if k not in ('url', 'px')}
            foto['arquivo'] = f'fotos/{bid}/{n}.jpg'
            final.append(foto)
        indice[bid] = final
        saida.write_text(json.dumps(indice, ensure_ascii=False, indent=1, sort_keys=True))
        print(f"{p['nome']:<30} {len(final)} ({', '.join(sorted({x['fonte'] for x in final})) or 'nenhuma'})", flush=True)


if __name__ == '__main__':
    main()
