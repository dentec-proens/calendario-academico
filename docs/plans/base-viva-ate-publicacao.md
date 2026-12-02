# Base e regras vigentes até a publicação

## Objetivo

O calendário guarda só o que o campus escreveu. Até a publicação, em qualquer situação (rascunho,
devolvido, enviado, em revisão, revisado), ele é avaliado contra a base institucional e as regras
vigentes. A publicação é o único ponto de congelamento: ali os eventos e as regras passam a fazer
parte do documento oficial. A devolução volta a ser um juízo do parecerista, ou a consequência de uma
pendência de conteúdo que só o campus corrige.

## Motivação (02/12/2026)

As regras mudaram com um calendário em revisão, e o sistema exigiu uma devolução ao campus, que não
tinha nada a corrigir: no reenvio, só o carimbo `rulesetVersion` seria regravado. O passo zero (abaixo)
tirou esse bloqueio para regras. Para eventos o atrito continua: um feriado corrigido no catálogo ainda
trava conclusão e publicação até uma devolução, mesmo quando a contagem do calendário continua
atendendo.

A cópia por calendário também não protege do que parecia proteger:

- Regras são código, com uma política por ano (`policyFor`), e nenhuma versão antiga é executável. Um
  calendário travado já era verificado com as regras de hoje.
- Um erro de digitação no catálogo não fica contido pela cópia. Só vira uma devolução.

## Decisões do usuário

1. Nenhuma norma, a Proens ou uma auditoria exige julgar o calendário pela regra do dia do envio. Vale
   a regra do ato, isto é, da aprovação e da publicação.
2. Se a base muda durante a revisão sem criar pendência, o campus não precisa saber.
3. O parecerista aceita ver o calendário mudar durante a revisão, com aviso e reconfirmação do
   parecer.
4. Um erro de catálogo descoberto num calendário vigente se corrige por nova versão, como hoje.

## Passo zero (feito)

- `inspect` (`src/domain/calendar/base.ts`): num calendário travado, só a mudança de eventos o torna
  incompatível. Regras novas, nunca.
- `conclusionBlock` recebe `contentIssues`, as pendências de conteúdo sob a base e as regras vigentes.
  Havendo pendência, pede a devolução e cita a primeira entre aspas, com a contagem.
  - Na prática, essa pendência só aparece depois do envio, porque o envio recusa calendário com
    pendência.
  - O parecer (`api.reviews.review`) expõe a mesma lista para a página.
- A publicação grava no conteúdo a versão das regras vigente na transação, aquela com que a prontidão
  rodou. Isso acontece depois de conferir o hash e sem mudar a versão do calendário.
- O ensaio da release marca como "a devolver" o calendário travado que tenha eventos mudados ou
  pendência sob as regras candidatas.

Efeitos conhecidos e aceitos:

- Depois da publicação, o hash do conteúdo de um vigente carimbado deixa de bater com o do envio.
  Nada confere esse hash após publicar. A fase 2 elimina a comparação por hash.
- A comparação entre envios de uma nova versão mostra o "Conjunto de regras" do envio publicado, que é
  a regra do envio, não a da aprovação (`diff.ts:256, 393`). A fase 4 resolve isso, porque a cópia da
  publicação passa a ser a referência.
- Se a regra muda com o calendário já revisado, a publicação recusa com "O parecer não corresponde ao
  envio revisado. Reabra a revisão". O resultado é correto, mas a mensagem não diz a causa (fase 1).

## Modelo alvo

| Situação                      | Eventos e regras avaliados | O que fica gravado                                     |
| ----------------------------- | -------------------------- | ------------------------------------------------------ |
| Rascunho, devolvido           | vigentes                   | conteúdo do campus                                     |
| Enviado, em revisão, revisado | vigentes                   | conteúdo do campus; o envio guarda uma cópia histórica |
| Vigente, arquivado            | congelados na publicação   | conteúdo do campus + `calendarPublications`            |

- **Envio.** É o registro imutável do que o campus mandou. Guarda a cópia da base daquele momento como
  evidência, para a comparação entre envios (`src/domain/calendar/diff.ts`), e nunca governa uma
  transição.
- **Parecer.** É o único controle de atualização. Ele carimba o envio, a versão do calendário, a
  identidade dos eventos aplicáveis e as regras.
  - Se um evento muda, o parecer fica desatualizado e o parecerista confirma a reavaliação, vendo o
    que mudou e o efeito nos dias letivos.
  - Se a regra muda, os critérios afetados reabrem (`reopenedCriteria`), como hoje.
- **Conclusão.** Exige parecer atual e completo e nenhuma pendência de conteúdo. Deixa de existir
  "base incompatível".
- **Publicação.** Numa única mutation, confere o conteúdo contra o envio, o parecer contra a base viva
  e a prontidão. Depois grava a cópia congelada: eventos aplicáveis, revisão do catálogo e regras. A
  transação serializável do Convex refaz tudo se o catálogo mudar no meio.
- **Vigente.** A prontidão e a identidade leem a cópia congelada, inclusive a versão das regras. Hoje
  `releaseReadiness` usa `policy.rulesetVersion(record.state)` (`readiness.ts:476-480`), a versão viva.
  Por isso um endurecimento posterior mostra o vigente com parecer desatualizado.

## Fases

Ordem: 1, 3, 2, 4, 5. A fase 3 não depende da 2 e tira a necessidade de calcular a identidade antiga
antes de a fase 4 apagar `documentSnapshot`. Cada fase é publicável sozinha e mantém os testes verdes.
Só a fase 4 migra dados, seguindo `docs/migracao-schema.md` (ampliar, migrar, estreitar), com ensaio
restaurado em backend local.

### Fase 1: avaliação ao vivo dos travados (feita)

Na execução, três itens mudaram em relação ao plano, como registrado em cada um. A publicação
também passou a congelar a base viva (eventos, revisão do catálogo e regras), e não só as regras.
A formatação das mudanças (`eventChangeItems`, `teachingDayEffects`) foi para
`src/domain/calendar/base-changes.ts`, usada pelo editor e pelo parecer (`baseChanges`).

Servidor:

- `convex/calendars/record.ts`: `assessed` usa os eventos vigentes sempre que o calendário não está
  publicado. A divisão passa a ser publicado ou não publicado, e não mais em edição ou travado.
- `inspect` perde `editing` e `compatible`. Fica só o diff de eventos e regras, que alimenta os avisos
  e a reavaliação.
- `readiness.ts`: saem `referenceIsCurrent`, `lockedBaseIssue` e o campo `locked`. O
  `baseOutdatedIssue` já é código morto, porque em edição `compatible` é sempre verdadeiro.
- Vigente: a prontidão usa a versão das regras congelada, e não `policy.rulesetVersion(state)`.
- `conclusionBlock` perde `baseCompatible`. A conclusão e a publicação (`transitions.ts`) perdem o 409
  "A base institucional mudou depois do envio".
- A publicação que recusa por parecer desatualizado diz a causa: regras novas, eventos mudados ou
  conteúdo alterado.
- `confirmReassessment` (`convex/reviews/stamp.ts`): a confirmação passa a ser o caminho normal para
  eventos mudados. Sai o comentário "an incompatible base still asks for a return".
- `saveReview` recusa por identidade da base (`convex/reviews.ts:~322`) antes de guardar o trabalho.
  **Sem mudança:** a identidade de um calendário travado já era calculada com a base viva, então essa
  recusa e o aviso "mudou em outra sessão", que preserva o rascunho, já valiam e continuam iguais. A
  fase 1 não a torna mais frequente: só uma edição do catálogo a provoca.
- Fila de pareceres (`convex/reviews/model.ts:48-53`): **adiado.** Marcar o parecer que os eventos
  desatualizaram exige a identidade da base de cada linha, o que significa ler o catálogo e o conteúdo
  de cada calendário a cada atualização da consulta reativa. Em vez disso, o `catalogueImpact` mostra
  à ADMIN, no ato da mudança, quantos calendários em revisão ela alcança, e a publicação recusa
  dizendo a causa.
- `catalogueImpact` (`convex/catalogue.ts`) conta também os enviados, em revisão e revisados,
  separados dos em edição, para a ADMIN ver quem será reavaliado.
- Ensaio da release (`rehearsal.ts`): o calendário travado é "a devolver" só por pendência de conteúdo.
  Eventos mudados viram "a reavaliar".

Interface:

- Editor: `CalendarEditorProvider.tsx:133-135` e `CalendarEditorLayout.tsx:82-85` escolhem
  `institutionalSnapshot` quando o calendário está travado. Passam a ler sempre `institutionalEvents`,
  que no publicado já é a cópia congelada. Sem isso, o campus veria um calendário e o servidor avaliaria
  outro.
- Página do parecer: o aviso de reavaliação mostra o diff de eventos com o efeito nos dias letivos,
  reaproveitando a lógica de `BaseChangesNotice`.
- Devolução por pendência de conteúdo: o diálogo de devolver já vem com a nota preenchida com as
  pendências, porque o `return` exige nota ou critério (`transitions.ts:230`).
- Impressão de calendário não publicado: **descartado.** As marcas de situação (`printMark`) já dizem
  "sem validade" do rascunho ao em revisão, e "aguardando publicação" no revisado.

### Fase 3: identidade só de eventos no parecer (feita)

Feita com estes desvios do texto abaixo:

- Em produção, 25 de 67 conteúdos têm `documentSnapshot` com documentos, e dois pareceres foram
  carimbados com uma identidade que os incluía. Os dois já estavam desatualizados (envio anterior e
  regras v13). Não houve migração: a identidade nova (`base-v3:`) mantém `documents: []` no hash, e
  os dois pareceres pedem "Confirmo que reavaliei", como já pediam. Todo parecer tem `baseIdentity`.
- `documentSnapshot` e `catalogueRevision` continuam gravados por `currentStamps` e no DTO do
  parecer, porque o schema os exige. Saem na fase 4, com o estreitamento do schema.
- Os oráculos congelados passam a comparar só o hash da identidade; o de v3, imutável, continua
  igual, e só o caso com documentos do oráculo gravado mudou de hash.

- `reviewIsCurrent` compara a identidade sem o prefixo, como `reviewStampsCurrent` já faz com
  `identityContent` (`base.ts:~150`). As regras ficam só em `review.rulesetVersion`.
- No cálculo da identidade, fixar `documents: []`. Hoje os únicos escritores gravam `[]` ou copiam da
  origem (`convex/calendars.ts:202, 525`). **Antes, conferir em produção** que todo `documentSnapshot`
  está vazio. Se estiver, nenhuma identidade gravada muda, e esta fase não precisa de migração.
- Sai o fallback por `catalogueRevision` em `reviewStampsCurrent` e `reviewIsCurrent`, que servia a
  pareceres sem identidade. Também é preciso conferir em produção que nenhum parecer está sem
  `baseIdentity`.
- `documentSnapshot` sai de `currentStamps` e do DTO do parecer.

### Fase 2: salvamento e envio sem cópia governante (feita)

Na execução, cinco pontos mudaram em relação ao plano ou o detalharam:

- O salvamento mantém o carimbo de regras que já estava gravado, como mantém as cópias da base, em
  vez de apagá-lo. Assim o ensaio da release não acusa diferença em calendários sem mudança. Para
  nenhum leitor depender desse valor velho, o `state` entregue pelo servidor (`record.ts`) traz a versão
  das regras que avalia o calendário: a vigente até a publicação, a congelada depois. Isso também mantém
  certa a marca "Conjunto de regras" da comparação com a devolução.
- `prepared.unchanged` continua no servidor, agora sem o carimbo, porque é ele que decide se a versão
  sobe. Saem o `unchanged` e o `base` do resultado do salvamento só no cliente. O servidor continua
  devolvendo os dois e aceitando `catalogueRevision` no corpo, como opcional e ignorado, para as abas
  abertas antes desta release não falharem.
- O aviso de regras não compara mais o carimbo gravado: anuncia as versões adotadas depois do último
  salvamento (`updatedAt`), o mesmo critério que já valia para calendário sem carimbo
  (`announcedRuleChanges`). Uma versão adotada no mesmo dia do salvamento não é anunciada.
- `baseChanges` do parecer compara a base vigente com a cópia do envio atual (`changesSinceSubmission`,
  em `base-changes.ts`). O ensaio da release faz o mesmo para decidir "a reavaliar", lendo
  `calendarSubmissions`; o conteúdo só serve de reserva, e nos calendários enviados antes desta release
  ele guarda a mesma cópia.
- A página do parecer deixa de mandar `baseIdentity` no envio, como o editor.

- O salvamento deixa de gravar `institutionalSnapshot`, `catalogueRevision` e `state.rulesetVersion`
  no conteúdo. A versão sobe só quando o conteúdo do campus muda, e `recordCurrentBase` sai.
  - Na sessão do editor (`editor-session.ts`), saem os usos de `catalogueRevision` e
    `institutionalSnapshot`, `prepared.unchanged`, `baseChanged`, `saveResult.base` e
    `expectedRehearsalChanges` do ensaio.
  - `rulesetVersion` continua no corpo do salvamento: a recusa "O conjunto de regras mudou"
    (`convex/calendars.ts:225-229`) já compara a versão calculada no cliente (`normalize.ts:207`).
    O campo só sai do armazenamento.
- O envio deixa de recusar por identidade da base ("mudou enquanto você preenchia") e recusa só por
  pendência, avaliada com a base viva. O envio grava a cópia histórica só em `calendarSubmissions`.
- A publicação compara `content.state` com `submission.state` por `equalValues`, ambos sem
  `rulesetVersion`. `contentHash` vira campo legado do envio: sem recálculo e sem janela entre o código
  novo e a migração.
- `BaseChangesNotice`: sai a parte de eventos e fica a de regras. Comparar eventos com o último envio
  deixaria o aviso permanente no devolvido, porque salvar não encerra mais a diferença. Também duplicaria
  a comparação entre envios, que já mostra eventos e dias letivos. Num rascunho sem envio, não há
  referência. O que mudar na base aparece como pendência comum.

### Fase 4: cópia congelada só na publicação

Revisada pelo Fable em 2026-12-02. Em vez da tabela `calendarPublications`, um campo opcional em
`calendarContents`: `publication: { events, catalogueRevision, rulesetVersion }`, com os campos
internos obrigatórios, gravado só pela publicação e nunca apagado. Uma tabela também não garantiria
que todo publicado tem linha; o campo evita índice, leitura extra e escrita em duas tabelas, e
`loadRecord` já carrega o conteúdo. Data, autor e envio publicado continuam em `calendars`.

Contagens no backup de 2026-12-02 (release a070d878): nenhum calendário em análise sem
`currentSubmissionId`; um publicado, com `state.rulesetVersion` e cópia de eventos; 24 rascunhos
removidos; `documentSnapshot` não vazio em 25 conteúdos, 15 envios, 2 pareceres e 6 versões de
parecer, sem tela que o mostre.

É uma operação de nível 2: reescreve a cópia dos publicados e apaga valores sem equivalente. Os
documentos saem também da evidência dos envios e pareceres (revogação declarada; o backup guarda o que
havia). Sem manutenção: cada lote é transacional, a publicação nova já grava `publication` e a
migração não reescreve o que já tem; o salvamento de um rascunho migrado não traz o carimbo de volta.

**Release A (alargar e migrar), publicada em 1d2b5481 (2026-12-02).** O ensaio sobre o backup
restaurado num backend local e a conferência das exportações de produção antes e depois não acharam
divergências: mudaram só 67 conteúdos, 25 envios, 4 pareceres e 77 versões de parecer, como
esperado, e o schema estreito da release B foi aceito sobre os dados migrados. O recibo está na pasta
privada da release. Desvios e detalhes da execução:

- `documentSnapshot` saiu de `reviewFields` e `submissionFields` (validadores compartilhados com os
  contratos) e ficou opcional só no schema de cada tabela, como `legacyDocumentSnapshot`. Sem uso
  depois disso, `documentMetadata` e `documentDto` (`convex/documents/model.ts`) já saíram nesta
  release, e não na B.
- `inspectBase` calcula só a identidade e o snapshot da base viva (`baseIdentity`, agora exportada
  do domínio): nenhum chamador lia o resto de `inspectCalendar`.
- `frozenBase` recusa com 500 um publicado sem `publication` e sem a cópia antiga.
- O DTO do calendário repete a base efetiva em `institutionalSnapshot` e `catalogueRevision`;
  `calendarRecordDates` os descarta no cliente novo.
- O ensaio trata calendário em análise sem envio atual como falha ("Calendário em análise sem o
  envio atual."), e não como sem efeito: o backend recusaria concluir e publicar, qualquer que fosse
  a release. Em produção não há nenhum.
- A migração do conteúdo trata como não publicado um conteúdo cujo calendário não existe: só limpa.
- `reviewHistory` passou a tirar também `processNumber`, como `reviewDto` e `reviewRevision` já
  faziam; antes, uma versão de parecer com o campo recusaria a resposta até `clearReviewProcess`
  terminar.
- `contentHash` mantém o valor: só o tipo mudou, e um envio novo, sem documentos, não tem a chave.
- Não houve `dryRun` contra backend local; a migração roda nos testes pelo componente real
  (`migrations.start` no convex-test), sobre conteúdos, envios, pareceres e versões no formato antigo.

- Schema: `institutionalSnapshot`, `catalogueRevision` e `documentSnapshot` do conteúdo ficam
  opcionais; entra `publication` opcional. `documentSnapshot` de envios, pareceres e versões de parecer
  fica opcional.
- Ninguém mais grava os campos antigos nem `state.rulesetVersion` no conteúdo: criação, nova versão
  (que deixa de copiar a base da origem), envio, carimbos e salvamento do parecer. A publicação grava
  `publication`.
- `frozenBase` lê `publication` e, só até o fim da migração, os campos antigos. `inspectBase` deixa de
  ler o conteúdo. O ensaio deixa de usar o conteúdo como reserva do envio.
- O DTO do calendário continua mandando `institutionalSnapshot` e `catalogueRevision`, com a base
  efetiva, para abas antigas; o cliente novo não os lê. `documentSnapshot` sai dos DTOs.
- Migrações, depois das já pendentes: conteúdo (publicado ganha `publication` a partir da cópia
  antiga, com a versão das regras calculada se faltar; publicado sem cópia é erro; todos perdem os
  campos antigos e o carimbo), envios, pareceres e, por último, versões de parecer.
- Ensaio com o backup restaurado num backend local, conferência das exportações antes e depois, e
  `rehearseBackup` sobre a exportação migrada.

**Release B (estreitar), publicada em 5f2a8920 (2026-12-02).** O schema estreito foi aceito na validação do deploy; o ensaio do backup anterior não achou falhas nem diferenças de formato.

- Schema sem os campos antigos; o `state` do conteúdo deixa de aceitar `rulesetVersion`, que continua
  no envio (validadores separados).
- `frozenBase` falha sem `publication`. Saem a reserva, a preservação do carimbo em `prepare-save`, o
  validador e o DTO de documentos e as migrações de `pending`.

Desvios e detalhes da implementação:

- `offerCalendarContent` deixou de levar `rulesetVersion`: é a definição do que o campus escreveu, e
  criação, salvamento e ensaio não precisam mais tirar o carimbo um a um.
- `contentHash` continua aceitando `documentSnapshot` opcional, para que o hash dos envios antigos,
  que incluía a lista, se reproduza; um envio novo não tem a chave.
- A publicação compara o `state` do conteúdo com o do envio sem `rulesetVersion`, que só o envio
  guarda.
- As migrações da release A saíram do código: o schema estreito, aceito no deploy, é a prova de que
  terminaram.
- Numa release ainda posterior, `institutionalSnapshot` e `catalogueRevision` saem do DTO do
  calendário, quando não houver mais abas de antes da release A.
- Fica para depois: a tabela `documents` e sua referência em `auditTarget`, e o `contentHash` legado.

### Fase 5: documentação, feita

- Reescrever "Compatibilidade da base institucional" em `docs/arquitetura-convex.md` com o modelo
  alvo.
- Atualizar `docs/uso.md` (parecerista e ADMIN) e `docs/implantacao-convex-vercel.md` (ensaio da
  release).

## O que sai do código

- Em `inspect`: `compatible` e o parâmetro `editing` (fase 1, feito).
- Em `readiness.ts`: `referenceIsCurrent`, `lockedBaseIssue` e `baseOutdatedIssue` (fase 1, feito).
- `baseCompatible`, no contrato, na consulta e na página (fase 1, feito).
- `recordCurrentBase`.
- O 409 de identidade no envio.
- O prefixo `base-v2` e o fallback por `catalogueRevision` nos carimbos (fase 3, feito).
- `documentSnapshot` (fora da identidade e do domínio na fase 3; dos carimbos, envios e DTOs na
  release A da fase 4; do schema na release B).
- A comparação por `contentHash`.
- A parte de eventos de `BaseChangesNotice`.
- A escolha de `institutionalSnapshot` por situação, no servidor e no editor.

## Riscos e respostas

- **Erro no catálogo alcança calendários em revisão.** O `catalogueImpact` mostra o alcance antes de
  salvar, e o parecer afetado pede reconfirmação e aparece marcado na fila. Publicar depois do erro o
  congela. A responsabilidade é da ADMIN, como hoje para a nova versão de um vigente.
- **O campus não viu a base com que o calendário será publicado.** Aceito pela decisão 2. Se a base
  nova criar pendência, a conclusão é recusada e a devolução explica por quê.
- **O parecerista perde trabalho quando a base muda enquanto escreve.** A fase 1 garante, com teste,
  que o salvamento guarda o parecer com os carimbos antigos.
- **Concorrência entre catálogo e publicação.** A publicação lê a base, confere o parecer e congela na
  mesma mutation, que o Convex reexecuta se houver conflito.

## Verificação

- **Domínio:** `inspect` sem `compatible`. Prontidão sem pendência de base. Identidade só de eventos.
  `conclusionBlock` sem base. Vigente avaliado pela regra congelada.
- **Convex:**
  - Um evento mudado em revisão desatualiza o parecer. O parecerista reavalia, e a conclusão e a
    publicação passam sem devolução.
  - Um evento que cria pendência faz a conclusão ser recusada, pedindo devolução.
  - A publicação grava `publication` no conteúdo, e uma mudança posterior no catálogo não altera o
    vigente.
  - O envio não é recusado por uma base que não cria pendência.
  - O parecer salvo durante uma mudança de base não se perde.
- **Produção, antes das fases 3 e 4:** contar os `documentSnapshot` não vazios e os pareceres sem
  `baseIdentity`.
- **Migração da fase 4:** ensaio restaurado em backend local.
- **Interface:**
  - O editor de um calendário travado mostra a base viva.
  - O parecer mostra o aviso de reavaliação com o diff de eventos.
  - O diálogo de devolver vem com a nota preenchida.
  - A fila marca o parecer revisado que ficou desatualizado.
