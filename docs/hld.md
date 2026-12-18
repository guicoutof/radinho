# Radinho — High Level Design (v2)

Rádio colaborativa na web: todos os ouvintes escutam a mesma música, no mesmo
ponto de reprodução. Uma fila compartilhada define o que toca a seguir e qualquer
ouvinte pode adicionar músicas a ela. Não há login: cada pessoa recebe um apelido
aleatório, guardado no navegador, que pode ser trocado.

## 1. Decisões registradas

| Tema | Decisão |
|---|---|
| Fonte das músicas | Vídeos do YouTube, tocados pelo player embutido oficial (IFrame Player API). |
| Fila vazia | Silêncio. A próxima música adicionada começa na hora. |
| Pular faixa | Votação: pula com votos de 50% dos ouvintes. Quem adicionou a faixa pode pulá-la sozinho. |
| Duração máxima | 10 minutos por faixa. |
| Limite na fila | Até 50 itens pendentes por pessoa. A fila alterna entre pessoas (rodízio). |
| Precisão de sincronia | A que o YouTube permite, entre 200 e 500 ms (seção 4). |
| Cliente | Só web (SPA responsiva), sem app nativo. |
| Moderação de apelidos | Fora do escopo por enquanto. |
| Custo | Zero na v1. |

## 2. Arquitetura

Toda a infraestrutura fica no plano gratuito da Cloudflare. A peça central é um
**Durable Object**: uma instância única, com estado próprio e execução em uma
thread só, que guarda a rádio inteira (o que está tocando, a fila, os votos e as
conexões WebSocket). Não há Redis, Postgres nem eleição de líder.

```mermaid
flowchart LR
  C[Navegador SPA + YouTube IFrame] -- HTTPS --> W[Cloudflare Worker - API]
  C <-- WebSocket --> DO[Durable Object Room]
  W --> DO
  W --> YT[YouTube Data API v3]
  W --> KV[(Workers KV - cache de busca)]
  P[Cloudflare Pages] -- arquivos estáticos --> C
```

| Componente | Responsabilidade |
|---|---|
| **Cloudflare Pages** | Hospeda a SPA (por exemplo React + Vite) no domínio gratuito `*.pages.dev`. |
| **Worker (API)** | Cria e assina sessões anônimas, busca e valida vídeos na API do YouTube (a chave da API fica num secret do Worker, nunca no cliente), encaminha comandos para a sala. |
| **Durable Object `Room`** | Fonte de verdade da rádio: guarda `now_playing`, fila, votos e presença no SQLite embutido. Mantém os WebSockets com a Hibernation API, para não gastar cota enquanto ninguém fala. Usa um **alarm** para trocar de faixa na hora certa. |
| **Workers KV** | Cache de resultados de busca por termo (24 h) e de metadados de vídeo, para poupar a cota do YouTube. |
| **YouTube IFrame API** | Toca o vídeo no cliente. O servidor nunca toca no áudio. |

Como o Durable Object processa um pedido por vez, duas pessoas adicionando ou
votando ao mesmo tempo não geram condição de corrida.

O modelo de dados leva um `roomId` para permitir várias salas no futuro. Na v1
existe uma sala só.

## 3. Fluxo para adicionar uma música

1. O usuário cola um link do YouTube (caminho principal, que quase não gasta
   cota) ou faz uma busca (caminho secundário, limitado).
2. O Worker chama `videos.list` (`part=snippet,contentDetails,status`), que custa
   1 unidade da cota.
3. O Worker valida o vídeo:
   - `status.embeddable = true` (muitos clipes oficiais bloqueiam a reprodução
     embutida);
   - não é transmissão ao vivo;
   - duração de até 10 minutos;
   - não está tocando nem na fila. Uma música pode voltar logo depois de tocar.
4. O Worker repassa o item ao `Room`, que recusa o pedido se a sessão já tiver 3
   itens pendentes, e publica `queue.updated`.
5. Se nada estiver tocando, a faixa começa com `startedAt = agora + 2 s`. Essa
   folga dá tempo de todos os players carregarem o vídeo.

**Cotas do YouTube:** projetos com a YouTube Data API recebem por padrão 100
chamadas de `search.list` por dia, num bucket separado, e 10.000 unidades por dia
para os demais endpoints
([Google for Developers](https://developers.google.com/youtube/data/determine_quota_cost?hl=pt-br)).
Por isso o link colado é o caminho principal, a busca vai para o cache, e a
interface avisa quando a busca do dia acabar.

## 4. Sincronização com o player do YouTube

O servidor publica `{ videoId, startedAt, durationMs }`, e cada cliente calcula
onde deve estar:

```text
posição = (Date.now() + offset) - startedAt
```

**Offset de relógio.** O cliente estima a diferença entre o próprio relógio e o
do servidor com um ping no estilo NTP pelo WebSocket: envia `t0`, recebe
`serverTime`, anota `t1` e calcula `offset = serverTime - (t0 + t1) / 2`. Faz 5 a
8 amostras e usa a mediana das que tiveram menor RTT. Repete a cada 60 segundos.

Particularidades do YouTube:

- **Correção só por seek.** O player arredonda `setPlaybackRate` para as
  velocidades disponíveis (0,25; 0,5; 1; 1,25…), então não dá para corrigir o
  drift acelerando poucos por cento. O cliente verifica a posição a cada 2 a 3
  segundos e chama `seekTo` quando a diferença passa de cerca de 400 ms.
- **Anúncios.** Um anúncio pré-roll atrasa só quem o recebeu. Quando o anúncio
  termina, a verificação de drift faz o seek para a posição certa. Essa pessoa
  perde o trecho inicial, mas volta a ficar em sincronia.
- **Buffering.** Ao sair do estado `BUFFERING`, o cliente refaz o seek.
- **Entrada no meio da faixa.** O cliente carrega o vídeo já na posição esperada
  (`loadVideoById` com `startSeconds`).
- **Autoplay.** A primeira tela tem o botão "Entrar na rádio", que libera o som
  no navegador.
- **Tela bloqueada no celular.** A reprodução para. Ao voltar, o cliente se
  ressincroniza sozinho. Sem app nativo, não há como contornar isso.
- **Player visível.** Os termos do YouTube não permitem esconder o player para
  tocar só o áudio. O vídeo precisa aparecer na tela, mesmo que pequeno.
- **Reconexão.** Ao reconectar o WebSocket, o cliente chama `GET /state` de novo,
  para não depender de eventos perdidos.

A precisão esperada fica entre 200 e 500 ms entre aparelhos.

## 5. Troca de faixa (alarm do Durable Object)

- Ao iniciar uma faixa, o `Room` agenda um alarm para `startedAt + duração`.
- Quando o alarm dispara, o `Room` marca a faixa como tocada, tira o próximo item
  da fila, define `startedAt = agora + 1 s` e publica `now_playing.changed`. Se a
  fila estiver vazia, publica `now_playing = null`, e a rádio fica em silêncio.
- Os clientes pré-carregam o próximo vídeo (`cueVideoById`) quando a faixa atual
  está perto do fim.

## 6. Votação para pular

- Cada sessão tem um voto por faixa. Os votos zeram a cada troca de faixa.
- Os ouvintes são contados como sessões distintas com WebSocket aberto no `Room`.
- A faixa é pulada quando `votos >= ceil(ouvintes × 0,5)`. O limite é
  recalculado quando alguém entra ou sai, então uma faixa também pode ser pulada
  porque pessoas saíram.
- Quem adicionou a faixa pode pulá-la sozinho, sem votação.
- Ao pular, o `Room` cancela o alarm atual e segue o fluxo da seção 5.
- Eventos: `skip.votes_updated { votes, required }` e
  `now_playing.changed { reason: "skipped" }`.

## 7. Identidade anônima

1. Na primeira visita, o cliente chama `POST /sessions`. O Worker gera um
   `sessionId` (UUID), um apelido aleatório (por exemplo `Capivara-Lunar-42`, a
   partir de listas de adjetivos e substantivos) e um token assinado com HMAC. O
   segredo fica num secret do Worker.
2. O cliente guarda o token e o apelido no `localStorage` e os reaproveita nas
   visitas seguintes.
3. `PATCH /sessions/me` troca o apelido, validando só o tamanho. O `Room` publica
   `user.nickname_changed`.
4. O token assinado impede que alguém se passe por outra sessão para remover
   itens alheios, votar várias vezes ou burlar o limite da fila.
5. Apelidos não são únicos. A interface mostra apelido + cor derivada do
   `sessionId` para diferenciar pessoas com o mesmo nome.
6. Cloudflare Turnstile (gratuito) protegerá a criação de sessão contra bots.
   Fica para depois da v1 (LLD, seção 17.1).

Limitação conhecida: limpar o cache ou trocar de aparelho gera uma nova
identidade.

## 8. Contratos

**REST (Worker)**

| Método | Rota | Descrição |
|---|---|---|
| POST | `/sessions` | Cria a sessão anônima e retorna token e apelido. |
| PATCH | `/sessions/me` | Troca o apelido. |
| GET | `/state` | Retorna `now_playing`, fila, votos, ouvintes e `serverTime`. |
| GET | `/search?q=` | Busca no YouTube (com cache e cota). |
| POST | `/queue` | Adiciona `{ url }` ou `{ videoId }`. |
| POST | `/queue/playlist` | Adiciona até 50 faixas de uma playlist `{ url }`. |
| DELETE | `/queue/mine` | Remove todos os próprios itens pendentes. |
| DELETE | `/queue/:id` | Remove o próprio item. |
| POST | `/skip-votes` | Vota para pular a faixa atual (ou pula direto, se a faixa for de quem vota). |

**WebSocket**

- Servidor → cliente: `now_playing.changed`, `queue.updated`,
  `skip.votes_updated`, `presence.count`, `user.nickname_changed`, `time.pong`.
- Cliente → servidor: `time.ping`.

**Dados (SQLite do `Room`)**

```text
sessions     (id, nickname, created_at)
queue_items  (id, video_id, title, thumb, duration_ms, session_id,
              nickname_snapshot, status[pending|playing|played|skipped|removed],
              enqueued_at, started_at)
skip_votes   (queue_item_id, session_id)
```

`nickname_snapshot` guarda o apelido no momento da adição, para o histórico
mostrar "adicionada por X" mesmo depois de uma troca de nome.

## 9. Custo zero

| Serviço | Limite gratuito relevante | Uso estimado (100 ouvintes ativos o dia todo) |
|---|---|---|
| Workers | 100.000 requisições/dia ([pricing](https://developers.cloudflare.com/workers/platform/pricing/)) | Poucos milhares |
| Durable Objects | Incluídos no plano gratuito com SQLite. Mensagens WebSocket recebidas contam na proporção de 20 para 1 requisição, e a hibernação evita cobrança enquanto a sala está ociosa ([pricing](https://developers.cloudflare.com/durable-objects/platform/pricing)) | Ping a cada 60 s ≈ 144 mil mensagens ≈ 7 mil requisições/dia |
| Pages | Sites estáticos gratuitos | Mínimo |
| YouTube Data API | 100 buscas/dia + 10.000 unidades/dia | O gargalo real é a busca |
| Turnstile | Gratuito | Mínimo |

- No plano gratuito, estourar um limite bloqueia o serviço até o dia seguinte,
  sem gerar cobrança.
- O endereço gratuito `radinho.bailao.workers.dev` mantém o custo em zero. Um
  domínio próprio custa cerca de R$ 40 a 80 por ano.
- Alternativas gratuitas avaliadas e descartadas: Supabase Free (pausa o projeto
  depois de uma semana sem uso) e Render Free (o servidor dorme quando fica
  ocioso, o que derruba os WebSockets).

## 10. Riscos

1. **Termos do YouTube.** O uso deve ficar dentro dos termos da API: player
   visível e sem tocar só o áudio. Uma rádio pública pode chamar atenção se
   crescer. Ler os termos antes de divulgar.
2. **Vídeos que não podem ser embutidos ou têm bloqueio regional.** A validação
   da seção 3 filtra a maioria. Se o bloqueio for só em alguns países, os
   ouvintes de lá ficam em silêncio naquela faixa.
3. **Cota de busca.** 100 buscas por dia acabam rápido. Mitigações: link colado
   como caminho principal, cache no KV e pedido de aumento de cota ao Google se o
   uso crescer.
4. **Celular com tela bloqueada.** A música para. É uma limitação da web.

## 11. Roadmap

- **v1:** sala única, fila com link e busca, sessão anônima com apelido,
  sincronização, votação para pular.
- **Depois:** Turnstile na criação de sessão (antes de divulgar), histórico "tocadas recentemente", lista de quem está ouvindo,
  reações, moderação, várias salas, app nativo para tocar em segundo plano.
