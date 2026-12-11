# Bairros de Jundiaí

Mapa interativo dos 73 bairros oficiais de Jundiaí e da Serra do Japi. Toque num bairro (no mapa ou na lista)
para ver fotos, pontos, restaurantes, lojas e serviços do Google Maps, os bairros vizinhos e links.

- **Sem chave do Google:** contornos dos bairros, lista, busca por nome, vizinhos e "em que bairro estou".
- **Com a chave:** mapa de ruas do Google, fotos, lugares por categoria e busca por rua ou lugar ("Jardim
  Paris", "Rua do Retiro") que diz em que bairro fica.

A chave fica só no aparelho (no `localStorage` do navegador), nunca no código.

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
   - A página tem também um limite próprio de buscas por dia (padrão 150, no menu ☰).
6. Abra a página, toque em ☰, cole a chave e salve.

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

## Rodar localmente

```sh
python3 -m http.server 8000   # e abra http://localhost:8000
```

Para usar a chave localmente, acrescente `http://localhost:8000/*` às restrições de site da chave.
