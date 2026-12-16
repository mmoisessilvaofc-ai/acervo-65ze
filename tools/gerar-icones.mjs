// Gera os ícones do app a partir de um monograma próprio ("ZE" sobre a régua de prazo),
// em azul eleitoral com a régua em amarelo-ouro.
// Uso: node tools/gerar-icones.mjs   (requer Playwright com Chromium)
import { writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const pasta = join(dirname(fileURLToPath(import.meta.url)), '..', 'icons');
mkdirSync(pasta, { recursive: true });

const TINTA = 'url(#fundo)', CLARO = '#FFFFFF', AMBAR = '#FFC20E';
const DEFS = '<defs><linearGradient id="fundo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0A2862"/><stop offset="0.6" stop-color="#0F45AE"/><stop offset="1" stop-color="#1767E8"/></linearGradient></defs>';

function desenho() {
  let marcas = '';
  for (let i = 0; i <= 7; i++) {
    const x = 22 + i * 8;
    const alto = i % 2 === 0 ? 8 : 5;
    marcas += `<line x1="${x}" y1="74" x2="${x}" y2="${74 + alto}" stroke="${i >= 6 ? AMBAR : CLARO}" stroke-width="2.4" stroke-linecap="round"/>`;
  }
  return `<path d="M22 26H46L22 62H46" fill="none" stroke="${CLARO}" stroke-width="8" stroke-linejoin="miter" stroke-linecap="square"/>` +
    `<path d="M78 26H58V62H78M58 44H74" fill="none" stroke="${CLARO}" stroke-width="8" stroke-linejoin="miter" stroke-linecap="square"/>` +
    `<line x1="22" y1="74" x2="62" y2="74" stroke="${CLARO}" stroke-width="2.4" stroke-linecap="round"/>` +
    `<line x1="62" y1="74" x2="78" y2="74" stroke="${AMBAR}" stroke-width="2.4" stroke-linecap="round"/>` + marcas;
}

const svgArredondado = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${DEFS}<rect width="100" height="100" rx="22" fill="${TINTA}"/>${desenho()}</svg>`;
const svgCheio = (escala) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${DEFS}<rect width="100" height="100" fill="${TINTA}"/><g transform="translate(${50 - 50 * escala} ${50 - 50 * escala}) scale(${escala})">${desenho()}</g></svg>`;

writeFileSync(join(pasta, 'favicon.svg'), svgArredondado);

const navegador = await chromium.launch();
const pagina = await navegador.newPage();
async function png(svg, lado, nome, transparente) {
  await pagina.setViewportSize({ width: lado, height: lado });
  await pagina.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${lado}" height="${lado}" `)}</body></html>`);
  await pagina.screenshot({ path: join(pasta, nome), omitBackground: transparente, clip: { x: 0, y: 0, width: lado, height: lado } });
}
await png(svgArredondado, 192, 'icon-192.png', true);
await png(svgArredondado, 512, 'icon-512.png', true);
await png(svgCheio(0.72), 512, 'icon-maskable-512.png', false);
await png(svgCheio(0.86), 180, 'apple-touch-icon.png', false);
await navegador.close();
console.log('Ícones gerados em', pasta);
