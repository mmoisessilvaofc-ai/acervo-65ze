/**
 * Avisos do Acervo 65ª ZE com o app fechado.
 *
 * Instalação (uma vez, pelo dono da planilha):
 *   1. Na planilha, abra Extensões > Apps Script.
 *   2. Crie um arquivo (botão +, Script) chamado Notificacoes e cole este conteúdo.
 *   3. Escolha a função instalarNotificacoes e clique em Executar. Autorize o acesso pedido.
 *   4. Preencha a aba "Notificações" que foi criada: e-mail e, se quiser, tópico do ntfy de cada pessoa.
 *
 * A cada 10 minutos o script compara a aba Processos com a leitura anterior e envia,
 * a cada pessoa, um único e-mail com as mudanças que lhe interessam.
 * Nenhuma célula da aba Processos é alterada.
 */

var AV_CONFIG = {
  // Usado quando o script não está dentro da própria planilha (projeto avulso).
  planilhaId: '1TkfHCMyavC94At3lFWmn4PGY1DRIlkXXXI2X5H_xuaE',
  abaProcessos: 'Processos',
  abaDestinatarios: 'Notificações',
  abaRegistro: 'Registro de notificações',
  urlApp: 'https://mmoisessilvaofc-ai.github.io/acervo-65ze/',
  fuso: 'America/Fortaleza',
  intervaloMin: 10,
  limiteDias: 30,
  antecedenciaDias: 5,
  todos: 'Unidade (todos os processos)',
  colunas: {
    processo: 'Processo', classe: 'Classe', tarefa: 'Tarefa atual', dias: 'Dias parado', alerta: 'Alerta',
    valorAlerta: 'Parado há mais de 30 dias', pendente: 'Pendente de julgamento', prioritario: 'Prioritário'
  },
  responsaveis: [
    ['Responsável pelo processamento', 'Processamento'],
    ['Responsável pela minuta', 'Minuta (exceto parecer)'],
    ['Responsável pelo acompanhamento na zona', 'Acompanhamento']
  ],
  // tipo: [rótulo, coluna na aba Notificações, marcado por padrão]
  tipos: {
    atribuicao: ['Atribuição de responsável', 'Atribuição', true],
    novo: ['Processo novo no acervo', 'Processo novo', true],
    parado: ['Parado há mais de 30 dias', 'Parado +30 dias', true],
    prazo: ['Perto de 30 dias parado', 'Perto de 30 dias', true],
    prioritario: ['Marcado como prioritário', 'Prioritário', true],
    saiu: ['Saiu do acervo', 'Saiu do acervo', false],
    julgamento: ['Mudança na pendência de julgamento', 'Julgamento', false],
    tarefa: ['Mudança de tarefa', 'Mudança de tarefa', false]
  }
};

var AV_TIPOS = Object.keys(AV_CONFIG.tipos);
var AV_PROP = 'acervoAvisos_retrato';

/* ---------- Instalação ---------- */

function instalarNotificacoes() {
  var ss = av_planilha_();
  var aba = ss.getSheetByName(AV_CONFIG.abaDestinatarios);
  if (!aba) {
    aba = ss.insertSheet(AV_CONFIG.abaDestinatarios);
    var cab = ['Servidor ou setor', 'E-mail', 'Tópico ntfy (opcional)'];
    AV_TIPOS.forEach(function (t) { cab.push(AV_CONFIG.tipos[t][1]); });
    cab.push('Ativo');
    var nomes = [AV_CONFIG.todos].concat(av_nomesResponsaveis_(av_lerProcessos_()));
    var linhas = nomes.map(function (n) {
      var l = [n, '', ''];
      AV_TIPOS.forEach(function (t) { l.push(AV_CONFIG.tipos[t][2]); });
      l.push(false);
      return l;
    });
    aba.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold').setWrap(true);
    // insertCheckboxes zera as células; por isso os valores vêm depois.
    aba.getRange(2, 4, linhas.length + 20, AV_TIPOS.length + 1).insertCheckboxes();
    aba.getRange(2, 1, linhas.length, cab.length).setValues(linhas);
    aba.setFrozenRows(1);
    aba.setColumnWidth(1, 220); aba.setColumnWidth(2, 240); aba.setColumnWidth(3, 200);
    aba.getRange(linhas.length + 23, 1).setValue(
      'Marque "Ativo" e informe o e-mail de quem deve receber. A linha "' + AV_CONFIG.todos +
      '" recebe as mudanças de todos os processos. O tópico ntfy é opcional: com o app ntfy no celular, ' +
      'o aviso chega como notificação. Use um nome de tópico difícil de adivinhar.');
  }
  ScriptApp.getProjectTriggers().forEach(function (g) {
    if (g.getHandlerFunction() === 'verificarAcervo') ScriptApp.deleteTrigger(g);
  });
  ScriptApp.newTrigger('verificarAcervo').timeBased().everyMinutes(AV_CONFIG.intervaloMin).create();
  // Primeira leitura: só guarda o retrato atual, sem enviar nada.
  av_gravarRetrato_(av_retrato_(av_lerProcessos_()));
  Logger.log('Avisos instalados. Preencha a aba ' + AV_CONFIG.abaDestinatarios + ' da planilha.');
}

function removerNotificacoes() {
  ScriptApp.getProjectTriggers().forEach(function (g) {
    if (g.getHandlerFunction() === 'verificarAcervo') ScriptApp.deleteTrigger(g);
  });
  av_apagarRetrato_();
}

/* ---------- Verificação periódica ---------- */

function verificarAcervo() {
  var trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return;
  try {
    var atual = av_retrato_(av_lerProcessos_());
    var anterior = av_lerRetrato_();
    if (!anterior) { av_gravarRetrato_(atual); return; }
    var eventos = av_detectar_(anterior, atual);
    av_gravarRetrato_(atual);
    if (eventos.length) av_enviar_(eventos);
  } finally {
    trava.releaseLock();
  }
}

// Envia uma mensagem de teste a cada destinatário ativo.
function testarNotificacoes() {
  av_enviar_([{ tipo: 'novo', chave: '0000000-00.0000.6.10.0065', texto: 'Teste de envio dos avisos do acervo.', quem: [] }], true);
}

/* ---------- Leitura da aba Processos ---------- */

function av_planilha_() {
  return SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(AV_CONFIG.planilhaId);
}

function av_normalizar_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function av_texto_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, AV_CONFIG.fuso, 'dd/MM/yyyy HH:mm');
  if (v === true) return 'Sim';
  if (v === false) return '';
  return String(v == null ? '' : v).trim();
}

function av_lerProcessos_() {
  var aba = av_planilha_().getSheetByName(AV_CONFIG.abaProcessos);
  if (!aba) throw new Error('Aba "' + AV_CONFIG.abaProcessos + '" não encontrada.');
  var valores = aba.getDataRange().getValues();
  return av_tabela_(valores);
}

// Acha a linha do cabeçalho pela coluna "Processo" e indexa as colunas pelo início do nome.
function av_tabela_(valores) {
  var alvo = av_normalizar_(AV_CONFIG.colunas.processo);
  var iCab = -1;
  for (var i = 0; i < Math.min(valores.length, 20); i++) {
    if (valores[i].some(function (c) { return av_normalizar_(c) === alvo; })) { iCab = i; break; }
  }
  if (iCab < 0) throw new Error('Cabeçalho com a coluna "Processo" não encontrado.');
  var cab = valores[iCab].map(av_normalizar_);
  var indice = function (nome) {
    var n = av_normalizar_(nome);
    for (var j = 0; j < cab.length; j++) if (cab[j] === n) return j;
    for (var k = 0; k < cab.length; k++) if (cab[k].indexOf(n) === 0 && !/[a-z0-9]/.test(cab[k].charAt(n.length))) return k;
    return -1;
  };
  var nomes = [];
  Object.keys(AV_CONFIG.colunas).forEach(function (k) { if (k !== 'valorAlerta') nomes.push(AV_CONFIG.colunas[k]); });
  AV_CONFIG.responsaveis.forEach(function (r) { nomes.push(r[0]); });
  var idx = {};
  nomes.forEach(function (n) { idx[n] = indice(n); });
  var linhas = [];
  for (var l = iCab + 1; l < valores.length; l++) {
    var proc = av_texto_(valores[l][idx[AV_CONFIG.colunas.processo]]);
    if (!/^\d{7}-\d{2}\.\d{4}/.test(proc)) continue;
    var reg = {};
    nomes.forEach(function (n) { reg[n] = idx[n] >= 0 ? av_texto_(valores[l][idx[n]]) : ''; });
    linhas.push(reg);
  }
  return linhas;
}

function av_nomesResponsaveis_(linhas) {
  var vistos = {};
  linhas.forEach(function (r) {
    AV_CONFIG.responsaveis.forEach(function (c) { if (r[c[0]]) vistos[r[c[0]]] = true; });
  });
  return Object.keys(vistos).sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); });
}

// Retrato compacto: { processo: [classe, tarefa, dias, alerta, pendente, prioritario, resp1, resp2, resp3] }
function av_retrato_(linhas) {
  var c = AV_CONFIG.colunas;
  var r = {};
  linhas.forEach(function (l) {
    r[l[c.processo]] = [l[c.classe], l[c.tarefa], l[c.dias], l[c.alerta], l[c.pendente], l[c.prioritario]]
      .concat(AV_CONFIG.responsaveis.map(function (x) { return l[x[0]]; }));
  });
  return r;
}

/* ---------- Retrato guardado (PropertiesService, em partes de 8 KB) ---------- */

function av_gravarRetrato_(retrato) {
  var props = PropertiesService.getScriptProperties();
  var json = JSON.stringify(retrato);
  var partes = [];
  for (var i = 0; i < json.length; i += 8000) partes.push(json.slice(i, i + 8000));
  av_apagarRetrato_();
  var dados = {};
  partes.forEach(function (p, n) { dados[AV_PROP + '_' + n] = p; });
  dados[AV_PROP + '_n'] = String(partes.length);
  props.setProperties(dados);
}

function av_lerRetrato_() {
  var props = PropertiesService.getScriptProperties();
  var n = Number(props.getProperty(AV_PROP + '_n') || 0);
  if (!n) return null;
  var json = '';
  for (var i = 0; i < n; i++) json += props.getProperty(AV_PROP + '_' + i) || '';
  try { return JSON.parse(json); } catch (e) { return null; }
}

function av_apagarRetrato_() {
  var props = PropertiesService.getScriptProperties();
  var n = Number(props.getProperty(AV_PROP + '_n') || 0);
  for (var i = 0; i < n; i++) props.deleteProperty(AV_PROP + '_' + i);
  props.deleteProperty(AV_PROP + '_n');
}

/* ---------- Detecção (mesma regra do app, js/eventos.js) ---------- */

function av_detectar_(A, B) {
  var lim = AV_CONFIG.limiteDias;
  var janela = lim - AV_CONFIG.antecedenciaDias;
  var valorAlerta = AV_CONFIG.colunas.valorAlerta;
  var nResp = AV_CONFIG.responsaveis.length;
  var eventos = [];
  var sim = function (s) { return /^(sim|s|x|true|1)$/i.test(String(s).trim()); };
  var num = function (s) { var n = parseInt(String(s).replace(/\D/g, ''), 10); return isNaN(n) ? null : n; };
  var resp = function (l) {
    var u = {};
    l.slice(6, 6 + nResp).forEach(function (x) { if (x) u[x] = true; });
    return Object.keys(u);
  };
  var add = function (tipo, chave, texto, quem) {
    var u = {};
    quem.forEach(function (x) { if (x) u[x] = true; });
    eventos.push({ tipo: tipo, chave: chave, texto: texto, quem: Object.keys(u) });
  };
  Object.keys(B).forEach(function (chave) {
    var l = B[chave];
    var v = A[chave];
    if (!v) { add('novo', chave, 'Entrou no acervo: ' + l[0] + ', ' + l[1] + '.', resp(l)); return; }
    for (var i = 0; i < nResp; i++) {
      var antes = v[6 + i] || '';
      var agora = l[6 + i] || '';
      if (antes === agora) continue;
      var rot = AV_CONFIG.responsaveis[i][1];
      if (agora) add('atribuicao', chave, rot + ': ' + agora + (antes ? ' (antes: ' + antes + ')' : '') + '.', [agora, antes]);
      else add('atribuicao', chave, rot + ': sem responsável (antes: ' + antes + ').', [antes]);
    }
    var dAgora = num(l[2]);
    var dAntes = num(v[2]);
    if (l[3] === valorAlerta && v[3] !== valorAlerta) {
      add('parado', chave, 'Parado há mais de ' + lim + ' dias em ' + l[1] + (dAgora !== null ? ' (' + dAgora + ' dias)' : '') + '.', resp(l));
    } else if (dAgora !== null && dAgora >= janela && dAgora <= lim && l[3] !== valorAlerta &&
      (dAntes === null || dAntes < janela || l[1] !== v[1])) {
      var faltam = lim - dAgora;
      add('prazo', chave, dAgora + ' dias parado em ' + l[1] + '; ' +
        (faltam === 0 ? 'completa ' + lim + ' dias hoje' : 'faltam ' + faltam + (faltam === 1 ? ' dia' : ' dias') + ' para ' + lim) + '.', resp(l));
    }
    if (v[1] !== l[1]) add('tarefa', chave, 'Tarefa: ' + l[1] + ' (antes: ' + (v[1] || 'sem tarefa') + ').', resp(l));
    if (sim(l[5]) && !sim(v[5])) add('prioritario', chave, 'Marcado como prioritário.', resp(l));
    if (v[4] !== l[4] && l[4]) {
      add('julgamento', chave, sim(l[4]) ? 'Voltou a constar como pendente de julgamento.'
        : 'Deixou de constar como pendente de julgamento (sentença nos autos).', resp(l));
    }
  });
  Object.keys(A).forEach(function (chave) {
    if (B[chave]) return;
    add('saiu', chave, 'Saiu do acervo ativo (última tarefa: ' + (A[chave][1] || 'não informada') + '). Pode ter sido arquivado ou remetido.', resp(A[chave]));
  });
  return eventos;
}

/* ---------- Envio ---------- */

function av_destinatarios_() {
  var aba = av_planilha_().getSheetByName(AV_CONFIG.abaDestinatarios);
  if (!aba || aba.getLastRow() < 2) return [];
  var v = aba.getRange(1, 1, aba.getLastRow(), aba.getLastColumn()).getValues();
  var cab = v[0].map(av_normalizar_);
  var col = function (nome) { return cab.indexOf(av_normalizar_(nome)); };
  var iAtivo = col('Ativo');
  var lista = [];
  for (var i = 1; i < v.length; i++) {
    var l = v[i];
    var nome = av_texto_(l[0]);
    if (!nome || l[iAtivo] !== true) continue;
    var tipos = {};
    AV_TIPOS.forEach(function (t) { var j = col(AV_CONFIG.tipos[t][1]); tipos[t] = j >= 0 && l[j] === true; });
    lista.push({ nome: nome, email: av_texto_(l[1]), topico: av_texto_(l[2]), tipos: tipos, todos: nome === AV_CONFIG.todos });
  }
  return lista;
}

function av_enviar_(eventos, teste) {
  var quando = Utilities.formatDate(new Date(), AV_CONFIG.fuso, "dd/MM/yyyy 'às' HH:mm");
  var registro = [];
  av_destinatarios_().forEach(function (d) {
    var meus = teste ? eventos : eventos.filter(function (e) {
      return d.tipos[e.tipo] && (d.todos || e.quem.indexOf(d.nome) >= 0);
    });
    if (!meus.length) return;
    var assunto = teste ? 'Acervo 65ª ZE: teste de avisos'
      : meus.length === 1 ? 'Acervo 65ª ZE: ' + AV_CONFIG.tipos[meus[0].tipo][0] + ' (' + meus[0].chave + ')'
        : 'Acervo 65ª ZE: ' + meus.length + ' avisos';
    var linhas = meus.map(function (e) { return '- ' + AV_CONFIG.tipos[e.tipo][0] + ' | ' + e.chave + ': ' + e.texto; });
    var corpo = (d.todos ? 'Mudanças no acervo' : 'Mudanças nos processos de ' + d.nome) + ', verificadas em ' + quando + ':\n\n' +
      linhas.join('\n') + '\n\nAbrir o app: ' + AV_CONFIG.urlApp + '#avisos\n\n' +
      'Mensagem automática enviada pelo script da planilha "Gestão do acervo". Para deixar de receber, desmarque "Ativo" na aba ' +
      AV_CONFIG.abaDestinatarios + '.';
    var html = '<p>' + av_html_(d.todos ? 'Mudanças no acervo' : 'Mudanças nos processos de ' + d.nome) + ', verificadas em ' + av_html_(quando) + ':</p><ul>' +
      meus.map(function (e) {
        return '<li><b>' + av_html_(AV_CONFIG.tipos[e.tipo][0]) + '</b><br>' + av_html_(e.chave) + ': ' + av_html_(e.texto) + '</li>';
      }).join('') + '</ul><p><a href="' + AV_CONFIG.urlApp + '#avisos">Abrir o app</a></p>' +
      '<p style="color:#4B5565;font-size:12px">Mensagem automática enviada pelo script da planilha. Para deixar de receber, desmarque "Ativo" na aba ' +
      av_html_(AV_CONFIG.abaDestinatarios) + '.</p>';
    var situacao = [];
    if (d.email) {
      try {
        MailApp.sendEmail({ to: d.email, subject: assunto, body: corpo, htmlBody: html, name: 'Acervo 65ª ZE' });
        situacao.push('e-mail enviado');
      } catch (err) { situacao.push('e-mail falhou: ' + err.message); }
    }
    if (d.topico) {
      try {
        var r = UrlFetchApp.fetch('https://ntfy.sh/', {
          method: 'post', contentType: 'application/json', muteHttpExceptions: true,
          payload: JSON.stringify({
            topic: d.topico, title: assunto.replace(/^Acervo 65ª ZE: /, ''),
            message: linhas.slice(0, 8).join('\n') + (linhas.length > 8 ? '\n(e mais ' + (linhas.length - 8) + ')' : ''),
            click: AV_CONFIG.urlApp + '#avisos', tags: ['bell']
          })
        });
        situacao.push('ntfy ' + r.getResponseCode());
      } catch (err2) { situacao.push('ntfy falhou: ' + err2.message); }
    }
    registro.push([new Date(), d.nome, meus.length, situacao.join('; ') || 'sem e-mail nem tópico', linhas.join('\n').slice(0, 45000)]);
  });
  if (registro.length) av_registrar_(registro);
}

function av_html_(s) {
  return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
}

function av_registrar_(linhas) {
  var ss = av_planilha_();
  var aba = ss.getSheetByName(AV_CONFIG.abaRegistro);
  if (!aba) {
    aba = ss.insertSheet(AV_CONFIG.abaRegistro);
    aba.getRange(1, 1, 1, 5).setValues([['Quando', 'Destinatário', 'Avisos', 'Envio', 'Conteúdo']]).setFontWeight('bold');
    aba.setFrozenRows(1);
  }
  aba.getRange(aba.getLastRow() + 1, 1, linhas.length, 5).setValues(linhas);
  // Mantém só as 2.000 linhas mais recentes.
  var excesso = aba.getLastRow() - 1 - 2000;
  if (excesso > 0) aba.deleteRows(2, excesso);
}
