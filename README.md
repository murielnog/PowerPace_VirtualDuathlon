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
- **Metas por distância ou tempo e transições**: metas por **distância (km)** como padrão, com opção de alternar para **tempo (min ou `mm:ss`)** convertendo automaticamente as distâncias pré-definidas em minutos (corrida 5:00/km · bike 30 km/h), além do tempo de transição (min).
- **Largada com contagem regressiva e linha de chegada**: no modo 3D, a contagem regressiva de 10 s começa após o mapa carregar, na linha de partida, com todos os rivais alinhados lado a lado, pórticos 3D e faixa quadriculada no asfalto.
- **Potência estimada na bike e calorias**:
  - Leitura unificada de watts via sensor BLE, ou **estimativa automática** a partir de velocidade, cadência e inclinação do percurso 3D (com suavização EMA e indicador de estimativa no HUD).
  - **Perfil do atleta** (peso, altura, idade e sexo opcional) para cálculo de gasto calórico (TMB Mifflin-St Jeor, custo de corrida ACSM e eficiência mecânica no ciclismo), exibido no novo bloco `kcal` do HUD, no histórico e nas exportações CSV/TCX.
- **Pacers / rivais virtuais**: pelotão com o mesmo corpo, equipamentos e animações da personagem principal (corrida, caminhada e bike com pedalada IK), uniformes e dorsais distintos sem cards sobre a cabeça, largando juntos com ritmos realistas sensíveis à inclinação (corrida ~4:30–6:00/km · bike ~25–35 km/h), mantendo-se carregados durante toda a prova sem teleportar, com **ranking ao vivo** na tela, minimapa 2D compacto e alternância **Pacers ON/OFF**.
- **Cenário 3D com pórticos de km e portais de transição**: pórticos de quilometragem atualizados e portais de transição entre biomas (*Parque/Cidade → Serra/Floresta → Litoral/Mirante*).
- **Percursos em vídeo**: suporte a playlists/vídeos do YouTube (com chave de API própria opcional) e arquivos de vídeo locais.
- **HUDs personalizáveis na tela de prova**:
  - Ordem configurável **separadamente para Corrida e Bike** (salva em `localStorage.hudOrderRun` e `localStorage.hudOrderBike`, com migração automática da ordem legada para incluir `kcal`).
  - **Velocidade (`km/h`) também pode ser substituída**: qualquer indicador pode ocupar o bloco principal de destaque (posição 1).
  - **Preview ao vivo** na tela de configuração mostrando como a barra de HUDs ficará na prova.
  - Troca automática da ordem conforme a etapa atual da prova.
- **Histórico e exportação**: registro das provas no `localStorage` e exportação em CSV (`kcal`, `watts`, `fonte_potencia`) e TCX (com `<Calories>`, `<Watts>` e `<Speed>` por ponto).
- **Integração opcional com Intervals.icu**: botão **Salvar e testar**, envio automático de todas as etapas ao finalizar a prova (com fila persistente, timeout, retentativa com backoff e deduplicação), além de status e botão de reenvio por prova no histórico.
- **PWA (Progressive Web App)**: pode ser instalado e utilizado em modo standalone via `manifest.json` e `sw.js`.

## Estrutura do projeto

- `index.html`: interface completa, estilos e lógica da aplicação.
- `training-metrics.js`: cálculos de potência estimada, TMB/calorias, metas por tempo, migração de perfil/HUD e geração de TCX.
- `world-textures.js`, `world-biomes.js`, `world-props.js`, `world-streaming.js`, `world-cyclist.js`, `world-avatar-look.js`, `map3d.js`: motor 3D (Three.js r128) com biomas, pórticos, portais de transição, largada/chegada e pacers/rivais virtuais.
- `manifest.json`: metadados e ícones do PWA.
- `sw.js`: Service Worker para suporte offline/instalação (`powerpace-v43`).
- `powerpace.png` / `powerpace.svg`: ícones da aplicação.

## Como usar

1. Acesse a aplicação publicada no **GitHub Pages**: [https://murielnog.github.io/PowerPace_VirtualDuathlon/](https://murielnog.github.io/PowerPace_VirtualDuathlon/) (em um navegador compatível com Web Bluetooth, como Chrome ou Edge).
   - Para rodar localmente durante o desenvolvimento, você também pode servir os arquivos com um servidor HTTP simples:
     ```bash
     python3 -m http.server 8080
     ```
     e abrir `http://localhost:8080`.
2. Na tela inicial, conecte seus sensores, configure o **Perfil do atleta**, o formato da prova, as metas e, se desejar, personalize a **Ordem dos HUDs na prova**.
3. Clique em **Próximo: percursos**, escolha o cenário (estrada 3D, canvas, minimal ou vídeos) e clique em **Começar prova**.

## Persistência de dados

Todas as configurações, históricos e preferências ficam salvos localmente no navegador via `localStorage`, incluindo:

- `athleteProfile`: peso, altura, idade e sexo opcional usados no cálculo de calorias.
- `hudOrderRun` / `hudOrderBike`: ordem dos HUDs nas etapas de corrida e bike.
- `pp3d_rivals`: preferência de exibição dos pacers/rivais (`Pacers ON/OFF`).
- `hist`: histórico de provas (incluindo calorias, watts e status de envio ao Intervals.icu).
- `pls`, `vids`, `ytn`, `ytkey`: playlists, vídeos e configurações do YouTube.
- `intervalsKey`, `intervalsAthlete`, `intervalsQueue`: credenciais e fila persistente do Intervals.icu.
