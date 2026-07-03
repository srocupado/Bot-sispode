# Bot-sispode

Bot de Telegram do **SisPode** — Liderança do Podemos na Câmara dos Deputados.

O bot roda em Node.js numa máquina Windows da equipe ligada 24 h, em **long
polling** (sem IP público, porta aberta ou webhook), e conversa com o mesmo
**Firebase Realtime Database** usado pela [extensão SisPode](https://github.com/srocupado/sispode).
Ele monitora a [Pauta da Semana oficial da Câmara](https://www.camara.leg.br/internet/plenario/pautadasemana/pauta_s.pdf)
e avisa o grupo da equipe quando sai pauta de semana nova.

## Comandos (fase 1)

| Comando | O que faz |
|---|---|
| `/pauta` | Verifica se há Pauta da Semana nova no site da Câmara |
| `/start`, `/ajuda` | Mostra a ajuda (para não autorizados, informa o próprio ID) |

Além dos comandos, um monitor interno checa a pauta a cada `CRON_MINUTOS`
(seg–sex, 7h–21h de Brasília) e anuncia **uma única vez** no grupo quando o
período da pauta muda. Atualizações dentro da mesma semana não geram aviso.

## Instalação

Guia completo passo a passo (BotFather, Node, NSSM): **[INSTALACAO.md](INSTALACAO.md)**.

Resumo:

```
git clone https://github.com/srocupado/Bot-sispode.git
cd Bot-sispode
copy .env.example .env   (e preencher BOT_TOKEN, GRUPO_CHAT_ID, ALLOWED_USER_IDS)
npm install
node index.js
```

## Estrutura

```
├── index.js           bot (grammY) — comandos + cron do monitor
├── pauta-parser.js    parser do PDF da pauta — CÓPIA da extensão SisPode
├── src/
│   ├── config.js      leitura/validação do .env
│   ├── firebase.js    helpers REST do Realtime Database
│   ├── parser.js      adapta o parser da extensão para Node (pdfjs-dist)
│   └── pauta.js       download do PDF + detecção de pauta nova
├── .env.example       modelo de configuração (copiar para .env)
└── INSTALACAO.md      guia do administrador
```

### Sobre o `pauta-parser.js`

É uma **cópia vendorizada** do parser da extensão (`/pauta-parser.js` em
`srocupado/sispode`), com duas diferenças mínimas para rodar em Node: um guard
de `chrome` no setup do worker do pdf.js e um bloco `module.exports` no fim.
Se a Câmara mudar o formato do PDF e o parser for corrigido na extensão,
re-copie o arquivo para cá preservando essas duas diferenças.

## Segurança

- O token do bot fica **somente** no `.env` da máquina (no `.gitignore`).
- Nada de segredo vai para o Firebase (o RTDB é aberto) nem para o git.
- Só usuários listados em `ALLOWED_USER_IDS` usam os comandos; os demais
  recebem apenas o próprio ID no `/start`, para pedir acesso ao administrador.

## Fases seguintes (planejadas)

1. ✅ **Fase 1** — `/pauta` + monitor de pauta nova (este repositório)
2. `/importar` — importa a pauta para o painel "Análise de Pauta" do SisPode, com confirmação
3. Perfis por usuário (chave de IA própria, em DM) + `/perguntar` sobre análises salvas
4. `/analisar` — gera notas técnicas pelo bot (requer extração de módulos compartilhados da extensão)
5. Conversa natural (function calling) + mensagens de voz
