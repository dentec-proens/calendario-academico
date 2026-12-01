# Calendários só de anos com norma

O sistema cria calendários só para os anos com norma configurada, hoje 2027 (`calendarYears` em `src/domain/policies/registry.ts`). A criação de calendário e a base institucional recusam os demais anos (`assertCalendarYear`). Um ano novo será um módulo novo, copiado do anterior (docs/desenvolvimento.md).

Saem o modo de anos sem norma e tudo o que só ele usava:

- a política de reserva (`unconfigured.ts`) e a lista operacional sem datas (`operational-checklist.ts`);
- os itens do parecer SEI 3959640 (2026) como modelo de revisão, o modo de evidência por busca de nomes e o aviso de parecer de outro ano (`sameYear`);
- as notas por tipo de oferta (`whenAllOffers`), usadas só por esse parecer;
- a escolha de ano e o campo "Outro" no formulário de criação, e a reserva de um ano entre 7000 e 8999 no E2E, que passa a usar o campus próprio da execução;
- os casos de 2026 e 2028 das amostras de teste e o arquivo de catálogos da release A.

## Migração

Nível 2: apaga documentos sem equivalente.

- `purgeOperationalDrafts` (`convex/migrations.ts`) apaga de vez três rascunhos de 2027 e seus conteúdos, lixeira incluída. Eram os únicos documentos com vínculos que só a lista operacional declarava. A administração decidiu apagá-los porque não serão usados. A migração para se algum deles foi enviado ou recebeu parecer depois do inventário. A auditoria fica: registra quem fez o quê, não guarda vínculo e já lê um calendário que não existe mais.
- `dropRevisionsWithoutNorm` apaga os contadores de revisão da base de anos sem norma.
- Até a contração, `src/domain/calendar/activities/pending-purge.ts` mantém declarados os cinco vínculos desses rascunhos, para que eles continuem legíveis até serem apagados.

### Inventário (exportação de produção de 01/12/2026)

- 70 calendários, 24 envios e 34 datas da base institucional, todos de 2027.
- 3 rascunhos com 21 datas vinculadas a `teaching-plan` por ciclo e a `enrolment`, `adjustment` e `withdrawal` por semestre: Curitiba (`jd7e7wkf8ne8r578yq0pggt87h8h157d`), Ivaiporã (`jd7d4btmynp6qb8khd5045fr658gtdbs`, já na lixeira) e Cascavel (`jd70qxdfjbn19xc2pkqpf0h6h18gtbvz`). Nenhum envio tem esses vínculos.
- 1 contador de revisão da base do ano 2099, resto de teste.

## Passos

1. **Release com a migração.** `pnpm deploy:production` faz o backup e o ensaio, publica o código e conclui as migrações antes de promover o frontend.
2. **Conferência.** `migrations:status` com as duas migrações `success`. Uma nova exportação não tem os três calendários nem os seus conteúdos, nem contador de revisão fora de 2027.
3. **Contração**, em qualquer release posterior. Saem `pending-purge.ts` e seus pares em `test/helpers/released-activities.ts`, as duas migrações e `test/convex/operational-drafts-migration.test.ts`, os testes e as amostras que ainda guardam esses vínculos, e este plano.
