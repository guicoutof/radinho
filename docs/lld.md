# Radinho — Low Level Design (v1)

Detalha a implementação descrita em [`hld.md`](hld.md). Quando este documento
diverge do HLD, a seção 1 explica o motivo, e vale o que está aqui.

## 1. Mudanças em relação ao HLD

| HLD | LLD | Motivo |
|---|---|---|
| SPA no Cloudflare Pages + Worker separado | Um único Worker serve a SPA (Workers Static Assets), a API e o WebSocket | Mesma origem, sem CORS e com um deploy só. Continua gratuito. A URL passa a ser `radinho.<subdominio-da-conta>.workers.dev`. |
| Workers KV como cache de busca | Cache no SQLite do Durable Object | O KV gratuito aceita só 1.000 escritas por dia e seria mais um serviço. O SQLite do DO já existe e aguenta o volume. |
| Cliente pré-carrega a próxima faixa com `cueVideoById` | Sem pré-carga. A folga de 1 s entre faixas cobre o carregamento | Um player carrega um vídeo por vez, e os termos do YouTube não permitem um segundo player escondido. |
| Turnstile protege a criação de sessão | Adiado. `POST /api/sessions` não exige token na v1 | Simplifica o começo. O plano para adicionar está na seção 17. |

## 2. Stack

| Camada | Escolha |
|---|---|
| Linguagem | TypeScript (strict) em todo o projeto |
| Monorepo | pnpm workspaces |
| Frontend | React 19 + Vite, Zustand para estado |
| Backend | Cloudflare Worker com Hono (roteamento) + Durable Object com SQLite |
| Validação | Zod, com os schemas compartilhados entre cliente e servidor |
| Testes | Vitest; `@cloudflare/vitest-plugin` para Worker e DO |
| Deploy | Wrangler |

## 3. Estrutura do repositório

```text
radinho/
├── docs/
│   ├── hld.md
│   └── lld.md
├── packages/
│   └── shared/                 # contrato entre cliente e servidor
│       └── src/
│           ├── constants.ts    # limites da seção 4
│           ├── errors.ts       # códigos de erro
│           ├── schemas.ts      # Zod: REST e mensagens WebSocket
│           ├── youtube-url.ts  # extrai o videoId de um link
│           └── types.ts
├── apps/
│   ├── worker/
│   │   ├── wrangler.jsonc
│   │   └── src/
│   │       ├── index.ts        # entrada: Hono + assets + upgrade de WS
│   │       ├── routes/         # sessions, queue, search, skip, state
│   │       ├── auth/token.ts   # assinar e verificar token HMAC
│   │       ├── youtube/client.ts
│   │       ├── nickname/generator.ts
│   │       └── room/
│   │           ├── room.ts     # classe do Durable Object
│   │           ├── schema.ts   # migrações SQL
│   │           ├── repo.ts     # consultas SQL
│   │           ├── playback.ts # startNext, finishCurrent, alarm
│   │           ├── votes.ts
│   │           ├── presence.ts
│   │           └── rate-limit.ts
│   └── web/
│       ├── vite.config.ts
│       └── src/
│           ├── main.tsx
│           ├── api/http.ts
│           ├── realtime/ws-client.ts
│           ├── realtime/clock-sync.ts
│           ├── player/youtube-player.ts  # adapter da IFrame API
│           ├── player/sync-engine.ts     # correção de drift
│           ├── store/radio-store.ts
│           ├── identity/session.ts       # localStorage
│           └── ui/                       # telas e componentes
└── package.json
```

## 4. Constantes

Ficam em `packages/shared/src/constants.ts`.

| Nome | Valor | Uso |
|---|---|---|
| `MAX_TRACK_DURATION_S` | 600 | Rejeita vídeos com mais de 10 minutos. |
| `MAX_PENDING_PER_SESSION` | 50 | Itens pendentes por pessoa. O rodízio (seção 7.4) impede que uma pessoa ocupe a rádio. |
| `CHAT_MAX_LENGTH` | 300 | Caracteres por mensagem do chat, depois de juntar os espaços. |
| `CHAT_HISTORY` | 50 | Mensagens do chat no snapshot. |
| `CHAT_CLIENT_MAX` | 200 | Mensagens que o cliente guarda na memória. |
| `CHAT_PER_SESSION_PER_WINDOW` / `CHAT_WINDOW_MS` | 5 / 10 s | Rate limit do chat por pessoa. |
| `CHAT_RETENTION_MS` | 7 dias | Mensagens mais antigas são apagadas. |
| `LISTENER_NAMES_MAX` | 20 | Apelidos de ouvintes enviados aos clientes. Acima disso, só o total. |
| `PLAYLIST_MAX_TRACKS` | 50 | Faixas lidas de uma playlist (uma página do `playlistItems.list`). |
| `START_DELAY_FROM_IDLE_MS` | 2000 | Folga ao sair do silêncio. |
| `START_DELAY_NEXT_MS` | 1000 | Folga entre faixas. |
| `SKIP_RATIO` | 0.5 | Fração de ouvintes necessária para pular. |
| `SEARCH_DAILY_BUDGET` | 90 | Buscas por dia, com margem sobre as 100 do YouTube. |
| `SEARCH_PER_SESSION_PER_HOUR` | 5 | Impede que uma pessoa gaste a cota do dia sozinha. |
| `SEARCH_CACHE_TTL_MS` | 24 h | Validade do cache de busca. |
| `ENQUEUE_PER_SESSION_PER_MIN` | 5 | Rate limit de tentativas de adicionar. |
| `NICKNAME_MIN` / `NICKNAME_MAX` | 2 / 24 | Tamanho do apelido. |
| `DRIFT_CHECK_INTERVAL_MS` | 2500 | Frequência da verificação de drift no cliente. |
| `DRIFT_SEEK_THRESHOLD_S` | 0.4 | Diferença que provoca um seek. |
| `SEEK_COOLDOWN_MS` | 3000 | Intervalo mínimo entre seeks. |
| `CLOCK_SYNC_INTERVAL_MS` | 60000 | Frequência do ping de relógio. |
| `HISTORY_RETENTION_MS` | 7 dias | Itens tocados mais antigos são apagados. |

## 5. Worker

### 5.1 Configuração (`wrangler.jsonc`)

```jsonc
{
  "name": "radinho",
  "main": "src/index.ts",
  "compatibility_date": "2026-12-01",
  "assets": {
    "directory": "../web/dist",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*"]
  },
  "durable_objects": { "bindings": [{ "name": "ROOM", "class_name": "Room" }] },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["Room"] }]
}
```

`run_worker_first` é obrigatório: sem ele, o fallback de SPA responderia
`index.html` para rotas de API inexistentes, em vez do 404 em JSON.

O `Env` tipado vem de `wrangler types` (`pnpm --filter @radinho/worker types`),
que gera `src/worker-configuration.d.ts`. Rode de novo ao mudar o
`wrangler.jsonc` ou os nomes no `.dev.vars`.

Secrets (configurados com `wrangler secret put`, nunca no repositório):

- `YT_API_KEY`: chave da YouTube Data API, restrita a essa API no Google Cloud.
- `SESSION_HMAC_KEY`: 32 bytes aleatórios em base64.

### 5.2 Roteamento

Todas as rotas de API ficam sob `/api`. O resto é servido pelos assets da SPA.

```text
/api/sessions         → routes/sessions.ts
/api/state            → routes/state.ts
/api/search           → routes/search.ts
/api/queue            → routes/queue.ts
/api/skip-votes       → routes/skip.ts
/api/ws               → upgrade para WebSocket, repassado ao Room
```

O Worker obtém a sala com `env.ROOM.get(env.ROOM.idFromName("main"))`. Os
comandos usam chamadas RPC do Durable Object (`stub.enqueue(...)`). O WebSocket
usa `stub.fetch(request)`, porque o upgrade precisa passar pelo `fetch`.

### 5.3 Token de sessão

O navegador não manda headers customizados no WebSocket, então o token vai no
header `Authorization: Bearer <token>` nas rotas REST e no query string
`?token=` em `/api/ws`.

```text
token   = base64url(payload) + "." + base64url(HMAC-SHA256(SESSION_HMAC_KEY, base64url(payload)))
payload = { "v": 1, "sid": "<uuid>", "iat": <epoch s> }
```

- A assinatura é feita com Web Crypto (`crypto.subtle`).
- Na verificação, a comparação é em tempo constante.
- O token não expira, porque a identidade é anônima e de longa duração. Para
  invalidar todos os tokens, basta trocar o `SESSION_HMAC_KEY` (o campo `v`
  permite rotação no futuro).
- O apelido não vai no token, porque muda. Ele fica no Room.
- Um middleware valida o token, coloca `sessionId` no contexto e responde
  `401 UNAUTHORIZED` se o token faltar ou for inválido.

### 5.4 Cliente do YouTube (`youtube/client.ts`)

**Extração do `videoId`** (`shared/youtube-url.ts`). Formatos aceitos:

- `youtube.com/watch?v=ID`, incluindo os subdomínios `m.` e `music.`
- `youtu.be/ID`
- `youtube.com/shorts/ID`
- `youtube.com/embed/ID`
- o próprio `ID`

O ID precisa casar com `^[A-Za-z0-9_-]{11}$`. Qualquer outra coisa é
`INVALID_URL`.

**Extração do ID da playlist** (`extractPlaylistId`). Vale o parâmetro `list`
de `youtube.com/playlist?list=`, `youtube.com/watch?v=…&list=` e
`youtu.be/ID?list=`. O ID precisa casar com `^[A-Za-z0-9_-]{12,64}$`, o que
deixa de fora as listas privadas `LL` e `WL`. Mixes (`list=RD…`) também valem:
o `playlistItems.list` devolve as faixas deles (testado com um mix gerado a
partir de um vídeo, que trouxe 50 faixas).

O cliente trata qualquer outro link do YouTube (canal, perfil...) como
erro, sem chamar a busca, para não gastar cota procurando uma URL.

**`getVideos(ids[])`** chama `videos.list?part=snippet,contentDetails,status&id=...`
(até 50 IDs, 1 unidade de cota) e normaliza cada vídeo para:

```ts
type VideoMeta = {
  id: string;
  title: string;
  channel: string;
  thumbUrl: string;          // snippet.thumbnails.medium.url
  durationMs: number;        // contentDetails.duration (ISO 8601, ex.: PT4M13S)
  embeddable: boolean;       // status.embeddable
  isLive: boolean;           // snippet.liveBroadcastContent !== "none"
  blockedInBR: boolean;      // contentDetails.regionRestriction
};
```

`blockedInBR` é verdadeiro quando `regionRestriction.blocked` contém `BR`, ou
quando `regionRestriction.allowed` existe e não contém `BR`.

**`getPlaylistVideoIds(playlistId)`** chama
`playlistItems.list?part=contentDetails&maxResults=50&playlistId=...` (1 unidade
de cota) e devolve os `videoId` na ordem da playlist, sem repetidos, e
`truncated = true` se houver `nextPageToken`. Só a primeira página é lida.
Resposta 404, ou 403 com `playlistItemsNotAccessible`, vira `PLAYLIST_NOT_FOUND`.

**`search(q)`** chama `search.list?part=snippet&type=video&videoEmbeddable=true&maxResults=10&regionCode=BR&q=...`.
Em seguida chama `getVideos` com os IDs retornados, porque a busca não traz a
duração, e descarta os vídeos que não passariam na validação.

### 5.5 Regras de validação de um vídeo

Aplicadas na ordem, parando no primeiro erro:

| Regra | Erro |
|---|---|
| O vídeo existe | `VIDEO_NOT_FOUND` |
| `embeddable` | `NOT_EMBEDDABLE` |
| Não é ao vivo | `LIVE_NOT_ALLOWED` |
| Não está bloqueado no Brasil | `REGION_BLOCKED` |
| `durationMs <= MAX_TRACK_DURATION_S * 1000` | `TOO_LONG` |

O Worker faz essas checagens. As regras que dependem do estado da sala
(duplicado, limite por pessoa) ficam no Room.

### 5.6 Turnstile

Adiado para depois da v1 (seção 17). Na v1, `POST /api/sessions` não exige
nenhum token.

### 5.7 Gerador de apelido

`<Substantivo>-<Adjetivo>-<NN>`, por exemplo `Capivara-Lunar-42`. Listas fixas
com cerca de 100 palavras cada, `NN` entre 10 e 99, e sorteio com
`crypto.getRandomValues`.

## 6. API REST

Todas as respostas são JSON. Em caso de erro, o formato é:

```json
{ "error": { "code": "QUEUE_LIMIT_REACHED", "message": "Você já tem 50 músicas na fila." } }
```

O cliente decide o texto mostrado ao usuário pelo `code`. O `message` existe para
logs e depuração.

| Método e rota | Auth | Corpo | Resposta de sucesso | Erros |
|---|---|---|---|---|
| `POST /api/sessions` | não | | `201 { token, sessionId, nickname }` | |
| `PATCH /api/sessions/me` | sim | `{ nickname }` | `200 { nickname }` | 400 `INVALID_NICKNAME`, 401 |
| `GET /api/state` | não | | `200 RoomSnapshot` | |
| `GET /api/search?q=` | sim | | `200 { results: VideoSummary[], remainingToday }` | 400, 401, 429 `RATE_LIMITED`, 503 `SEARCH_QUOTA_EXHAUSTED` |
| `POST /api/queue` | sim | `{ url }` ou `{ videoId }` | `201 QueueItem` | 400 `INVALID_URL`, 404 `VIDEO_NOT_FOUND`, 422 (regras da 5.5 e da 7.4), 429 |
| `POST /api/queue/playlist` | sim | `{ url }` | `201 { added, skipped, limitReached, truncated }` | 400 `INVALID_URL`, 404 `PLAYLIST_NOT_FOUND`, 422 `QUEUE_LIMIT_REACHED`, 429 |
| `DELETE /api/queue/mine` | sim | | `200 { removed }` | 401 |
| `DELETE /api/queue/:id` | sim | | `204` | 403 `FORBIDDEN`, 404 `NOT_FOUND`, 409 `NOT_PENDING` |
| `POST /api/skip-votes` | sim | `{ queueItemId }` | `200 { skipped, votes, required }` | 401, 409 `NOT_CURRENT_TRACK`, 409 `ALREADY_VOTED`, 403 `NOT_LISTENING` |

Observações:

- **Apelido:** depois de `trim`, deve ter entre 2 e 24 caracteres e casar com
  `^[\p{L}\p{N} _-]+$`. Não há outra moderação. Um corpo que não é JSON
  responde `400 BAD_REQUEST`.
- **Sessão ausente no Room:** se o token é válido mas a sessão não existe no
  banco (por exemplo, a sala foi recriada), `PATCH /api/sessions/me` cria a
  sessão com o apelido enviado, em vez de responder erro.
- **Apelidos gerados:** os adjetivos não variam em gênero, para combinar com
  qualquer substantivo, e cada palavra tem no máximo 10 letras, para o apelido
  caber em 24 caracteres.
- **`queueItemId` no voto:** evita que um voto atrasado caia na faixa seguinte.
  Se o item não for mais o atual, a resposta é `NOT_CURRENT_TRACK`.
- **Remover um item:** só itens `pending` podem ser removidos. Para tirar a
  própria música que está tocando, a pessoa usa o voto, que pula na hora
  (seção 7.6).

### 6.1 Tipos públicos

```ts
type VideoSummary = { videoId: string; title: string; channel: string; thumbUrl: string; durationMs: number };

type QueueItem = VideoSummary & {
  id: string;                // ULID, que já ordena por tempo
  addedBy: { sessionId: string; nickname: string };  // nickname_snapshot
  enqueuedAt: number;
};

type NowPlaying = QueueItem & { startedAt: number };   // epoch ms do servidor

type RoomSnapshot = {
  rev: number;               // versão do estado, cresce a cada mudança
  serverTime: number;
  nowPlaying: NowPlaying | null;
  queue: QueueItem[];        // só os pendentes, em ordem
  skip: { votes: number; required: number } | null;
  listeners: number;
  listenerNames: { sessionId: string; nickname: string }[]; // até 20, na ordem de entrada
  chat: ChatMessage[];       // as últimas 50, da mais antiga para a mais nova
};

type ChatMessage = { id: string; sessionId: string; nickname: string; text: string; sentAt: number };
```

## 7. Durable Object `Room`

### 7.1 Esquema SQLite

As migrações ficam numa lista em `room/schema.ts`. O construtor as aplica dentro
de `ctx.blockConcurrencyWhile`, comparando com a versão guardada na tabela
`meta`.

```sql
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,
  nickname    TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);

CREATE TABLE videos (               -- cache de metadados do YouTube
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  channel     TEXT NOT NULL,
  thumb_url   TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  fetched_at  INTEGER NOT NULL
);

CREATE TABLE queue_items (
  id                TEXT PRIMARY KEY,          -- ULID
  video_id          TEXT NOT NULL REFERENCES videos(id),
  session_id        TEXT NOT NULL REFERENCES sessions(id),
  nickname_snapshot TEXT NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('pending','playing','played','skipped','removed')),
  enqueued_at       INTEGER NOT NULL,
  started_at        INTEGER,
  ended_at          INTEGER
);
CREATE INDEX idx_queue_status   ON queue_items (status, id);
CREATE INDEX idx_queue_video    ON queue_items (video_id, started_at);
CREATE INDEX idx_queue_session  ON queue_items (session_id, status);

CREATE TABLE skip_votes (
  queue_item_id TEXT NOT NULL,
  session_id    TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  PRIMARY KEY (queue_item_id, session_id)
);

CREATE TABLE room_state (
  id              INTEGER PRIMARY KEY CHECK (id = 1),
  current_item_id TEXT,
  rev             INTEGER NOT NULL
);

CREATE TABLE search_cache (
  query        TEXT PRIMARY KEY,     -- termo normalizado: minúsculas, trim, espaços simples
  results_json TEXT NOT NULL,
  fetched_at   INTEGER NOT NULL
);

CREATE TABLE counters (              -- rate limit e cota de busca
  key          TEXT PRIMARY KEY,     -- ex.: 'search:day:2025-06-10', 'search:s:<sid>', 'enqueue:<sid>'
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL
);
```

O estado fica todo no SQLite, porque a hibernação descarta a memória do objeto.
A memória só guarda caches que podem ser reconstruídos.

### 7.2 Métodos RPC

```ts
class Room extends DurableObject<Env> {
  createSession(sessionId: string, nickname: string): void;
  renameSession(sessionId: string, nickname: string): void;
  getSnapshot(): RoomSnapshot;
  precheckEnqueue(sessionId: string, videoId: string): RoomResult;
  enqueue(sessionId: string, video: VideoMeta): Promise<RoomResult<QueueItem>>;
  removeItem(sessionId: string, itemId: string): RoomResult;
  voteSkip(sessionId: string, queueItemId: string): { skipped: boolean; votes: number; required: number };
  searchCached(query: string): VideoSummary[] | null;
  reserveSearch(sessionId: string): { ok: true; remainingToday: number } | { ok: false; code: "RATE_LIMITED" | "SEARCH_QUOTA_EXHAUSTED" };
  storeSearch(query: string, results: VideoSummary[]): void;
  fetch(request: Request): Promise<Response>;                   // upgrade de WebSocket
  alarm(): Promise<void>;
  webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer): void;
  webSocketClose(ws: WebSocket, code: number, reason: string): void;
}
```

```ts
type RoomResult<T = void> = { ok: true; value: T } | { ok: false; code: ErrorCode };
```

Os métodos que podem recusar um pedido retornam `RoomResult` em vez de lançar
um erro, porque um erro lançado por RPC chega ao Worker sem as propriedades
próprias (como `code`). O Worker converte o `code` na resposta HTTP da
seção 11.

### 7.3 Máquina de estados da reprodução

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Playing: enqueue (fila estava vazia e nada tocando)
  Playing --> Playing: alarm ou skip, com próximo na fila
  Playing --> Idle: alarm ou skip, com fila vazia
```

**`startNext(delayMs)`**, executado numa transação
(`ctx.storage.transactionSync`):

1. Busca o primeiro item `pending` na ordem do rodízio (seção 7.4).
2. Se não houver item, grava `current_item_id = NULL`, apaga o alarm, incrementa
   `rev` e faz broadcast de `now_playing.changed { nowPlaying: null }`.
3. Se houver, marca o item como `playing`, grava `started_at = Date.now() + delayMs`,
   aponta `current_item_id` para ele, incrementa `rev` e agenda o alarm para
   `started_at + duration_ms` com `ctx.storage.setAlarm`.
4. Faz broadcast de `now_playing.changed` e de `queue.updated`.
5. Apaga itens `played`, `skipped` e `removed` com `ended_at` mais antigo que
   `HISTORY_RETENTION_MS`, e os votos desses itens.

**`finishCurrent(status: 'played' | 'skipped')`** marca o item atual com o status
e `ended_at = Date.now()`, apaga os votos dele e chama
`startNext(START_DELAY_NEXT_MS)`.

**`alarm()`** confere se a faixa atual já deveria ter acabado
(`Date.now() >= started_at + duration_ms - 50`). Se sim, chama
`finishCurrent('played')`. Se não (um alarm antigo que sobrou), reagenda para o
horário certo. Isso torna o alarm idempotente: o Cloudflare pode repetir um
alarm que falhou.

A rádio continua avançando mesmo sem ouvintes conectados, como uma rádio de
verdade. Quem entrar depois encontra a fila no ponto em que estaria.

### 7.4 `enqueue`

O pedido passa pelo Room duas vezes, para não gastar cota do YouTube com
pedidos que a sala recusaria:

```text
Worker: extrai o videoId
  → Room.precheckEnqueue(sid, videoId)   rate limit + regras da sala
  → YouTube videos.list                   1 unidade de cota
  → regras da seção 5.5
  → Room.enqueue(sid, video)             regras da sala de novo + inserção
```

**Regras da sala**, nesta ordem:

1. A sessão existe no banco, senão `UNAUTHORIZED` (o cliente cria outra sessão).
2. Só no `precheckEnqueue`: rate limit `enqueue:<sid>` com no máximo 5
   tentativas por minuto, senão `RATE_LIMITED`. As tentativas recusadas por
   link inválido não chegam ao Room e não contam.
3. Se o vídeo está `pending` ou `playing`, `DUPLICATE_IN_QUEUE`.
4. Se a sessão tem 50 itens `pending`, `QUEUE_LIMIT_REACHED`. O item que está
   tocando não conta.

O `enqueue` repete as regras 1, 3 e 4, porque a sala pode ter mudado
durante a chamada ao YouTube. Depois, numa transação:

1. Faz upsert do vídeo na tabela `videos`.
2. Insere o item com ID em ULID monotônico, `status = 'pending'` e o apelido
   atual em `nickname_snapshot`.
3. Incrementa `rev` e faz broadcast de `queue.updated`.
4. Se `current_item_id` é nulo, chama `startNext(START_DELAY_FROM_IDLE_MS)`.

**Um `rev` por evento.** Quando o `startNext` publica `now_playing.changed` e
`queue.updated`, cada evento recebe o seu `rev`. Assim o cliente, que descarta
eventos com `rev` já visto, não perde o segundo.

**Duração zero.** Um vídeo com duração `P0D` que o YouTube não marca como ao
vivo é recusado com `LIVE_NOT_ALLOWED`, porque sem duração não há como agendar
o fim da faixa.

**Playlist** (`POST /api/queue/playlist`):

```text
Worker: extrai o ID da playlist
  → Room.precheckPlaylist(sid)            sessão + rate limit + limite de pendentes
  → YouTube playlistItems.list            1 unidade, até 50 faixas
  → YouTube videos.list                   1 unidade
  → regras da seção 5.5 (as inválidas são puladas)
  → Room.enqueuePlaylist(sid, videos)     regras 3 e 4 por faixa + inserção
```

O `enqueuePlaylist` percorre as faixas na ordem da playlist, pula as que a
regra 3 recusa e para quando a sessão chega ao limite (`limitReached`).
As aceitas entram numa só transação, com um só `queue.updated`. A resposta
traz `skipped = faixas lidas − adicionadas`, e o cliente mostra um resumo como
"32 músicas adicionadas, 5 puladas".

**Ordem da fila: rodízio entre pessoas** (`room/round-robin.ts`). A próxima
música é a mais antiga da pessoa que está há mais tempo sem tocar nada:

- "Pessoa" é o `sessionId`. "Tocar" é ter um item com `started_at`, o que
  inclui o que está tocando agora e as músicas puladas.
- Quem nunca tocou (ou só tem histórico já apagado) vem primeiro. Empates ficam
  com quem tem o pedido mais antigo.
- `listPending` devolve a simulação dessa regra até o fim da fila, e o
  `startNext` pega o primeiro dessa lista. A fila mostrada é a ordem real.
- A ordem pode mudar quando alguém adiciona: as músicas de quem já tocou muito
  descem.

Exemplo: Ana cola uma playlist (A1…A5), Beto adiciona B1 e Carla adiciona C1.
A fila fica A1, B1, C1, A2, A3, A4, A5.

**Limpar minha lista** (`DELETE /api/queue/mine`): `clearMine(sid)` marca todos
os itens `pending` da sessão como `removed` numa transação e faz um só
`queue.updated`. Sem itens, responde `{ removed: 0 }` sem mudar o `rev`. O item
que está tocando não é afetado.

### 7.5 Presença

- No `fetch` de upgrade, o Worker já validou o token e repassa o `sessionId` no
  header interno `X-Session-Id`. O Room chama
  `ctx.acceptWebSocket(server, [sessionId])`, usando a tag para achar as
  conexões da sessão, e grava `{ sessionId }` com `ws.serializeAttachment`.
- O número de ouvintes é a quantidade de `sessionId` distintos em
  `ctx.getWebSockets()`. Duas abas da mesma pessoa contam como um ouvinte.
- O attachment também guarda `connectedAt`. Os ouvintes ficam na ordem da
  conexão mais antiga de cada sessão, e os primeiros `LISTENER_NAMES_MAX` vão
  com o apelido atual em `listenerNames` (snapshot e `presence.count`). O
  cliente atualiza um nome da lista ao receber `user.nickname_changed`.
- Ao abrir uma conexão, o Room envia `state.snapshot` só para ela. Se o número de
  ouvintes mudou, faz broadcast de `presence.count`.
- Em `webSocketClose` e `webSocketError`, recalcula os ouvintes, faz broadcast de
  `presence.count` e reavalia a votação (seção 7.6).

### 7.6 Votação para pular

```text
required(listeners) = listeners > 0 ? ceil(listeners * SKIP_RATIO) : ∞
```

`voteSkip(sessionId, queueItemId)`:

1. Se `queueItemId` não é o item atual, retorna `NOT_CURRENT_TRACK`.
2. Se quem vota é quem adicionou a faixa, chama `finishCurrent('skipped')` e
   retorna `skipped: true`.
3. Se a sessão não tem WebSocket aberto (tag ausente em `getWebSockets`),
   retorna `NOT_LISTENING`. Sem essa regra, os votos poderiam passar do número
   de ouvintes.
4. Insere o voto. Se a chave primária já existe, retorna `ALREADY_VOTED`.
5. Conta os votos de sessões que **ainda estão conectadas**. Se
   `votos >= required`, chama `finishCurrent('skipped')`. Se não, faz broadcast
   de `skip.votes_updated`.

A mesma reavaliação do passo 5 roda quando alguém sai, porque o `required` pode
cair, e quando alguém entra, porque ele pode subir. Nos dois casos, se a faixa
não for pulada, o Room publica `skip.votes_updated` com o novo `required`.
Fechar uma de duas abas da mesma pessoa não conta como saída.

O snapshot não diz se a pessoa já votou. Depois de recarregar a página, o
cliente descobre isso pela resposta `ALREADY_VOTED` e desabilita o botão.

### 7.7 Cota de busca

`reserveSearch(sessionId)`:

1. Calcula a data no fuso `America/Los_Angeles`, porque a cota do YouTube zera à
   meia-noite do horário do Pacífico.
2. Se `search:day:<data>` chegou a `SEARCH_DAILY_BUDGET`, retorna
   `SEARCH_QUOTA_EXHAUSTED`.
3. Se `search:s:<sid>` (janela de 1 hora) chegou a `SEARCH_PER_SESSION_PER_HOUR`,
   retorna `RATE_LIMITED`.
4. Incrementa os dois contadores.

Fluxo da rota `GET /api/search`: normaliza o termo → `searchCached` → se houver
cache com menos de 24 h, responde sem gastar cota → se não, `reserveSearch` →
`youtube.search` → `storeSearch` → responde. Respostas vindas do cache não
contam no rate limit.

Se o Google responder `quotaExceeded` antes de o contador chegar a 90 (por
exemplo, porque a mesma chave é usada em outro lugar), o Room marca o dia como
esgotado e as próximas buscas respondem `SEARCH_QUOTA_EXHAUSTED` sem chamar o
YouTube. Os resultados mantêm a ordem de relevância do `search.list`.

### 7.8 Rate limit genérico (`rate-limit.ts`)

Janela fixa sobre a tabela `counters`: se `now - window_start >= janela`, zera o
contador. Depois incrementa e compara com o limite. Para este volume, a precisão
de uma janela fixa basta.

### 7.9 Chat

- Tabela `chat_messages (id, session_id, nickname_snapshot, text, sent_at)`,
  criada na migração 2, com índice em `sent_at`.
- `chat.send` chega pelo WebSocket. O Room valida o texto com `ChatTextSchema`
  (espaços e quebras de linha viram um espaço só, de 1 a 300 caracteres),
  aplica o rate limit `chat:<sid>` (5 a cada 10 s), grava com ID em ULID e o
  apelido atual, apaga as mensagens com mais de 7 dias e faz broadcast de
  `chat.message`. Recusas voltam como `chat.error` só para quem mandou.
- Mensagens do chat não mudam o `rev`. O cliente junta as do snapshot com as
  que já tem na tela, sem repetir, em ordem de ID.
- Não há moderação, como nos apelidos. O texto é mostrado como texto puro.

## 8. Protocolo WebSocket

Todas as mensagens são JSON no formato `{ "type": string, "data": object }`,
validadas por Zod nas duas pontas.

**Servidor → cliente**

| Tipo | `data` | Quando |
|---|---|---|
| `state.snapshot` | `RoomSnapshot` | Ao conectar. |
| `now_playing.changed` | `{ rev, nowPlaying: NowPlaying \| null, reason: "ended" \| "skipped" \| "started" }` | Troca de faixa. |
| `queue.updated` | `{ rev, queue: QueueItem[] }` | Qualquer mudança na fila. |
| `skip.votes_updated` | `{ rev, queueItemId, votes, required }` | Voto novo ou mudança de ouvintes. |
| `presence.count` | `{ listeners, listenerNames }` | Alguém entrou ou saiu. |
| `user.nickname_changed` | `{ sessionId, nickname }` | Troca de apelido. |
| `chat.message` | `ChatMessage` | Mensagem nova no chat (vai também para quem mandou). |
| `chat.error` | `{ code: "INVALID_CHAT_MESSAGE" \| "RATE_LIMITED" }` | O `chat.send` foi recusado. Só para quem mandou. |
| `time.pong` | `{ t0, serverTime }` | Resposta ao ping. |

**Cliente → servidor**

| Tipo | `data` |
|---|---|
| `time.ping` | `{ t0 }` |
| `chat.send` | `{ text }` |

Regras:

- **Ordem dos eventos.** O cliente guarda o último `rev` recebido e descarta
  eventos com `rev` menor ou igual. Se notar um salto de `rev`, chama
  `GET /api/state`.
- **Mensagens inválidas** do cliente são ignoradas. Com mais de 20 mensagens por
  10 segundos, o servidor fecha a conexão com o código `1008`.
- **Token inválido.** O navegador não expõe o status HTTP de um handshake
  recusado. Por isso, com token inválido ou sessão inexistente na sala, o
  servidor aceita a conexão e a fecha na hora com o código `4001`. O cliente
  apaga a sessão salva, cria outra e reconecta. Se a sessão nova também for
  recusada, segue o backoff normal, para não entrar em loop.
- **Hibernação.** O Room usa a Hibernation API. Cada `time.ping` acorda o
  objeto, o que é aceitável na frequência de 1 por minuto.

## 9. Frontend

### 9.1 Identidade (`identity/session.ts`)

- O `localStorage` guarda `radinho.session = { token, sessionId, nickname }`.
- Na inicialização, se não houver sessão salva, o cliente chama
  `POST /api/sessions` e salva a resposta.
- Se qualquer chamada voltar com `401`, o cliente apaga a sessão salva e cria
  outra.

### 9.2 Cliente WebSocket (`realtime/ws-client.ts`)

- Conecta em `wss://<host>/api/ws?token=...`.
- Reconecta com backoff exponencial de 1 s a 30 s, com jitter de ±20%.
- A cada reconexão, aplica o `state.snapshot` que o servidor envia ao conectar
  e reinicia a sincronização de relógio. O snapshot do WebSocket substitui o
  estado mesmo com `rev` menor, porque é a verdade daquele instante (por
  exemplo, se o banco local foi recriado). `GET /api/state` fica para quando o
  cliente nota um salto de `rev`.
- Repassa as mensagens validadas para a store.

### 9.3 Sincronização de relógio (`realtime/clock-sync.ts`)

```ts
// ao receber time.pong
const t1 = Date.now();   // t0 também vem de Date.now()
const rtt = t1 - t0;
const offset = serverTime - (t0 + t1) / 2;
```

- Ao conectar, faz 6 pings com 300 ms de intervalo. Depois, 1 ping a cada 60 s.
- Mantém as últimas 8 amostras, descarta as 3 com maior RTT e usa a mediana das
  restantes.
- Expõe `serverNow() = Date.now() + offset`.
- `t0`, `t1` e `serverNow()` usam o mesmo relógio (`Date.now()`). Misturar com
  `performance.now()` daria erro, e em alguns navegadores o `performance.now()`
  para de contar enquanto o sistema está suspenso.
- Com menos de 8 amostras, descarta menos, mas fica sempre com pelo menos uma.

### 9.4 Adapter do player (`player/youtube-player.ts`)

Envolve a IFrame API, carregada uma única vez a partir de
`https://www.youtube.com/iframe_api`.

```ts
type PlayerState = "unstarted" | "playing" | "paused" | "buffering" | "ended" | "cued";

interface RadioPlayer {
  load(videoId: string, startSeconds: number): void;   // loadVideoById
  cue(videoId: string): void;                          // cueVideoById
  seek(seconds: number): void;                         // seekTo(seconds, true)
  play(): void;                                        // playVideo (retomar depois de pausa do sistema)
  stop(): void;
  currentTime(): number;
  state(): PlayerState;
  onStateChange(cb: (s: PlayerState) => void): () => void;
  onError(cb: (code: number) => void): () => void;
}
```

O player é criado com `playerVars: { controls: 0, disablekb: 1, playsinline: 1, rel: 0 }`.
O usuário não pode pausar nem avançar o vídeo, porque isso quebraria a
sincronia. O controle de volume e mudo fica na interface do Radinho
(`setVolume`, `mute`).

### 9.5 Motor de sincronia (`player/sync-engine.ts`)

Reage a mudanças em `nowPlaying` na store:

```text
ao mudar nowPlaying:
  se null → player.stop(), mostra "Fila vazia"
  senão:
    esperado = (serverNow() - startedAt) / 1000
    se esperado < 0  → player.cue(videoId); agenda load(videoId, 0) para daqui a -esperado s
    se esperado >= duração → ignora (o próximo evento já vem)
    senão → player.load(videoId, esperado)

a cada DRIFT_CHECK_INTERVAL_MS, se o estado for "playing":
  esperado = (serverNow() - startedAt) / 1000
  diff = player.currentTime() - esperado
  se |diff| > DRIFT_SEEK_THRESHOLD_S e passou SEEK_COOLDOWN_MS desde o último seek:
    player.seek(esperado)

ao sair de "buffering" para "playing": força um seek ignorando o cooldown,
  mas só se a diferença passar do limiar (o próprio seek causa um buffering,
  e sem o limiar o player entraria em loop)
ao receber "paused" (sistema operacional ou fone de ouvido): retoma e faz seek
se o vídeo não começar 4 s depois do load: mostra "toque no vídeo para começar"
  (navegadores que bloqueiam som sem gesto direto no vídeo, como o Safari do iPhone)
ao receber erro do player (101/150: embed bloqueado): mostra aviso e fica em silêncio até a próxima faixa
```

A IFrame API trabalha com um vídeo por player, e os termos do YouTube não
permitem um player escondido. Por isso não há pré-carga real do próximo vídeo:
a folga de `START_DELAY_NEXT_MS` cobre o tempo de carregamento.

`document.visibilitychange` para `visible` força um seek, para cobrir a volta de
uma tela bloqueada.

### 9.6 Store (`store/radio-store.ts`)

```ts
type RadioState = {
  session: { sessionId: string; nickname: string } | null;
  joined: boolean;                 // usuário clicou em "Entrar na rádio"
  connection: "connecting" | "open" | "closed";
  rev: number;
  nowPlaying: NowPlaying | null;
  queue: QueueItem[];
  skip: { votes: number; required: number; votedByMe: boolean } | null;
  listeners: number;
  searchRemainingToday: number | null;
};
```

Ações: `applySnapshot`, `applyEvent`, `enqueue`, `removeItem`, `voteSkip`,
`rename`, `search`, `join`. As ações que chamam a API mostram o erro pelo `code`
e não alteram o estado de forma otimista. A atualização vem pelo evento do
servidor.

### 9.7 Telas e componentes

| Componente | Conteúdo |
|---|---|
| `JoinScreen` | Nome do app, número de ouvintes, faixa atual, botão "Entrar na rádio". O clique libera o autoplay. |
| `RadioScreen` | Layout principal, com os componentes abaixo. |
| `NowPlaying` | Player (visível, mínimo de 200 × 200 px), título, canal, barra de progresso calculada por `serverNow()`, "adicionada por". |
| `SkipButton` | Votos e necessários (`2/5`). Para quem adicionou a faixa, o texto muda para "Pular minha música". |
| `AddTrack` | Campo que aceita link ou termo de busca. Um link adiciona direto (o botão diz "Adicionar"). Um termo busca (o botão diz "Buscar") e mostra os resultados numa lista suspensa, como na primeira versão: miniatura, título, canal, duração e a etiqueta "Adicionar", "Na fila" ou "Tocando". Setas e Enter escolhem, Esc fecha. O rodapé mostra o saldo de buscas do dia. |
| `QueueList` | Itens pendentes, com o botão de remover nos itens da própria pessoa. |
| `NicknameEditor` | Mostra e edita o apelido, com a validação da seção 6. |
| `ListenersBadge` | Número de ouvintes. |
| `VolumeControl` | Volume e mudo. |
| `Chat` | Mensagens com apelido (na cor da sessão) e hora, campo de até 300 caracteres. Desce sozinho quando chega mensagem, a menos que a pessoa tenha subido para ler. Se o servidor recusar o envio, o texto volta ao campo. Só aparece depois de "Entrar na rádio". |
| `MobileTabs` | Abaixo de 960 px: abas "Fila \| Chat" abaixo do player, com o número de mensagens novas na aba do chat. A partir de 960 px, o chat vira uma coluna fixa à direita. |

## 10. Sequências

### 10.1 Primeira visita

```mermaid
sequenceDiagram
  participant B as Navegador
  participant W as Worker
  participant R as Room
  B->>W: POST /api/sessions
  W->>W: gera sid, apelido e token
  W->>R: createSession(sid, apelido)
  W-->>B: 201 { token, sessionId, nickname }
  B->>W: GET /api/ws?token=...
  W->>R: fetch(upgrade) com X-Session-Id
  R-->>B: state.snapshot
  B->>R: time.ping ×6
  R-->>B: time.pong ×6
  Note over B: usuário clica "Entrar na rádio" → player.load(videoId, esperado)
```

### 10.2 Adicionar com a rádio em silêncio

```mermaid
sequenceDiagram
  participant B as Navegador
  participant W as Worker
  participant Y as YouTube API
  participant R as Room
  B->>W: POST /api/queue { url }
  W->>W: extrai videoId
  W->>Y: videos.list(id)
  Y-->>W: metadados
  W->>W: regras da 5.5
  W->>R: enqueue(sid, video)
  R->>R: regras da 7.4, insere, startNext(2000)
  R-->>B: queue.updated, now_playing.changed (todos)
  W-->>B: 201 QueueItem
```

### 10.3 Fim de faixa

```mermaid
sequenceDiagram
  participant R as Room
  participant B as Navegadores
  R->>R: alarm() → finishCurrent('played') → startNext(1000)
  R-->>B: now_playing.changed { startedAt = agora + 1 s }
  R-->>B: queue.updated
  B->>B: player.load(videoId, 0) no instante startedAt
```

## 11. Erros

Definidos em `packages/shared/src/errors.ts`.

| Código | HTTP | Mensagem para o usuário |
|---|---|---|
| `UNAUTHORIZED` | 401 | (o cliente cria outra sessão sem avisar) |
| `INVALID_NICKNAME` | 400 | Use de 2 a 24 letras, números, espaço, `-` ou `_`. |
| `INVALID_URL` | 400 | Esse link não parece ser do YouTube. |
| `VIDEO_NOT_FOUND` | 404 | Vídeo não encontrado. |
| `PLAYLIST_NOT_FOUND` | 404 | Playlist não encontrada. Ela precisa ser pública ou não listada. |
| `NOT_EMBEDDABLE` | 422 | O dono desse vídeo não permite tocá-lo fora do YouTube. |
| `LIVE_NOT_ALLOWED` | 422 | Transmissões ao vivo não podem entrar na fila. |
| `REGION_BLOCKED` | 422 | Esse vídeo não está disponível no Brasil. |
| `TOO_LONG` | 422 | Músicas de até 10 minutos. |
| `DUPLICATE_IN_QUEUE` | 422 | Essa música já está na fila. |
| `QUEUE_LIMIT_REACHED` | 422 | Você já tem 50 músicas na fila. |
| `RATE_LIMITED` | 429 | Calma, tente de novo em instantes. |
| `SEARCH_QUOTA_EXHAUSTED` | 503 | A busca de hoje acabou. Cole o link do YouTube. |
| `NOT_PENDING` | 409 | Essa música já começou a tocar. |
| `NOT_CURRENT_TRACK` | 409 | Essa música já acabou. |
| `ALREADY_VOTED` | 409 | Você já votou para pular. |
| `NOT_LISTENING` | 403 | Entre na rádio para votar. |
| `FORBIDDEN` | 403 | Você só pode remover suas músicas. |
| `NOT_FOUND` | 404 | Item não encontrado. |
| `YOUTUBE_UNAVAILABLE` | 502 | O YouTube não respondeu. Tente de novo. |

## 12. Segurança

- **Segredos:** só em `wrangler secret`. A chave do YouTube nunca vai ao cliente
  e fica restrita à YouTube Data API no Google Cloud.
- **Entrada:** toda entrada REST e WebSocket passa por Zod. Consultas SQL usam
  sempre parâmetros (`sql.exec("... WHERE id = ?", id)`), nunca concatenação.
- **Saída:** apelidos e títulos são texto do usuário ou do YouTube. O React já
  escapa o conteúdo, e o código não usa `dangerouslySetInnerHTML`.
- **Headers da SPA** (`apps/web/public/_headers`, aplicado pelos Workers Static
  Assets): CSP com `default-src 'self'`, scripts de `https://www.youtube.com` e
  `https://s.ytimg.com`, iframe de `https://www.youtube.com` e
  `https://www.youtube-nocookie.com`, imagens de `https://i.ytimg.com`,
  `connect-src 'self'` (API e WebSocket), `frame-ancestors 'none'` e
  `object-src 'none'`. `style-src` tem `'unsafe-inline'` porque o React usa
  atributos `style`. Também `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin` e cache de 1 ano para
  `/assets/*`, que têm hash no nome.
- **Headers da API:** o `_headers` não vale para respostas geradas pelo Worker,
  então um middleware do Hono põe `nosniff`, `Referrer-Policy` e
  `Cache-Control: no-store` em `/api/*` (menos no upgrade de WebSocket).
- **Sem eval:** o Zod 4 testa `new Function` ao criar os schemas, e a CSP
  registraria uma violação. A SPA liga `z.config({ jitless: true })` no
  primeiro import (`zod-setup.ts`).
- **Header interno:** o Worker remove qualquer `X-Session-Id` vindo do cliente
  antes de repassar a requisição ao Room.
- **Token no query string do WebSocket:** pode aparecer em logs. É aceitável
  porque o token só identifica uma sessão anônima.

## 13. Observabilidade

- Logs estruturados em JSON (`console.log`) com `event`, `sessionId` (os 8
  primeiros caracteres), `code` e `durationMs`, lidos com `wrangler tail` e
  Workers Logs (plano gratuito).
- Eventos registrados: `session.created`, `queue.enqueued`, `queue.rejected`
  (com `code`), `track.started`, `track.ended`, `track.skipped`,
  `search.cache_hit`, `search.youtube_call`, `search.quota_exhausted`,
  `youtube.error`.
- O cliente não envia métricas de drift na v1, para não gastar cota.

## 14. Testes

| Alvo | Tipo | Casos principais |
|---|---|---|
| `youtube-url.ts` | unitário | Todos os formatos da 5.4, IDs inválidos, links de outros sites. |
| Parser de duração ISO 8601 | unitário | `PT4M13S`, `PT1H`, `PT59S`, `P0D`. |
| `auth/token.ts` | unitário | Assina e verifica, assinatura adulterada, payload adulterado. |
| `clock-sync.ts` | unitário | Mediana com descarte por RTT, offset positivo e negativo. |
| `sync-engine.ts` | unitário (player fake e relógio fake) | Entrada no meio da faixa, início futuro, drift acima e abaixo do limiar, cooldown, volta de buffering. |
| `Room` | integração (`vitest-pool-workers`) | Regras do `enqueue`, transições de estado, alarm idempotente, votação com entrada e saída de ouvintes, dono pulando a própria faixa, cota de busca virando o dia. |
| Rotas do Worker | integração, com YouTube fake | Códigos HTTP da tabela 11, token ausente ou inválido. |

## 15. Ambientes e deploy

- **Local:** `pnpm dev` sobe o Vite e o `wrangler dev`, com o Vite fazendo proxy
  de `/api` para o Worker. Variáveis locais ficam em `apps/worker/.dev.vars`, que
  fica no `.gitignore`.
- **Produção:** `pnpm build` gera `apps/web/dist`, e `wrangler deploy` publica o
  Worker com os assets.
- **CI (opcional):** GitHub Actions com lint, type-check e testes em cada PR, e
  deploy no merge para `main` usando um token da Cloudflare com permissão só de
  edição de Workers.

## 16. Ordem de implementação

1. Monorepo, `shared` com constantes, schemas e o parser de URL.
2. Worker com rotas vazias, assets da SPA e o Room com o esquema SQL.
3. Sessões: token, apelido, `localStorage`.
4. Fila por link, `enqueue`, máquina de estados e alarm.
5. WebSocket: snapshot, eventos, presença, reconexão.
6. Player, sincronização de relógio e motor de sincronia.
7. Votação para pular. ✅
8. Busca com cache e cota. ✅ (feita antes do passo 7, junto com a lista de
   resultados)
9. CSP, logs e deploy. ✅ Publicado em `https://radinho.bailao.workers.dev`
   (subdomínio da conta: `bailao`).
   Os secrets vão no próprio deploy (`wrangler deploy --secrets-file`), para a
   URL nunca ficar no ar sem eles. A `SESSION_HMAC_KEY` de produção é
   diferente da de desenvolvimento.

## 17. Pendências para depois da v1

### 17.1 Turnstile na criação de sessão

**Por que fazer:** sem ele, um script pode criar muitas sessões anônimas e, com
isso, ganhar mais vezes no rodízio da fila, votar várias vezes para pular e
gastar a cota diária de busca.

**Quando fazer:** antes de divulgar o link publicamente.

**O que fazer:**

1. No painel da Cloudflare (menu Turnstile, gratuito), criar um site e obter a
   site key (pública) e a secret key.
2. `wrangler.jsonc`: adicionar `"vars": { "TURNSTILE_SITE_KEY": "<site key>" }`.
3. Secret: `wrangler secret put TURNSTILE_SECRET`. Em `.dev.vars`, usar a chave
   de teste `1x0000000000000000000000000000000AA`, que sempre aprova.
4. `shared/schemas.ts`: `CreateSessionBodySchema = { turnstileToken: string }`.
5. `shared/errors.ts`: código `TURNSTILE_FAILED` (403, "Não foi possível
   confirmar que você não é um robô.").
6. `worker/src/auth/turnstile.ts`: validar o token em
   `https://challenges.cloudflare.com/turnstile/v0/siteverify` com o
   `TURNSTILE_SECRET` e o IP do header `CF-Connecting-IP`. Se falhar, responder
   `403 TURNSTILE_FAILED`.
7. Frontend (`identity/session.ts`): renderizar o widget invisível antes de
   chamar `POST /api/sessions` e enviar o token no corpo.
8. CSP (seção 12): liberar `https://challenges.cloudflare.com`.
9. Testes de rota: token ausente, inválido e válido.
