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
 *
 * Notificação no celular pelo próprio app (push): depois de instalar, publique este
 * script como app da Web (Implantar > Nova implantação > App da Web, executar como
 * "Eu", acesso "Qualquer pessoa") e informe a URL terminada em /exec em
 * js/config.js, campo notificacoes.servidorPush. Cada aparelho que ativar as
 * notificações no app fica registrado na aba "Aparelhos do app".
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
  // Notificação no celular pelo próprio app (aparelhos que ativaram em Configurações).
  try { registro = registro.concat(av_pushEnviar_(eventos, teste)); }
  catch (err) { registro.push([new Date(), 'Aparelhos do app', eventos.length, 'push falhou: ' + err.message, '']); }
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

/* ===================================================================
 * Notificação push no app (Web Push com VAPID, sem conteúdo cifrado)
 *
 * O aviso chega ao aparelho sem conteúdo; o app então busca o texto em
 * doGet (acao=pendente) e mostra a notificação.
 * =================================================================== */

var AV_PUSH = {
  aba: 'Aparelhos do app',
  maxAparelhos: 300,
  servicos: /^https:\/\/([a-z0-9-]+\.)*(googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//i
};

// Endereços do app da Web: chave pública, assinatura e texto pendente.
function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.acao === 'chave') return av_json_({ chave: av_vapid_().publica });
  if (p.acao === 'pendente' && p.id) {
    var t = CacheService.getScriptCache().get('pend_' + p.id);
    return av_json_(t ? JSON.parse(t) : {});
  }
  return av_json_({ ok: true, app: 'Acervo 65ª ZE' });
}

function doPost(e) {
  var corpo = {};
  try { corpo = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return av_json_({ ok: false, erro: 'JSON inválido' }); }
  var a = corpo.assinatura || {};
  if (!a.endpoint || !AV_PUSH.servicos.test(a.endpoint)) return av_json_({ ok: false, erro: 'Endereço de push não aceito' });
  var trava = LockService.getScriptLock();
  if (!trava.tryLock(20000)) return av_json_({ ok: false, erro: 'Ocupado, tente de novo' });
  try {
    var id = av_idAparelho_(a.endpoint);
    var aba = av_abaAparelhos_();
    var dados = aba.getDataRange().getValues();
    var linha = -1;
    for (var i = 1; i < dados.length; i++) if (dados[i][0] === id) { linha = i + 1; break; }
    if (corpo.acao === 'cancelar') {
      if (linha > 0) aba.deleteRow(linha);
      return av_json_({ ok: true });
    }
    var tipos = (corpo.tipos || []).filter(function (t) { return AV_TIPOS.indexOf(t) >= 0; }).join(',');
    var perfil = String(corpo.perfil || '').slice(0, 80);
    var valores = [id, perfil, tipos, a.endpoint, (a.keys && a.keys.p256dh) || '', (a.keys && a.keys.auth) || '',
      linha > 0 ? dados[linha - 1][6] : new Date(), new Date(), String(corpo.aparelho || '').slice(0, 120)];
    if (linha > 0) aba.getRange(linha, 1, 1, valores.length).setValues([valores]);
    else {
      if (dados.length - 1 >= AV_PUSH.maxAparelhos) return av_json_({ ok: false, erro: 'Limite de aparelhos atingido' });
      aba.appendRow(valores);
    }
    return av_json_({ ok: true, id: id });
  } finally {
    trava.releaseLock();
  }
}

function av_json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function av_abaAparelhos_() {
  var ss = av_planilha_();
  var aba = ss.getSheetByName(AV_PUSH.aba);
  if (!aba) {
    aba = ss.insertSheet(AV_PUSH.aba);
    aba.getRange(1, 1, 1, 9).setValues([['ID', 'Acompanha', 'Tipos', 'Endereço de push', 'p256dh', 'auth', 'Ativado em', 'Atualizado em', 'Aparelho']]).setFontWeight('bold');
    aba.setFrozenRows(1);
  }
  return aba;
}

function av_idAparelho_(endpoint) {
  return av_hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, endpoint, Utilities.Charset.UTF_8)).slice(0, 32);
}

function av_pushEnviar_(eventos, teste) {
  var ss = av_planilha_();
  var aba = ss.getSheetByName(AV_PUSH.aba);
  if (!aba || aba.getLastRow() < 2) return [];
  var dados = aba.getDataRange().getValues();
  var cache = CacheService.getScriptCache();
  var registro = [];
  var remover = [];
  for (var i = 1; i < dados.length; i++) {
    var l = dados[i];
    var id = l[0], perfil = String(l[1] || ''), tipos = String(l[2] || '').split(','), endpoint = l[3];
    if (!id || !endpoint) continue;
    var meus = teste ? eventos : eventos.filter(function (e) {
      return tipos.indexOf(e.tipo) >= 0 && (!perfil || e.quem.indexOf(perfil) >= 0);
    });
    if (!meus.length) continue;
    var msg = teste ? { titulo: 'Teste de notificação', corpo: 'As notificações do Acervo 65ª ZE chegam a este aparelho.' } : av_textoPush_(meus);
    msg.quando = Date.now();
    cache.put('pend_' + id, JSON.stringify(msg), 21600);
    var codigo;
    try { codigo = av_pushPost_(endpoint); } catch (err) { codigo = 'erro ' + err.message; }
    if (codigo === 404 || codigo === 410) remover.push(i + 1);
    registro.push([new Date(), 'Aparelho (' + (perfil || 'unidade') + ')', meus.length,
      'push ' + codigo + (codigo === 404 || codigo === 410 ? ', aparelho removido' : ''), msg.titulo + '\n' + msg.corpo]);
  }
  remover.reverse().forEach(function (r) { aba.deleteRow(r); });
  return registro;
}

function av_textoPush_(lista) {
  if (lista.length === 1) {
    return { titulo: AV_CONFIG.tipos[lista[0].tipo][0], corpo: lista[0].chave + '\n' + lista[0].texto };
  }
  var cont = {};
  lista.forEach(function (e) { cont[e.tipo] = (cont[e.tipo] || 0) + 1; });
  return {
    titulo: lista.length + ' avisos no acervo',
    corpo: Object.keys(cont).map(function (t) { return AV_CONFIG.tipos[t][0] + ': ' + cont[t]; }).join('\n')
  };
}

function av_pushPost_(endpoint) {
  var v = av_vapid_();
  var origem = endpoint.match(/^https:\/\/[^\/]+/)[0];
  var jwt = av_jwtES256_({ aud: origem, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: AV_CONFIG.urlApp }, v.privada);
  var r = UrlFetchApp.fetch(endpoint, {
    method: 'post', muteHttpExceptions: true, payload: '',
    headers: { TTL: '86400', Urgency: 'high', Authorization: 'vapid t=' + jwt + ', k=' + v.publica }
  });
  return r.getResponseCode();
}

/* ---------- Chaves VAPID e assinatura ES256 (P-256) ---------- */

var AV_EC = {
  p: BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff'),
  n: BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
  gx: BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'),
  gy: BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')
};

function av_vapid_() {
  var props = PropertiesService.getScriptProperties();
  var salvo = props.getProperty('acervoAvisos_vapid');
  if (salvo) return JSON.parse(salvo);
  var d = BigInt(0);
  while (d === BigInt(0)) d = av_aleatorio_() % AV_EC.n;
  var P = av_ecMul_(d, [AV_EC.gx, AV_EC.gy]);
  var publica = [4].concat(av_bytes32_(P[0]), av_bytes32_(P[1]));
  var chaves = { privada: d.toString(16), publica: av_b64url_(publica) };
  props.setProperty('acervoAvisos_vapid', JSON.stringify(chaves));
  return chaves;
}

// 256 bits a partir de UUIDs aleatórios do Google, passados por SHA-256.
function av_aleatorio_(extra) {
  var semente = [Utilities.getUuid(), Utilities.getUuid(), Utilities.getUuid(), Date.now(), extra || ''].join('|');
  return BigInt('0x' + av_hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, semente, Utilities.Charset.UTF_8)));
}

function av_jwtES256_(claims, privadaHex) {
  var cab = av_b64url_(av_utf8_(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  var dados = cab + '.' + av_b64url_(av_utf8_(JSON.stringify(claims)));
  var h = BigInt('0x' + av_hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, dados, Utilities.Charset.UTF_8)));
  var d = BigInt('0x' + privadaHex);
  var n = AV_EC.n;
  for (;;) {
    var k = av_aleatorio_(privadaHex + dados) % n;
    if (k === BigInt(0)) continue;
    var R = av_ecMul_(k, [AV_EC.gx, AV_EC.gy]);
    var r = R[0] % n;
    if (r === BigInt(0)) continue;
    var s = (av_inv_(k, n) * ((h + r * d) % n)) % n;
    if (s === BigInt(0)) continue;
    return dados + '.' + av_b64url_(av_bytes32_(r).concat(av_bytes32_(s)));
  }
}

function av_mod_(a, m) { var r = a % m; return r < BigInt(0) ? r + m : r; }

function av_inv_(a, m) {
  var t = BigInt(0), nt = BigInt(1), r = m, nr = av_mod_(a, m);
  while (nr !== BigInt(0)) {
    var q = r / nr;
    var tmp = t - q * nt; t = nt; nt = tmp;
    tmp = r - q * nr; r = nr; nr = tmp;
  }
  return av_mod_(t, m);
}

// Multiplicação escalar em coordenadas jacobianas (a = -3).
function av_ecMul_(k, P) {
  var p = AV_EC.p;
  var Z0 = BigInt(0), U = BigInt(1), N2 = BigInt(2), N3 = BigInt(3), N4 = BigInt(4), N8 = BigInt(8);
  var dbl = function (A) {
    if (A[2] === Z0 || A[1] === Z0) return [U, U, Z0];
    var X = A[0], Y = A[1], Z = A[2];
    var YY = Y * Y % p, S = N4 * X * YY % p, ZZ = Z * Z % p;
    var M = N3 * av_mod_(X - ZZ, p) * ((X + ZZ) % p) % p;
    var X3 = av_mod_(M * M - N2 * S, p);
    var Y3 = av_mod_(M * av_mod_(S - X3, p) - N8 * YY * YY, p);
    var Z3 = N2 * Y * Z % p;
    return [X3, Y3, Z3];
  };
  var add = function (A, B) {
    if (A[2] === Z0) return B;
    if (B[2] === Z0) return A;
    var Z1Z1 = A[2] * A[2] % p, Z2Z2 = B[2] * B[2] % p;
    var U1 = A[0] * Z2Z2 % p, U2 = B[0] * Z1Z1 % p;
    var S1 = A[1] * B[2] % p * Z2Z2 % p, S2 = B[1] * A[2] % p * Z1Z1 % p;
    if (U1 === U2) return S1 === S2 ? dbl(A) : [U, U, Z0];
    var H = av_mod_(U2 - U1, p), R = av_mod_(S2 - S1, p);
    var HH = H * H % p, HHH = H * HH % p, V = U1 * HH % p;
    var X3 = av_mod_(R * R - HHH - N2 * V, p);
    var Y3 = av_mod_(R * av_mod_(V - X3, p) - S1 * HHH, p);
    var Z3 = A[2] * B[2] % p * H % p;
    return [X3, Y3, Z3];
  };
  var Q = [U, U, Z0];
  var G = [P[0], P[1], U];
  var bits = k.toString(2);
  for (var i = 0; i < bits.length; i++) {
    Q = dbl(Q);
    if (bits[i] === '1') Q = add(Q, G);
  }
  var zi = av_inv_(Q[2], p), zi2 = zi * zi % p;
  return [Q[0] * zi2 % p, Q[1] * zi2 % p * zi % p];
}

function av_bytes32_(x) {
  var h = x.toString(16);
  while (h.length < 64) h = '0' + h;
  var b = [];
  for (var i = 0; i < 64; i += 2) b.push(parseInt(h.substr(i, 2), 16));
  return b;
}

function av_hex_(bytes) {
  return bytes.map(function (b) { var v = (b + 256) % 256; return (v < 16 ? '0' : '') + v.toString(16); }).join('');
}

function av_utf8_(s) { return Utilities.newBlob(s).getBytes(); }

function av_b64url_(bytes) {
  return Utilities.base64EncodeWebSafe(bytes.map(function (b) { return b > 127 ? b - 256 : b; })).replace(/=+$/, '');
}
