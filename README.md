# Bairros de Jundiaí

Mapa interativo dos 73 bairros oficiais de Jundiaí e da Serra do Japi. Toque num bairro (no mapa ou na lista)
para ver fotos, pontos, restaurantes, lojas e serviços do Google Maps, os bairros vizinhos e links.

Qualquer pessoa pode usar: mapa de ruas do Google, fotos, lugares por categoria e busca por rua ou lugar
("Jardim Paris", "Rua do Retiro") que diz em que bairro fica. Se o Google falhar, o mapa cai para
MapLibre + OpenFreeMap (só contornos, lista, busca por nome, vizinhos e "em que bairro estou").

A chave do Google está no `app.js`, de propósito: chaves do Maps usadas no navegador são sempre visíveis. O que
protege é a restrição ao endereço do site e às duas APIs e as cotas diárias no Google Cloud.

## Chave do Google (uma vez)

1. Entre em <https://console.cloud.google.com> com sua conta Google e crie um projeto (`bairros-jundiai`).
2. **Faturamento:** vincule uma conta de faturamento (cartão). Cada API tem uma franquia mensal gratuita; o uso
   pessoal desta página deve ficar dentro dela.
3. **APIs e serviços → Biblioteca:** ative **Maps JavaScript API** e **Places API (New)**.
4. **APIs e serviços → Credenciais → Criar credenciais → Chave de API**. Edite a chave:
   - *Restrições de aplicativo:* **Sites** → o endereço onde a página estiver publicada, com `/*` no fim
     (ex.: `https://jaffcunha.github.io/bairros-jundiai/*`).
   - *Restrições de API:* só **Maps JavaScript API** e **Places API (New)**.
5. **Proteção de custo** (recomendado):
   - *APIs e serviços → Places API (New) → Cotas:* baixe os limites "por dia" das buscas: Nearby para 150 e Text Search para 30. Sem nota
     nem avaliações, a busca é cobrada como Pro (5.000 grátis por mês).
   - *Faturamento → Orçamentos e alertas:* um orçamento de R$ 10 com alerta por e-mail (o alerta avisa, não bloqueia).
   - A página tem também um limite próprio de buscas por dia e por aparelho (`LIMITE_PADRAO` no `app.js`).
6. Ponha a chave em `CHAVE`, no começo do `app.js`.

### Quanto cada coisa gasta

- Abrir um bairro: 2 buscas (Pontos e Comer, que também dão as fotos). Cada outra aba: 1 busca. Bairros pequenos
  ao lado de bairros movimentados podem gastar uma busca extra por aba.
- As fotos (até 8 por bairro) só são baixadas quando aparecem na tela.
- Nada é guardado entre sessões (os termos do Google não permitem guardar o conteúdo do Places); reabrir o mesmo
  bairro na mesma sessão não gasta de novo.

## Dados

`data/bairros.geojson` vem da **Malha de Bairros do Censo 2022 do IBGE** (bairros instituídos pela Lei
Complementar 461/2008 de Jundiaí), pelo espelho do projeto [geobr](https://github.com/ipeaGIT/geobr) do Ipea.
A área do município fora de qualquer bairro (142,7 km², a Serra do Japi) entra como uma 74ª área.

Para refazer:

```sh
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python scripts/preparar_bairros.py
```

O script baixa os arquivos (~300 MB, guardados em `data/tmp/`), recorta Jundiaí, simplifica as bordas sem abrir
frestas entre vizinhos e calcula área, vizinhos, ponto do rótulo e uma cor por bairro (vizinhos nunca repetem cor).

## Fotos

As fotos de cada bairro ficam no próprio site (`fotos/<id>/`, créditos em `data/fotos.json`): até 6 do
[Wikimedia Commons](https://commons.wikimedia.org) com coordenada dentro do bairro e, onde há menos de 3, fotos de
rua do [Mapillary](https://www.mapillary.com) (CC BY-SA). As fotos do Google não podem ser guardadas e saíram do site.

```sh
MAPILLARY_TOKEN='MLY|…' python3 scripts/baixar_fotos.py   # só baixa bairros que ainda não têm fotos
```

O token do Mapillary fica fora do repo (no Mac do Jaff: `~/.config/bairros-jundiai/mapillary_token`).

## Rodar localmente

```sh
python3 -m http.server 8000   # e abra http://localhost:8000
```

Para usar a chave localmente, acrescente `http://localhost:8000/*` às restrições de site da chave.
