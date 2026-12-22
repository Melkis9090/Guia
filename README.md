# Guia — estudos com vídeos, anotações e PDFs

Aplicativo local para Windows e Linux para organizar cursos em vídeo, acompanhar os estudos e guardar anotações. Os vídeos continuam nas pastas escolhidas por você: o Guia não os move nem os envia para a internet.

## Requisitos

- **Windows:** Windows 10 ou 11 e WebView2 Runtime.
- **Linux:** distribuição com GTK 3 e WebKitGTK 4.1 (por exemplo, Ubuntu 22.04 ou mais recente).
- **Para compilar:** Python 3.13, Rust e as dependências nativas do Tauri para o sistema escolhido.

## Compilar o aplicativo

O build gera o aplicativo e o serviço local da biblioteca. Os dois arquivos precisam ficar juntos na pasta `dist`. A compilação é nativa: compile no Windows para gerar os executáveis do Windows e no Linux para gerar os executáveis do Linux.

### Windows

Instale Python 3.13, Rust para MSVC, Microsoft C++ Build Tools e WebView2 Runtime. No PowerShell, na pasta do projeto:

```powershell
python -m pip install -r requirements.txt
.\build.ps1
```

Abra `dist\Guia.exe` e mantenha `dist\guia-biblioteca.exe` ao lado.

### Linux (Ubuntu/Debian)

Instale as ferramentas e bibliotecas nativas:

```bash
sudo apt update
sudo apt install -y build-essential curl wget file libssl-dev libxdo-dev \
  libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev patchelf python3 \
  python3-venv python3-pip
```

Na pasta do projeto, crie um ambiente Python, instale as dependências e compile:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
./build.sh
```

Execute `dist/guia`. Mantenha `dist/guia-biblioteca` na mesma pasta e não o remova: é o serviço que acessa a biblioteca e o banco de dados.

Se o Linux informar que o arquivo não pode ser executado, na pasta do projeto rode `chmod +x build.sh`; para o executável já compilado, rode `chmod +x dist/guia dist/guia-biblioteca`.

O build Linux produz executáveis, não um instalador `.deb` ou AppImage. Para distribuir, compacte a pasta `dist` e extraia-a no outro computador Linux. O sistema de destino precisa ter WebKitGTK 4.1 e as bibliotecas de runtime necessárias.

O aplicativo inclui o Artplayer para reprodução de vídeos e o PDF.js para leitura de PDFs. Ambos são distribuídos localmente.

## Primeiros passos

1. Selecione **Adicionar pasta** na barra lateral e escolha uma pasta com vídeos.
2. O Guia examina também as subpastas e organiza os vídeos por módulos. A pasta original não é alterada.
3. Escolha uma aula para abrir o player integrado. Use os controles para navegar, ajustar a velocidade, marcar como vista ou abrir o vídeo no aplicativo padrão do sistema.
4. Use **Continuar estudando** para retomar a aula mais recente ou encontrar a próxima aula pendente.
5. Abra **Anotações** na barra lateral para escrever enquanto assiste. Elas são salvas enquanto você digita.

O layout padrão organiza os painéis ao redor do vídeo. No menu **Layout**, o modo livre permite mover e ajustar os cards. Em **Configurações**, escolha idioma, tema, cores e fonte. O botão **Foco** fica no card de vídeo.

Formatos de vídeo reconhecidos incluem MP4, MKV, WebM, MOV, AVI, M4V, WMV, MPEG, MPG, FLV, TS, M2TS, 3GP e OGV. A reprodução integrada depende dos codecs disponíveis no WebView2 (Windows) ou WebKitGTK (Linux). Se um vídeo não tocar, use **Abrir no player externo**. No Linux, a abertura externa usa `xdg-open` e os aplicativos padrão configurados no ambiente gráfico.

### Retomar de onde parou

O player registra a posição durante a reprodução e também ao pausar ou fechar o aplicativo. Ao selecionar novamente a mesma aula, tenta continuar desse ponto. Ao terminar o vídeo, a posição salva é apagada e a aula é marcada como vista.

**Próximo vídeo automaticamente** fica logo abaixo do player. A opção vem desativada; marque-a para iniciar a próxima aula visível quando o vídeo terminar. A escolha fica salva para as próximas sessões.

O botão **Continuar estudando** usa a última aula reproduzida e a pasta associada para escolher uma aula pendente. Ele abre a aula no player integrado; não inicia uma playlist no player externo.

### Biblioteca e cursos

- **Ordenar** organiza por nome ou data de modificação.
- **Ocultar aulas vistas** filtra a lista sem apagar vídeos ou anotações.
- O progresso do curso e o estado visto/não visto são mantidos localmente.
- **Atualizar pasta** examina novamente os arquivos. Pastas e vídeos renomeados pelo Guia têm os caminhos atualizados na biblioteca.
- **Remover da biblioteca** remove a pasta da lista do Guia; não apaga os arquivos originais.

### Anotações, revisão e materiais

- As anotações pertencem à aula e ficam no banco local. O botão de relógio insere o tempo atual do vídeo nas anotações.
- Use **Exportar** para salvar anotações em Markdown. A exportação de curso cria um índice e arquivos Markdown por aula.
- A biblioteca de anotações reúne as notas de diferentes aulas e permite exportá-las juntas; o editor também permite inserir imagens.
- **Fila de revisão** permite guardar aulas ou trechos para rever.
- Em **Materiais da aula**, adicione PDFs, slides e outros documentos aceitos. Os arquivos importados são copiados para a pasta da aula; a cópia original que você selecionou não é removida.
- PDFs podem ser lidos ao lado do vídeo. A página atual e as marcações (destaques, desenhos e notas) são salvas para cada arquivo e página.

### Planejamento e histórico

No cronograma, selecione uma data para criar tarefas e agendar cursos. **Distribuir aulas** monta um cronograma com base nos dias da semana, no tempo disponível e na duração estimada das aulas. O calendário mostra a atividade registrada em cada dia.

O histórico distingue aulas marcadas como vistas de tempo efetivamente estudado. O gráfico semanal registra o tempo reproduzido no player integrado e o tempo de leitura de PDFs. A reprodução em um player externo não fornece ao Guia a posição nem a duração assistida.

## Seus dados e o banco SQLite

O Guia salva tudo no próprio computador: não precisa de conta, servidor ou internet. O **SQLite** é um pequeno banco de dados que funciona como um arquivo organizado de registros. O Guia cria esse arquivo na primeira execução e o reutiliza nas próximas; não é preciso instalar ou abrir um programa de banco de dados separado.

O banco guarda a biblioteca cadastrada, as anotações, quais aulas foram concluídas, revisões, planos de estudo e informações das páginas e marcações dos PDFs. Quando você salva uma anotação ou altera o estado de uma aula, o Guia atualiza o banco local.

**Os vídeos não são colocados dentro do banco.** Ele guarda os caminhos para encontrá-los nas pastas originais. Por isso, mover vídeos ou pastas pelo gerenciador de arquivos pode quebrar essas referências. Se precisar mudar nomes, use as opções do Guia; se mover a pasta por fora, adicione-a novamente.

As posições de reprodução, a última aula, preferências e atividade recente ficam no armazenamento local do componente de navegação do aplicativo, separado do SQLite. Esse armazenamento também é local ao computador.

### Onde encontrar o banco

O arquivo do banco chama-se `biblioteca.db` e fica na área de dados locais do aplicativo:

- **Windows:** abra o Explorador de Arquivos, digite `%LOCALAPPDATA%` na barra de endereço e procure a pasta do Guia que contém `biblioteca.db`.
- **Linux:** procure `biblioteca.db` dentro de `~/.local/share`. Essa pasta pode estar oculta; pressione `Ctrl+H` no gerenciador de arquivos para exibi-la. Em instalações com uma pasta de dados personalizada, procure nela.

### Backup e recuperação

1. Feche o Guia.
2. Copie para um local seguro a pasta que contém `biblioteca.db`, incluindo possíveis arquivos auxiliares que estejam junto dela.
3. Guarde também os vídeos e materiais originais: o banco contém referências, não cópias deles.

Para restaurar, feche o Guia e devolva a pasta de dados ao mesmo local. Não apague os dados locais do aplicativo se quiser manter posições, preferências e atividade recente; esses itens ficam separados do arquivo SQLite. Ao trocar de computador, a restauração do banco não transfere por si só os dados do armazenamento local do componente de navegação.

### Atualizações

Ao atualizar o Guia no mesmo computador e na mesma conta de usuário, a biblioteca existente é reutilizada automaticamente. Não apague os dados locais do aplicativo. Se trocar de computador, restaure o banco e mantenha os vídeos e materiais nos caminhos esperados; o armazenamento local do player é separado do banco.

## Privacidade e limitações

O processamento é feito no próprio computador. O Guia não envia vídeos ou anotações para um serviço remoto. O serviço local `guia-biblioteca` (ou `guia-biblioteca.exe` no Windows) se comunica com a interface do aplicativo para ler e atualizar os dados.

As posições de reprodução são guardadas no dispositivo e associadas ao caminho da aula. Não há sincronização entre computadores. O progresso de reprodução depende de o vídeo tocar no player integrado; o Guia não consegue acompanhar o que acontece em players externos.
