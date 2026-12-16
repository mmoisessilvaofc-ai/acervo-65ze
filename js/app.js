// Inicialização: leitura, cache, atualização periódica, service worker, instalação.
import { CONFIG } from './config.js';
import {
  buscarPlanilha, montarEsquema, montarRegistros, comparar, ler, gravar, apagarTudo, calcularIndicador,
} from './dados.js';
import {
  estado, pref, salvarPref, aplicarTema, aviso, irPara, renderTela, renderSinc, renderLista, renderGraficos,
  abrirDetalhe, abrirFiltros, abrirColunas, fecharFolha, prenderFoco, instalacao, versaoSW, abrirArquivados,
} from './ui.js';
import { carregarAvisos, processarLeitura, notificacoesAtivas } from './avisos.js';

let base = null; // dados vistos na abertura anterior (comparação de novos e alterados)
let emAndamento = null;
let relogio = null;
let ultimoDados = null; // última versão aplicada, para saber se a leitura trouxe mudança
let ultimosArquivos = null; // idem, para a aba Arquivamentos

/* ---------- Dados ---------- */

function aplicarDados(dados) {
  const esquema = montarEsquema(dados.cabecalho, dados.linhas);
  const { registros, naoConvertidos } = montarRegistros(esquema, dados.linhas);
  estado.esquema = esquema;
  estado.porNome = new Map(esquema.map((d) => [d.coluna, d]));
  estado.registros = registros;
  estado.naoConvertidos = naoConvertidos;
  estado.avisosTabela = dados.avisos || [];
  estado.buscadoEm = dados.buscadoEm;
  estado.url = dados.url;
  estado.marcas = comparar(dados, base);
  if (base?.linhas?.length) {
    const eb = montarEsquema(base.cabecalho, base.linhas);
    const rb = montarRegistros(eb, base.linhas).registros;
    const pn = new Map(eb.map((d) => [d.coluna, d]));
    estado.indicadoresAntes = CONFIG.painel.indicadores.map((i) => calcularIndicador(i, rb, pn));
    estado.temBase = true;
  }
  if (estado.aberto && !registros.some((r) => r.chave === estado.aberto)) fecharFolha();
}

/* ---------- Arquivamentos ---------- */

const CA = CONFIG.arquivamentos;
// Sem link próprio, usa o link publicado da aba Processos trocando o gid pelo da aba Arquivamentos.
const linkPublicado = () => CA.urlCsv
  || (CONFIG.fonte.urlCsv ? CONFIG.fonte.urlCsv.replace(/([?&]gid=)\d+/, `$1${CA.gid}`) : '');
const fonteArquivos = () => ({
  urlCsv: linkPublicado(), planilhaId: CONFIG.fonte.planilhaId, gid: CA.gid, linhaCabecalho: 'auto',
});

function aplicarArquivos(dados, erro = null) {
  if (!dados) { estado.arquivos = estado.arquivos ? { ...estado.arquivos, erro } : (erro ? { registros: [], erro } : null); return; }
  const esquema = montarEsquema(dados.cabecalho, dados.linhas, CA.colunas);
  const { registros } = montarRegistros(esquema, dados.linhas, CA.chave);
  estado.arquivos = { esquema, porNome: new Map(esquema.map((d) => [d.coluna, d])), registros, buscadoEm: dados.buscadoEm, erro };
}

// Lê a aba Arquivamentos. Nunca lança erro: uma falha mantém a última leitura guardada.
async function atualizarArquivos() {
  if (!CA?.ativo) return false;
  try {
    const r = await buscarPlanilha(fonteArquivos(), CA.chave);
    const dados = { cabecalho: r.cabecalho, linhas: r.linhas, buscadoEm: Date.now() };
    const mudou = JSON.stringify([dados.cabecalho, dados.linhas]) !== JSON.stringify([ultimosArquivos?.cabecalho, ultimosArquivos?.linhas]);
    ultimosArquivos = dados;
    await gravar('arquivos', dados);
    aplicarArquivos(dados);
    return mudou;
  } catch (e) {
    const antes = estado.arquivos?.erro;
    aplicarArquivos(null, e.message);
    return antes !== e.message;
  }
}

async function atualizar({ manual = false } = {}) {
  if (emAndamento) return emAndamento;
  const antes = estado.situacao;
  estado.situacao = 'sincronizando';
  renderSinc();
  if (!estado.registros.length && antes === 'carregando') renderTela();
  emAndamento = (async () => {
    try {
      const r = await buscarPlanilha();
      const dados = { cabecalho: r.cabecalho, linhas: r.linhas, avisos: r.avisos, url: r.url, buscadoEm: Date.now() };
      const mudou = JSON.stringify([dados.cabecalho, dados.linhas]) !== JSON.stringify([ultimoDados?.cabecalho, ultimoDados?.linhas]);
      const anterior = ultimoDados;
      ultimoDados = dados;
      await gravar('dados', dados);
      await gravar('ultimaVista', dados);
      estado.erro = null;
      estado.situacao = 'ok';
      aplicarDados(dados);
      const mudouArq = await atualizarArquivos();
      if (mudou || mudouArq || manual || antes === 'carregando' || antes === 'sincronizando') renderTela();
      if (manual) aviso(mudou ? 'Dados atualizados.' : 'Dados atualizados. Nenhuma mudança na planilha.');
      if (estado.aberto && mudou) abrirDetalhe(estado.aberto);
      if (mudou && anterior) await processarLeitura(anterior, dados).catch(() => {});
    } catch (e) {
      estado.erro = e.message;
      estado.situacao = e.tipo === 'rede' ? 'offline' : 'erro';
      if (!estado.registros.length) renderTela();
      if (manual) aviso(e.tipo === 'rede' ? 'Sem conexão. Os dados guardados continuam disponíveis.' : e.message, { tom: 'erro', duracao: 7000 });
    } finally {
      emAndamento = null;
      renderSinc();
    }
  })();
  return emAndamento;
}


async function iniciar() {
  aplicarTema();
  if (pref.lateralRecolhida) document.getElementById('casca').classList.add('recolhida');
  configurarEventos();
  irPara((location.hash || '#inicio').slice(1));

  await carregarAvisos().catch(() => {});
  base = (await ler('ultimaVista')) || null;
  const cache = await ler('dados');
  if (cache?.linhas) {
    ultimoDados = cache;
    aplicarDados(cache);
    estado.situacao = navigator.onLine ? 'sincronizando' : 'offline';
    renderTela();
    await gravar('ultimaVista', cache);
  }
  const arqCache = await ler('arquivos');
  if (arqCache?.linhas) { ultimosArquivos = arqCache; aplicarArquivos(arqCache); if (estado.registros.length) renderTela(); }
  renderSinc();
  await atualizar();
  agendar();
  setInterval(renderSinc, 30000);
  registrarSW();
}

function agendar() {
  clearInterval(relogio);
  // Em segundo plano o app só continua lendo a planilha se as notificações estiverem ativas.
  relogio = setInterval(() => { if (document.visibilityState === 'visible' || notificacoesAtivas()) atualizar(); }, Math.max(1, pref.intervaloMin) * 60000);
}

/* ---------- Eventos ---------- */

function aplicarFiltroUnico(coluna, valor) {
  estado.filtros = new Map([[coluna, new Set([valor])]]);
  estado.filtroDias = null;
  estado.apenasMudancas = false;
  estado.busca = '';
  estado.pagina = 0;
  irPara('registros', { foco: true });
}

function configurarEventos() {
  window.addEventListener('hashchange', () => irPara(location.hash.slice(1)));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') fecharFolha();
    prenderFoco(e);
  });
  document.getElementById('veu').addEventListener('click', fecharFolha);
  document.getElementById('botao-atualizar').addEventListener('click', () => atualizar({ manual: true }));
  document.getElementById('recolher').addEventListener('click', (e) => {
    const c = document.getElementById('casca');
    c.classList.toggle('recolhida');
    pref.lateralRecolhida = c.classList.contains('recolhida');
    e.currentTarget.setAttribute('aria-expanded', String(!pref.lateralRecolhida));
    e.currentTarget.setAttribute('aria-label', pref.lateralRecolhida ? 'Expandir barra lateral' : 'Recolher barra lateral');
    salvarPref();
    setTimeout(renderGraficos, 260);
  });

  document.addEventListener('click', async (e) => {
    const alvo = e.target;
    const fechar = alvo.closest('[data-fechar-folha]');
    if (fechar) { fecharFolha(); return; }

    const filtrar = alvo.closest('[data-filtrar-coluna]');
    if (filtrar && !filtrar.disabled) { aplicarFiltroUnico(filtrar.dataset.filtrarColuna, filtrar.dataset.filtrarValor); return; }

    const ir = alvo.closest('[data-ir]');
    if (ir) { estado.filtros = new Map(); estado.filtroDias = null; estado.apenasMudancas = false; irPara(ir.dataset.ir, { foco: true }); return; }

    const ord = alvo.closest('[data-ordenar]');
    if (ord) {
      const c = ord.dataset.ordenar;
      estado.ordem = { coluna: c, direcao: estado.ordem.coluna === c && estado.ordem.direcao === 'asc' ? 'desc' : 'asc' };
      estado.pagina = 0;
      renderLista();
      document.querySelector(`[data-ordenar="${CSS.escape(c)}"]`)?.focus();
      const sel = document.getElementById('ordenar');
      if (sel) sel.value = `${c}|${estado.ordem.direcao}`;
      return;
    }

    const arq = alvo.closest('[data-arquivo-resp]');
    if (arq) { abrirArquivados(arq.dataset.arquivoResp); return; }

    const abrir = alvo.closest('[data-abrir]');
    if (abrir) { abrirDetalhe(abrir.dataset.abrir); return; }

    const rap = alvo.closest('[data-rapido]');
    if (rap) {
      const { rapido: col, valor } = rap.dataset;
      const atual = estado.filtros.get(col);
      if (atual?.has(valor) && atual.size === 1) estado.filtros.delete(col);
      else estado.filtros.set(col, new Set([valor]));
      estado.pagina = 0; renderLista(); return;
    }

    const rem = alvo.closest('[data-remover-coluna]');
    if (rem) {
      const s = estado.filtros.get(rem.dataset.removerColuna);
      s?.delete(rem.dataset.removerValor);
      if (s && !s.size) estado.filtros.delete(rem.dataset.removerColuna);
      estado.pagina = 0; renderLista(); return;
    }

    const pag = alvo.closest('[data-pagina]');
    if (pag && !pag.disabled) { estado.pagina = Number(pag.dataset.pagina); renderLista(); document.getElementById('resumo-lista')?.scrollIntoView({ block: 'start' }); return; }

    const copiar = alvo.closest('[data-copiar]');
    if (copiar) {
      try { await navigator.clipboard.writeText(copiar.dataset.copiar); aviso('Número copiado.'); }
      catch { aviso('Não foi possível copiar. Selecione o número e copie manualmente.', { tom: 'erro' }); }
      return;
    }

    const inst = alvo.closest('[data-instalar]');
    if (inst) { instalar(); return; }

    const ac = alvo.closest('[data-acao]');
    if (!ac) return;
    switch (ac.dataset.acao) {
      case 'atualizar': atualizar({ manual: true }); break;
      case 'filtros': abrirFiltros(); break;
      case 'colunas': abrirColunas(); break;
      case 'remover-filtro-dias': estado.filtroDias = null; estado.pagina = 0; renderLista(); break;
      case 'limpar-filtros': estado.filtros = new Map(); estado.filtroDias = null; estado.busca = ''; estado.apenasMudancas = false; estado.pagina = 0; renderTela(); break;
      case 'alternar-mudancas': estado.apenasMudancas = !estado.apenasMudancas; estado.pagina = 0; renderLista(); break;
      case 'ver-mudancas': estado.filtros = new Map(); estado.filtroDias = null; estado.busca = ''; estado.apenasMudancas = true; estado.pagina = 0; irPara('registros', { foco: true }); break;
      case 'colunas-padrao':
        pref.colunas = {}; salvarPref();
        document.querySelectorAll('[data-coluna-visivel]').forEach((c) => { const d = estado.porNome.get(c.dataset.colunaVisivel); c.checked = !!d?.visivel; });
        renderLista(); aviso('Colunas restauradas.'); break;
      case 'apagar-cache':
        if (!confirm('Apagar os dados guardados neste aparelho? A planilha não é alterada.')) return;
        await apagarTudo();
        if ('caches' in window) for (const k of await caches.keys()) if (k.includes('dados')) await caches.delete(k);
        base = null; estado.marcas = new Map(); estado.temBase = false; estado.indicadoresAntes = null;
        aviso('Dados locais apagados. Lendo a planilha de novo.');
        atualizar();
        break;
      default: break;
    }
  });

  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.name === 'periodo-arquivo') { pref.periodoArquivo = t.value; salvarPref(); renderGraficos(); document.querySelector(`input[name="periodo-arquivo"][value="${CSS.escape(t.value)}"]`)?.focus(); }
    if (t.name === 'tema') { pref.tema = t.value; salvarPref(); aplicarTema(); renderGraficos(); }
    if (t.id === 'cfg-intervalo') { pref.intervaloMin = Number(t.value); salvarPref(); agendar(); aviso(`Atualização automática a cada ${pref.intervaloMin} min.`); }
    if (t.dataset.colunaVisivel) {
      pref.colunas[t.dataset.colunaVisivel] = t.checked; salvarPref();
      document.querySelectorAll(`[data-coluna-visivel="${CSS.escape(t.dataset.colunaVisivel)}"]`).forEach((c) => { c.checked = t.checked; });
      renderLista();
    }
  });

  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', aplicarTema);
  matchMedia('(min-width: 1024px)').addEventListener('change', () => renderTela());
  let rz;
  window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (estado.tela === 'inicio') renderGraficos(); }, 150); });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && (!estado.buscadoEm || Date.now() - estado.buscadoEm > 30000)) atualizar();
  });
  window.addEventListener('online', () => atualizar());
  window.addEventListener('offline', () => { estado.situacao = 'offline'; renderSinc(); });

  configurarPuxar();
  configurarInstalacao();
}

/* ---------- Puxar para atualizar ---------- */

function configurarPuxar() {
  const ind = document.getElementById('puxar');
  let y0 = null, dy = 0;
  window.addEventListener('touchstart', (e) => {
    if (window.scrollY > 0 || document.body.classList.contains('com-folha') || e.touches.length !== 1) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0;
  }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    if (dy > 8) { ind.classList.add('visivel'); ind.classList.toggle('pronto', dy > 72); ind.style.setProperty('--puxar', `${Math.min(dy, 96)}px`); }
  }, { passive: true });
  window.addEventListener('touchend', () => {
    if (y0 !== null && dy > 72) atualizar({ manual: true });
    y0 = null; dy = 0;
    ind.classList.remove('visivel', 'pronto');
  });
}

/* ---------- Instalação ---------- */

function configurarInstalacao() {
  const ua = navigator.userAgent;
  instalacao.ios = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  instalacao.instalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    instalacao.evento = e;
    document.querySelectorAll('.botao-instalar').forEach((b) => { b.hidden = false; });
    if (estado.tela === 'configuracoes') renderTela();
  });
  window.addEventListener('appinstalled', () => {
    instalacao.evento = null; instalacao.instalado = true;
    document.querySelectorAll('.botao-instalar').forEach((b) => { b.hidden = true; });
    aviso('App instalado.');
  });
  if (instalacao.ios && !instalacao.instalado && !sessionStorage.getItem('acervo-dica-ios')) {
    sessionStorage.setItem('acervo-dica-ios', '1');
    setTimeout(() => aviso('Para instalar: toque em Compartilhar e depois em Adicionar à Tela de Início.', { duracao: 9000 }), 2500);
  }
}

async function instalar() {
  if (!instalacao.evento) {
    aviso(instalacao.ios ? 'Toque em Compartilhar e depois em Adicionar à Tela de Início.' : 'Use o menu do navegador, opção Instalar app.', { duracao: 7000 });
    return;
  }
  instalacao.evento.prompt();
  await instalacao.evento.userChoice.catch(() => null);
  instalacao.evento = null;
  document.querySelectorAll('.botao-instalar').forEach((b) => { b.hidden = true; });
}

/* ---------- Service worker ---------- */

function registrarSW() {
  if (!('serviceWorker' in navigator)) return;
  // Ao tocar numa notificação, o service worker pede para abrir a tela de avisos.
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.tipo === 'abrir') irPara(e.data.tela || 'avisos', { foco: true });
    if (e.data?.tipo === 'atualizar') atualizar();
  });
  let recarregando = false;
  const tinhaControle = !!navigator.serviceWorker.controller; // na primeira instalação não recarrega
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (recarregando || !tinhaControle) return;
    recarregando = true;
    location.reload();
  });
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.tipo === 'versao') { versaoSW.valor = e.data.versao; if (estado.tela === 'configuracoes') renderTela(); }
  });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const oferecer = (sw) => {
      aviso('Nova versão do app disponível.', {
        duracao: 0,
        acao: { rotulo: 'Atualizar', fn: () => sw.postMessage({ tipo: 'pular-espera' }) },
      });
    };
    if (reg.waiting && navigator.serviceWorker.controller) oferecer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const novo = reg.installing;
      novo?.addEventListener('statechange', () => {
        if (novo.state === 'installed' && navigator.serviceWorker.controller) oferecer(novo);
      });
    });
    setInterval(() => reg.update().catch(() => {}), 60 * 60000);
    navigator.serviceWorker.ready.then((r) => r.active?.postMessage({ tipo: 'versao?' }));
  }).catch(() => { versaoSW.valor = 'indisponível'; });
}

iniciar();
