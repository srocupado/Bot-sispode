# Guia do Analista — SisPode Bot

Este é o guia de quem USA o bot no dia a dia. (A instalação na máquina da
equipe é assunto do [INSTALACAO.md](INSTALACAO.md), com o administrador.)

## 1. Conseguir acesso

1. Abra o bot no Telegram (peça o @username dele a quem administra).
2. Envie `/start`. Se você ainda não tiver acesso, o bot mostra o **seu ID**
   e encaminha o pedido ao administrador, que autoriza com um clique.
3. Quando o acesso for liberado, o bot te avisa no privado.

## 2. Comandos do dia a dia

| Comando | O que faz |
|---|---|
| `/pauta` | Confere na hora se saiu Pauta da Semana nova no site da Câmara |
| `/importar` | Importa a pauta atual para o painel "Análise de Pauta" do SisPode |
| `/perguntar` | Pergunta à IA sobre uma nota técnica salva, ou sobre a pauta |
| `/limpar` | Zera a conversa do `/perguntar` |
| `/ajuda` | Lista tudo |

O bot também **avisa o grupo sozinho** quando sai pauta de semana nova — com um
botão "Importar para o SisPode" na própria mensagem.

### `/importar`

O bot baixa o PDF oficial, mostra quantos itens identificou e **pede
confirmação por botão** antes de gravar. Se a pauta já existir no SisPode
(por exemplo, importada e editada pela equipe), ele avisa e pergunta se é para
sobrescrever — cuidado: sobrescrever descarta as edições feitas no painel.

### `/perguntar` — exemplos

```
/perguntar PL 1234/2026 qual o objetivo do projeto?
/perguntar e o que muda na lei atual?          ← o PL 1234/2026 continua ativo
/perguntar quais itens da pauta têm urgência?  ← sem item ativo: vale para a pauta
/limpar                                        ← começa do zero
```

- A resposta vem da **nota técnica salva no SisPode** + documentos da matéria
  (os mesmos PDFs usados na análise). Se não houver nota para a proposição,
  o bot avisa — gere a análise no painel primeiro.
- A conversa é **efêmera** (dura ~1 h sem uso) e individual, como o "Pergunte
  ao revisor" do painel.
- As chamadas rodam **na sua chave de IA** (veja abaixo).

## 3. Configurar sua chave de IA (uma vez)

O `/perguntar` usa a chave de IA de cada analista — cada um paga/controla o
seu uso, como já acontece na extensão.

1. **No privado** com o bot (não no grupo!), envie `/config`.
2. Escolha o provedor (Gemini, OpenAI ou Anthropic) no botão.
3. Cole a chave numa mensagem. O bot **testa a chave**, **apaga a sua
   mensagem** em seguida e confirma.
4. Pronto. Conferir: `/minhachave` · trocar modelo: `/modelo` · apagar:
   `/removerchave`.

**Onde a chave fica?** Num arquivo local da máquina da equipe que roda o bot
— nunca no Firebase, nunca no git, nunca no grupo. Por isso o `/config` só
funciona no privado.

**Onde conseguir uma chave?**
- Gemini (tem cota gratuita): https://aistudio.google.com/apikey
- OpenAI: https://platform.openai.com/api-keys
- Anthropic: https://console.anthropic.com/settings/keys

## 4. Conversar sem comandos (texto ou áudio) 🎙

**No privado**, depois de configurar sua chave, você não precisa decorar
comando nenhum — é só escrever (ou mandar áudio):

```
saiu pauta nova?                       → checa o site da Câmara
importa a pauta pro SisPode            → prepara e pede confirmação no botão
o que tem na pauta dessa semana?       → lista os itens
o que o PL 1234/2026 muda na lei?      → consulta a nota técnica salva
e quem é o relator?                    → continua no mesmo PL
```

- Quem interpreta a sua mensagem é a **sua** IA (a chave do `/config`), então
  isso só funciona com a chave configurada.
- Mensagem de voz é transcrita pelo seu provedor (Gemini e OpenAI aceitam
  áudio; quem usa Anthropic é transcrito pela chave padrão do bot) e o bot
  mostra o que entendeu antes de responder.
- Nada é gravado no SisPode sem você confirmar no botão — pedir "importa a
  pauta" por texto ou áudio só abre a confirmação.
- Os comandos (`/pauta`, `/importar`, `/perguntar`…) continuam funcionando e
  são instantâneos/grátis (não passam pela IA). No grupo, use comandos.

## 5. Boas práticas

- Não cole chaves de API no grupo. Se colar por engano, revogue a chave no
  site do provedor e gere outra.
- Prefira perguntar citando a proposição (`/perguntar PL 1234/2026 …`) — a
  resposta fica ancorada na nota e nos documentos daquela matéria.
- A IA **não substitui a nota técnica**: ela responde com base no que já foi
  produzido e sinaliza quando algo "não consta nos documentos".
