# Editais de transferência como datas comuns

A publicação dos editais de transferência, reingresso e portadores de diploma (Art. 11, VIII) passa a ser uma data como as outras, sem os campos de `notice`: situação da publicação, tipo, ano e período de ingresso e destino por oferta. Fica a exceção de data anterior ao ano do calendário (`acceptsPriorReference`), e a regra do inciso passa a ser derivada do vínculo da data (`beforePeriodStart`): em cada oferta, a data termina antes do início do período daquele ciclo. O tipo "Publicação de edital" das datas do campus sai. Política `consup-292-2027-v15`, `relaxes`: anunciada aos campi, sem invalidar pareceres.

## Migração

Nível 2: a situação da publicação não tem equivalente, e as datas do campus sem vínculo perdem o ano e o período de ingresso, que eram só informativos. O ano, o período e o destino das datas vinculadas vêm do vínculo.

- `dropNoticesFromContents` e `dropNoticesFromSubmissions` (`convex/migrations.ts`, em `pending`) retiram `notice` de toda data, em qualquer situação do calendário. O envio confere o `contentHash` antes e o recalcula depois. O conteúdo e o envio mudam da mesma forma, então um envio que correspondia ao conteúdo continua correspondendo.
- Os validadores de argumentos e de retorno já recusam `notice`. Só o schema de armazenamento aceita o formato antigo (`storedContentState` em `convex/validators.ts`).

### Inventário e ensaio (backup de 30/11/2026, release `555299fa`)

- 47 datas com `notice` em 24 conteúdos (14 rascunhos, 8 enviados, 1 em revisão e 1 na lixeira) e 46 datas em 17 envios.
- Ensaio de release com o código novo: os 32 calendários em edição salvam, sem falhas. Além de `rulesetVersion`, a única diferença é `events[].notice`, em 14 calendários. Nenhum precisa de devolução.
- Pendências, código anterior × novo, nos 45 calendários: saem 11 achados (4 de classificação, 4 de finalidade, 3 de destino) e entram 5 `admission-before-period`, em 4 calendários (2 rascunhos e 2 enviados). Todos os 5 são editais datados de setembro a novembro de 2027 para ingresso em 2028, que já eram barrados por finalidade ou destino. Nenhum calendário sem pendência passa a ter uma. A mensagem diz que esse edital vai no calendário do ano seguinte.
- Ensaio restaurado: o backup importado num backend local descartável recebeu o código desta release e as migrações. Elas concluíram (70 conteúdos e 21 envios processados), e as exportações antes e depois diferem só nos 24 conteúdos e 17 envios com `notice`, exatamente pela retirada do campo e pelo hash recalculado, além do registro das migrações no componente. Não sobrou `notice`; os 13 envios que coincidiam com o conteúdo continuam coincidindo. O schema da contração foi aceito sobre os dados migrados. Backend e exportações foram apagados depois.

## Passos

1. **Release com a migração** (este commit). `pnpm deploy:production` faz o backup, publica o schema alargado e conclui as migrações antes de promover o frontend. Sem janela de manutenção, por segundos: uma aba antiga que leia um calendário ainda não migrado recebe erro de validação; publicar um calendário em revisão falha com "conteúdo difere do envio" entre a migração dos conteúdos e a dos envios. Depois, uma aba aberta antes da release não salva um calendário cujas datas tinham os campos antigos até ser recarregada; nada se perde.
2. **Conferência.** `migrations:status` com as duas migrações `success`. Nenhuma data com `notice` numa nova exportação.
3. **Contração**, em qualquer release posterior. `contentFields` e `submissionFields` voltam a usar `contentState`. Saem `storedNotice`, `storedContentState`, as duas migrações e `withoutNotices`, `test/convex/notice-migration.test.ts` e este plano. O teste de `offers-storage.test.ts` sobre `pending` vazio continua valendo.
