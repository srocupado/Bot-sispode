# Bot-sispode

Bot de Telegram do **SisPode** — Liderança do Podemos na Câmara dos Deputados.

O bot roda em Node.js numa máquina Windows da equipe ligada 24 h, em **long
polling** (sem IP público, porta aberta ou webhook), e conversa com o mesmo
**Firebase Realtime Database** usado pela [extensão SisPode](https://github.com/srocupado/sispode).
Ele monitora a [Pauta da Semana oficial da Câmara](https://www.camara.leg.br/internet/plenario/pautadasemana/pauta_s.pdf)
e avisa o grupo da equipe quando sai pauta de semana nova.

## Comandos (fases 1–3a)

| Comando | O que faz |
|---|---|
| `/pauta` | Verifica se há Pauta da Semana nova no site da Câmara |
| `/importar` | Importa a pauta para o painel "Análise de Pauta" (confirmação por botão; avisa antes de sobrescrever) |
| `/perguntar [proposição] <pergunta>` | Pergunta à IA sobre a nota técnica salva + documentos da matéria; sem proposição, vale para a pauta atual |
| `/limpar` | Zera a conversa do `/perguntar` |
| `/config` | Configura a chave de IA do analista (somente em DM; chave testada e mensagem apagada) |
| `/modelo`, `/minhachave`, `/removerchave` | Gerência do perfil de IA |
| `/start`, `/ajuda` | Ajuda (para não autorizados: informa o ID e encaminha pedido de acesso ao admin) |

Além dos comandos, um monitor interno checa a pauta a cada `CRON_MINUTOS`
(seg–sex, 7h–21h de Brasília) e anuncia **uma única vez** no grupo quando o
período da pauta muda — com botão "Importar para o SisPode" na mensagem.
Atualizações dentro da mesma semana não geram aviso.

Guia do usuário final: **[GUIA-ANALISTA.md](GUIA-ANALISTA.md)**.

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
├── index.js           bot (grammY) — comandos, botões inline e cron do monitor
├── pauta-parser.js    parser do PDF da pauta — CÓPIA da extensão SisPode
├── src/
│   ├── config.js      leitura/validação do .env
│   ├── firebase.js    helpers REST do Realtime Database
│   ├── parser.js      adapta o parser da extensão para Node (pdfjs-dist)
│   ├── pauta.js       download do PDF + detecção de pauta nova
│   ├── importar.js    fase 2 — grava /pautas/{id} no schema da extensão
│   ├── ia.js          chamadas de IA (gemini/openai/anthropic) + teste de chave
│   ├── perguntar.js   fase 3a — chat sobre nota técnica/pauta (chave do usuário)
│   ├── roteador.js    fase 4 — classifica texto livre em intenção (JSON via LLM)
│   ├── voz.js         fase 4 — transcrição de áudio (Gemini/OpenAI/whisper)
│   ├── usuarios.js    perfis de IA por analista + allowlist dinâmica
│   └── store.js       JSON local em dados/ (fora do git e do Firebase)
├── dados/             criado em runtime: usuarios.json, allowlist.json (no .gitignore)
├── .env.example       modelo de configuração (copiar para .env)
├── INSTALACAO.md      guia do administrador
└── GUIA-ANALISTA.md   guia do usuário final
```

### Sobre o `pauta-parser.js`

É uma **cópia vendorizada** do parser da extensão (`/pauta-parser.js` em
`srocupado/sispode`), com duas diferenças mínimas para rodar em Node: um guard
de `chrome` no setup do worker do pdf.js e um bloco `module.exports` no fim.
Se a Câmara mudar o formato do PDF e o parser for corrigido na extensão,
re-copie o arquivo para cá preservando essas duas diferenças.

## Segurança

- O token do bot fica **somente** no `.env` da máquina (no `.gitignore`).
- As chaves de IA dos analistas ficam em `dados/usuarios.json`, **local** e no
  `.gitignore` — nunca no Firebase (o RTDB é aberto) nem no git. O `/config` só
  funciona em DM, valida a chave com uma chamada de teste e apaga a mensagem
  que a continha.
- Acesso: `ALLOWED_USER_IDS` do `.env` **+** allowlist dinâmica
  (`dados/allowlist.json`), alimentada pelo botão "Autorizar" que o
  `ADMIN_USER_ID` recebe a cada pedido de acesso. Não autorizados recebem
  apenas o próprio ID no `/start`.
- Toda ação que **grava** no Firebase (`/importar`) pede confirmação por botão
  inline, com aviso explícito quando vai sobrescrever pauta existente.

## Fases

1. ✅ **Fase 1** — `/pauta` + monitor de pauta nova
2. ✅ **Fase 2** — `/importar` com confirmação + aprovação de analistas pelo admin
3. ✅ **Fase 3a** — perfis de IA por usuário + `/perguntar` sobre análises salvas
4. ✅ **Fase 4** — conversa natural + mensagens de voz (no privado): texto livre
   vai a um roteador LLM na chave do próprio usuário, que classifica a intenção
   (verificar pauta, importar, listar itens, perguntar, responder); áudio é
   transcrito pelo provedor do usuário (usuários Anthropic: chave Gemini padrão
   do bot em `TRANSCRIBE_GEMINI_KEY`). Ações que gravam continuam exigindo
   confirmação por botão. Comandos explícitos seguem como atalho.
5. **Fase 3b** — `/analisar`: gera notas técnicas pelo bot (requer extração de
   módulos compartilhados da extensão — fase grande, fica por último)
