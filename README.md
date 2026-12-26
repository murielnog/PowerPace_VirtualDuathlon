# PowerPace — Duathlon Virtual

Aplicação web (PWA) de **Duathlon virtual** com vídeo sincronizado e suporte a sensores Bluetooth, projetada para rodar diretamente no navegador sem necessidade de backend.

## Funcionalidades

- **Sensores Bluetooth**: conexão com sensores de corrida, bike e frequência cardíaca.
- **Formatos de prova configuráveis**:
  - Corrida → Bike → Corrida
  - Corrida → Bike
  - Bike → Corrida
  - Só corrida
  - Só bike
- **Metas e transições**: definição do tempo de transição (min) e metas de distância (km) para corrida e bike.
- **Percursos em vídeo**: suporte a playlists/vídeos do YouTube (com chave de API própria opcional) e arquivos de vídeo locais.
- **HUDs personalizáveis na tela de prova**:
  - Ordem configurável **separadamente para Corrida e Bike** (salva em `localStorage.hudOrderRun` e `localStorage.hudOrderBike`).
  - **Velocidade (`km/h`) também pode ser substituída**: qualquer indicador pode ocupar o bloco principal de destaque (posição 1).
  - **Preview ao vivo** na tela de configuração mostrando como a barra de HUDs ficará na prova.
  - Troca automática da ordem conforme a etapa atual da prova.
- **Histórico e exportação**: registro das provas no `localStorage` e exportação em CSV.
- **Integração opcional com Intervals.icu**: envio de atividades utilizando sua `API Key` e `Athlete ID`.
- **PWA (Progressive Web App)**: pode ser instalado e utilizado em modo standalone via `manifest.json` e `sw.js`.

## Estrutura do projeto

- `index.html`: interface completa, estilos e lógica da aplicação.
- `manifest.json`: metadados e ícones do PWA.
- `sw.js`: Service Worker para suporte offline/instalação.
- `powerpace.png` / `powerpace.svg`: ícones da aplicação.

## Como usar

1. Acesse a aplicação publicada no **GitHub Pages**: [https://murielnog.github.io/PowerPace_VirtualDuathlon/](https://murielnog.github.io/PowerPace_VirtualDuathlon/) (em um navegador compatível com Web Bluetooth, como Chrome ou Edge).
   - Para rodar localmente durante o desenvolvimento, você também pode servir os arquivos com um servidor HTTP simples:
     ```bash
     python3 -m http.server 8080
     ```
     e abrir `http://localhost:8080`.
2. Na tela inicial, conecte seus sensores, configure o formato da prova, as metas e, se desejar, personalize a **Ordem dos HUDs na prova**.
3. Clique em **Próximo: percursos**, escolha os vídeos de cada etapa e clique em **Começar prova**.

## Persistência de dados

Todas as configurações, históricos e preferências ficam salvos localmente no navegador via `localStorage`, incluindo:

- `hudOrderRun`: ordem dos HUDs na etapa de corrida.
- `hudOrderBike`: ordem dos HUDs na etapa de bike.
- `hist`: histórico de provas.
- `pls`, `vids`, `ytn`, `ytkey`: playlists, vídeos e configurações do YouTube.
- `intervalsKey`, `intervalsAthlete`, `intervalsQueue`: credenciais e fila do Intervals.icu.
