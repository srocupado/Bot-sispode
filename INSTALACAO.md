# Instalação do SisPode Bot (máquina Windows)

Tempo estimado: 30–45 minutos. Nenhum passo exige abrir porta ou configurar roteador.

## 1. Criar o bot no Telegram
1. No Telegram, abra o **@BotFather** e envie `/newbot`.
2. Dê um nome (ex.: "SisPode – Liderança") e um username terminando em `bot`
   (ex.: `sispode_lideranca_bot`).
3. O BotFather responde com o **token** (formato `123456789:AA...`). Guarde-o —
   é a senha do bot; quem tem o token controla o bot.
4. (Recomendado) Envie `/setjoingroups` → escolha o bot → `Enable`, para poder
   adicioná-lo ao grupo da equipe.

## 2. Descobrir os IDs
- **Seu user_id** (e o de cada analista): cada pessoa envia `/start` ao bot
  depois que ele estiver rodando — o bot responde com o ID. Alternativa antes
  disso: enviar qualquer mensagem ao **@userinfobot**.
- **ID do grupo**: crie o grupo da equipe, adicione o bot, envie uma mensagem
  qualquer no grupo e abra no navegador:
  `https://api.telegram.org/bot<TOKEN>/getUpdates`
  Procure `"chat":{"id":-100...}` — esse número negativo é o `GRUPO_CHAT_ID`.

## 3. Instalar o Node.js
1. Baixe o instalador **LTS** em https://nodejs.org (Windows Installer .msi).
2. Instale com as opções padrão (next → next → finish).
3. Confirme num Prompt de Comando: `node --version` (deve mostrar v20+).

## 4. Obter o código e configurar
1. Clone/baixe este repositório na máquina (ex.: `C:\bot-sispode`):
   ```
   git clone https://github.com/srocupado/Bot-sispode.git C:\bot-sispode
   ```
2. No Prompt de Comando:
   ```
   cd C:\bot-sispode
   copy .env.example .env
   notepad .env
   ```
3. Preencha `BOT_TOKEN`, `GRUPO_CHAT_ID`, `ALLOWED_USER_IDS` (os IDs dos
   analistas, separados por vírgula) e `ADMIN_USER_ID` (o seu ID — você
   receberá os pedidos de acesso com botão "Autorizar", sem precisar editar
   o `.env` a cada analista novo). Opcional: `TRANSCRIBE_GEMINI_KEY` com uma
   chave Gemini de cota gratuita (https://aistudio.google.com/apikey) — ela só
   serve para transcrever áudios de analistas que usam Anthropic. Salve.
4. Instale as dependências: `npm install`

## 5. Testar
```
node index.js
```
Deve aparecer `SisPode Bot online como @seu_bot`. Teste no Telegram:
`/start`, depois `/pauta`. Pare com Ctrl+C.

> **Se o bot não conectar:** redes corporativas às vezes bloqueiam
> `api.telegram.org`. Teste no navegador da máquina:
> `https://api.telegram.org` — se não abrir, será preciso liberar o acesso
> ou usar outra rede/máquina.

## 6. Rodar como serviço (inicia sozinho, reinicia se cair)
1. Baixe o **NSSM** em https://nssm.cc/download e extraia (ex.: `C:\nssm`).
2. Num Prompt de Comando **como administrador**:
   ```
   C:\nssm\win64\nssm.exe install SisPodeBot
   ```
3. Na janela do NSSM:
   - **Path:** `C:\Program Files\nodejs\node.exe`
   - **Startup directory:** `C:\bot-sispode`
   - **Arguments:** `index.js`
   - Aba **Exit actions**: Restart application (padrão).
4. `Install service`, depois: `net start SisPodeBot`
5. Logs: aba I/O do NSSM permite apontar stdout/stderr para
   `C:\bot-sispode\bot.log` (recomendado).

## 7. Manter a máquina acordada
Painel de Controle → Opções de Energia → **Nunca suspender** (o monitor pode
desligar; a máquina não).

## 8. Atualizar o bot
```
net stop SisPodeBot
cd C:\bot-sispode && git pull
npm install
net start SisPodeBot
```
