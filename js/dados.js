// Leitura da planilha, conversão de tipos, cache em IndexedDB e comparação.
import { CONFIG } from './config.js';

/* ---------- CSV ---------- */

// Parser RFC 4180: aspas, vírgula e quebra de linha dentro do campo, BOM.
export function parseCSV(texto) {
  if (texto.charCodeAt(0) === 0xfeff) texto = texto.slice(1);
  const linhas = [];
  let linha = [];
  let campo = '';
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"') {
        if (texto[i + 1] === '"') { campo += '"'; i++; } else aspas = false;
      } else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ',') { linha.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      linha.push(campo); linhas.push(linha); linha = []; campo = '';
    } else campo += c;
  }
  if (campo !== '' || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas;
}

/* ---------- Normalização ---------- */

export const normalizar = (s) =>
  String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/* ---------- Fonte ---------- */

export function urlsDaFonte(f = CONFIG.fonte) {
  const urls = [];
  if (f.urlCsv) urls.push(f.urlCsv);
  if (f.planilhaId) {
    const base = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(f.planilhaId)}`;
    if (!f.urlCsv) urls.push(`${base}/pub?gid=${encodeURIComponent(f.gid)}&single=true&output=csv`);
    const faixa = f.intervalo ? `&range=${encodeURIComponent(f.intervalo)}&headers=1` : '&headers=0';
    urls.push(`${base}/gviz/tq?tqx=out:csv&gid=${encodeURIComponent(f.gid)}${faixa}`);
  }
  return urls;
}

function comAntiCache(url) {
  return url + (url.includes('?') ? '&' : '?') + '_=' + Date.now();
}

export class ErroLeitura extends Error {
  constructor(mensagem, tipo) { super(mensagem); this.tipo = tipo; }
}

async function buscarUma(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), (CONFIG.fonte.tempoLimiteSeg || 20) * 1000);
  try {
    const r = await fetch(comAntiCache(url), { cache: 'no-store', signal: ctrl.signal, credentials: 'omit' });
    if (r.headers.get('X-Acervo-Cache')) throw new ErroLeitura('Sem conexão com a planilha.', 'rede');
    if (!r.ok) throw new ErroLeitura(`A planilha respondeu com erro ${r.status}.`, 'http');
    const texto = await r.text();
    if (/^\s*<(!doctype|html)/i.test(texto)) {
      throw new ErroLeitura('A planilha não está publicada na web ou o link não é de CSV.', 'formato');
    }
    return texto;
  } catch (e) {
    if (e instanceof ErroLeitura) throw e;
    throw new ErroLeitura('Sem conexão com a planilha.', 'rede');
  } finally {
    clearTimeout(t);
  }
}

// Busca o CSV tentando cada endereço; devolve { cabecalho, linhas, url }.
// `fonte` e `chave` permitem ler outra aba.
export async function buscarPlanilha(fonte = CONFIG.fonte, chave = CONFIG.chave) {
  const urls = urlsDaFonte(fonte);
  if (!urls.length) throw new ErroLeitura('Informe o link da planilha em js/config.js.', 'config');
  let ultimo;
  for (const url of urls) {
    try {
      const texto = await buscarUma(url);
      return { ...extrairTabela(parseCSV(texto), chave, fonte.linhaCabecalho ?? 'auto'), url };
    } catch (e) {
      ultimo = e;
      if (e.tipo === 'rede' && !navigator.onLine) break;
    }
  }
  throw ultimo;
}

// Lê um quadro da aba Resumo pelo título: a linha do título, depois o
// cabeçalho e as linhas até a primeira linha vazia. Uma linha só com a
// primeira célula preenchida, logo depois dos dados, vira a nota do quadro.
export function extrairQuadro(matriz, titulo) {
  const alvo = normalizar(titulo);
  const i = matriz.findIndex((l) => normalizar(l[0]) === alvo);
  if (i < 0) throw new ErroLeitura(`Não encontrei a tabela "${titulo}" na aba Resumo.`, 'formato');
  const cab = (matriz[i + 1] || []).map((c) => String(c ?? '').trim());
  let n = cab.length;
  while (n && !cab[n - 1]) n--;
  if (!n) throw new ErroLeitura(`A tabela "${titulo}" está sem cabeçalho.`, 'formato');
  const linhas = [];
  let nota = '';
  for (let j = i + 2; j < matriz.length; j++) {
    const l = Array.from({ length: n }, (_, k) => String(matriz[j][k] ?? '').trim());
    if (!l.some(Boolean)) break;
    if (l[0] && l.slice(1).every((c) => !c)) { nota = l[0]; break; }
    linhas.push(l);
  }
  const linhaData = matriz.slice(0, i).find((l) => l.some((c) => /atualizado em/i.test(String(c))));
  const atualizadoEm = linhaData ? (linhaData.map(String).find((c) => /\d{2}\/\d{2}\/\d{4}/.test(c)) || '') : '';
  return { cabecalho: cab.slice(0, n), linhas, nota, atualizadoEm };
}

export async function buscarQuadro(fonte, titulo) {
  const urls = urlsDaFonte(fonte);
  if (!urls.length) throw new ErroLeitura('Informe o link da planilha em js/config.js.', 'config');
  let ultimo;
  for (const url of urls) {
    try {
      return extrairQuadro(parseCSV(await buscarUma(url)), titulo);
    } catch (e) {
      ultimo = e;
      if (e.tipo === 'rede' && !navigator.onLine) break;
    }
  }
  throw ultimo;
}

/* ---------- Tabela ---------- */

export function extrairTabela(matriz, chave = CONFIG.chave, lc = CONFIG.fonte.linhaCabecalho) {
  let idx = 0;
  if (typeof lc === 'number') idx = lc - 1;
  else {
    const alvo = normalizar(chave);
    const achado = matriz.slice(0, 20).findIndex((l) => l.some((c) => normalizar(c) === alvo));
    if (achado < 0) throw new ErroLeitura(`Não encontrei a coluna "${chave}" no cabeçalho da planilha.`, 'formato');
    idx = achado;
  }
  const bruto = matriz[idx] || [];
  // Última coluna com cabeçalho ou com algum dado.
  let ncol = 0;
  for (const l of matriz.slice(idx)) for (let j = l.length - 1; j >= ncol; j--) if (String(l[j]).trim() !== '') { ncol = j + 1; break; }

  const avisos = [];
  const vistos = new Map();
  const cabecalho = [];
  for (let j = 0; j < ncol; j++) {
    let nome = String(bruto[j] ?? '').replace(/\s+/g, ' ').trim();
    if (!nome) { nome = `Coluna ${j + 1}`; avisos.push(`Cabeçalho vazio na coluna ${j + 1}; usei "${nome}".`); }
    const n = normalizar(nome);
    if (vistos.has(n)) {
      const k = vistos.get(n) + 1; vistos.set(n, k);
      avisos.push(`Cabeçalho repetido "${nome}"; a cópia virou "${nome} (${k})".`);
      nome = `${nome} (${k})`;
    } else vistos.set(n, 1);
    cabecalho.push(nome);
  }

  const excluidas = new Set(CONFIG.colunasExcluidas.map(normalizar));
  const manter = cabecalho.map((h, j) => (excluidas.has(normalizar(h)) ? -1 : j)).filter((j) => j >= 0);
  const iChave = cabecalho.findIndex((h) => normalizar(h) === normalizar(chave));

  const linhas = [];
  for (const l of matriz.slice(idx + 1)) {
    if (!l.some((c) => String(c).trim() !== '')) continue;
    if (iChave >= 0 && String(l[iChave] ?? '').trim() === '') continue;
    linhas.push(manter.map((j) => String(l[j] ?? '').trim()));
  }
  return { cabecalho: manter.map((j) => cabecalho[j]), linhas, avisos };
}

/* ---------- Tipos ---------- */

const RE_DATA = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
const RE_ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/;

// Offset do fuso em minutos (America/Fortaleza é UTC-3, sem horário de verão).
function offsetFuso(ano, mes, dia) {
  try {
    const d = new Date(Date.UTC(ano, mes - 1, dia, 12));
    const p = new Intl.DateTimeFormat('en-US', { timeZone: CONFIG.fuso, timeZoneName: 'shortOffset' }).formatToParts(d);
    const tz = p.find((x) => x.type === 'timeZoneName')?.value || 'GMT-3';
    const m = tz.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
    if (!m) return 0;
    return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0));
  } catch { return -180; }
}

function paraData(s) {
  let m = s.match(RE_DATA);
  let a, me, d, h = 0, mi = 0, se = 0;
  if (m) { d = +m[1]; me = +m[2]; a = +m[3]; if (a < 100) a += 2000; h = +(m[4] || 0); mi = +(m[5] || 0); se = +(m[6] || 0); }
  else if ((m = s.match(RE_ISO))) { a = +m[1]; me = +m[2]; d = +m[3]; h = +(m[4] || 0); mi = +(m[5] || 0); se = +(m[6] || 0); }
  else return null;
  if (me < 1 || me > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const ms = Date.UTC(a, me - 1, d, h, mi, se) - offsetFuso(a, me, d) * 60000;
  const chk = new Date(Date.UTC(a, me - 1, d));
  if (chk.getUTCDate() !== d) return null;
  return ms;
}

function paraNumero(s) {
  let t = s.replace(/\s|R\$|%/g, '');
  if (!t) return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) || /^-?\d+,\d+$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

const SIM = new Set(['sim', 's', 'yes', 'y', 'true', 'verdadeiro', 'x', '1']);
const NAO = new Set(['nao', 'n', 'no', 'false', 'falso', '0']);

// Converte o texto da célula; devolve { v, ok }.
export function converter(texto, def) {
  const s = String(texto ?? '').trim();
  if (s === '') {
    if (def.tipo === 'simnao' && def.vazioComoNao) return { v: false, ok: true };
    return { v: null, ok: true };
  }
  switch (def.tipo) {
    case 'numero': case 'inteiro': case 'moeda': {
      const n = paraNumero(s); return n === null ? { v: null, ok: false } : { v: n, ok: true };
    }
    case 'percentual': {
      const n = paraNumero(s); if (n === null) return { v: null, ok: false };
      return { v: s.includes('%') ? n / 100 : n, ok: true };
    }
    case 'data': case 'datahora': {
      const n = paraData(s); return n === null ? { v: null, ok: false } : { v: n, ok: true };
    }
    case 'simnao': {
      const n = normalizar(s);
      if (SIM.has(n)) return { v: true, ok: true };
      if (NAO.has(n)) return { v: false, ok: true };
      return { v: null, ok: false };
    }
    default: return { v: s, ok: true };
  }
}

function inferirTipo(valores) {
  const amostra = valores.filter((v) => v !== '').slice(0, 200);
  if (!amostra.length) return 'texto';
  const todos = (fn) => amostra.every(fn);
  if (todos((v) => RE_DATA.test(v) && /\d:\d/.test(v))) return 'datahora';
  if (todos((v) => RE_DATA.test(v))) return 'data';
  if (todos((v) => paraNumero(v) !== null)) return amostra.some((v) => v.includes('R$')) ? 'moeda' : amostra.some((v) => v.includes('%')) ? 'percentual' : 'numero';
  if (todos((v) => SIM.has(normalizar(v)) || NAO.has(normalizar(v)))) return 'simnao';
  const distintos = new Set(amostra).size;
  return distintos <= Math.max(12, amostra.length * 0.3) ? 'categoria' : 'texto';
}

// Monta o esquema: colunas do cabeçalho + definições do config.
// Acha a definição do config para um cabeçalho. Aceita o nome exato ou um cabeçalho
// que comece pelo nome configurado (ex.: "Responsável pela minuta* Exceto parecer...").
function definicaoDe(cabecalho, usadas, colunasDef = CONFIG.colunas) {
  const h = normalizar(cabecalho);
  const lista = colunasDef.map((c, i) => ({ ...c, ordem: i })).filter((c) => !usadas.has(c.coluna));
  return lista.find((c) => normalizar(c.coluna) === h)
    || lista.find((c) => { const n = normalizar(c.coluna); return h.startsWith(n) && !/[a-z0-9]/.test(h.charAt(n.length)); });
}

export function montarEsquema(cabecalho, linhas, colunasDef = CONFIG.colunas) {
  const usadas = new Set();
  const esquema = cabecalho.map((h, j) => {
    const conhecido = definicaoDe(h, usadas, colunasDef);
    if (conhecido) {
      usadas.add(conhecido.coluna);
      // `coluna` fica com o nome do config; `cabecalho` guarda o texto real da planilha.
      return { ...conhecido, cabecalho: h, indice: j, conhecida: true };
    }
    return {
      coluna: h, cabecalho: h, rotulo: h, indice: j, conhecida: false, visivel: false, filtro: false,
      tipo: inferirTipo(linhas.map((l) => l[j])), ordem: 1000 + j,
    };
  });
  // Campo calculado que reúne várias colunas (ex.: todos os responsáveis do processo).
  // Só vale para a aba Processos; outras abas usam as próprias colunas.
  const reunidos = colunasDef === CONFIG.colunas ? (CONFIG.camposReunidos || []) : [];
  for (const [i, a] of reunidos.entries()) {
    const origem = a.origem.filter((n) => esquema.some((d) => d.coluna === n));
    if (!origem.length) continue;
    esquema.push({
      coluna: a.coluna, cabecalho: a.coluna, rotulo: a.rotulo || a.coluna, tipo: 'lista', origem, virtual: true,
      conhecida: true, visivel: !!a.visivel, filtro: a.filtro !== false, vazio: a.vazio, ordem: a.ordem ?? 500 + i,
    });
  }
  return esquema;
}

// Converte linhas em registros. Valores não convertidos ficam como texto e vão para a lista de avisos.
export function montarRegistros(esquema, linhas, chaveCol = CONFIG.chave) {
  const iChave = esquema.findIndex((c) => normalizar(c.coluna) === normalizar(chaveCol));
  const naoConvertidos = [];
  const registros = linhas.map((l, n) => {
    const v = {};
    const t = {};
    for (const c of esquema) {
      if (c.virtual) continue;
      const bruto = l[c.indice] ?? '';
      t[c.coluna] = bruto;
      const r = converter(bruto, c);
      v[c.coluna] = r.v;
      if (!r.ok) naoConvertidos.push({ chave: l[iChave] || `linha ${n + 1}`, coluna: c.rotulo, valor: bruto });
    }
    for (const c of esquema) {
      if (!c.virtual) continue;
      const nomes = [...new Set(c.origem.map((o) => String(t[o] ?? '').trim()).filter(Boolean))];
      v[c.coluna] = nomes;
      t[c.coluna] = nomes.join(', ');
    }
    const chave = iChave >= 0 ? l[iChave] : String(n + 1);
    return { chave, t, v, busca: normalizar(Object.values(t).join(' ')) };
  });
  return { registros, naoConvertidos };
}

/* ---------- IndexedDB ---------- */

const NOME_BD = 'acervo-65ze';
let bdPromessa;
function bd() {
  if (!bdPromessa) {
    bdPromessa = new Promise((ok, falha) => {
      const req = indexedDB.open(NOME_BD, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => falha(req.error);
    });
  }
  return bdPromessa;
}
export async function ler(chave) {
  try {
    const b = await bd();
    return await new Promise((ok, falha) => {
      const r = b.transaction('kv').objectStore('kv').get(chave);
      r.onsuccess = () => ok(r.result); r.onerror = () => falha(r.error);
    });
  } catch { return undefined; }
}
export async function gravar(chave, valor) {
  try {
    const b = await bd();
    await new Promise((ok, falha) => {
      const tx = b.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(valor, chave);
      tx.oncomplete = ok; tx.onerror = () => falha(tx.error);
    });
  } catch { /* armazenamento indisponível: o app segue sem cache */ }
}
export async function apagarTudo() {
  try {
    const b = await bd();
    await new Promise((ok) => { const tx = b.transaction('kv', 'readwrite'); tx.objectStore('kv').clear(); tx.oncomplete = ok; });
  } catch { /* nada */ }
}

/* ---------- Comparação com a última abertura ---------- */

// Devolve Map chave -> { tipo: 'novo' | 'alterado', campos: [{ coluna, antes }] }
export function comparar(atual, anterior) {
  const marcas = new Map();
  if (!anterior?.linhas?.length) return marcas;
  const iA = anterior.cabecalho.findIndex((h) => normalizar(h) === normalizar(CONFIG.chave));
  const iB = atual.cabecalho.findIndex((h) => normalizar(h) === normalizar(CONFIG.chave));
  if (iA < 0 || iB < 0) return marcas;
  const antes = new Map(anterior.linhas.map((l) => [l[iA], l]));
  const idxAntes = new Map(anterior.cabecalho.map((h, j) => [h, j]));
  for (const l of atual.linhas) {
    const k = l[iB];
    const velha = antes.get(k);
    if (!velha) { marcas.set(k, { tipo: 'novo', campos: [] }); continue; }
    const campos = [];
    atual.cabecalho.forEach((h, j) => {
      if (!idxAntes.has(h)) return;
      const a = velha[idxAntes.get(h)] ?? '';
      if (a !== (l[j] ?? '')) campos.push({ coluna: h, antes: a });
    });
    if (campos.length) marcas.set(k, { tipo: 'alterado', campos });
  }
  return marcas;
}

/* ---------- Cálculos do painel ---------- */

export function casa(reg, onde, esquemaPorNome) {
  if (!onde) return true;
  const def = esquemaPorNome.get(onde.coluna);
  if (!def) return false;
  if (def.tipo === 'simnao') return reg.v[onde.coluna] === converter(onde.valor, def).v;
  return normalizar(reg.t[onde.coluna]) === normalizar(onde.valor);
}

export function calcularIndicador(ind, registros, esquemaPorNome) {
  const conj = registros.filter((r) => casa(r, ind.onde, esquemaPorNome));
  if (ind.calculo === 'contagem') return conj.length;
  if (!esquemaPorNome.has(ind.coluna)) return null;
  const nums = conj.map((r) => r.v[ind.coluna]).filter((x) => typeof x === 'number');
  if (ind.calculo === 'soma') return nums.reduce((a, b) => a + b, 0);
  if (ind.calculo === 'media') return nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : null;
  return null;
}
