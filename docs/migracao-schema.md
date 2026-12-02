# Operações administrativas de dados

Este guia vale para as operações de **nível 2** descritas em [Implantação e operação](implantacao-convex-vercel.md#níveis-de-risco): exclusões, reescritas entre tabelas, mudanças de significado de um dado e alterações em auth, sessões ou Storage. Mudanças aditivas e conversões de nível 1 seguem só a release comum.

## Requisitos

- Destino explicitamente identificado e backup integral com Storage.
- Diretório privado fora do Git para ZIPs, planos, recibos e logs.
- Ensaio num deployment descartável restaurado do backup antes de qualquer aplicação em ambiente compartilhado.
- Conferência das exportações antes e depois: IDs, referências, versões, pareceres, componentes e arquivos.

Exportações podem conter credenciais e dados pessoais. Não publicar seus conteúdos em logs, issues ou Git.

## Ferramentas

`scripts/administration/` reúne o que é reutilizável entre operações, fora do runtime do navegador e das funções de negócio:

- `snapshot.ts` lê uma exportação Convex (ZIP), com tabelas, componentes e Storage.
- `canonical.ts` serializa e calcula fingerprints estáveis para comparar estados.
- `presence-lifecycle.ts` e `presence-runtime.ts` reconciliam o ciclo normal do componente de presença, que muda entre duas exportações sem relação com a operação.
- `cli-environment.ts` executa a CLI do Convex contra um destino isolado.

Uma conferência específica de uma operação (projeções, inventários, executores temporários) é escrita para ela e retirada do código ao final. O que foi usado permanece no histórico do Git.

## Dados efêmeros

A comparação de exportações precisa separar a mudança da operação do que muda sozinho:

- A autenticação continua renovando credenciais de sessões existentes durante a manutenção. Essas renovações são esperadas.
- O ciclo de presença é conferido somente nas tabelas e campos inventariados da versão instalada, preservando identidades e dados estáveis.

Uma divergência não coberta por uma prova explícita exige investigação, sem alterar os hashes de um plano já ensaiado.

## Verificação e recuperação

Uma falha de fingerprint, arquivo, schema ou referência bloqueia a reabertura. Não remover registros nem relaxar validações para aprovar o plano. Preservar o ZIP sem edição manual.

A recuperação integral usa dados e código correspondentes. Dados produzidos após a reabertura exigem conciliação antes de restaurar um backup.

Recibos, contagens e backups de uma operação concluída ficam na pasta privada da operação e na mensagem do commit que a publica, não nesta documentação. Não reaplicar planos ou executores de uma operação já concluída.

## Formatos antigos que permanecem nos dados

O schema, os contratos e o código aceitam somente o formato 7 de calendário (`schemaVersion: 7`), inclusive nos envios. As férias são datas vinculadas às atividades de férias, sem campo próprio. Uma data local tem o efeito na contagem em `effect` e as ofertas listadas em `offers`; o vínculo com a atividade fica em `activity` (`ActivityRef`), com uma forma por base de repetição: atividade única, ciclo da oferta (`term`), semestre de referência (`semester`) ou etapa (`offerId` e `position`, com ciclo e número). Toda oferta tem organização, e as etapas por ciclo ficam em `stages`. A marcação `internal` indica data interna (art. 18). `saveCalendar` recusa estado fora do formato 7 e `saveReview` exige o marcador `schemaVersion: 7`.

A migração do formato 5 para o 6 teve perda declarada: a organização das ofertas a classificar foi inferida pelos períodos do calendário, períodos sem oferta que os recebesse foram removidos, inclusões letivas fora dos períodos viraram registro sem efeito, e datas com abrangência não confirmada passaram a contar para todas as ofertas listadas. Para ela, a evidência não preserva o significado: o backup prévio é o registro do que havia.

Alguns valores antigos continuam válidos no formato atual:

- Uma data vinculada à reunião pedagógica de uma etapa (`pedagogical-meeting`), anterior à `consup-292-2027-v11`, permanece assim nos envios e nos calendários fora de edição. A atividade continua declarada (`mergedInto: 'council'`), então o vínculo é lido e conta como registro opcional. Em edição, a migração `mergePedagogicalMeetingLinks` moveu esses vínculos para o conselho da mesma etapa, e todo salvamento e nova versão de calendário vigente fazem o mesmo.
- Uma data vinculada à publicação dos editais do Processo Seletivo 2028 (`regular-admission-notice`), anterior à `consup-292-2027-v13`, permanece nos envios e nos calendários fora de edição. A atividade continua declarada (`retired`), então o vínculo é lido e não exige nada. Em edição, a migração `dropRetiredActivityLinks` (concluída em produção na release c149cd76) removeu essas datas, e todo salvamento e nova versão de calendário vigente fazem o mesmo.
- A causa municipal de prorrogação (`deadlineExtensionCause`) só prorrogava o prazo desse edital (Art. 3º, § 2º). Ela permanece nos envios e nas datas não editadas, sem efeito; editar a data a remove. O ajuste de prazo declarado pelo campus (`deadlineAdjustment`) saiu do formato, porque só existia nas datas que a migração removeu.
- Uma posição de etapa sem etapa correspondente na organização da oferta, inclusive as atribuídas pela migração, é um vínculo não gerado: fica em **Vínculo a conferir**, sem contar como atendimento, e volta a contar se a organização passar a gerá-la. Posições nunca são reinterpretadas.
- Os calendários que eram de teste antes do ciclo de vida guardam a marca em `label: 'Teste'`.
- O formato 7 converteu em férias escolares só as datas do campus aprovadas uma a uma; outras datas do campus com a categoria `ferias` continuam válidas e impedem o envio até serem corrigidas.
- Pareceres anteriores aos envios não têm `submissionId` e precisam ser salvos de novo no primeiro envio.
- Os envios seguem as migrações futuras de formato de `calendarContents`: salvo revogação declarada, a evidência preserva o significado, não os bytes.
- **Revogação declarada: documentos de referência.** Conteúdos, envios, pareceres e versões de parecer copiavam a lista de documentos de referência (`documentSnapshot`). Nenhuma tela a mostrava e a identidade da base já a ignorava. As migrações da release A da fase 4 de [Base e regras vigentes até a publicação](plans/base-viva-ate-publicacao.md) a apagaram (`migrateContentPublication`, `clearSubmissionDocuments`, `clearReviewDocuments` e `clearReviewVersionDocuments`, concluídas em produção na release 1d2b5481 e retiradas do código na release B, que tirou o campo do schema), inclusive da evidência dos envios e pareceres. O backup exportado antes dessa release guarda o que havia.
- O conteúdo do calendário guarda só o que o campus escreveu, sem cópia da base nem versão das regras. Um publicado guarda em `publication` os eventos, a revisão do catálogo e as regras congelados; os publicados antes dessa release receberam `publication` da cópia que o conteúdo guardava, com a versão das regras gravada nele ou, na falta dela, a que a política do ano resolve para as ofertas. A cópia da base nos envios continua como evidência.
- Em 2027 valem só as atividades declaradas pela política.
- As entradas do snapshot institucional listam as ofertas que alcançam em `offers`, resolvidas a partir de `modalities` do catálogo quando são copiadas; o snapshot não tem `modalities`.
