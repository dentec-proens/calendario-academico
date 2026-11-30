# Edital de transferência sem ciclo

A publicação dos editais de transferência, reingresso e portadores de diploma (Art. 11, VIII) passa a ser uma atividade única do calendário (`repeat: 'once'`), na política de 2027 e no catálogo operacional. Ela deixa de ter uma linha por ciclo (ano letivo, 1º e 2º semestre) e de ser conferida contra o início do período (`beforePeriodStart`, `admission-before-period`, aviso "Data a revisar" do formulário). Fica a data anterior ao ano do calendário (`acceptsPriorReference`). Política `consup-292-2027-v16`, `relaxes`: anunciada aos campi, sem invalidar pareceres.

## Migração

Nível 2: o ciclo do vínculo sai sem equivalente. O nome da data continua dizendo a que semestre o edital se refere, quando o campus o escreveu.

- O schema não muda: `activityRef` em `convex/validators.ts` já aceita o vínculo sem ciclo.
- Até a contração, a leitura converte o vínculo antigo (`withoutNoticeCycle`, `src/domain/calendar/activities/notice-cycle.ts`, chamado por `readActivityDates`). Assim, o código novo lê dados ainda não migrados, e o ensaio de release salva os calendários em edição.
- `dropNoticeCyclesFromContents` e `dropNoticeCyclesFromSubmissions` (`convex/migrations.ts`, em `pending`) tiram o ciclo do vínculo em toda data, em qualquer situação do calendário. O envio confere o `contentHash` antes e o recalcula depois. O conteúdo e o envio mudam da mesma forma, então um envio que correspondia ao conteúdo continua correspondendo.

### Inventário (backup de 30/11/2026, release `cfca3376`)

- 46 datas em 27 conteúdos de 2027 (18 do ano letivo, 13 do 1º semestre, 15 do 2º) e 33 datas em 16 envios.
- 13 conteúdos têm mais de um edital (um por semestre). Depois da migração, eles são datas da mesma atividade.

## Passos

1. **Release com a migração** (este commit). `pnpm deploy:production` faz o backup e o ensaio, publica o código e conclui as migrações antes de promover o frontend. Por segundos, publicar um calendário em revisão falha com "conteúdo difere do envio" entre a migração dos conteúdos e a dos envios. Uma aba aberta antes da release mostra as linhas antigas até ser recarregada.
2. **Conferência.** `migrations:status` com as duas migrações `success`. Uma nova exportação não tem nenhum vínculo `admission-notice` com `term`.
3. **Contração**, em qualquer release posterior. Saem `notice-cycle.ts` e a chamada em `readActivityDates`, as duas migrações e `withoutNoticeCycles`, `test/convex/notice-cycle-migration.test.ts` e este plano.
