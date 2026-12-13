# Acervo 65ª ZE

App instalável (PWA) que lê a planilha "Gestão do acervo - 65ª Zona Eleitoral", aba Processos, e mostra indicadores, gráficos e a lista de processos. É somente leitura: a edição continua no Google Sheets. Não há servidor próprio; o app roda no navegador e guarda apenas uma cópia local da última leitura.

## Estrutura

```
index.html              página única do app
manifest.webmanifest    dados de instalação (nome, ícones, cores)
sw.js                   service worker (funcionamento offline e versão nova)
css/app.css             tokens de design e layout
js/config.js            configuração: planilha, colunas, filtros, indicadores
js/dados.js             leitura do CSV, conversão de tipos, cache, comparação
js/ui.js                telas, lista, filtros, detalhe
js/graficos.js          gráficos em SVG próprio
js/formato.js           formatos do Brasil e escape de HTML
js/app.js               inicialização, atualização, instalação
fonts/                  IBM Plex Sans e Bricolage Grotesque (licença OFL)
icons/                  ícones gerados por tools/gerar-icones.mjs
```

## 1. Publicar a planilha na web

1. Abra a planilha no Google Sheets.
2. Menu Arquivo, Compartilhar, Publicar na web.
3. Em "Link", escolha a aba **Processos** e o formato **Valores separados por vírgula (.csv)**.
4. Abra "Conteúdo publicado e configurações" e deixe marcada a opção "Republicar automaticamente quando forem feitas alterações".
5. Clique em Publicar e copie o link gerado (termina em `output=csv`).

A publicação do Google leva alguns minutos para refletir uma edição. Se você alterar uma célula e o app não mostrar a mudança de imediato, aguarde de 1 a 5 minutos e toque em Atualizar.

### Atenção à privacidade

Uma aba publicada na web pode ser lida por qualquer pessoa que tenha o link, sem login. A aba Processos traz nomes de servidores nas colunas de responsáveis e texto livre em Observações. A recomendação é criar uma aba de exportação só com as colunas que podem ser públicas e publicar apenas essa aba. Exemplo, numa aba nova chamada "Exportação":

```
=QUERY(Processos!A5:M; "select A, B, C, D, E, F, G, H, I, M where A is not null"; 1)
```

Depois, publique a aba Exportação e use o link dela no app. Para impedir que uma coluna entre no app mesmo que esteja na aba publicada, escreva o nome dela em `colunasExcluidas` no `js/config.js`. Essas colunas são descartadas antes de qualquer gravação local. Note que isso não esconde a coluna de quem abrir o link do CSV diretamente; só a aba de exportação resolve esse ponto.

## 2. Colar o link no app

Abra `js/config.js` e cole o link no campo `urlCsv`:

```js
fonte: {
  urlCsv: 'https://docs.google.com/spreadsheets/d/e/2PACX-.../pub?gid=0&single=true&output=csv',
  ...
}
```

Se `urlCsv` ficar vazio, o app tenta montar o link a partir de `planilhaId` e `gid` (aba Processos, gid 0). Esse caminho só funciona se a planilha estiver publicada ou compartilhada como "qualquer pessoa com o link pode ver". Se usar uma aba de exportação, troque também o `gid` pelo número que aparece no fim do endereço da aba (`#gid=...`).

O app encontra sozinho a linha do cabeçalho: procura a linha que contém a coluna "Processo" (hoje é a linha 5, abaixo do título e dos totais). Se mudar o nome dessa coluna, ajuste `chave` no config.

## 3. Hospedar no GitHub Pages

O GitHub Pages é gratuito e já entrega HTTPS, exigido para instalar o app.

1. Crie uma conta em github.com, se ainda não tiver.
2. Clique em New repository. Nome sugerido: `acervo-65ze`. Visibilidade: Public (o plano gratuito do Pages exige repositório público). Crie o repositório.
3. Na página do repositório, clique em "uploading an existing file" e arraste todo o conteúdo da pasta do app (o `index.html` precisa ficar na raiz). Clique em Commit changes.
4. Vá em Settings, Pages. Em "Build and deployment", escolha Source: Deploy from a branch; Branch: `main`, pasta `/ (root)`. Salve.
5. Em 1 a 2 minutos o endereço aparece no topo da mesma página, no formato `https://SEU-USUARIO.github.io/acervo-65ze/`.

Para testar no próprio computador antes de publicar, rode na pasta do app `python3 -m http.server 8080` e abra `http://localhost:8080`.

## 4. Instalar o app

- **Android (Chrome ou Edge):** abra o endereço e toque em "Instalar app" (no app, em Configurações, ou no menu do navegador, opção Instalar app ou Adicionar à tela inicial).
- **iPhone (Safari):** abra o endereço no Safari, toque em Compartilhar e depois em Adicionar à Tela de Início. Em outros navegadores do iPhone a opção pode não aparecer.
- **Windows e Mac (Chrome ou Edge):** use o ícone de instalação no fim da barra de endereço, ou o menu do navegador, opção Instalar Acervo 65ª ZE. No Safari do Mac, use Arquivo, Adicionar ao Dock.

## 5. Como o app se atualiza

O app lê a planilha ao abrir, ao voltar para a janela, a cada 5 minutos (mude em Configurações), pelo botão de atualizar e, no celular, ao puxar a tela para baixo. O topo mostra "Atualizado há X min" e o estado da leitura.

Processos novos ou alterados desde a última abertura recebem o selo "Novo" ou "Alterado". No detalhe, o campo alterado mostra o valor anterior. A comparação usa o número do processo.

Sem internet, o app abre com a última leitura guardada e avisa "Dados de [data e hora]". Uma falha de rede nunca apaga os dados guardados.

## 6. Mudar colunas, filtros e indicadores

Tudo fica em `js/config.js`:

- `colunas`: para cada coluna, o nome exato do cabeçalho (`coluna`), o rótulo exibido, o tipo (`texto`, `categoria`, `numero`, `inteiro`, `moeda`, `percentual`, `data`, `datahora`, `simnao`, `status`), se aparece na tabela (`visivel`) e se entra nos filtros (`filtro`).
- Se um cabeçalho ganhar complemento na planilha (como "Responsável pela minuta* Exceto parecer (que é da zona)"), o app continua reconhecendo a coluna, desde que o texto comece pelo nome configurado.
- `camposReunidos`: campos que o app monta juntando colunas. "Servidor ou setor" reúne os três responsáveis do processo (processamento, minuta e acompanhamento). Um processo conta uma vez para cada servidor ou setor indicado, como na tabela "Arquivamento por servidor" da aba Resumo. O gráfico "Carteira por servidor e setor" usa esse campo e mostra só quem tem processo atribuído.
- Coluna nova criada na planilha aparece sozinha no seletor de colunas, oculta por padrão, com o tipo deduzido dos valores. Não é preciso mudar o código.
- `filtrosRapidos`: os atalhos mostrados acima da lista.
- `painel.indicadores`: os números do topo da tela Início (`contagem`, `soma` ou `media`, com condição opcional `onde`).
- `painel.graficos`: os gráficos (`regua`, `barras`, `linha`, `rosca`) e a coluna de cada um.
- `card`: o que aparece em cada cartão no celular.

Cada pessoa também pode escolher as colunas visíveis em Configurações; a escolha fica salva no aparelho.

Datas em `dd/mm/aaaa`, números com vírgula decimal, valores em R$, percentuais e Sim/Não são convertidos no fuso America/Fortaleza. Valores que não puderem ser convertidos aparecem como estão e são listados num aviso no fim da lista de processos.

## 7. Publicar uma versão nova do app

1. Altere os arquivos.
2. Em `sw.js`, aumente a versão em `const VERSAO = 'acervo-65ze-v1.0.0'` (por exemplo, `v1.0.1`). Em `js/config.js`, atualize `versao`.
3. Envie os arquivos ao repositório (Add file, Upload files, Commit changes).

Quem estiver com o app aberto verá o aviso "Nova versão do app disponível" com o botão Atualizar. Mudanças somente na planilha não exigem nova versão do app.

Para gerar os ícones de novo: `node tools/gerar-icones.mjs` (requer Node e Playwright).

## Segurança

- Todo conteúdo vindo da planilha é escapado antes de entrar no HTML.
- A página tem Content-Security-Policy: scripts e estilos só do próprio site; conexões só com o próprio site e com o Google.
- Não há chave, senha nem segredo no código.
- Fontes e gráficos vêm do próprio app, sem CDN, para funcionar offline.
