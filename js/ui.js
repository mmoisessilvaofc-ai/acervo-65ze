// Interface: telas, lista, filtros, detalhe, avisos.
import { CONFIG } from './config.js';
import { normalizar, casa, calcularIndicador } from './dados.js';
import { esc, fmtInt, fmtData, fmtDataHora, fmtRelativo, textoValor, processoHTML, anoNoFuso } from './formato.js';
import { regua, miniRegua, barras, linha, rosca } from './graficos.js';

export const estado = {
  esquema: [],
  porNome: new Map(),
  registros: [],
  marcas: new Map(),
  naoConvertidos: [],
  avisosTabela: [],
  indicadoresAntes: null,
  temBase: false,
  buscadoEm: null,
  url: null,
  situacao: 'carregando',
  erro: null,
  tela: 'inicio',
  busca: '',
  filtros: new Map(),
  filtroDias: null, // { coluna, min, max, rotulo }: faixa numérica usada pelos avisos
  apenasMudancas: false,
  ordem: { ...CONFIG.ordemPadrao },
  agrupar: '',
  pagina: 0,
  porPagina: 50,
  aberto: null,
  arquivos: null, // { esquema, porNome, registros, buscadoEm, erro } da aba Arquivamentos
};

const $ = (s, el = document) => el.querySelector(s);
const desktop = window.matchMedia('(min-width: 1024px)');
const icone = (id) => `<svg class="ic" aria-hidden="true" focusable="false"><use href="#${id}"/></svg>`;

/* ---------- Preferências ---------- */

const PREF = 'acervo65ze:pref';
export const pref = Object.assign({ tema: 'auto', intervaloMin: CONFIG.atualizacao.intervaloMin, colunas: {}, lateralRecolhida: false, periodoArquivo: 'tudo' }, lerPref());
function lerPref() { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch { return {}; } }
export function salvarPref() { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch { /* sem armazenamento */ } }

export function aplicarTema() {
  const raiz = document.documentElement;
  raiz.dataset.tema = pref.tema;
  const escuro = pref.tema === 'escuro' || (pref.tema === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', escuro ? '#06183F' : '#0B2E6F'));
}

const visivel = (def) => (def.coluna in pref.colunas ? pref.colunas[def.coluna] : !!def.visivel);
const colunasVisiveis = () => estado.esquema.filter(visivel).sort((a, b) => a.ordem - b.ordem);
const def = (nome) => estado.porNome.get(nome);
export const rotuloValor = (d, r) => textoValor(d, r.v[d.coluna], r.t[d.coluna]) || '(vazio)';
// Valores usados por filtros e contagens: um campo do tipo lista conta uma vez para cada item.
const valoresFiltro = (d, r) => (d.tipo === 'lista' && r.v[d.coluna]?.length ? r.v[d.coluna] : [rotuloValor(d, r)]);

/* ---------- Avisos temporários ---------- */

export function aviso(texto, { acao, duracao = 4500, tom = '' } = {}) {
  const caixa = $('#avisos');
  const el = document.createElement('div');
  el.className = `aviso ${tom ? 'aviso-' + tom : ''}`;
  el.setAttribute('role', tom === 'erro' ? 'alert' : 'status');
  el.innerHTML = `<span>${esc(texto)}</span>`;
  if (acao) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'botao-link'; b.textContent = acao.rotulo;
    b.addEventListener('click', () => { acao.fn(); el.remove(); });
    el.appendChild(b);
  }
  const x = document.createElement('button');
  x.type = 'button'; x.className = 'botao-icone aviso-fechar'; x.setAttribute('aria-label', 'Fechar aviso'); x.innerHTML = icone('i-fechar');
  x.addEventListener('click', () => el.remove());
  el.appendChild(x);
  caixa.appendChild(el);
  if (duracao) setTimeout(() => el.remove(), duracao);
  return el;
}

/* ---------- Extensões ---------- */

// Módulos opcionais (ex.: avisos) registram aqui suas telas e seus blocos de configuração.
export const extensoes = { telas: {}, configuracoes: [], aoNavegar: [] };

/* ---------- Navegação ---------- */

const TITULOS = { inicio: 'Início', registros: 'Processos', avisos: 'Avisos', configuracoes: 'Configurações' };

export function irPara(tela, { foco = false } = {}) {
  if (!TITULOS[tela]) tela = 'inicio';
  estado.tela = tela;
  document.querySelectorAll('.tela').forEach((s) => { s.hidden = s.dataset.tela !== tela; });
  document.querySelectorAll('[data-tela].nav-item, [data-tela].inf-item').forEach((a) => {
    if (a.dataset.tela === tela) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  $('#titulo-tela').textContent = TITULOS[tela];
  document.title = `${TITULOS[tela]} · ${CONFIG.app.nome}`;
  if (location.hash !== '#' + tela) history.replaceState(null, '', '#' + tela);
  for (const f of extensoes.aoNavegar) f(tela);
  renderTela();
  if (foco) $('#conteudo').focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}

export function renderTela() {
  if (estado.tela === 'inicio') renderInicio();
  else if (estado.tela === 'registros') renderRegistros();
  else if (extensoes.telas[estado.tela]) extensoes.telas[estado.tela]();
  else renderConfiguracoes();
}

/* ---------- Estado de sincronização ---------- */

export function renderSinc() {
  const s = $('#sinc');
  const t = $('#sinc-texto');
  s.dataset.situacao = estado.situacao;
  const quando = estado.buscadoEm ? `Atualizado ${fmtRelativo(estado.buscadoEm)}` : '';
  t.textContent = {
    carregando: 'Carregando',
    sincronizando: estado.buscadoEm ? `Sincronizando · ${quando.toLowerCase()}` : 'Sincronizando',
    ok: quando,
    offline: estado.buscadoEm ? `Sem conexão · ${quando.toLowerCase()}` : 'Sem conexão',
    erro: estado.buscadoEm ? `Falha na leitura · ${quando.toLowerCase()}` : 'Falha na leitura',
  }[estado.situacao] || quando;
  $('#botao-atualizar').classList.toggle('girando', estado.situacao === 'sincronizando');
  const faixa = $('#faixa-offline');
  const mostrar = (estado.situacao === 'offline' || estado.situacao === 'erro') && estado.buscadoEm;
  faixa.hidden = !mostrar;
  if (mostrar) {
    $('#faixa-offline-texto').textContent = estado.situacao === 'offline'
      ? `Você está sem conexão. Dados de ${fmtDataHora(estado.buscadoEm)}.`
      : `${estado.erro || 'Não foi possível ler a planilha.'} Exibindo dados de ${fmtDataHora(estado.buscadoEm)}.`;
  }
}

/* ---------- Início ---------- */

function esqueletoInicio() {
  return `<div class="grade-kpi">${'<div class="kpi esqueleto"></div>'.repeat(6)}</div><div class="cartao esqueleto alto"></div><div class="grade-graficos"><div class="cartao esqueleto medio"></div><div class="cartao esqueleto medio"></div></div>`;
}

function estadoErro() {
  return `<div class="vazio vazio-erro"><h2>Não foi possível carregar a planilha</h2><p>${esc(estado.erro || 'Erro desconhecido.')}</p>` +
    `<p class="vazio-dica">Confira se a aba está publicada na web em CSV e se o link em <code>js/config.js</code> está correto.</p>` +
    `<button type="button" class="botao" data-acao="atualizar">${icone('i-atualizar')}<span>Tentar de novo</span></button></div>`;
}

function itensPorCategoria(coluna, { max, destaque, vazio } = {}) {
  const d = def(coluna);
  if (!d) return [];
  const mapa = new Map();
  for (const r of estado.registros) {
    // Campo do tipo lista: só entram nomes com processo atribuído; processo sem ninguém não gera barra.
    const ks = d.tipo === 'lista' ? r.v[coluna] || [] : [textoValor(d, r.v[coluna], r.t[coluna]) || vazio || d.vazio || '(vazio)'];
    const dest = destaque && casa(r, destaque, estado.porNome);
    for (const k of ks) {
      const it = mapa.get(k) || { rotulo: k, valor: 0, destaque: destaque ? 0 : null };
      it.valor++;
      if (dest) it.destaque++;
      mapa.set(k, it);
    }
  }
  let itens = [...mapa.values()].sort((a, b) => b.valor - a.valor || a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
  if (max && itens.length > max) {
    const resto = itens.slice(max);
    itens = itens.slice(0, max);
    itens.push({
      rotulo: `Outras (${resto.length})`, outros: true,
      valor: resto.reduce((a, b) => a + b.valor, 0),
      destaque: destaque ? resto.reduce((a, b) => a + b.destaque, 0) : null,
    });
  }
  return itens;
}

function grafico(g, largura) {
  const d = def(g.coluna);
  if (!d) return '';
  let corpo = '';
  let classe = '';
  if (g.tipo === 'regua') {
    const r = regua(estado.registros.map((x) => x.v[g.coluna]), { limite: g.limite || 30, largura });
    corpo = `<div class="regua-wrap">${r.svg}</div><p class="regua-legenda"><span><span class="amostra amostra-acento" aria-hidden="true"></span>Até ${g.limite || 30} dias: ${fmtInt(r.total - r.acima)}</span><span><span class="amostra amostra-alerta" aria-hidden="true"></span>Mais de ${g.limite || 30} dias: ${fmtInt(r.acima)}</span></p>`;
    classe = 'cartao-regua';
  } else if (g.tipo === 'barras') {
    corpo = barras(itensPorCategoria(g.coluna, { max: g.max, destaque: g.destaque }), { coluna: g.coluna, destaqueRotulo: g.destaque?.rotulo });
    if (g.destaque) corpo += `<p class="nota-grafico"><span class="amostra amostra-destaque" aria-hidden="true"></span>Parte escura e número após o ponto: ${esc(g.destaque.rotulo)}</p>`;
  } else if (g.tipo === 'linha') {
    const anos = new Map();
    for (const r of estado.registros) {
      const v = r.v[g.coluna];
      if (typeof v !== 'number') continue;
      const a = anoNoFuso(v);
      anos.set(a, (anos.get(a) || 0) + 1);
    }
    const ks = [...anos.keys()].sort((a, b) => a - b);
    const pontos = [];
    if (ks.length) for (let a = ks[0]; a <= ks[ks.length - 1]; a++) pontos.push({ x: String(a), y: anos.get(a) || 0 });
    corpo = `<div class="linha-wrap">${linha(pontos, { largura })}</div>`;
  } else if (g.tipo === 'rosca') {
    const itens = itensPorCategoria(g.coluna);
    corpo = itens.length <= 5 ? rosca(itens, { coluna: g.coluna }) : barras(itens, { coluna: g.coluna });
  }
  const sub = g.subtitulo ? `<p class="cartao-sub">${esc(g.subtitulo)}</p>` : '';
  return `<article class="cartao grafico ${classe}" data-grafico="${g.tipo}"><header><h2>${esc(g.titulo || d.rotulo)}</h2>${sub}</header>${corpo}</article>`;
}

function renderInicio() {
  const el = $('#tela-inicio');
  if (!estado.registros.length) {
    el.innerHTML = estado.situacao === 'carregando' || estado.situacao === 'sincronizando' ? esqueletoInicio()
      : estado.erro ? estadoErro()
      : `<div class="vazio"><h2>A planilha está vazia</h2><p>Nenhum registro foi encontrado abaixo do cabeçalho.</p><button type="button" class="botao" data-acao="atualizar">${icone('i-atualizar')}<span>Atualizar</span></button></div>`;
    return;
  }
  const ind = CONFIG.painel.indicadores.map((i, n) => {
    const v = calcularIndicador(i, estado.registros, estado.porNome);
    const antes = estado.indicadoresAntes?.[n];
    let variacao = '';
    if (estado.temBase && typeof antes === 'number' && typeof v === 'number' && v !== antes) {
      const dlt = v - antes;
      const tom = (dlt > 0) === !!i.piorQuandoSobe ? 'pior' : 'melhor';
      variacao = `<span class="kpi-var var-${tom}">${dlt > 0 ? '+' : '−'}${fmtInt(Math.abs(dlt))} <span class="kpi-var-ref">desde a última abertura</span></span>`;
    }
    const valor = v === null ? 'sem dados' : fmtInt(v);
    const un = i.unidade ? `<span class="kpi-un">${esc(i.unidade)}</span>` : '';
    const classes = [i.tom ? 'kpi-' + i.tom : '', i.cor ? 'kpi-cor kpi-cor-' + i.cor : ''].join(' ').trim();
    const conteudo = `<span class="kpi-rotulo">${esc(i.rotulo)}</span><span class="kpi-valor">${valor}${un}</span>${variacao}`;
    if (i.onde || i.calculo === 'contagem') {
      const attrs = i.onde ? `data-filtrar-coluna="${esc(i.onde.coluna)}" data-filtrar-valor="${esc(i.onde.valor)}"` : 'data-ir="registros"';
      return `<button type="button" class="kpi ${classes}" ${attrs}>${conteudo}<span class="sr">, ver na lista</span></button>`;
    }
    return `<div class="kpi ${classes}">${conteudo}</div>`;
  }).join('');

  const novos = [...estado.marcas.values()].filter((m) => m.tipo === 'novo').length;
  const alterados = estado.marcas.size - novos;
  const mudancas = estado.marcas.size
    ? `<div class="mudancas"><span class="selo selo-novo">Novidades</span><p>${novos ? `${fmtInt(novos)} ${novos === 1 ? 'processo novo' : 'processos novos'}` : ''}${novos && alterados ? ' e ' : ''}${alterados ? `${fmtInt(alterados)} ${alterados === 1 ? 'alterado' : 'alterados'}` : ''} desde a última abertura.</p><button type="button" class="botao botao-secundario" data-acao="ver-mudancas">Ver na lista</button></div>`
    : '';

  const total = estado.registros.length;
  const zona = CONFIG.app.zona;
  const destaque = zona ? `<section class="destaque-zona" aria-label="${esc(zona.nome + ' ' + zona.cidade)}">
    <p class="dz-sobre">${esc(zona.sobre)}</p>
    <p class="dz-zona">${esc(zona.nome)} <span>${esc(zona.cidade)}</span></p>
    <p class="dz-texto">Acervo processual: <strong>${fmtInt(total)}</strong> ${total === 1 ? 'processo' : 'processos'} na planilha.</p>
  </section>` : '';

  el.innerHTML = `${destaque}<div class="grade-kpi">${ind}</div>${mudancas}<div class="area-graficos" id="area-graficos"></div>`;
  renderGraficos();
}

/* ---------- Arquivamentos por responsável ---------- */

const PERIODOS = [['tudo', 'Tudo'], ['mes', 'Este mês'], ['30d', 'Últimos 30 dias']];
const mesNoFuso = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: CONFIG.fuso, year: 'numeric', month: '2-digit' }).format(new Date(ms));

function arquivosNoPeriodo() {
  const A = estado.arquivos;
  if (!A?.registros?.length) return [];
  const ca = CONFIG.arquivamentos;
  const p = pref.periodoArquivo;
  if (p === 'tudo') return A.registros;
  const agora = Date.now();
  return A.registros.filter((r) => {
    const v = r.v[ca.colunaData];
    if (typeof v !== 'number') return false;
    if (p === 'mes') return mesNoFuso(v) === mesNoFuso(agora);
    return v >= agora - 30 * 86400000;
  });
}

const respDe = (r) => {
  const ca = CONFIG.arquivamentos;
  return (r.t[ca.colunaResponsavel] || '').trim() || ca.vazio;
};

function media(nums) {
  return nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : null;
}

function quadroArquivamentos() {
  const ca = CONFIG.arquivamentos;
  if (!ca?.ativo) return '';
  const A = estado.arquivos;
  const cab = `<header><h2>${esc(ca.titulo)}</h2><p class="cartao-sub">${esc(ca.subtitulo)}</p></header>`;
  if (!A || (!A.registros.length && A.erro)) {
    const msg = A?.erro
      ? `Não foi possível ler a aba Arquivamentos: ${esc(A.erro)} Confira se essa aba está publicada na web, como a aba Processos.`
      : 'Lendo a aba Arquivamentos.';
    return `<article class="cartao grafico cartao-arquivos" data-grafico="arquivos">${cab}<p class="grafico-vazio">${msg}</p></article>`;
  }
  const lista = arquivosNoPeriodo();
  const grupos = new Map();
  for (const r of lista) {
    const k = respDe(r);
    const g = grupos.get(k) || { rotulo: k, valor: 0, tempos: [], ultimo: null };
    g.valor++;
    const t = r.v[ca.colunaTempo];
    if (typeof t === 'number') g.tempos.push(t);
    const d = r.v[ca.colunaData];
    if (typeof d === 'number' && (g.ultimo === null || d > g.ultimo)) g.ultimo = d;
    grupos.set(k, g);
  }
  const itens = [...grupos.values()].sort((a, b) => b.valor - a.valor || a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
  const max = Math.max(1, ...itens.map((i) => i.valor));
  const tempoGeral = media(lista.map((r) => r.v[ca.colunaTempo]).filter((x) => typeof x === 'number'));

  const periodo = `<fieldset class="periodo-arquivos"><legend class="sr">Período</legend><div class="segmentado">${PERIODOS.map(([v, t]) =>
    `<label><input type="radio" name="periodo-arquivo" value="${v}" ${pref.periodoArquivo === v ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div></fieldset>`;
  const total = lista.length;
  const resumo = `<p class="arquivos-resumo"><strong>${fmtInt(total)}</strong> ${total === 1 ? 'processo arquivado' : 'processos arquivados'}${tempoGeral !== null ? ` · tempo médio até arquivar: <strong>${fmtInt(tempoGeral)}</strong> ${tempoGeral === 1 ? 'dia' : 'dias'}` : ''}</p>`;

  let corpo;
  if (!itens.length) corpo = '<p class="grafico-vazio">Nenhum arquivamento no período escolhido.</p>';
  else {
    corpo = '<ul class="barras" role="list">' + itens.map((it) => {
      const p = (it.valor / max) * 100;
      const md = media(it.tempos);
      const det = [md !== null ? `média ${fmtInt(md)} ${md === 1 ? 'dia' : 'dias'}` : '', it.ultimo ? `último em ${fmtData(it.ultimo)}` : ''].filter(Boolean).join(' · ');
      return `<li><button type="button" class="barra-linha" data-arquivo-resp="${esc(it.rotulo)}">` +
        `<span class="barra-rotulo" title="${esc(it.rotulo)}">${esc(it.rotulo)}</span>` +
        `<svg class="barra-trilha" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect x="0" y="0" width="${p}" height="10" rx="1.5" class="barra-cheia barra-arquivo"/></svg>` +
        `<span class="barra-valor"><strong>${fmtInt(it.valor)}</strong>${det ? `<span class="barra-dest"> · ${esc(det)}</span>` : ''}</span>` +
        `<span class="sr">, ver os processos arquivados</span></button></li>`;
    }).join('') + '</ul>';
  }
  const rodape = A.erro
    ? `<p class="nota-grafico">Sem conexão com a aba Arquivamentos. Dados de ${esc(fmtDataHora(A.buscadoEm))}.</p>`
    : '<p class="nota-grafico">Toque no nome para ver os processos arquivados.</p>';
  return `<article class="cartao grafico cartao-arquivos" data-grafico="arquivos">${cab}<div class="arquivos-topo">${resumo}${periodo}</div>${corpo}${rodape}</article>`;
}

export function abrirArquivados(resp) {
  const ca = CONFIG.arquivamentos;
  const A = estado.arquivos;
  if (!A) return;
  const lista = arquivosNoPeriodo().filter((r) => respDe(r) === resp)
    .sort((a, b) => (b.v[ca.colunaData] ?? 0) - (a.v[ca.colunaData] ?? 0));
  const d = (n) => A.porNome.get(n);
  const val = (r, n) => (d(n) ? textoValor(d(n), r.v[n], r.t[n]) : '');
  const nomePeriodo = PERIODOS.find(([v]) => v === pref.periodoArquivo)?.[1] || 'Tudo';
  let corpo = `<p class="folha-nota">${fmtInt(lista.length)} ${lista.length === 1 ? 'processo arquivado' : 'processos arquivados'} · período: ${esc(nomePeriodo.toLowerCase())}</p>`;
  if (!lista.length) corpo += '<p class="grafico-vazio">Nenhum processo neste período.</p>';
  else {
    corpo += '<ul class="lista-arquivados" role="list">' + lista.map((r) => {
      const tempo = r.v[ca.colunaTempo];
      const linhas = [
        ['Classe', val(r, 'Classe')],
        ['Arquivado em', val(r, ca.colunaData)],
        ['Até arquivar', typeof tempo === 'number' ? `${fmtInt(tempo)} ${tempo === 1 ? 'dia' : 'dias'}` : ''],
        ['Tarefa anterior', val(r, 'Tarefa anterior')],
        ['Observações', val(r, 'Observações')],
      ].filter(([, v]) => v);
      return `<li class="arquivado"><div class="arquivado-topo">${processoHTML(r.chave)}<button type="button" class="botao-icone" data-copiar="${esc(r.chave)}" aria-label="Copiar número ${esc(r.chave)}">${icone('i-copiar')}</button></div>` +
        `<dl>${linhas.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></li>`;
    }).join('') + '</ul>';
  }
  abrirFolha(`<span class="folha-sobre">Arquivamentos por responsável</span>${esc(resp)}`, corpo, '', { tipo: 'arquivados' });
}

export function renderGraficos() {
  const area = $('#area-graficos');
  if (!area) return;
  const larguraTotal = area.clientWidth || 600;
  const gs = CONFIG.painel.graficos;
  const larguraCol = larguraTotal >= 900 ? (larguraTotal - 16) / 2 : larguraTotal;
  let h = '';
  const reguas = gs.filter((g) => g.tipo === 'regua');
  const outros = gs.filter((g) => g.tipo !== 'regua');
  for (const g of reguas) h += grafico(g, larguraTotal - 40);
  h += quadroArquivamentos();
  h += `<div class="grade-graficos">${outros.map((g) => grafico(g, larguraCol - 40)).join('')}</div>`;
  area.innerHTML = h;
}

/* ---------- Registros ---------- */

function filtrar() {
  const termos = normalizar(estado.busca).split(/\s+/).filter(Boolean);
  return estado.registros.filter((r) => {
    if (estado.apenasMudancas && !estado.marcas.has(r.chave)) return false;
    for (const t of termos) if (!r.busca.includes(t)) return false;
    const fd = estado.filtroDias;
    if (fd) { const n = r.v[fd.coluna]; if (typeof n !== 'number' || n < fd.min || n > fd.max) return false; }
    for (const [col, vals] of estado.filtros) {
      if (!vals.size) continue;
      const d = def(col);
      if (!d || !valoresFiltro(d, r).some((x) => vals.has(x))) return false;
    }
    return true;
  });
}

function comparador(coluna, direcao) {
  const d = def(coluna);
  const sinal = direcao === 'desc' ? -1 : 1;
  const col = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
  return (a, b) => {
    const va = a.v[coluna], vb = b.v[coluna];
    const nulaA = va === null || va === undefined || va === '';
    const nulaB = vb === null || vb === undefined || vb === '';
    if (nulaA && nulaB) return 0;
    if (nulaA) return 1;
    if (nulaB) return -1;
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * sinal;
    if (typeof va === 'boolean') return ((va === vb) ? 0 : va ? -1 : 1) * sinal;
    return col.compare(textoValor(d, va, a.t[coluna]), textoValor(d, vb, b.t[coluna])) * sinal;
  };
}

function ordenar(lista) {
  const { coluna, direcao } = estado.ordem;
  const cmp = def(coluna) ? comparador(coluna, direcao) : () => 0;
  if (estado.agrupar && def(estado.agrupar)) {
    const g = def(estado.agrupar);
    const col = new Intl.Collator('pt-BR', { numeric: true });
    return lista.slice().sort((a, b) => col.compare(rotuloValor(g, a), rotuloValor(g, b)) || cmp(a, b));
  }
  return lista.slice().sort(cmp);
}

const colunasFiltro = () => estado.esquema.filter((d) => d.filtro || (!d.conhecida && ['categoria', 'simnao', 'status'].includes(d.tipo)));
const colunasAgrupar = () => estado.esquema.filter((d) => ['categoria', 'simnao', 'status'].includes(d.tipo));

function montarRegistros(el) {
  el.innerHTML = `
    <div class="barra-ferramentas">
      <label class="busca">${icone('i-busca')}<span class="sr">Buscar processos</span>
        <input type="search" id="busca" placeholder="Buscar número, classe, responsável" autocomplete="off" enterkeyhint="search"></label>
      <div class="ferramentas-botoes">
        <button type="button" class="botao botao-secundario" data-acao="filtros">${icone('i-filtro')}<span>Filtros</span><span class="contador" id="contador-filtros" hidden></span></button>
        <button type="button" class="botao botao-secundario" data-acao="colunas">${icone('i-colunas')}<span>Colunas</span></button>
        <label class="seletor"><span class="sr">Ordenar por</span><select id="ordenar"></select></label>
        <label class="seletor"><span class="sr">Agrupar por</span><select id="agrupar"></select></label>
      </div>
    </div>
    <div class="chips" id="chips" role="group" aria-label="Filtros rápidos e ativos"></div>
    <p class="resumo-lista" id="resumo-lista" aria-live="polite"></p>
    <div id="lista"></div>
    <nav class="paginacao" id="paginacao" aria-label="Paginação"></nav>
    <div id="avisos-conversao"></div>`;
  const busca = $('#busca', el);
  let t;
  busca.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { estado.busca = busca.value; estado.pagina = 0; renderLista(); }, 120); });
  $('#ordenar', el).addEventListener('change', (e) => {
    const [coluna, direcao] = e.target.value.split('|');
    estado.ordem = { coluna, direcao }; estado.pagina = 0; renderLista();
  });
  $('#agrupar', el).addEventListener('change', (e) => { estado.agrupar = e.target.value; estado.pagina = 0; renderLista(); });
  el.dataset.montado = '1';
}

function renderRegistros() {
  const el = $('#tela-registros');
  if (!estado.registros.length) {
    el.dataset.montado = '';
    el.innerHTML = estado.situacao === 'carregando' || estado.situacao === 'sincronizando'
      ? `<div class="lista-cards">${'<div class="card esqueleto"></div>'.repeat(6)}</div>`
      : estado.erro ? estadoErro() : '<div class="vazio"><h2>Nenhum processo na planilha</h2></div>';
    return;
  }
  if (!el.dataset.montado) montarRegistros(el);
  $('#busca').value = estado.busca;
  const ordenaveis = colunasVisiveis();
  if (!ordenaveis.some((d) => d.coluna === estado.ordem.coluna) && def(estado.ordem.coluna)) ordenaveis.push(def(estado.ordem.coluna));
  $('#ordenar').innerHTML = ordenaveis.flatMap((d) => {
    const num = ['numero', 'inteiro', 'moeda', 'percentual', 'data', 'datahora'].includes(d.tipo);
    const [asc, desc] = num ? (d.tipo.startsWith('data') ? ['mais antigos', 'mais recentes'] : ['menor primeiro', 'maior primeiro']) : ['A a Z', 'Z a A'];
    return [['asc', asc], ['desc', desc]].map(([dir, txt]) => `<option value="${esc(d.coluna)}|${dir}" ${estado.ordem.coluna === d.coluna && estado.ordem.direcao === dir ? 'selected' : ''}>Ordenar: ${esc(d.rotulo)}, ${txt}</option>`);
  }).join('');
  $('#agrupar').innerHTML = `<option value="">Sem agrupamento</option>` + colunasAgrupar().map((d) => `<option value="${esc(d.coluna)}" ${estado.agrupar === d.coluna ? 'selected' : ''}>Agrupar: ${esc(d.rotulo)}</option>`).join('');
  renderLista();
}

function selosRegistro(r, nomes) {
  let h = '';
  const m = estado.marcas.get(r.chave);
  if (m) h += `<span class="selo selo-novo">${m.tipo === 'novo' ? 'Novo' : 'Alterado'}</span>`;
  for (const n of nomes) {
    const d = def(n);
    if (!d) continue;
    const v = r.v[n];
    if (d.tipo === 'status') {
      if (!r.t[n]) continue;
      const tom = d.tons?.[r.t[n]] || 'neutro';
      h += `<span class="selo selo-${tom}">${esc(r.t[n])}</span>`;
    } else if (d.tipo === 'simnao') {
      if (v === true) h += `<span class="selo selo-marca">${esc(d.rotulo)}</span>`;
    } else if (r.t[n]) h += `<span class="selo">${esc(textoValor(d, v, r.t[n]))}</span>`;
  }
  return h;
}

function celula(d, r) {
  const v = r.v[d.coluna];
  if (d.tipo === 'processo') return `<button type="button" class="link-registro" data-abrir="${esc(r.chave)}">${processoHTML(r.t[d.coluna])}</button>`;
  if (d.tipo === 'status') {
    if (!r.t[d.coluna]) return '';
    return `<span class="selo selo-${d.tons?.[r.t[d.coluna]] || 'neutro'}">${esc(r.t[d.coluna])}</span>`;
  }
  if (d.regua) return `<span class="celula-regua">${miniRegua(v)}<span class="num">${esc(textoValor(d, v, r.t[d.coluna]))}</span></span>`;
  if (d.tipo === 'simnao' && v === true) return `<span class="sim">Sim</span>`;
  const txt = textoValor(d, v, r.t[d.coluna]);
  const vazio = !r.t[d.coluna];
  return `<span class="${vazio ? 'vazio-celula' : ''}" ${d.tipo === 'texto' && txt.length > 40 ? `title="${esc(txt)}"` : ''}>${esc(txt)}</span>`;
}

const numerica = (d) => ['numero', 'inteiro', 'moeda', 'percentual'].includes(d.tipo);

function tabela(pagina, cols, grupos) {
  let h = `<div class="tabela-wrap" tabindex="0" role="region" aria-label="Tabela de processos"><table class="tabela"><thead><tr>`;
  for (const d of cols) {
    const ativo = estado.ordem.coluna === d.coluna;
    const aria = ativo ? (estado.ordem.direcao === 'asc' ? 'ascending' : 'descending') : 'none';
    h += `<th scope="col" aria-sort="${aria}" class="${numerica(d) ? 'n' : ''}"><button type="button" class="th-botao" data-ordenar="${esc(d.coluna)}">${esc(d.rotulo)}<svg class="ic seta ${ativo ? 'ativa ' + estado.ordem.direcao : ''}" aria-hidden="true"><use href="#i-seta"/></svg></button></th>`;
  }
  h += `</tr></thead><tbody>`;
  let grupoAtual = null;
  for (const r of pagina) {
    if (grupos) {
      const g = rotuloValor(grupos.def, r);
      if (g !== grupoAtual) { grupoAtual = g; h += `<tr class="linha-grupo"><th colspan="${cols.length}" scope="rowgroup">${esc(g)} <span>${fmtInt(grupos.contagem.get(g) || 0)}</span></th></tr>`; }
    }
    const m = estado.marcas.get(r.chave);
    h += `<tr data-abrir="${esc(r.chave)}" class="${m ? 'mudou' : ''} ${estado.aberto === r.chave ? 'selecionada' : ''}">`;
    for (const d of cols) h += `<td class="${numerica(d) ? 'n' : ''}">${celula(d, r)}${d.tipo === 'processo' && m ? ` <span class="selo selo-novo">${m.tipo === 'novo' ? 'Novo' : 'Alterado'}</span>` : ''}</td>`;
    h += `</tr>`;
  }
  return h + `</tbody></table></div>`;
}

function cards(pagina, grupos) {
  const c = CONFIG.card;
  const dReg = estado.esquema.find((d) => d.regua);
  let h = '<ul class="lista-cards" role="list">';
  let grupoAtual = null;
  for (const r of pagina) {
    if (grupos) {
      const g = rotuloValor(grupos.def, r);
      if (g !== grupoAtual) { grupoAtual = g; h += `<li class="card-grupo"><h3>${esc(g)} <span>${fmtInt(grupos.contagem.get(g) || 0)}</span></h3></li>`; }
    }
    const tit = def(c.titulo) ? textoValor(def(c.titulo), r.v[c.titulo], r.t[c.titulo]) : '';
    const sub = def(c.subtitulo) ? textoValor(def(c.subtitulo), r.v[c.subtitulo], r.t[c.subtitulo]) : '';
    const rod = c.rodape.map((n) => def(n)).filter(Boolean).map((d) => `<span><span class="rod-rotulo">${esc(d.rotulo)}</span> ${esc(textoValor(d, r.v[d.coluna], r.t[d.coluna]) || d.vazio || 'não informado')}</span>`).join('');
    const reg = dReg && typeof r.v[dReg.coluna] === 'number'
      ? `<div class="card-regua">${miniRegua(r.v[dReg.coluna])}<span>${fmtInt(r.v[dReg.coluna])} ${r.v[dReg.coluna] === 1 ? 'dia parado' : 'dias parado'}</span></div>` : '';
    h += `<li><button type="button" class="card ${estado.marcas.has(r.chave) ? 'mudou' : ''}" data-abrir="${esc(r.chave)}">
      <span class="card-topo">${processoHTML(r.chave)}<span class="card-classe">${esc(tit)}</span></span>
      <span class="card-sub">${esc(sub)}</span>
      <span class="card-selos">${selosRegistro(r, c.selos)}</span>
      ${reg}
      <span class="card-rodape">${rod}</span>
    </button></li>`;
  }
  return h + '</ul>';
}

export function renderLista() {
  const lista = $('#lista');
  if (!lista) return;
  const res = ordenar(filtrar());
  const total = res.length;
  const paginas = Math.max(1, Math.ceil(total / estado.porPagina));
  estado.pagina = Math.min(estado.pagina, paginas - 1);
  const pagina = res.slice(estado.pagina * estado.porPagina, (estado.pagina + 1) * estado.porPagina);
  let grupos = null;
  if (estado.agrupar && def(estado.agrupar)) {
    const g = def(estado.agrupar);
    const contagem = new Map();
    for (const r of res) { const k = rotuloValor(g, r); contagem.set(k, (contagem.get(k) || 0) + 1); }
    grupos = { def: g, contagem };
  }

  // Chips: rápidos + ativos
  const chips = [];
  for (const f of CONFIG.filtrosRapidos) {
    if (!def(f.coluna)) continue;
    const ativo = estado.filtros.get(f.coluna)?.has(f.valor) && estado.filtros.get(f.coluna).size === 1;
    chips.push(`<button type="button" class="chip ${ativo ? 'ativo' : ''}" aria-pressed="${ativo}" data-rapido="${esc(f.coluna)}" data-valor="${esc(f.valor)}">${esc(f.rotulo)}</button>`);
  }
  if (estado.marcas.size) chips.push(`<button type="button" class="chip ${estado.apenasMudancas ? 'ativo' : ''}" aria-pressed="${estado.apenasMudancas}" data-acao="alternar-mudancas">Novos e alterados (${fmtInt(estado.marcas.size)})</button>`);
  const rapidos = new Set(CONFIG.filtrosRapidos.map((f) => f.coluna + '|' + f.valor));
  for (const [col, vals] of estado.filtros) {
    const d = def(col);
    for (const v of vals) {
      if (vals.size === 1 && rapidos.has(col + '|' + v)) continue;
      chips.push(`<button type="button" class="chip ativo removivel" data-remover-coluna="${esc(col)}" data-remover-valor="${esc(v)}" aria-label="${esc(`Remover filtro ${d?.rotulo || col}: ${v}`)}"><span>${esc(d?.rotulo || col)}: ${esc(v)}</span>${icone('i-fechar')}</button>`);
    }
  }
  if (estado.filtroDias) chips.push(`<button type="button" class="chip ativo removivel" data-acao="remover-filtro-dias" aria-label="${esc(`Remover filtro ${estado.filtroDias.rotulo}`)}"><span>${esc(estado.filtroDias.rotulo)}</span>${icone('i-fechar')}</button>`);
  const nFiltros = [...estado.filtros.values()].reduce((a, s) => a + s.size, 0) + (estado.apenasMudancas ? 1 : 0) + (estado.filtroDias ? 1 : 0);
  if (nFiltros || estado.busca) chips.push(`<button type="button" class="botao-link" data-acao="limpar-filtros">Limpar filtros</button>`);
  $('#chips').innerHTML = chips.join('');
  const cont = $('#contador-filtros');
  cont.hidden = !nFiltros; cont.textContent = nFiltros;

  $('#resumo-lista').textContent = total === estado.registros.length
    ? `${fmtInt(total)} ${total === 1 ? 'processo' : 'processos'}`
    : `${fmtInt(total)} de ${fmtInt(estado.registros.length)} processos`;

  if (!total) {
    lista.innerHTML = `<div class="vazio"><h2>Nenhum processo encontrado</h2><p>Nenhum registro atende à busca e aos filtros escolhidos.</p><button type="button" class="botao" data-acao="limpar-filtros">Limpar filtros</button></div>`;
  } else {
    lista.innerHTML = desktop.matches ? tabela(pagina, colunasVisiveis(), grupos) : cards(pagina, grupos);
  }

  const pag = $('#paginacao');
  if (paginas > 1) {
    pag.innerHTML = `<button type="button" class="botao botao-secundario" data-pagina="${estado.pagina - 1}" ${estado.pagina === 0 ? 'disabled' : ''}>Ver anteriores</button>` +
      `<span>Página ${estado.pagina + 1} de ${paginas}</span>` +
      `<button type="button" class="botao botao-secundario" data-pagina="${estado.pagina + 1}" ${estado.pagina >= paginas - 1 ? 'disabled' : ''}>Ver próximos</button>`;
  } else pag.innerHTML = '';

  const conv = $('#avisos-conversao');
  conv.innerHTML = estado.naoConvertidos.length ? avisoConversao() : '';
}

function avisoConversao() {
  const n = estado.naoConvertidos.length;
  return `<details class="aviso-conversao"><summary>${fmtInt(n)} ${n === 1 ? 'valor não reconhecido' : 'valores não reconhecidos'} na planilha, exibidos como estão</summary><ul>` +
    estado.naoConvertidos.slice(0, 100).map((x) => `<li><strong>${esc(x.chave)}</strong>, ${esc(x.coluna)}: “${esc(x.valor)}”</li>`).join('') +
    `</ul>${n > 100 ? `<p>Mais ${fmtInt(n - 100)} valores omitidos.</p>` : ''}</details>`;
}

/* ---------- Folha (bottom sheet / painel lateral) ---------- */

let focoAnterior = null;
let aoFechar = null;

export function abrirFolha(titulo, corpo, rodape = '', { tipo = '', fechar } = {}) {
  const f = $('#folha');
  focoAnterior = document.activeElement;
  aoFechar = fechar || null;
  f.dataset.tipo = tipo;
  $('#folha-titulo').innerHTML = titulo;
  $('#folha-corpo').innerHTML = corpo;
  $('#folha-corpo').scrollTop = 0;
  $('#folha-rodape').innerHTML = rodape;
  $('#folha-rodape').hidden = !rodape;
  f.hidden = false; $('#veu').hidden = false;
  requestAnimationFrame(() => { f.classList.add('aberta'); $('#veu').classList.add('aberto'); });
  document.body.classList.add('com-folha');
  $('[data-fechar-folha]', f).focus();
}

export function fecharFolha() {
  const f = $('#folha');
  if (f.hidden) return;
  f.classList.remove('aberta'); $('#veu').classList.remove('aberto');
  document.body.classList.remove('com-folha');
  const reduz = matchMedia('(prefers-reduced-motion: reduce)').matches;
  setTimeout(() => { f.hidden = true; $('#veu').hidden = true; }, reduz ? 0 : 220);
  const cb = aoFechar; aoFechar = null;
  estado.aberto = null;
  document.querySelectorAll('tr.selecionada').forEach((tr) => tr.classList.remove('selecionada'));
  if (cb) cb();
  if (focoAnterior && document.contains(focoAnterior)) focoAnterior.focus();
}

export function prenderFoco(e) {
  const f = $('#folha');
  if (f.hidden || e.key !== 'Tab') return;
  const foc = [...f.querySelectorAll('button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled && x.offsetParent !== null);
  if (!foc.length) return;
  const pri = foc[0], ult = foc[foc.length - 1];
  if (e.shiftKey && document.activeElement === pri) { e.preventDefault(); ult.focus(); }
  else if (!e.shiftKey && document.activeElement === ult) { e.preventDefault(); pri.focus(); }
}

export function abrirDetalhe(chave) {
  const r = estado.registros.find((x) => x.chave === chave);
  if (!r) return;
  estado.aberto = chave;
  document.querySelectorAll('tr[data-abrir]').forEach((tr) => tr.classList.toggle('selecionada', tr.dataset.abrir === chave));
  const m = estado.marcas.get(chave);
  const mudou = new Map((m?.campos || []).map((c) => [c.coluna, c.antes]));
  const dReg = estado.esquema.find((d) => d.regua);
  const lim = CONFIG.painel.graficos.find((g) => g.tipo === 'regua')?.limite || 30;
  let corpo = `<div class="detalhe-selos">${selosRegistro(r, [...new Set([...CONFIG.card.selos, ...estado.esquema.filter((d) => d.tipo === 'status').map((d) => d.coluna)])])}</div>`;
  if (dReg && typeof r.v[dReg.coluna] === 'number') {
    const v = r.v[dReg.coluna];
    corpo += `<div class="detalhe-regua">${miniRegua(v, lim, { grande: true })}<p><strong>${fmtInt(v)}</strong> ${v === 1 ? 'dia parado' : 'dias parado'} <span>· limite de ${lim} dias</span></p></div>`;
  }
  if (m?.tipo === 'novo') corpo += `<p class="detalhe-mudanca">Processo novo desde a última abertura.</p>`;
  corpo += '<dl class="campos">';
  const visiveisAntes = estado.esquema.slice().sort((a, b) => (visivel(b) - visivel(a)) || a.ordem - b.ordem);
  for (const d of visiveisAntes) {
    if (d.tipo === 'processo') continue;
    const txt = textoValor(d, r.v[d.coluna], r.t[d.coluna]);
    const k = d.cabecalho || d.coluna;
    const antes = mudou.has(k) ? `<span class="antes">Antes: ${esc(mudou.get(k) || '(vazio)')}</span>` : '';
    corpo += `<div class="campo ${mudou.has(k) ? 'campo-mudou' : ''} ${d.tipo === 'texto' ? 'campo-largo' : ''}"><dt>${esc(d.rotulo)}</dt><dd>${txt ? esc(txt) : '<span class="vazio-celula">Não informado</span>'}${antes}</dd></div>`;
  }
  corpo += '</dl>';
  const rodape = `<button type="button" class="botao botao-secundario" data-copiar="${esc(r.chave)}">${icone('i-copiar')}<span>Copiar número</span></button>`;
  abrirFolha(`<span class="folha-sobre">Processo</span>${processoHTML(r.chave)}`, corpo, rodape, { tipo: 'detalhe' });
}

export function abrirFiltros() {
  const rascunho = new Map([...estado.filtros].map(([k, v]) => [k, new Set(v)]));
  let corpo = '';
  for (const d of colunasFiltro()) {
    const cont = new Map();
    for (const r of estado.registros) for (const k of valoresFiltro(d, r)) cont.set(k, (cont.get(k) || 0) + 1);
    const vals = [...cont.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'));
    corpo += `<fieldset class="grupo-filtro"><legend>${esc(d.rotulo)}</legend><div class="opcoes">`;
    for (const [v, n] of vals) {
      const on = rascunho.get(d.coluna)?.has(v);
      corpo += `<label class="opcao"><input type="checkbox" data-col="${esc(d.coluna)}" value="${esc(v)}" ${on ? 'checked' : ''}><span>${esc(v)}</span><span class="opcao-n">${fmtInt(n)}</span></label>`;
    }
    corpo += `</div></fieldset>`;
  }
  const rodape = `<button type="button" class="botao botao-secundario" data-acao="filtros-limpar">Limpar filtros</button><button type="button" class="botao" data-acao="filtros-aplicar">Aplicar filtros</button>`;
  abrirFolha('Filtros', corpo, rodape, { tipo: 'filtros' });
  $('#folha-corpo').addEventListener('change', (e) => {
    const cb = e.target.closest('input[type=checkbox][data-col]');
    if (!cb) return;
    const s = rascunho.get(cb.dataset.col) || new Set();
    if (cb.checked) s.add(cb.value); else s.delete(cb.value);
    rascunho.set(cb.dataset.col, s);
  });
  $('#folha-rodape').onclick = (e) => {
    const b = e.target.closest('[data-acao]');
    if (!b) return;
    if (b.dataset.acao === 'filtros-limpar') { $('#folha-corpo').querySelectorAll('input[type=checkbox]').forEach((c) => { c.checked = false; }); rascunho.clear(); }
    if (b.dataset.acao === 'filtros-aplicar') {
      estado.filtros = new Map([...rascunho].filter(([, s]) => s.size));
      estado.pagina = 0; fecharFolha(); renderLista();
    }
  };
}

function listaColunasHTML() {
  return `<ul class="lista-colunas" role="list">` + estado.esquema.slice().sort((a, b) => a.ordem - b.ordem).map((d) =>
    `<li><label class="opcao"><input type="checkbox" data-coluna-visivel="${esc(d.coluna)}" ${visivel(d) ? 'checked' : ''} ${d.coluna === CONFIG.chave ? 'disabled' : ''}><span>${esc(d.rotulo)}${d.virtual ? `<small>Reúne: ${esc(d.origem.map((o) => def(o)?.rotulo || o).join(', '))}</small>` : d.rotulo !== d.cabecalho ? `<small>${esc(d.cabecalho)}</small>` : ''}</span>${d.conhecida ? '' : '<span class="selo selo-novo">Nova</span>'}</label></li>`).join('') + '</ul>';
}

export function abrirColunas() {
  abrirFolha('Colunas visíveis', `<p class="folha-nota">A escolha vale para a tabela no computador e fica salva neste aparelho.</p>${listaColunasHTML()}`,
    `<button type="button" class="botao botao-secundario" data-acao="colunas-padrao">Restaurar padrão</button><button type="button" class="botao" data-fechar-folha>Concluir</button>`, { tipo: 'colunas' });
}

/* ---------- Configurações ---------- */

export const instalacao = { evento: null, instalado: false, ios: false };
export const versaoSW = { valor: '' };

function blocoInstalacao() {
  if (instalacao.instalado) return '<p>O app já está instalado neste aparelho.</p>';
  if (instalacao.evento) return `<p>Instale o app para abrir direto da tela inicial, em janela própria.</p><button type="button" class="botao" data-instalar>${icone('i-instalar')}<span>Instalar app</span></button>`;
  if (instalacao.ios) return '<p>No iPhone, toque em <strong>Compartilhar</strong> e depois em <strong>Adicionar à Tela de Início</strong>.</p>';
  return '<p>No Chrome ou no Edge, use o ícone de instalação na barra de endereço ou o menu do navegador, opção <strong>Instalar app</strong>. No iPhone, abra no Safari, toque em Compartilhar e depois em Adicionar à Tela de Início.</p>';
}

function renderConfiguracoes() {
  const el = $('#tela-configuracoes');
  const intervalos = [1, 2, 5, 10, 15, 30, 60];
  if (!intervalos.includes(pref.intervaloMin)) intervalos.push(pref.intervaloMin);
  el.innerHTML = `
  <div class="grade-config">
    <section class="cartao" aria-labelledby="cfg-aparencia"><h2 id="cfg-aparencia">Aparência</h2>
      <fieldset class="campo-tema"><legend>Tema</legend><div class="segmentado">
        ${[['auto', 'Automático'], ['claro', 'Claro'], ['escuro', 'Escuro']].map(([v, t]) => `<label><input type="radio" name="tema" value="${v}" ${pref.tema === v ? 'checked' : ''}><span>${t}</span></label>`).join('')}
      </div></fieldset>
    </section>
    <section class="cartao" aria-labelledby="cfg-atualizacao"><h2 id="cfg-atualizacao">Atualização</h2>
      <label class="campo-form"><span>Intervalo de atualização automática</span>
        <select id="cfg-intervalo">${intervalos.sort((a, b) => a - b).map((n) => `<option value="${n}" ${pref.intervaloMin === n ? 'selected' : ''}>A cada ${n} min</option>`).join('')}</select></label>
      <p class="cfg-info">O app também atualiza ao abrir, ao voltar para a janela e ao puxar a tela para baixo no celular. A publicação do Google pode levar alguns minutos para refletir uma edição na planilha.</p>
      <button type="button" class="botao" data-acao="atualizar">${icone('i-atualizar')}<span>Atualizar agora</span></button>
    </section>
    ${extensoes.configuracoes.map((f) => f()).join('')}
    <section class="cartao cfg-colunas" aria-labelledby="cfg-colunas"><h2 id="cfg-colunas">Colunas visíveis</h2>
      ${estado.esquema.length ? listaColunasHTML() + `<button type="button" class="botao botao-secundario" data-acao="colunas-padrao">Restaurar padrão</button>` : '<p>As colunas aparecem após a primeira leitura da planilha.</p>'}
    </section>
    <section class="cartao" aria-labelledby="cfg-dados"><h2 id="cfg-dados">Dados</h2>
      <dl class="cfg-lista">
        <div><dt>Última leitura</dt><dd>${estado.buscadoEm ? esc(fmtDataHora(estado.buscadoEm)) : 'Ainda não houve leitura'}</dd></div>
        <div><dt>Processos</dt><dd>${fmtInt(estado.registros.length)}</dd></div>
        <div><dt>Colunas lidas</dt><dd>${fmtInt(estado.esquema.length)}</dd></div>
        ${CONFIG.arquivamentos?.ativo ? `<div><dt>Arquivados lidos</dt><dd>${estado.arquivos?.registros ? fmtInt(estado.arquivos.registros.length) : 'ainda não lidos'}${estado.arquivos?.erro ? ` (falha na última leitura: ${esc(estado.arquivos.erro)})` : ''}</dd></div>` : ''}
        <div><dt>Fonte</dt><dd class="quebra">${estado.url ? esc(estado.url.replace(/[?&]_=\d+/, '')) : 'Planilha configurada em js/config.js'}</dd></div>
      </dl>
      ${estado.avisosTabela.length ? `<ul class="cfg-avisos">${estado.avisosTabela.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
      ${estado.naoConvertidos.length ? avisoConversao() : ''}
      <button type="button" class="botao botao-perigo" data-acao="apagar-cache">Apagar dados guardados neste aparelho</button>
    </section>
    <section class="cartao" aria-labelledby="cfg-instalar"><h2 id="cfg-instalar">Instalação</h2>${blocoInstalacao()}</section>
    <section class="cartao" aria-labelledby="cfg-sobre"><h2 id="cfg-sobre">Sobre</h2>
      <dl class="cfg-lista">
        <div><dt>App</dt><dd>${esc(CONFIG.app.nome)}</dd></div>
        <div><dt>Versão</dt><dd>${esc(CONFIG.app.versao)}</dd></div>
        <div><dt>Cache offline</dt><dd>${esc(versaoSW.valor || 'não registrado')}</dd></div>
      </dl>
      <p class="cfg-info">Somente leitura. Para editar um processo, altere a planilha no Google Sheets.</p>
    </section>
  </div>`;
}
