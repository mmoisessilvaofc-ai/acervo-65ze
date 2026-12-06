// Gráficos em SVG próprio. Cores vêm de classes CSS (tema claro e escuro).
import { esc, fmtInt } from './formato.js';

const NS = 'http://www.w3.org/2000/svg';

/* Régua de inatividade: assinatura visual do app.
   Eixo de 0 a `limite` dias com marcas diárias e uma zona de transbordo
   para o que passou do limite. Altura das barras em escala de raiz
   quadrada, com o número escrito sobre cada barra. */
export function regua(valores, { limite = 30, largura = 640 }) {
  const contagem = new Array(limite + 1).fill(0);
  let acima = 0;
  let maxAcima = 0;
  for (const v of valores) {
    if (typeof v !== 'number') continue;
    if (v > limite) { acima++; maxAcima = Math.max(maxAcima, v); } else contagem[Math.max(0, Math.round(v))]++;
  }
  const L = Math.max(300, largura);
  const compacto = L < 520;
  const H = compacto ? 168 : 196;
  const mE = 8, mD = 8, topo = 26, base = H - 40;
  const zona = compacto ? 64 : 96; // largura da zona acima do limite
  const util = L - mE - mD - zona - 10;
  const passo = util / (limite + 1);
  const max = Math.max(1, ...contagem, acima);
  const alt = (n) => (n ? Math.max(3, Math.sqrt(n / max) * (base - topo)) : 0);
  const larg = Math.max(2, Math.min(14, passo * 0.62));
  const xDia = (d) => mE + passo * d + passo / 2;
  const xZona = mE + util + 10;

  let s = `<svg class="regua" xmlns="${NS}" viewBox="0 0 ${L} ${H}" width="${L}" height="${H}" role="img" aria-labelledby="regua-t regua-d">`;
  const desc = contagem.map((n, d) => (n ? `${n} com ${d} ${d === 1 ? 'dia' : 'dias'}` : '')).filter(Boolean).join('; ');
  s += `<title id="regua-t">Régua de inatividade</title><desc id="regua-d">${esc(desc)}${acima ? `; ${acima} acima de ${limite} dias` : ''}.</desc>`;
  // zona de transbordo
  s += `<defs><pattern id="hachura" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" class="regua-hachura"/></pattern></defs>`;
  s += `<rect x="${xZona}" y="${topo - 14}" width="${zona}" height="${base - topo + 14}" rx="6" class="regua-zona"/>`;
  s += `<rect x="${xZona}" y="${topo - 14}" width="${zona}" height="${base - topo + 14}" rx="6" fill="url(#hachura)"/>`;
  // corpo da régua
  s += `<rect x="${mE}" y="${base}" width="${util}" height="12" rx="2" class="regua-corpo"/>`;
  s += `<rect x="${xZona}" y="${base}" width="${zona}" height="12" rx="2" class="regua-corpo regua-corpo-alerta"/>`;
  for (let d = 0; d <= limite; d++) {
    const maior = d % 5 === 0;
    const x = xDia(d);
    s += `<line x1="${x}" x2="${x}" y1="${base}" y2="${base + (maior ? 12 : 6)}" class="regua-marca"/>`;
    if (d === 0 || d === limite || (!compacto && d % 5 === 0) || (compacto && d === 15)) {
      s += `<text x="${x}" y="${base + 26}" text-anchor="middle" class="regua-num">${d}</text>`;
    }
  }
  s += `<text x="${xZona + zona / 2}" y="${base + 26}" text-anchor="middle" class="regua-num regua-num-alerta">+${limite}</text>`;
  // barras
  contagem.forEach((n, d) => {
    if (!n) return;
    const h = alt(n);
    const x = xDia(d) - larg / 2;
    s += `<rect x="${x}" y="${base - h}" width="${larg}" height="${h}" rx="2" class="regua-barra"/>`;
    s += `<text x="${xDia(d)}" y="${base - h - 6}" text-anchor="middle" class="regua-rotulo">${fmtInt(n)}</text>`;
  });
  if (acima) {
    const h = alt(acima);
    const lz = Math.min(28, zona * 0.4);
    const x = xZona + zona / 2 - lz / 2;
    s += `<rect x="${x}" y="${base - h}" width="${lz}" height="${h}" rx="3" class="regua-barra regua-barra-alerta"/>`;
    s += `<text x="${xZona + zona / 2}" y="${base - h - 6}" text-anchor="middle" class="regua-rotulo regua-rotulo-alerta">${fmtInt(acima)}</text>`;
  }
  s += `<text x="${xZona + zona / 2}" y="${topo - 2}" text-anchor="middle" class="regua-zona-txt">até ${fmtInt(maxAcima)} d</text>`;
  s += `</svg>`;
  return { svg: s, acima, total: valores.filter((v) => typeof v === 'number').length };
}

/* Régua compacta para cards, tabela e detalhe. */
export function miniRegua(dias, limite = 30, { grande = false } = {}) {
  if (typeof dias !== 'number') return '';
  const W = grande ? 240 : 64, H = grande ? 14 : 8;
  const frac = Math.min(1, Math.max(0, dias / limite));
  const tom = dias > limite ? 'alerta' : dias > limite * 0.66 ? 'aviso' : 'ok';
  let marcas = '';
  for (let i = 1; i < 6; i++) marcas += `<line x1="${(W * i) / 6}" x2="${(W * i) / 6}" y1="${H * 0.45}" y2="${H}" class="mini-marca"/>`;
  return `<svg class="mini-regua tom-${tom}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true" focusable="false">` +
    `<rect x="0" y="0" width="${W}" height="${H}" rx="${H / 2}" class="mini-fundo"/>` +
    `<rect x="0" y="0" width="${Math.max(H, W * frac)}" height="${H}" rx="${H / 2}" class="mini-cheio"/>${marcas}</svg>`;
}

/* Barras horizontais em HTML com trilha SVG. Cada barra é um botão que filtra a lista. */
export function barras(itens, { coluna, destaqueRotulo } = {}) {
  if (!itens.length) return '<p class="grafico-vazio">Sem dados nesta coluna.</p>';
  const max = Math.max(...itens.map((i) => i.valor), 1);
  let h = '<ul class="barras" role="list">';
  for (const it of itens) {
    const p = (it.valor / max) * 100;
    const pd = it.destaque != null ? (it.destaque / max) * 100 : null;
    const txtDest = pd != null ? ` · ${fmtInt(it.destaque)} ${esc(destaqueRotulo || '')}` : '';
    h += `<li><button type="button" class="barra-linha" data-filtrar-coluna="${esc(coluna)}" data-filtrar-valor="${esc(it.valorFiltro ?? it.rotulo)}" ${it.outros ? 'disabled' : ''}>` +
      `<span class="barra-rotulo" title="${esc(it.rotulo)}">${esc(it.rotulo)}</span>` +
      `<svg class="barra-trilha" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true" focusable="false">` +
      `<rect x="0" y="0" width="${p}" height="10" rx="1.5" class="barra-cheia"/>` +
      (pd != null ? `<rect x="0" y="0" width="${pd}" height="10" rx="1.5" class="barra-destaque"/>` : '') +
      `</svg><span class="barra-valor"><strong>${fmtInt(it.valor)}</strong><span class="barra-dest">${txtDest}</span></span>${it.outros ? '' : '<span class="sr">, ver na lista</span>'}</button></li>`;
  }
  return h + '</ul>';
}

/* Linha com pontos e rótulos. */
export function linha(pontos, { largura = 640 } = {}) {
  if (!pontos.length) return '<p class="grafico-vazio">Sem datas válidas nesta coluna.</p>';
  const L = Math.max(300, largura), H = 200;
  const mE = 12, mD = 12, topo = 24, base = H - 30;
  const max = Math.max(...pontos.map((p) => p.y), 1);
  const n = pontos.length;
  const x = (i) => (n === 1 ? L / 2 : mE + ((L - mE - mD) * i) / (n - 1));
  const y = (v) => base - (v / max) * (base - topo);
  const compacto = L < 520;
  const cada = Math.ceil(n / (compacto ? 6 : 12));
  let d = '';
  pontos.forEach((p, i) => { d += `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`; });
  const area = `${d}L${x(n - 1).toFixed(1)},${base}L${x(0).toFixed(1)},${base}Z`;
  let s = `<svg class="linha" viewBox="0 0 ${L} ${H}" width="${L}" height="${H}" role="img" aria-label="${esc(pontos.map((p) => `${p.x}: ${p.y}`).join('; '))}">`;
  for (let g = 0; g <= 2; g++) { const yy = topo + ((base - topo) * g) / 2; s += `<line x1="${mE}" x2="${L - mD}" y1="${yy}" y2="${yy}" class="grade"/>`; }
  s += `<path d="${area}" class="linha-area"/><path d="${d}" class="linha-traco"/>`;
  pontos.forEach((p, i) => {
    s += `<circle cx="${x(i)}" cy="${y(p.y)}" r="${p.y ? 3.5 : 2}" class="linha-ponto"/>`;
    if (p.y && (n <= 16 || p.y === max)) s += `<text x="${x(i)}" y="${y(p.y) - 9}" text-anchor="middle" class="linha-rotulo">${fmtInt(p.y)}</text>`;
    if (i % cada === 0 || i === n - 1) s += `<text x="${x(i)}" y="${base + 20}" text-anchor="middle" class="eixo">${esc(p.x)}</text>`;
  });
  return s + '</svg>';
}

/* Rosca, só para poucas categorias. Legenda com número e percentual. */
export function rosca(itens, { coluna } = {}) {
  const total = itens.reduce((a, b) => a + b.valor, 0);
  if (!total) return '<p class="grafico-vazio">Sem dados nesta coluna.</p>';
  const R = 60, r = 40, C = 70;
  let ang = -Math.PI / 2;
  let s = `<svg class="rosca" viewBox="0 0 140 140" width="140" height="140" aria-hidden="true" focusable="false">`;
  itens.forEach((it, i) => {
    const a = (it.valor / total) * Math.PI * 2;
    if (it.valor === total) {
      s += `<circle cx="${C}" cy="${C}" r="${(R + r) / 2}" class="fatia fatia-${i}" fill="none" stroke-width="${R - r}"/>`;
    } else if (it.valor) {
      const a2 = ang + a, g = a > Math.PI ? 1 : 0;
      const p = (rad, ang2) => `${(C + rad * Math.cos(ang2)).toFixed(2)},${(C + rad * Math.sin(ang2)).toFixed(2)}`;
      s += `<path d="M${p(R, ang)}A${R},${R} 0 ${g} 1 ${p(R, a2)}L${p(r, a2)}A${r},${r} 0 ${g} 0 ${p(r, ang)}Z" class="fatia fatia-${i}"/>`;
    }
    ang += a;
  });
  s += `<text x="${C}" y="${C + 2}" text-anchor="middle" class="rosca-total">${fmtInt(total)}</text><text x="${C}" y="${C + 18}" text-anchor="middle" class="rosca-sub">total</text></svg>`;
  let leg = '<ul class="legenda" role="list">';
  itens.forEach((it, i) => {
    leg += `<li><button type="button" class="legenda-item" data-filtrar-coluna="${esc(coluna)}" data-filtrar-valor="${esc(it.valorFiltro ?? it.rotulo)}">` +
      `<span class="amostra fatia-bg-${i}" aria-hidden="true"></span><span class="legenda-rotulo">${esc(it.rotulo)}</span>` +
      `<strong>${fmtInt(it.valor)}</strong><span class="legenda-pct">${Math.round((it.valor / total) * 100)}%</span><span class="sr">, ver na lista</span></button></li>`;
  });
  leg += '</ul>';
  return `<div class="rosca-wrap">${s}${leg}</div>`;
}
