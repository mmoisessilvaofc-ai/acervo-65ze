// Formatação no padrão brasileiro e escape de HTML.
import { CONFIG } from './config.js';

const MAPA = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"'`]/g, (c) => MAPA[c]);

const fInt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const fNum = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const fMoeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fPct = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const fData = new Intl.DateTimeFormat('pt-BR', { timeZone: CONFIG.fuso, day: '2-digit', month: '2-digit', year: 'numeric' });
const fHora = new Intl.DateTimeFormat('pt-BR', { timeZone: CONFIG.fuso, hour: '2-digit', minute: '2-digit' });

export const fmtInt = (n) => fInt.format(n);
export const fmtData = (ms) => fData.format(new Date(ms));
export const fmtDataHora = (ms) => `${fData.format(new Date(ms))} às ${fHora.format(new Date(ms))}`;
export const anoNoFuso = (ms) => Number(new Intl.DateTimeFormat('en-US', { timeZone: CONFIG.fuso, year: 'numeric' }).format(new Date(ms)));

export function fmtRelativo(ms) {
  if (!ms) return 'nunca';
  const min = Math.floor((Date.now() - ms) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'há 1 dia' : `há ${d} dias`;
}

// Texto exibido para um valor já convertido; se não converteu, mostra o texto original.
export function textoValor(def, valor, bruto) {
  if (Array.isArray(valor)) return valor.length ? valor.join(', ') : (def.vazio || '');
  if (valor === null || valor === undefined) {
    if (bruto) return bruto;
    return def.vazio || '';
  }
  switch (def.tipo) {
    case 'inteiro': return fInt.format(valor);
    case 'numero': return fNum.format(valor);
    case 'moeda': return fMoeda.format(valor);
    case 'percentual': return fPct.format(valor);
    case 'data': return fmtData(valor);
    case 'datahora': return fmtDataHora(valor);
    case 'simnao': return valor ? 'Sim' : 'Não';
    default: return String(valor);
  }
}

// Número CNJ (NNNNNNN-DD.AAAA.J.TR.OOOO) dividido em partes para exibição.
const RE_CNJ = /^(\d{7})-(\d{2})\.(\d{4})\.(\d)\.(\d{2})\.(\d{4})$/;
export function processoHTML(numero) {
  const m = String(numero).match(RE_CNJ);
  if (!m) return `<span class="cnj">${esc(numero)}</span>`;
  return `<span class="cnj"><span class="cnj-seq">${m[1]}</span><span class="cnj-dv">-${m[2]}</span><span class="cnj-ano">.${m[3]}</span><span class="cnj-resto">.${m[4]}.${m[5]}.${m[6]}</span></span>`;
}
