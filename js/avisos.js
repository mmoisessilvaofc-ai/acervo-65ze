// Avisos: histórico de mudanças da planilha, resumo de pendências e notificações no aparelho.
import { CONFIG } from './config.js';
import { ler, gravar } from './dados.js';
import { detectarEventos, doPerfil } from './eventos.js';
import { esc, fmtInt, fmtData, processoHTML } from './formato.js';
import {
  estado, pref, salvarPref, aviso, irPara, renderTela, abrirDetalhe, extensoes,
} from './ui.js';

const N = CONFIG.notificacoes;
const TIPOS = Object.keys(N.tipos);
const COL_PERFIL = CONFIG.camposReunidos?.[0]?.coluna || 'Servidor ou setor';
const MAX_EVENTOS = 400;
const icone = (id) => `<svg class="ic" aria-hidden="true" focusable="false"><use href="#${id}"/></svg>`;

// Preferências próprias dos avisos (guardadas junto das demais).
pref.notif = Object.assign(
  { perfil: '', sistema: false, tipos: Object.fromEntries(TIPOS.map((t) => [t, N.tipos[t][1]])) },
  pref.notif || {},
);
for (const t of TIPOS) if (!(t in pref.notif.tipos)) pref.notif.tipos[t] = N.tipos[t][1];

let eventos = [];
let destacar = new Set(); // avisos não lidos na hora em que a tela foi aberta

/* ---------- Armazenamento ---------- */

export async function carregarAvisos() {
  eventos = (await ler('eventos')) || [];
  atualizarContador();
}

async function guardar() {
  const corte = Date.now() - N.guardarDias * 86400000;
  eventos = eventos.filter((e) => e.quando >= corte).slice(0, MAX_EVENTOS);
  await gravar('eventos', eventos);
}

const visiveis = () => eventos.filter((e) => pref.notif.tipos[e.tipo] && doPerfil(e, pref.notif.perfil));
const naoLidos = () => visiveis().filter((e) => !e.lido);

function atualizarContador() {
  const n = naoLidos().length;
  document.querySelectorAll('.contador-avisos').forEach((el) => {
    el.hidden = !n;
    el.textContent = n > 99 ? '99+' : String(n);
  });
  document.querySelectorAll('[data-tela="avisos"].nav-item, [data-tela="avisos"].inf-item').forEach((a) => {
    a.setAttribute('aria-label', n ? `Avisos, ${n} ${n === 1 ? 'não lido' : 'não lidos'}` : 'Avisos');
  });
  if ('setAppBadge' in navigator) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
}

/* ---------- Detecção a cada leitura ---------- */

// Chamado pelo app depois de cada leitura bem-sucedida da planilha.
export async function processarLeitura(anterior, atual) {
  const novos = detectarEventos(anterior, atual, Date.now());
  if (!novos.length) return [];
  // O mesmo fato não é registrado duas vezes no mesmo dia.
  const dia = (ms) => fmtData(ms);
  const existentes = new Set(eventos.map((e) => `${e.id}|${dia(e.quando)}`));
  const inseridos = novos.filter((e) => !existentes.has(`${e.id}|${dia(e.quando)}`));
  if (!inseridos.length) return [];
  eventos = [...inseridos, ...eventos];
  await guardar();
  atualizarContador();
  const meus = inseridos.filter((e) => pref.notif.tipos[e.tipo] && doPerfil(e, pref.notif.perfil));
  if (meus.length) await notificar(meus);
  if (estado.tela === 'avisos') renderTela();
  return inseridos;
}

/* ---------- Notificações ---------- */

const suporta = () => 'Notification' in window && 'serviceWorker' in navigator;
const ehIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const instalado = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/* ---------- Push: aviso com o app fechado, enviado pelo script da planilha ---------- */

const SERVIDOR = N.servidorPush || '';
const temPush = () => !!SERVIDOR && suporta() && 'PushManager' in window;
let chaveVapid = null;

const b64url = (s) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};
const mesmaChave = (a, b) => a && b && a.byteLength === b.byteLength && new Uint8Array(a).every((x, i) => x === b[i]);

async function obterChave() {
  if (chaveVapid) return chaveVapid;
  chaveVapid = (await ler('pushChave').catch(() => null)) || null;
  try {
    const r = await fetch(`${SERVIDOR}?acao=chave`, { cache: 'no-store' });
    const j = await r.json();
    if (j.chave) { chaveVapid = j.chave; gravar('pushChave', j.chave).catch(() => {}); }
  } catch { /* sem rede: usa a chave guardada */ }
  return chaveVapid;
}

async function enviarAoServidor(corpo) {
  const r = await fetch(SERVIDOR, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(corpo) });
  return r.json();
}

const aparelho = () => {
  const ua = navigator.userAgent;
  const so = /iphone|ipad/i.test(ua) ? 'iPhone/iPad' : /android/i.test(ua) ? 'Android' : /windows/i.test(ua) ? 'Windows' : /mac/i.test(ua) ? 'Mac' : 'Outro';
  return `${so}${instalado() ? ', app instalado' : ', navegador'}`;
};

// Cria (ou renova) a inscrição de push e informa perfil e tipos ao script.
async function assinarPush() {
  if (!temPush()) return false;
  const chave = await obterChave();
  if (!chave) return false;
  const reg = await navigator.serviceWorker.ready;
  const k = b64url(chave);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !mesmaChave(sub.options?.applicationServerKey, k)) { await sub.unsubscribe().catch(() => {}); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k });
  const r = await enviarAoServidor({
    acao: 'assinar', assinatura: sub.toJSON(), perfil: pref.notif.perfil,
    tipos: TIPOS.filter((t) => pref.notif.tipos[t]), aparelho: aparelho(),
  });
  if (!r.ok) throw new Error(r.erro || 'O servidor recusou a inscrição.');
  await gravar('push', { url: SERVIDOR, id: r.id });
  pref.notif.push = true;
  salvarPref();
  return true;
}

async function cancelarPush() {
  pref.notif.push = false;
  salvarPref();
  if (!temPush()) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await enviarAoServidor({ acao: 'cancelar', assinatura: sub.toJSON() }).catch(() => {});
      await sub.unsubscribe();
    }
  } catch { /* nada a desfazer */ }
}

let renovar = null;
function renovarPush() {
  if (!pref.notif.push || !temPush()) return;
  clearTimeout(renovar);
  renovar = setTimeout(() => assinarPush().catch(() => {}), 800);
}

function textoNotificacao(lista) {
  if (lista.length === 1) {
    const e = lista[0];
    return { titulo: N.tipos[e.tipo][0], corpo: `${e.chave}\n${e.texto}` };
  }
  const porTipo = new Map();
  for (const e of lista) porTipo.set(e.tipo, (porTipo.get(e.tipo) || 0) + 1);
  const resumo = [...porTipo].map(([t, n]) => `${N.tipos[t][0]}: ${n}`).join('\n');
  return { titulo: `${lista.length} avisos no acervo`, corpo: resumo };
}

async function mostrarNoSistema(titulo, corpo) {
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification(titulo, {
    body: corpo, tag: 'acervo-avisos', renotify: true,
    icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', lang: 'pt-BR', data: { url: './#avisos' },
  });
}

async function notificar(lista) {
  const { titulo, corpo } = textoNotificacao(lista);
  const podeSistema = pref.notif.sistema && suporta() && Notification.permission === 'granted';
  // Com o push ativo, quem notifica em segundo plano é o script da planilha (evita aviso em dobro).
  if (document.visibilityState === 'hidden' && podeSistema && pref.notif.push) return;
  if (document.visibilityState === 'hidden' && podeSistema) {
    try { await mostrarNoSistema(titulo, corpo); return; } catch { /* segue para o aviso na tela */ }
  }
  if (estado.tela === 'avisos') return;
  const el = aviso(lista.length === 1 ? `${titulo}: ${lista[0].chave}` : titulo, {
    duracao: 9000, acao: { rotulo: 'Ver avisos', fn: () => irPara('avisos', { foco: true }) },
  });
  el.classList.add('aviso-de-avisos');
}

async function ativarSistema() {
  if (!suporta()) { aviso('Este navegador não oferece notificações.', { tom: 'erro' }); return; }
  if (ehIOS() && !instalado()) {
    aviso('No iPhone, instale o app na Tela de Início e ative as notificações por ele.', { duracao: 9000 });
    return;
  }
  let pushOk = false;
  let falhaPush = '';
  // A inscrição de push pede a permissão no mesmo toque (exigência do iPhone).
  if (temPush() && Notification.permission !== 'denied') {
    try { pushOk = await assinarPush(); } catch (e) { falhaPush = e.message; }
  }
  const r = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  pref.notif.sistema = r === 'granted';
  if (r !== 'granted') pref.notif.push = false;
  salvarPref();
  if (r !== 'granted') aviso('As notificações estão bloqueadas. Libere nas configurações do navegador, em Permissões do site.', { tom: 'erro', duracao: 9000 });
  else if (pushOk) aviso('Notificações ativadas neste aparelho, inclusive com o app fechado.');
  else if (temPush()) aviso(`Notificações ativadas com o app aberto. Não foi possível registrar o aviso com o app fechado${falhaPush ? `: ${falhaPush}` : ''}.`, { tom: 'erro', duracao: 9000 });
  else aviso('Notificações ativadas neste aparelho.');
  renderTela();
}

/* ---------- Resumo da situação ---------- */

function noPerfil(r) {
  const p = pref.notif.perfil;
  return !p || (r.v[COL_PERFIL] || []).includes(p);
}

function resumo() {
  const c = N.colunas;
  const regs = estado.registros.filter(noPerfil);
  const dias = (r) => (typeof r.v[c.dias] === 'number' ? r.v[c.dias] : null);
  const ini = N.limiteDias - N.antecedenciaDias;
  return {
    parados: regs.filter((r) => r.t[c.alerta]?.trim() === c.valorAlerta).length,
    perto: regs.filter((r) => { const d = dias(r); return d !== null && d >= ini && d <= N.limiteDias && r.t[c.alerta]?.trim() !== c.valorAlerta; }).length,
    pendentes: regs.filter((r) => r.v[c.pendente] === true).length,
    prioritarios: regs.filter((r) => r.v[c.prioritario] === true && r.v[c.pendente] === true).length,
    total: regs.length,
  };
}

function abrirLista(qual) {
  const c = N.colunas;
  const filtros = new Map();
  if (pref.notif.perfil) filtros.set(COL_PERFIL, new Set([pref.notif.perfil]));
  estado.filtroDias = null;
  if (qual === 'parados') filtros.set(c.alerta, new Set([c.valorAlerta]));
  if (qual === 'perto') {
    const ini = N.limiteDias - N.antecedenciaDias;
    estado.filtroDias = { coluna: c.dias, min: ini, max: N.limiteDias, rotulo: `${ini} a ${N.limiteDias} dias parado` };
  }
  if (qual === 'pendentes' || qual === 'prioritarios') filtros.set(c.pendente, new Set(['Sim']));
  if (qual === 'prioritarios') filtros.set(c.prioritario, new Set(['Sim']));
  estado.filtros = filtros;
  estado.busca = '';
  estado.apenasMudancas = false;
  estado.pagina = 0;
  irPara('registros', { foco: true });
}

/* ---------- Tela ---------- */

function perfis() {
  const nomes = new Set();
  for (const r of estado.registros) for (const n of r.v[COL_PERFIL] || []) nomes.add(n);
  if (pref.notif.perfil) nomes.add(pref.notif.perfil);
  return [...nomes].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function seletorPerfil(id) {
  return `<label class="campo-form" for="${id}"><span>Acompanhar</span>
    <select id="${id}" data-perfil-avisos>
      <option value="">Todos os processos da unidade</option>
      ${perfis().map((p) => `<option value="${esc(p)}" ${pref.notif.perfil === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}
    </select></label>`;
}

const TONS = { parado: 'alerta', prazo: 'aviso', prioritario: 'aviso', novo: 'novo', atribuicao: 'marca', saiu: 'marca', julgamento: 'ok', tarefa: 'marca' };
const fHora = new Intl.DateTimeFormat('pt-BR', { timeZone: CONFIG.fuso, hour: '2-digit', minute: '2-digit' });

function rotuloDia(ms) {
  const d = fmtData(ms);
  if (d === fmtData(Date.now())) return 'Hoje';
  if (d === fmtData(Date.now() - 86400000)) return 'Ontem';
  return d;
}

function itemEvento(e) {
  const existe = estado.registros.some((r) => r.chave === e.chave);
  const quem = e.quem.length ? `<span class="evento-quem">${esc(e.quem.join(', '))}</span>` : '';
  return `<li><button type="button" class="evento ${destacar.has(e.id + e.quando) ? 'evento-novo' : ''}" data-evento="${esc(e.chave)}" ${existe ? '' : 'data-fora="1"'}>
    <span class="evento-topo"><span class="selo selo-${TONS[e.tipo] || 'marca'}">${esc(N.tipos[e.tipo][0])}</span><time>${esc(fHora.format(new Date(e.quando)))}</time></span>
    <span class="evento-processo">${processoHTML(e.chave)}</span>
    <span class="evento-texto">${esc(e.texto)}</span>${quem}
    ${destacar.has(e.id + e.quando) ? '<span class="sr">, não lido</span>' : ''}
  </button></li>`;
}

const COR_RESUMO = { parados: 'vermelho', perto: 'laranja', pendentes: 'ouro', prioritarios: 'marinho' };
function cartaoResumo(qual, rotulo, n, tom, dica) {
  const cor = COR_RESUMO[qual] ? ` kpi-cor kpi-cor-${COR_RESUMO[qual]}` : '';
  return `<button type="button" class="kpi ${tom ? 'kpi-' + tom : ''}${cor}" data-aviso-lista="${qual}" ${n ? '' : 'disabled'}>
    <span class="kpi-rotulo">${esc(rotulo)}</span><span class="kpi-valor">${fmtInt(n)}</span><span class="kpi-dica">${esc(dica)}</span>
  </button>`;
}

function renderAvisos() {
  const el = document.getElementById('tela-avisos');
  if (!estado.registros.length && !eventos.length) {
    el.innerHTML = '<div class="vazio"><h2>Carregando</h2><p>Os avisos aparecem depois da primeira leitura da planilha.</p></div>';
    return;
  }
  const s = resumo();
  const ini = N.limiteDias - N.antecedenciaDias;
  const quem = pref.notif.perfil ? `de ${pref.notif.perfil}` : 'da unidade';
  const lista = visiveis();
  let html = `<div class="avisos-topo">${seletorPerfil('perfil-avisos')}</div>
  <section aria-labelledby="titulo-situacao">
    <h2 class="secao-titulo" id="titulo-situacao">Situação agora, processos ${esc(quem)}</h2>
    <div class="grade-kpi grade-avisos">
      ${cartaoResumo('parados', `Parados há mais de ${N.limiteDias} dias`, s.parados, 'alerta', 'Ver processos')}
      ${cartaoResumo('perto', `Perto de ${N.limiteDias} dias parado`, s.perto, 'prazo', `De ${ini} a ${N.limiteDias} dias na mesma tarefa`)}
      ${cartaoResumo('pendentes', 'Pendentes de julgamento', s.pendentes, '', `De ${fmtInt(s.total)} ${s.total === 1 ? 'processo' : 'processos'}`)}
      ${cartaoResumo('prioritarios', 'Prioritários pendentes', s.prioritarios, '', 'Ver processos')}
    </div>
  </section>
  <section aria-labelledby="titulo-historico" class="historico">
    <div class="historico-topo">
      <h2 class="secao-titulo" id="titulo-historico">Mudanças na planilha</h2>
      ${lista.length ? '<button type="button" class="botao-link" data-limpar-avisos>Limpar histórico</button>' : ''}
    </div>`;
  if (!lista.length) {
    html += `<div class="cartao vazio-avisos"><p>Nenhuma mudança registrada ${pref.notif.perfil ? `para ${esc(pref.notif.perfil)} ` : ''}desde que o app passou a acompanhar a planilha.</p>
      <p class="cfg-info">A cada leitura o app compara a planilha com a leitura anterior e registra aqui processos novos, atribuições de servidor ou setor, processos que passaram de ${N.limiteDias} dias parados ou estão perto disso, entre outras mudanças. Os tipos acompanhados ficam em Configurações.</p></div>`;
  } else {
    const grupos = new Map();
    for (const e of lista) {
      const k = rotuloDia(e.quando);
      if (!grupos.has(k)) grupos.set(k, []);
      grupos.get(k).push(e);
    }
    for (const [dia, evs] of grupos) {
      html += `<h3 class="dia-titulo">${esc(dia)}</h3><ul class="eventos" role="list">${evs.map(itemEvento).join('')}</ul>`;
    }
  }
  html += '</section>';
  el.innerHTML = html;
}

// Ao abrir a tela, os avisos não lidos ficam destacados e passam a contar como lidos.
async function aoNavegar(tela) {
  if (tela !== 'avisos') { destacar = new Set(); return; }
  document.querySelectorAll('.aviso-de-avisos').forEach((el) => el.remove());
  const pend = naoLidos();
  destacar = new Set(pend.map((e) => e.id + e.quando));
  if (!pend.length) return;
  for (const e of pend) e.lido = true;
  atualizarContador();
  await guardar();
}

/* ---------- Bloco em Configurações ---------- */

function estadoSistema() {
  if (!suporta()) return { texto: 'Este navegador não oferece notificações.', botao: false };
  if (ehIOS() && !instalado()) return { texto: 'No iPhone, as notificações funcionam com o app instalado na Tela de Início (iOS 16.4 ou mais recente).', botao: false };
  if (Notification.permission === 'denied') return { texto: 'Bloqueadas pelo navegador. Para liberar, abra as permissões do site e permita notificações.', botao: false };
  if (Notification.permission === 'granted' && pref.notif.sistema) {
    if (pref.notif.push) return { texto: 'Ativadas neste aparelho, também com o app fechado.', botao: 'desativar' };
    if (temPush()) return { texto: 'Ativadas só com o app aberto. Toque em Reativar para receber também com o app fechado.', botao: 'reativar' };
    return { texto: 'Ativadas neste aparelho enquanto o app estiver aberto.', botao: 'desativar' };
  }
  return { texto: 'Desativadas neste aparelho. Os avisos continuam na tela Avisos.', botao: 'ativar' };
}

function blocoConfig() {
  const st = estadoSistema();
  const botoes = st.botao === 'ativar' || st.botao === 'reativar'
    ? `<div class="botoes-linha"><button type="button" class="botao" data-notif="ativar">${st.botao === 'ativar' ? 'Ativar notificações neste aparelho' : 'Reativar com o app fechado'}</button>${st.botao === 'reativar' ? '<button type="button" class="botao-link" data-notif="desativar">Desativar</button>' : ''}</div>`
    : st.botao === 'desativar'
      ? '<div class="botoes-linha"><button type="button" class="botao botao-secundario" data-notif="testar">Enviar notificação de teste</button><button type="button" class="botao-link" data-notif="desativar">Desativar</button></div>'
      : '';
  return `<section class="cartao" aria-labelledby="cfg-notif"><h2 id="cfg-notif">Avisos e notificações</h2>
    ${seletorPerfil('perfil-config')}
    <fieldset class="campo-tipos"><legend>Avisar sobre</legend>
      ${TIPOS.map((t) => `<label class="opcao"><input type="checkbox" data-tipo-aviso="${t}" ${pref.notif.tipos[t] ? 'checked' : ''}><span>${esc(N.tipos[t][0])}</span></label>`).join('')}
    </fieldset>
    <p class="cfg-info">Notificações do sistema: ${esc(st.texto)}</p>
    ${botoes}
    <p class="cfg-info">${temPush()
    ? 'Com o app fechado, o script da planilha confere as mudanças a cada 10 minutos e envia a notificação a este aparelho. No iPhone, isso exige o app instalado na Tela de Início.'
    : 'O app avisa enquanto estiver aberto. Com o app fechado, o aviso chega por e-mail, pelo script da planilha.'}</p>
  </section>`;
}

/* ---------- Eventos de interface ---------- */

function configurar() {
  document.addEventListener('click', async (e) => {
    const lst = e.target.closest('[data-aviso-lista]');
    if (lst && !lst.disabled) { abrirLista(lst.dataset.avisoLista); return; }
    const ev = e.target.closest('[data-evento]');
    if (ev) {
      if (ev.dataset.fora) aviso('Este processo não está mais na aba Processos da planilha.');
      else abrirDetalhe(ev.dataset.evento);
      return;
    }
    if (e.target.closest('[data-limpar-avisos]')) {
      if (!confirm('Apagar o histórico de avisos deste aparelho? A planilha não é alterada.')) return;
      eventos = [];
      await guardar();
      atualizarContador();
      renderTela();
      return;
    }
    const nt = e.target.closest('[data-notif]');
    if (!nt) return;
    if (nt.dataset.notif === 'ativar') await ativarSistema();
    if (nt.dataset.notif === 'desativar') { pref.notif.sistema = false; await cancelarPush(); renderTela(); aviso('Notificações desativadas neste aparelho.'); }
    if (nt.dataset.notif === 'testar') {
      try { await mostrarNoSistema('Teste de notificação', 'As notificações do Acervo 65ª ZE estão funcionando neste aparelho.'); }
      catch { aviso('Não foi possível mostrar a notificação.', { tom: 'erro' }); }
    }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-perfil-avisos]')) {
      pref.notif.perfil = t.value; salvarPref(); atualizarContador(); renderTela(); renovarPush();
      document.getElementById(t.id)?.focus();
    }
    if (t.dataset.tipoAviso) { pref.notif.tipos[t.dataset.tipoAviso] = t.checked; salvarPref(); atualizarContador(); renovarPush(); }
  });
}

export const notificacoesAtivas = () => pref.notif.sistema && suporta() && Notification.permission === 'granted';

extensoes.telas.avisos = renderAvisos;
extensoes.configuracoes.push(blocoConfig);
extensoes.aoNavegar.push(aoNavegar);
configurar();
// Mantém a inscrição em dia no servidor (o navegador pode trocá-la) e deixa a chave pronta para o toque em Ativar.
if (temPush()) {
  obterChave().catch(() => {});
  if (pref.notif.push && Notification.permission === 'granted') setTimeout(() => assinarPush().catch(() => {}), 4000);
  else if (pref.notif.push) { pref.notif.push = false; salvarPref(); }
}
