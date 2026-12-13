// Detecção de eventos entre duas leituras da planilha.
// A mesma lógica é reproduzida no script do Google (apps-script/Notificacoes.gs),
// que envia os avisos com o app fechado.
import { CONFIG } from './config.js';
import { montarEsquema } from './dados.js';

const N = () => CONFIG.notificacoes;

// Acesso às células pelo nome da coluna no config (aceita cabeçalhos com complemento).
function leitor(dados) {
  const esquema = montarEsquema(dados.cabecalho, dados.linhas);
  const idx = new Map(esquema.filter((d) => !d.virtual).map((d) => [d.coluna, d.indice]));
  const iChave = idx.get(CONFIG.chave);
  const mapa = new Map();
  for (const l of dados.linhas) if (iChave !== undefined && l[iChave]) mapa.set(l[iChave], l);
  const ler = (l, nome) => (idx.has(nome) ? String(l[idx.get(nome)] ?? '').trim() : '');
  return { mapa, ler };
}

const ehSim = (s) => /^(sim|s|x|true|1)$/i.test(String(s).trim());
const numero = (s) => { const n = parseInt(String(s).replace(/\D/g, ''), 10); return Number.isFinite(n) ? n : null; };

function responsaveis(ler, l) {
  return [...new Set(N().responsaveis.map((c) => ler(l, c)).filter(Boolean))];
}

function rotuloResp(coluna) {
  const d = CONFIG.colunas.find((c) => c.coluna === coluna);
  return d?.rotulo || coluna;
}

// Devolve a lista de eventos (mais recentes primeiro na exibição).
export function detectarEventos(anterior, atual, quando = Date.now()) {
  if (!anterior?.linhas?.length || !atual?.linhas?.length) return [];
  const A = leitor(anterior);
  const B = leitor(atual);
  const c = N().colunas;
  const limite = N().limiteDias;
  const janela = limite - N().antecedenciaDias;
  const eventos = [];
  const add = (tipo, chave, texto, quem) => eventos.push({
    id: `${tipo}|${chave}|${texto}`, tipo, chave, texto, quem: [...new Set(quem.filter(Boolean))], quando, lido: false,
  });

  for (const [chave, l] of B.mapa) {
    const resp = responsaveis(B.ler, l);
    const velha = A.mapa.get(chave);
    if (!velha) {
      add('novo', chave, `Entrou no acervo: ${B.ler(l, c.classe)}, ${B.ler(l, c.tarefa)}.`, resp);
      continue;
    }
    for (const col of N().responsaveis) {
      const antes = A.ler(velha, col);
      const agora = B.ler(l, col);
      if (antes === agora) continue;
      if (agora) add('atribuicao', chave, `${rotuloResp(col)}: ${agora}${antes ? ` (antes: ${antes})` : ''}.`, [agora, antes]);
      else add('atribuicao', chave, `${rotuloResp(col)}: sem responsável (antes: ${antes}).`, [antes]);
    }
    const alertaAntes = A.ler(velha, c.alerta);
    const alertaAgora = B.ler(l, c.alerta);
    const diasAgora = numero(B.ler(l, c.dias));
    const diasAntes = numero(A.ler(velha, c.dias));
    if (alertaAgora === c.valorAlerta && alertaAntes !== c.valorAlerta) {
      add('parado', chave, `Parado há mais de ${limite} dias em ${B.ler(l, c.tarefa)}${diasAgora !== null ? ` (${diasAgora} dias)` : ''}.`, resp);
    } else if (diasAgora !== null && diasAgora >= janela && diasAgora <= limite && alertaAgora !== c.valorAlerta
      && (diasAntes === null || diasAntes < janela || B.ler(l, c.tarefa) !== A.ler(velha, c.tarefa))) {
      const faltam = limite - diasAgora;
      add('prazo', chave, `${diasAgora} dias parado em ${B.ler(l, c.tarefa)}; ${faltam === 0 ? `completa ${limite} dias hoje` : `faltam ${faltam} ${faltam === 1 ? 'dia' : 'dias'} para ${limite}`}.`, resp);
    }
    const tarefaAntes = A.ler(velha, c.tarefa);
    const tarefaAgora = B.ler(l, c.tarefa);
    if (tarefaAntes !== tarefaAgora) add('tarefa', chave, `Tarefa: ${tarefaAgora} (antes: ${tarefaAntes || 'sem tarefa'}).`, resp);
    if (ehSim(B.ler(l, c.prioritario)) && !ehSim(A.ler(velha, c.prioritario))) add('prioritario', chave, 'Marcado como prioritário.', resp);
    const pendAntes = A.ler(velha, c.pendente);
    const pendAgora = B.ler(l, c.pendente);
    if (pendAntes !== pendAgora && pendAgora) {
      add('julgamento', chave, ehSim(pendAgora) ? 'Voltou a constar como pendente de julgamento.' : 'Deixou de constar como pendente de julgamento (sentença nos autos).', resp);
    }
  }
  for (const [chave, l] of A.mapa) {
    if (B.mapa.has(chave)) continue;
    add('saiu', chave, `Saiu do acervo ativo (última tarefa: ${A.ler(l, c.tarefa) || 'não informada'}). Pode ter sido arquivado ou remetido.`, responsaveis(A.ler, l));
  }
  return eventos;
}

// Indica se um evento interessa a um perfil ('' = todos os processos).
export const doPerfil = (ev, perfil) => !perfil || ev.quem.includes(perfil);
