// Configuração do app. Este é o único arquivo que precisa ser editado
// para trocar a planilha, mudar colunas, filtros ou indicadores.

export const CONFIG = {
  app: {
    nome: 'Acervo 65ª ZE',
    descricao: 'Gestão do acervo da 65ª Zona Eleitoral de Imperatriz/MA',
    versao: '1.6.0',
    // Texto da faixa de destaque da tela Início.
    zona: { nome: '65ª Zona Eleitoral', cidade: 'em Imperatriz', sobre: 'Justiça Eleitoral · Maranhão' },
  },

  fonte: {
    // Cole aqui o link gerado em Arquivo > Compartilhar > Publicar na web,
    // escolhendo a aba "Processos" e o formato "Valores separados por vírgula (.csv)".
    // Se ficar vazio, o app monta o link a partir de planilhaId e gid.
    urlCsv: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vS3TJgt7ndn1XZ-qKjTf0ndQIsFCx8fn8AiZMULvQIB18Py_SsyN25YHfjVSLCbnMDraVmhepUYzyQe/pub?gid=0&single=true&output=csv',
    planilhaId: '1TkfHCMyavC94At3lFWmn4PGY1DRIlkXXXI2X5H_xuaE',
    gid: '0', // aba "Processos"
    // Intervalo lido pelo endereço alternativo (gviz), a partir da linha do cabeçalho.
    intervalo: 'A5:N',
    // Linha do cabeçalho (1 = primeira linha). 'auto' procura a linha
    // que contém o nome da coluna-chave nas 20 primeiras linhas.
    linhaCabecalho: 'auto',
    // Tempo máximo de espera de cada leitura, em segundos.
    tempoLimiteSeg: 20,
  },

  // Quadro "Arquivamento por servidor" (tela Início). Lê a tabela de mesmo
  // nome da aba Resumo da planilha e mostra só quem tem processo atribuído.
  resumoServidores: {
    ativo: true,
    // Link CSV publicado da aba Resumo. Se ficar vazio, o app usa o link
    // publicado da aba Processos trocando o gid pelo da aba Resumo.
    urlCsv: '',
    gid: '1', // aba "Resumo"
    titulo: 'Arquivamento por servidor', // título da tabela na aba Resumo
    colunaNome: 'Servidor',
    // A linha aparece se alguma destas colunas for maior que zero.
    colunasAtribuicao: ['Carteira ativa', 'Arquivados'],
    // Linha que começa com este texto vira o total da unidade.
    linhaTotal: 'Unidade',
    colunaDestaque: 'Arquivados',
    colunaTaxa: 'Taxa de arquivamento',
  },

  // Coluna que identifica cada registro (usada para marcar novos e alterados).
  chave: 'Processo',

  // Colunas que nunca entram no app nem no cache local (dados sensíveis).
  // Escreva o nome exatamente como no cabeçalho da planilha.
  colunasExcluidas: [],

  atualizacao: {
    intervaloMin: 5, // padrão; o usuário pode mudar em Configurações
  },

  fuso: 'America/Fortaleza',

  // Definição das colunas conhecidas. Colunas novas na planilha aparecem
  // no seletor de colunas, ocultas por padrão, sem mudar o código.
  // tipos: processo, texto, categoria, numero, inteiro, moeda, percentual,
  //        data, datahora, simnao, status
  colunas: [
    { coluna: 'Processo', rotulo: 'Processo', tipo: 'processo', visivel: true },
    { coluna: 'Classe', rotulo: 'Classe', tipo: 'categoria', visivel: true, filtro: true },
    { coluna: 'Tarefa atual', rotulo: 'Tarefa atual', tipo: 'categoria', visivel: true, filtro: true },
    { coluna: 'Data de autuação', rotulo: 'Autuação', tipo: 'data', visivel: true },
    { coluna: 'Tempo de tramitação (dias)', rotulo: 'Tramitação (dias)', tipo: 'inteiro', visivel: true },
    { coluna: 'Na tarefa desde', rotulo: 'Na tarefa desde', tipo: 'datahora', visivel: false },
    { coluna: 'Dias parado', rotulo: 'Dias parado', tipo: 'inteiro', visivel: true, regua: true },
    { coluna: 'Pendente de julgamento', rotulo: 'Pendente de julgamento', tipo: 'simnao', visivel: true, filtro: true },
    { coluna: 'Prioritário', rotulo: 'Prioritário', tipo: 'simnao', visivel: true, filtro: true, vazioComoNao: true },
    { coluna: 'Responsável pelo processamento', rotulo: 'Processamento', tipo: 'categoria', visivel: false, filtro: true, vazio: 'Sem responsável' },
    // Na planilha o cabeçalho é "Responsável pela minuta* Exceto parecer (que é da zona)";
    // o app reconhece cabeçalhos que começam pelo nome configurado.
    { coluna: 'Responsável pela minuta', rotulo: 'Minuta (exceto parecer)', tipo: 'categoria', visivel: false, filtro: true, vazio: 'Sem responsável' },
    { coluna: 'Responsável pelo acompanhamento na zona', rotulo: 'Acompanhamento', tipo: 'categoria', visivel: true, filtro: true, vazio: 'Sem responsável' },
    {
      coluna: 'Alerta', rotulo: 'Situação', tipo: 'status', visivel: true, filtro: true,
      tons: { 'Em dia': 'ok', 'Parado há mais de 30 dias': 'alerta' },
    },
    { coluna: 'Observações', rotulo: 'Observações', tipo: 'texto', visivel: false },
  ],

  // Campos calculados pelo app a partir de várias colunas. "Servidor ou setor" reúne os três
  // responsáveis do processo, como a tabela "Arquivamento por servidor" da aba Resumo:
  // um processo conta uma vez para cada servidor ou setor indicado.
  camposReunidos: [
    {
      coluna: 'Servidor ou setor', rotulo: 'Servidor ou setor', filtro: true, visivel: false, ordem: 11.5,
      vazio: 'Sem responsável',
      origem: ['Responsável pelo processamento', 'Responsável pela minuta', 'Responsável pelo acompanhamento na zona'],
    },
  ],

  // Avisos: o que o app registra quando a planilha muda entre uma leitura e outra.
  notificacoes: {
    limiteDias: 30,       // processo parado além disso gera alerta
    antecedenciaDias: 5,  // aviso "perto do limite" a partir de 25 dias parado
    responsaveis: ['Responsável pelo processamento', 'Responsável pela minuta', 'Responsável pelo acompanhamento na zona'],
    colunas: {
      classe: 'Classe', tarefa: 'Tarefa atual', dias: 'Dias parado', alerta: 'Alerta',
      valorAlerta: 'Parado há mais de 30 dias', pendente: 'Pendente de julgamento', prioritario: 'Prioritário',
    },
    // tipo: [rótulo, avisa no aparelho por padrão]
    tipos: {
      atribuicao: ['Atribuição de responsável', true],
      novo: ['Processo novo no acervo', true],
      parado: ['Parado há mais de 30 dias', true],
      prazo: ['Perto de 30 dias parado', true],
      prioritario: ['Marcado como prioritário', true],
      saiu: ['Saiu do acervo', false],
      julgamento: ['Mudança na pendência de julgamento', false],
      tarefa: ['Mudança de tarefa', false],
    },
    guardarDias: 30, // avisos mais antigos são apagados
    // URL do script da planilha publicado como app da Web (termina em /exec).
    // Com ela, o celular recebe notificação mesmo com o app fechado. Vazio = desligado.
    servidorPush: '',
  },

  // Ordenação inicial da lista de registros.
  ordemPadrao: { coluna: 'Dias parado', direcao: 'desc' },

  // Campos exibidos nos cards (celular), além do número do processo.
  card: {
    titulo: 'Classe',
    subtitulo: 'Tarefa atual',
    selos: ['Alerta', 'Prioritário', 'Pendente de julgamento'],
    rodape: ['Servidor ou setor', 'Data de autuação'],
  },

  // Atalhos de filtro mostrados acima da lista.
  filtrosRapidos: [
    { rotulo: 'Parados há mais de 30 dias', coluna: 'Alerta', valor: 'Parado há mais de 30 dias' },
    { rotulo: 'Prioritários', coluna: 'Prioritário', valor: 'Sim' },
    { rotulo: 'Pendentes de julgamento', coluna: 'Pendente de julgamento', valor: 'Sim' },
  ],

  painel: {
    indicadores: [
      { rotulo: 'Processos', calculo: 'contagem', cor: 'azul' },
      { rotulo: 'Parados há mais de 30 dias', calculo: 'contagem', onde: { coluna: 'Alerta', valor: 'Parado há mais de 30 dias' }, tom: 'alerta', cor: 'vermelho', piorQuandoSobe: true },
      { rotulo: 'Pendentes de julgamento', calculo: 'contagem', onde: { coluna: 'Pendente de julgamento', valor: 'Sim' }, cor: 'ouro', piorQuandoSobe: true },
      { rotulo: 'Julgados (com sentença)', calculo: 'contagem', onde: { coluna: 'Pendente de julgamento', valor: 'Não' }, cor: 'verde' },
      { rotulo: 'Prioritários', calculo: 'contagem', onde: { coluna: 'Prioritário', valor: 'Sim' }, cor: 'marinho' },
      { rotulo: 'Média de dias parado', calculo: 'media', coluna: 'Dias parado', unidade: 'dias', piorQuandoSobe: true },
      { rotulo: 'Tempo médio de tramitação', calculo: 'media', coluna: 'Tempo de tramitação (dias)', unidade: 'dias', piorQuandoSobe: true },
    ],
    graficos: [
      { tipo: 'regua', coluna: 'Dias parado', limite: 30, titulo: 'Régua de inatividade', subtitulo: 'Processos por dias parados na tarefa atual' },
      { tipo: 'barras', coluna: 'Classe', titulo: 'Processos por classe', max: 10, destaque: { coluna: 'Pendente de julgamento', valor: 'Sim', rotulo: 'pendentes' } },
      { tipo: 'barras', coluna: 'Tarefa atual', titulo: 'Processos por tarefa', destaque: { coluna: 'Alerta', valor: 'Parado há mais de 30 dias', rotulo: 'parados' } },
      {
        tipo: 'barras', coluna: 'Servidor ou setor', titulo: 'Carteira por servidor e setor',
        subtitulo: 'Só servidores e setores com processo atribuído. Um processo conta para cada responsável indicado.',
        destaque: { coluna: 'Pendente de julgamento', valor: 'Sim', rotulo: 'pendentes' },
      },
      { tipo: 'linha', coluna: 'Data de autuação', agrupar: 'ano', titulo: 'Acervo por ano de autuação', subtitulo: 'Processos ainda em tramitação, pelo ano em que foram autuados' },
      { tipo: 'rosca', coluna: 'Pendente de julgamento', titulo: 'Pendência de julgamento' },
    ],
  },
};
