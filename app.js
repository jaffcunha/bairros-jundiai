{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const fmtKm = v => v.toLocaleString('pt-BR', {maximumFractionDigits: 1}) + ' km²';
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

const PALETA = ['#d1495b', '#e9a23b', '#00798c', '#30638e', '#a2557a', '#5c6b73'];
const COR_SERRA = '#2f7a43';
const VINHO = '#5b1a36';
const LIMITE_PADRAO = 150;
const CENTRO = {lat: -23.19, lng: -46.89};

// Tipos do Places API (New), tabela A. A busca ordena por popularidade.
const CATEGORIAS = [
  {id: 'pontos', nome: 'Pontos', tipos: ['tourist_attraction', 'park', 'museum', 'church', 'shopping_mall', 'historical_landmark', 'cultural_center', 'library']},
  {id: 'comer', nome: 'Comer', tipos: ['restaurant', 'cafe', 'bakery', 'bar', 'ice_cream_shop', 'pizza_restaurant']},
  {id: 'lojas', nome: 'Lojas', tipos: ['supermarket', 'clothing_store', 'department_store', 'home_goods_store', 'pet_store', 'hardware_store', 'electronics_store', 'book_store', 'furniture_store']},
  {id: 'servicos', nome: 'Serviços', tipos: ['pharmacy', 'hospital', 'gym', 'bank', 'school', 'veterinary_care', 'post_office']},
];
const CAMPOS = ['id', 'displayName', 'location', 'rating', 'userRatingCount', 'primaryTypeDisplayName', 'photos', 'googleMapsURI', 'formattedAddress'];
const N_FOTOS = 8;

let bairros = [], porId = {}, bboxTotal = null;
let sel = null, aba = 'pontos';
let G = null;            // {Place, Rank} quando o Google carregou
let googleFalhou = false;
let gmap = null, pontos = null, rotulos = null;
let lmap = null, lvoce = null, lselAnt = null; // mapa livre (MapLibre + OpenFreeMap)
const cache = new Map(); // `${bairro}:${categoria}` -> Promise<Place[]> (só nesta sessão)

/* ---------- geometria ---------- */
function dentroAnel([x, y], anel) {
  let d = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i], [xj, yj] = anel[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) d = !d;
  }
  return d;
}
const poligonos = g => g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
const dentro = (p, g) => poligonos(g).some(pol => dentroAnel(p, pol[0]) && !pol.slice(1).some(h => dentroAnel(p, h)));
const bairroEm = (lng, lat) => bairros.find(f => dentro([lng, lat], f.geometry));
function caixa(g) {
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const pol of poligonos(g)) for (const [x, y] of pol[0]) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
  return b;
}
function metros(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
const corDe = p => p.tipo === 'reserva' ? COR_SERRA : PALETA[p.cor % PALETA.length];

/* ---------- uso diário (proteção de custo) ---------- */
function hoje() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function uso() { try { const u = JSON.parse(ls.get('bj:uso') || '{}'); return u.dia === hoje() ? u : {dia: hoje(), n: 0}; } catch { return {dia: hoje(), n: 0}; } }
const limite = () => Number(ls.get('bj:limite')) || LIMITE_PADRAO;
function gastarBusca() {
  const u = uso();
  if (u.n >= limite()) throw new Error(`Limite de ${limite()} buscas por dia atingido. Dá para mudar no menu ☰.`);
  u.n++; ls.set('bj:uso', JSON.stringify(u));
}

/* ---------- aviso ---------- */
function avisar(texto, acao) {
  const el = $('#aviso');
  el.textContent = texto + ' ';
  if (acao) { const b = document.createElement('button'); b.type = 'button'; b.textContent = acao.rotulo; b.onclick = acao.fazer; el.append(b); }
  el.hidden = false;
}
const limparAviso = () => { $('#aviso').hidden = true; };

/* ---------- lista ---------- */
function renderLista() {
  const q = norm($('#q').value), o = $('#ordem').value;
  const l = bairros.filter(f => !q || norm(f.properties.nome).includes(q));
  l.sort((a, b) => o === 'area' ? b.properties.area_km2 - a.properties.area_km2
    : o === 'areaMenor' ? a.properties.area_km2 - b.properties.area_km2
    : a.properties.nome.localeCompare(b.properties.nome, 'pt-BR'));
  $('#itens').innerHTML = l.length ? l.map(f => {
    const p = f.properties;
    return `<li><button type="button" data-id="${esc(p.id)}"><span class="ponto${p.tipo === 'reserva' ? ' serra' : ''}"></span><span class="nome">${esc(p.nome)}${p.tipo === 'reserva' ? ' <small>(área de proteção)</small>' : ''}</span><span class="km">${fmtKm(p.area_km2)}</span></button></li>`;
  }).join('') : `<li class="vazio">Nenhum bairro com esse nome. Toque em Enter para procurar a rua ou o lugar no Google.</li>`;
}

/* ---------- navegação ---------- */
function selecionar(id) {
  if (location.hash.slice(1) === id) rota(); else location.hash = id;
}
function rota() {
  const id = decodeURIComponent(location.hash.slice(1));
  if (porId[id]) mostrarFicha(id); else mostrarLista();
}
function topoPainel() {
  if (matchMedia('(min-width:900px)').matches) $('#painel').scrollTop = 0;
  else window.scrollTo({top: 0});
}
function mostrarLista() {
  sel = null;
  $('#ficha').hidden = true; $('#lista').hidden = false;
  renderLista(); destacar(); limparPontos();
}

/* ---------- ficha ---------- */
function mostrarFicha(id) {
  sel = id;
  const p = porId[id].properties;
  $('#lista').hidden = true;
  const el = $('#ficha'); el.hidden = false;
  const desc = p.tipo === 'reserva' ? 'Área da Serra do Japi, fora dos bairros oficiais' : 'Bairro';
  el.innerHTML = `
    <button type="button" class="voltar" data-voltar>‹ Todos os bairros</button>
    <h2>${esc(p.nome)}</h2>
    <p class="meta">${desc} · ${fmtKm(p.area_km2)} · ${p.vizinhos.length} vizinhos</p>
    <div class="fotos" id="fotos"></div>
    <div class="abas" role="tablist">${CATEGORIAS.map(c => `<button type="button" role="tab" data-aba="${c.id}" aria-selected="${c.id === aba}">${c.nome}</button>`).join('')}</div>
    <ul class="lugares" id="lugares"></ul>
    <h3>Vizinhos</h3>
    <div class="vizinhos">${p.vizinhos.map(v => `<button type="button" data-id="${esc(v)}">${esc(porId[v].properties.nome)}</button>`).join('')}</div>
    <div class="links">
      <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.nome + ', Jundiaí - SP')}" target="_blank" rel="noopener">Abrir no Google Maps</a>
      <a href="https://jundiai.sp.gov.br/conhecaseubairro/" target="_blank" rel="noopener">Conheça seu Bairro (Prefeitura)</a>
    </div>`;
  destacar(); enquadrar(id); topoPainel();
  if (!G) {
    const comChave = !!ls.get('bj:chave') && !googleFalhou;
    $('#fotos').outerHTML = `<div class="fotosVazio">${comChave ? 'Carregando o Google…' : 'Fotos e lugares aparecem com a chave do Google'}</div>`;
    $('#lugares').innerHTML = comChave ? '' : `<li class="estado">Adicione a chave do Google no menu ☰ para ver pontos, restaurantes, lojas e serviços.</li>`;
    return;
  }
  carregarAba(id);
  carregarFotos(id);
}

async function buscarCategoria(id, catId) {
  const k = id + ':' + catId;
  if (!cache.has(k)) {
    const f = porId[id], cat = CATEGORIAS.find(c => c.id === catId);
    const [x0, y0, x1, y1] = f.bbox;
    const centro = {lat: (y0 + y1) / 2, lng: (x0 + x1) / 2};
    const raio = Math.min(50000, Math.max(300, metros(centro, {lat: y1, lng: x1})));
    const pedir = async (center, radius) => {
      gastarBusca();
      const {places} = await G.Place.searchNearby({
        fields: CAMPOS, locationRestriction: {center, radius}, includedTypes: cat.tipos,
        maxResultCount: 20, rankPreference: G.Rank.POPULARITY, language: 'pt-BR', region: 'br',
      });
      return places;
    };
    const p = (async () => {
      const r1 = await pedir(centro, raio);
      let dentroDoBairro = r1.filter(pl => pl.location && dentro([pl.location.lng(), pl.location.lat()], f.geometry));
      // Bairro pequeno ao lado de um bairro movimentado: refaz a busca mais perto do centro do bairro.
      if (dentroDoBairro.length < 6 && r1.length === 20) {
        const [lng, lat] = f.properties.rotulo;
        const r2 = await pedir({lat, lng}, Math.max(250, raio / 2.5));
        const vistos = new Set(dentroDoBairro.map(pl => pl.id));
        dentroDoBairro = dentroDoBairro.concat(r2.filter(pl => !vistos.has(pl.id) && pl.location && dentro([pl.location.lng(), pl.location.lat()], f.geometry)));
      }
      return dentroDoBairro;
    })();
    p.catch(() => cache.delete(k));
    cache.set(k, p);
  }
  return cache.get(k);
}

async function carregarAba(id) {
  const lista = $('#lugares');
  lista.innerHTML = `<li class="estado">Carregando…</li>`;
  try {
    const places = await buscarCategoria(id, aba);
    if (sel !== id || !$('#lugares')) return;
    if (!places.length) { lista.innerHTML = `<li class="estado">Nada encontrado nesta categoria dentro do bairro.</li>`; limparPontos(); return; }
    lista.innerHTML = places.map((pl, i) => {
      const nota = pl.rating ? `${pl.rating.toLocaleString('pt-BR', {minimumFractionDigits: 1})} ★<small>${(pl.userRatingCount || 0).toLocaleString('pt-BR')} aval.</small>` : '';
      const sub = [pl.primaryTypeDisplayName, pl.formattedAddress?.split(' - ')[0]].filter(Boolean).join(' · ');
      return `<li id="lugar-${i + 1}"><a href="${esc(pl.googleMapsURI || '#')}" target="_blank" rel="noopener"><span class="n">${i + 1}</span><span><span class="t">${esc(pl.displayName)}</span><span class="s">${esc(sub)}</span></span><span class="nota">${nota}</span></a></li>`;
    }).join('');
    mostrarPontos(places);
  } catch (e) {
    if (sel === id) lista.innerHTML = `<li class="estado">${esc(e.message || 'Erro ao buscar no Google.')}</li>`;
  }
}

async function carregarFotos(id) {
  const caixaFotos = $('#fotos');
  caixaFotos.innerHTML = `<div class="fotosVazio" style="width:100%">Carregando fotos…</div>`;
  const res = await Promise.allSettled([buscarCategoria(id, 'pontos'), buscarCategoria(id, 'comer')]);
  if (sel !== id || !$('#fotos')) return;
  const vistos = new Set(), fotos = [];
  for (const r of res) if (r.status === 'fulfilled') for (const pl of r.value) {
    if (fotos.length >= N_FOTOS || vistos.has(pl.id) || !pl.photos?.length) continue;
    vistos.add(pl.id); fotos.push([pl, pl.photos[0]]);
  }
  if (!fotos.length) { caixaFotos.outerHTML = `<div class="fotosVazio">Sem fotos dos lugares deste bairro</div>`; return; }
  caixaFotos.innerHTML = fotos.map(([pl, ft]) => {
    const a = ft.authorAttributions?.[0];
    const autor = a ? (a.uri ? `<a href="${esc(a.uri)}" target="_blank" rel="noopener">${esc(a.displayName)}</a>` : esc(a.displayName)) : '';
    return `<figure><img loading="lazy" src="${esc(ft.getURI({maxWidth: 800, maxHeight: 600}))}" alt="${esc(pl.displayName)}"><figcaption>${esc(pl.displayName)}${autor ? ' · foto: ' + autor : ''}</figcaption></figure>`;
  }).join('');
}

/* ---------- mapa: Google ---------- */
function carregarScript(chave) {
  return new Promise((ok, erro) => {
    window.__bjGoogle = ok;
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(chave)}&v=weekly&loading=async&language=pt-BR&region=BR&callback=__bjGoogle`;
    s.async = true;
    s.onerror = () => erro(new Error('Não consegui carregar o Google Maps.'));
    document.head.append(s);
  });
}

async function iniciarGoogle(chave) {
  window.gm_authFailure = () => {
    G = null; gmap = null; pontos = null; rotulos = null; googleFalhou = true;
    usarMapaLivre().then(rota);
    avisar('O Google recusou a chave. Confira a chave e as restrições dela no Google Cloud.', {rotulo: 'Configurar', fazer: abrirConfig});
  };
  await carregarScript(chave);
  const {Map: GMap, OverlayView} = await google.maps.importLibrary('maps');
  const lib = await google.maps.importLibrary('places');
  G = {Place: lib.Place, Rank: lib.SearchNearbyRankPreference};

  $('#mapa').innerHTML = '';
  gmap = new GMap($('#mapa'), {
    center: CENTRO, zoom: 11, gestureHandling: 'greedy', clickableIcons: false,
    mapTypeControl: false, streetViewControl: false, fullscreenControl: false,
  });
  gmap.data.addGeoJson(geo, {idPropertyName: 'id'});
  gmap.data.setStyle(f => {
    const s = f.getProperty('id') === sel;
    const serra = f.getProperty('tipo') === 'reserva';
    return {fillColor: s ? VINHO : serra ? COR_SERRA : VINHO, fillOpacity: s ? 0.1 : serra ? 0.06 : 0.01,
      strokeColor: VINHO, strokeOpacity: s ? 1 : 0.55, strokeWeight: s ? 3.5 : 1.4, zIndex: s ? 2 : 1};
  });
  gmap.data.addListener('click', e => { limparAviso(); selecionar(e.feature.getProperty('id')); });
  gmap.data.addListener('mouseover', e => { gmap.data.overrideStyle(e.feature, {fillOpacity: 0.14}); mostrarDica(e.feature.getProperty('nome'), e.domEvent); });
  gmap.data.addListener('mousemove', e => mostrarDica(e.feature.getProperty('nome'), e.domEvent));
  gmap.data.addListener('mouseout', () => { gmap.data.revertStyle(); esconderDica(); });

  pontos = new google.maps.Data({map: gmap});
  pontos.setStyle(f => f.getProperty('voce')
    ? {icon: {path: google.maps.SymbolPath.CIRCLE, scale: 8, fillColor: '#1a73e8', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 3}, zIndex: 9}
    : {icon: {path: google.maps.SymbolPath.CIRCLE, scale: 11, fillColor: VINHO, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2},
       label: {text: String(f.getProperty('n')), color: '#fff', fontSize: '11px', fontWeight: '600'}, title: f.getProperty('nome'), zIndex: 5});
  pontos.addListener('click', e => {
    const li = document.getElementById('lugar-' + e.feature.getProperty('n'));
    if (li) { li.scrollIntoView({block: 'center', behavior: 'smooth'}); li.querySelector('a').focus({preventScroll: true}); }
  });

  class Rotulos extends OverlayView {
    onAdd() {
      this.div = document.createElement('div');
      this.els = bairros.map(f => { const d = document.createElement('div'); d.className = 'rotulo'; d.textContent = f.properties.nome; this.div.append(d); return [f, d]; });
      this.getPanes().overlayLayer.append(this.div);
    }
    draw() {
      const pr = this.getProjection(); if (!pr) return;
      this.div.classList.toggle('rotulos-off', this.getMap().getZoom() < 12.5);
      for (const [f, d] of this.els) {
        const [lng, lat] = f.properties.rotulo;
        const p = pr.fromLatLngToDivPixel(new google.maps.LatLng(lat, lng));
        d.style.left = p.x + 'px'; d.style.top = p.y + 'px';
        d.classList.toggle('sel', f.properties.id === sel);
      }
    }
    onRemove() { this.div.remove(); }
  }
  rotulos = new Rotulos(); rotulos.setMap(gmap);
  enquadrar(sel);
}

function mostrarPontos(places) {
  if (!pontos) return;
  limparPontos();
  places.forEach((pl, i) => pontos.add({geometry: pl.location, properties: {n: i + 1, nome: pl.displayName}}));
}
function limparPontos() { if (pontos) pontos.forEach(f => { if (!f.getProperty('voce')) pontos.remove(f); }); }
function marcarVoce(lat, lng) {
  if (lmap) {
    if (lvoce) lvoce.remove();
    const el = document.createElement('div'); el.className = 'voce';
    lvoce = new maplibregl.Marker({element: el}).setLngLat([lng, lat]).addTo(lmap);
    return;
  }
  if (!pontos) return;
  pontos.forEach(f => { if (f.getProperty('voce')) pontos.remove(f); });
  pontos.add({geometry: {lat, lng}, properties: {voce: true}});
}

/* ---------- dica com o nome (mouse) ---------- */
function mostrarDica(nome, ev) {
  if (!ev || !('clientX' in ev) || !matchMedia('(hover:hover)').matches) return;
  let d = $('#dica');
  if (!d) { d = document.createElement('div'); d.id = 'dica'; document.body.append(d); }
  d.textContent = nome; d.hidden = false;
  d.style.left = ev.clientX + 'px'; d.style.top = ev.clientY + 'px';
}
function esconderDica() { const d = $('#dica'); if (d) d.hidden = true; }

/* ---------- mapa livre: MapLibre + OpenFreeMap (sem chave) ---------- */
const MAPLIBRE = 'https://unpkg.com/maplibre-gl@4.7.1/dist/';
const ESTILO_LIVRE = 'https://tiles.openfreemap.org/styles/liberty';
function carregarArquivo(tag, url) {
  return new Promise((ok, erro) => {
    const el = document.createElement(tag);
    if (tag === 'link') { el.rel = 'stylesheet'; el.href = url; } else { el.src = url; }
    el.onload = ok; el.onerror = () => erro(new Error('Não consegui carregar o mapa de ruas.'));
    document.head.append(el);
  });
}
const idNum = {}; // feature-state do MapLibre usa ids numéricos
function iniciarLivre() {
  return (async () => {
    if (!window.maplibregl) await Promise.all([carregarArquivo('link', MAPLIBRE + 'maplibre-gl.css'), carregarArquivo('script', MAPLIBRE + 'maplibre-gl.js')]);
    $('#mapa').innerHTML = '';
    const [x0, y0, x1, y1] = bboxTotal;
    const m = new maplibregl.Map({container: $('#mapa'), style: ESTILO_LIVRE, bounds: [[x0, y0], [x1, y1]], fitBoundsOptions: {padding: 16}, attributionControl: {compact: true}, dragRotate: false, pitchWithRotate: false});
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({showCompass: false}), 'top-left');
    await new Promise((ok, erro) => { m.once('load', ok); m.once('error', e => erro(new Error('Não consegui carregar o mapa de ruas.'))); });
    bairros.forEach((f, i) => { idNum[f.properties.id] = i + 1; });
    const areas = {type: 'FeatureCollection', features: bairros.map((f, i) => ({type: 'Feature', id: i + 1, properties: {id: f.properties.id, nome: f.properties.nome, serra: f.properties.tipo === 'reserva'}, geometry: f.geometry}))};
    const rotulosGeo = {type: 'FeatureCollection', features: bairros.map(f => ({type: 'Feature', properties: {id: f.properties.id, nome: f.properties.nome}, geometry: {type: 'Point', coordinates: f.properties.rotulo}}))};
    m.addSource('bairros', {type: 'geojson', data: areas});
    m.addSource('rotulos', {type: 'geojson', data: rotulosGeo});
    m.addLayer({id: 'b-fundo', type: 'fill', source: 'bairros', paint: {
      'fill-color': ['case', ['get', 'serra'], COR_SERRA, VINHO],
      'fill-opacity': ['case', ['boolean', ['feature-state', 'sel'], false], 0.1, ['boolean', ['feature-state', 'hover'], false], 0.12, ['get', 'serra'], 0.07, 0]}});
    m.addLayer({id: 'b-borda', type: 'line', source: 'bairros', paint: {'line-color': VINHO, 'line-opacity': 0.7, 'line-width': 1.6, 'line-dasharray': [3, 2.5]}});
    m.addLayer({id: 'b-sel', type: 'line', source: 'bairros', filter: ['==', ['get', 'id'], ''], paint: {'line-color': VINHO, 'line-width': 3.5}});
    const fonte = ['Noto Sans Bold'];
    m.addLayer({id: 'b-nomes', type: 'symbol', source: 'rotulos', minzoom: 11.5, filter: ['!=', ['get', 'id'], ''], layout: {
      'text-field': ['upcase', ['get', 'nome']], 'text-font': fonte, 'text-size': 11, 'text-letter-spacing': 0.08, 'text-max-width': 8, 'text-padding': 4},
      paint: {'text-color': '#6b4a58', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6}});
    m.addLayer({id: 'b-nome-sel', type: 'symbol', source: 'rotulos', filter: ['==', ['get', 'id'], ''], layout: {
      'text-field': ['upcase', ['get', 'nome']], 'text-font': fonte, 'text-size': 15, 'text-letter-spacing': 0.04, 'text-allow-overlap': true, 'text-max-width': 10},
      paint: {'text-color': VINHO, 'text-halo-color': '#ffffff', 'text-halo-width': 2}});
    let hover = null;
    m.on('mousemove', 'b-fundo', e => {
      const f = e.features[0];
      if (hover !== f.id) { if (hover) m.setFeatureState({source: 'bairros', id: hover}, {hover: false}); hover = f.id; m.setFeatureState({source: 'bairros', id: hover}, {hover: true}); }
      m.getCanvas().style.cursor = 'pointer';
      mostrarDica(f.properties.nome, e.originalEvent);
    });
    m.on('mouseleave', 'b-fundo', () => { if (hover) m.setFeatureState({source: 'bairros', id: hover}, {hover: false}); hover = null; m.getCanvas().style.cursor = ''; esconderDica(); });
    m.on('click', 'b-fundo', e => { limparAviso(); selecionar(e.features[0].properties.id); });
    lmap = m;
    destacar(); enquadrar(sel);
  })();
}

/* ---------- mapa: contornos sem chave ---------- */
function desenharSvg() {
  const [x0, y0, x1, y1] = bboxTotal, k = Math.cos((y0 + y1) / 2 * Math.PI / 180), E = 10000;
  const pr = ([x, y]) => `${((x - x0) * k * E).toFixed(1)},${((y1 - y) * E).toFixed(1)}`;
  const ordem = bairros.slice().sort((a, b) => (a.properties.id === sel) - (b.properties.id === sel));
  const caminhos = ordem.map(f => {
    const d = poligonos(f.geometry).map(pol => pol.map(anel => 'M' + anel.map(pr).join('L') + 'Z').join('')).join('');
    return `<path d="${d}" fill="${corDe(f.properties)}" data-id="${esc(f.properties.id)}" class="${f.properties.id === sel ? 'sel' : ''}"></path>`;
  }).join('');
  const s = sel && porId[sel];
  const rot = s ? (() => { const [x, y] = pr(s.properties.rotulo).split(','); return `<text x="${x}" y="${y}" font-size="${(y1 - y0) * E / 30}">${esc(s.properties.nome)}</text>`; })() : '';
  $('#mapa').innerHTML = `<svg viewBox="0 0 ${((x1 - x0) * k * E).toFixed(0)} ${((y1 - y0) * E).toFixed(0)}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Contornos dos bairros">${caminhos}${rot}</svg>`;
}

function destacar() {
  if (gmap) { gmap.data.setStyle(gmap.data.getStyle()); rotulos?.draw(); }
  else if (lmap) {
    if (lselAnt) lmap.setFeatureState({source: 'bairros', id: lselAnt}, {sel: false});
    lselAnt = sel ? idNum[sel] : null;
    if (lselAnt) lmap.setFeatureState({source: 'bairros', id: lselAnt}, {sel: true});
    const f = ['==', ['get', 'id'], sel || ''];
    lmap.setFilter('b-sel', f); lmap.setFilter('b-nome-sel', f);
    lmap.setFilter('b-nomes', ['!=', ['get', 'id'], sel || '']);
  }
  else if (bboxTotal) desenharSvg();
}
function enquadrar(id) {
  const [x0, y0, x1, y1] = id ? porId[id].bbox : bboxTotal;
  if (gmap) {
    gmap.fitBounds({west: x0, south: y0, east: x1, north: y1}, 32);
    google.maps.event.addListenerOnce(gmap, 'idle', () => { if (gmap.getZoom() > 15) gmap.setZoom(15); });
  }
  else if (lmap) lmap.fitBounds([[x0, y0], [x1, y1]], {padding: 32, maxZoom: 14, duration: 600});
}

/* ---------- busca e localização ---------- */
async function buscar(ev) {
  ev.preventDefault();
  const q = $('#q').value.trim(); if (!q) return;
  limparAviso();
  const nq = norm(q);
  const achados = bairros.filter(f => norm(f.properties.nome).includes(nq));
  const exato = bairros.find(f => norm(f.properties.nome) === nq);
  if (exato || achados.length === 1) { $('#q').value = ''; $('#q').blur(); selecionar((exato || achados[0]).properties.id); return; }
  if (!G) { avisar('Sem a chave do Google, a busca só acha nomes de bairros.', {rotulo: 'Configurar', fazer: abrirConfig}); return; }
  try {
    gastarBusca();
    const [x0, y0, x1, y1] = bboxTotal;
    const {places} = await G.Place.searchByText({
      textQuery: q + ', Jundiaí - SP', fields: ['displayName', 'location', 'formattedAddress'],
      locationRestriction: {west: x0, south: y0, east: x1, north: y1}, maxResultCount: 1, language: 'pt-BR', region: 'br',
    });
    const pl = places[0];
    if (!pl) { avisar(`Não achei “${q}” em Jundiaí.`); return; }
    const f = bairroEm(pl.location.lng(), pl.location.lat());
    if (!f) { avisar(`${pl.displayName} fica fora dos limites de Jundiaí.`); return; }
    $('#q').value = ''; $('#q').blur();
    selecionar(f.properties.id);
    avisar(`${pl.displayName} (${pl.formattedAddress}) fica em ${f.properties.nome}.`);
    marcarVoce(pl.location.lat(), pl.location.lng());
  } catch (e) { avisar('Erro na busca: ' + (e.message || e)); }
}

function ondeEstou() {
  if (!navigator.geolocation) { avisar('Este navegador não informa a localização.'); return; }
  avisar('Procurando sua localização…');
  navigator.geolocation.getCurrentPosition(pos => {
    const {latitude: lat, longitude: lng} = pos.coords;
    const f = bairroEm(lng, lat);
    if (!f) { avisar('Você está fora de Jundiaí.'); return; }
    selecionar(f.properties.id);
    avisar(`Você está em ${f.properties.nome}.`);
    marcarVoce(lat, lng);
  }, err => avisar('Não consegui sua localização: ' + err.message), {enableHighAccuracy: true, timeout: 15000});
}

/* ---------- configurações ---------- */
function abrirConfig() {
  $('#chave').value = ls.get('bj:chave') || '';
  $('#limite').value = limite();
  const u = uso();
  $('#uso').textContent = `Hoje: ${u.n} de ${limite()} buscas no Google. As fotos só carregam quando aparecem na tela.`;
  $('#config').hidden = false; $('#chave').focus();
}
const fecharConfig = () => { $('#config').hidden = true; };

/* ---------- eventos ---------- */
$('#busca').addEventListener('submit', buscar);
$('#q').addEventListener('input', () => { if (sel) location.hash = ''; else renderLista(); });
$('#ordem').addEventListener('change', renderLista);
$('#ondeEstou').addEventListener('click', ondeEstou);
$('#abrirConfig').addEventListener('click', abrirConfig);
$('#fecharConfig').addEventListener('click', fecharConfig);
$('#config').addEventListener('click', e => { if (e.target.id === 'config') fecharConfig(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#config').hidden) fecharConfig(); });
$('#removerChave').addEventListener('click', () => { ls.del('bj:chave'); location.reload(); });
$('#formConfig').addEventListener('submit', e => {
  e.preventDefault();
  const nova = $('#chave').value.trim(), antiga = ls.get('bj:chave') || '';
  ls.set('bj:limite', String(Math.max(10, Number($('#limite').value) || LIMITE_PADRAO)));
  if (nova !== antiga) { nova ? ls.set('bj:chave', nova) : ls.del('bj:chave'); location.reload(); return; }
  fecharConfig();
});
$('#painel').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.voltar !== undefined) { location.hash = ''; return; }
  if (b.dataset.aba) {
    aba = b.dataset.aba;
    document.querySelectorAll('.abas button').forEach(x => x.setAttribute('aria-selected', String(x === b)));
    if (G && sel) carregarAba(sel);
    return;
  }
  if (b.dataset.id) { limparAviso(); $('#q').value = ''; selecionar(b.dataset.id); }
});
$('#mapa').addEventListener('click', e => {
  const p = e.target.closest('path[data-id]');
  if (p) { limparAviso(); selecionar(p.dataset.id); }
});
$('#mapa').addEventListener('mousemove', e => {
  const p = e.target.closest?.('path[data-id]');
  if (p) mostrarDica(porId[p.dataset.id].properties.nome, e); else esconderDica();
});
$('#mapa').addEventListener('mouseleave', esconderDica);
window.addEventListener('hashchange', rota);

/* ---------- início ---------- */
async function usarMapaLivre() {
  try { await iniciarLivre(); }
  catch (e) { lmap = null; desenharSvg(); avisar(e.message + ' Mostrando só os contornos.'); }
}
let geo = null;
(async () => {
  try {
    const r = await fetch('data/bairros.geojson');
    geo = await r.json();
  } catch {
    $('#itens').innerHTML = '<li class="vazio">Não consegui carregar os bairros. Recarregue a página.</li>';
    return;
  }
  bairros = geo.features;
  for (const f of bairros) { f.bbox = caixa(f.geometry); porId[f.properties.id] = f; }
  bboxTotal = bairros.reduce((b, f) => [Math.min(b[0], f.bbox[0]), Math.min(b[1], f.bbox[1]), Math.max(b[2], f.bbox[2]), Math.max(b[3], f.bbox[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  renderLista();
  desenharSvg();
  rota();
  const chave = ls.get('bj:chave');
  if (!chave) {
    await usarMapaLivre();
    avisar('Com a chave do Google aparecem fotos, restaurantes, lojas e serviços de cada bairro.', {rotulo: 'Configurar', fazer: abrirConfig});
    return;
  }
  try { await iniciarGoogle(chave); rota(); }
  catch (e) { googleFalhou = true; await usarMapaLivre(); rota(); avisar((e.message || 'Erro no Google Maps.') + ' Usando só os contornos.', {rotulo: 'Configurar', fazer: abrirConfig}); }
})();
}
