# bairros-jundiai

Mapa interativo dos bairros de Jundiaí, só para uso do Jaff (celular Android e Mac). Língua: português do Brasil.

## Como trabalhar com o Jaff

- Quando abrir algo que depende de uma ação dele (login, página do Google Cloud, formulário), **acompanhe sozinho
  até ele terminar** (consulte o estado em laço: saída do comando, `gcloud`, API) em vez de pedir que ele avise.
  Ele não quer ser babá do Claude.

## Decisões (não reabrir sem o Jaff pedir)

- **Web app estático** (não artifact do claude.ai: lá a página não carrega mapa, fotos nem APIs de fora).
  `index.html` + `app.js` + `estilo.css`, sem build, sem dependências de front.
- **Google Maps JS + Places API (New) ao vivo, do navegador.** A chave fica no `app.js` (site
  público, decisão do Jaff em 11/12/2026; antes ficava no `localStorage`). Protegem: restrição de site e de APIs
  e as cotas diárias no Google Cloud. Os termos do Google proíbem guardar conteúdo do Places (fotos, notas, avaliações): cache só em
  memória, na sessão. Fotos dos bairros são fixas, no repo (`scripts/baixar_fotos.py`: Wikimedia Commons +
  Mapillary), com crédito do autor; o Google só dá a lista de lugares.
- **Limites oficiais:** IBGE, Malha de Bairros 2022 (LC 461/2008) = 73 bairros. O resto do município (Serra do
  Japi) é a 74ª área, `tipo: reserva`. Nomes populares (loteamentos, "Jardim X") não viram polígonos: a busca
  acha o lugar no Google e diz em que bairro oficial ele cai.
- **Custo perto de zero:** busca só ao abrir bairro/aba, fotos com `loading=lazy`, limite diário na própria
  página (`LIMITE_PADRAO` = 150 por aparelho) além das cotas no Google Cloud.
- Hospedagem gratuita.

## Estrutura

| Caminho | O que é |
|---|---|
| `scripts/preparar_bairros.py` | Gera `data/bairros.geojson` (baixa do espelho geobr no GitHub, recorta, `coverage_simplify`, vizinhos, cores). |
| `data/bairros.geojson` | 74 áreas: `id` (slug), `nome`, `tipo` (bairro/reserva), `codigo_ibge`, `area_km2`, `rotulo` [lng,lat], `vizinhos`, `cor` (0–5). |
| `scripts/baixar_fotos.py`, `fotos/`, `data/fotos.json` | Fotos fixas por bairro e créditos. Token do Mapillary em `~/.config/bairros-jundiai/mapillary_token`, nunca no repo. |
| `index.html`, `estilo.css`, `app.js` | A página. Rotas por hash: `#<id do bairro>`. Se o Google falhar: MapLibre ou SVG. |

## Pendências

- População por bairro (Censo 2022, agregados por setor do IBGE) e as regiões da Prefeitura (Norte, Leste…).
- Texto curto "Sobre o bairro" (a partir do "Conheça seu Bairro" da Prefeitura), revisado pelo Jaff.
