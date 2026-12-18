# Regras da aplicação

Este guia registra as regras de negócio e as decisões que o código sozinho não explica. A interface (nomes de botões, posição dos controles, textos de apoio) fica no código e nos testes de navegador, não aqui.

## Perfis e acesso

- **ADMIN**: todos os campi, contas, base institucional, revisão e publicação.
- **CAMPUS**: cria, altera, exporta, exclui e restaura calendários da unidade autorizada; consulta a base. Exige uma unidade ativa.
  - Consulta, só para leitura, os calendários de outros campi em qualquer situação fora da lixeira: conteúdo, pendências de conteúdo e base e a situação. Não vê quem os criou ou alterou, o histórico, os envios, as devoluções nem o parecer, e não copia datas deles.
- **PARECERISTA**: consulta calendários e a situação de cobertura de todos os campi e as referências, registra revisões, pareceres e o processo SEI do campus no ano (enquanto não houver calendário publicado); não altera calendários, base, fluxo manual nem contas.
- **Fluxo manual (SEI)**: a ADMIN pode marcar um campus, por ano de referência, como tramitação manual (100% pelo SEI), com observação opcional. É um registro gerencial de acompanhamento (visível também aos pareceristas), independente do processo SEI do campus no ano, e não bloqueia o acesso nem o envio no sistema. A lista de campi é mantida no código e sincronizada via `campuses.syncCampuses`, sem cadastro manual pela interface.
- A autorização é sempre conferida no backend. Quem só consulta vê os detalhes com as ações de alteração desabilitadas.
- Trocar o perfil de uma conta preserva a senha, fica registrado e encerra as sessões do usuário. Não é possível retirar o perfil do último ADMIN ativo.
- O login pelo Google está desabilitado de propósito até segundo aviso; o acesso é por e-mail e senha ([Acesso e contas](recuperacao-de-senha.md)).
- A busca de **Contas e acessos** não vai para a URL, para manter nome e e-mail fora do histórico e dos registros.

## Ciclo de vida

| Situação             | Quem edita | Regra                                                                                        |
| -------------------- | ---------- | -------------------------------------------------------------------------------------------- |
| Rascunho             | campus     | Ilimitados; um rascunho nunca enviado não tem validade.                                      |
| Enviado para análise | ninguém    | O campus pode recolher o envio.                                                              |
| Em revisão           | ninguém    | O primeiro parecer salvo do envio move para esta situação.                                   |
| Devolvido ao campus  | campus     | Mostra adequações necessárias, solicitações de esclarecimento e mensagem do parecerista.     |
| Revisado             | ninguém    | Revisão concluída; conclusão do parecer e processo SEI seguem editáveis antes da publicação. |
| Vigente              | ninguém    | Publicado pela ADMIN com processo SEI (00000.000000/0000-00).                                |
| Arquivado            | ninguém    | Substituído ou arquivado pela ADMIN; só consulta.                                            |

- **Envio bloqueado** enquanto houver qualquer pendência de conteúdo (decisão de 12/11/2026), inclusive no reenvio de um devolvido, e quando há campos não aplicados. O servidor confere sobre a base e as regras vigentes, que o envio grava como registro; uma mudança na base que não deixa pendência não impede o envio.
- Cada verificação declara quem a resolve (`src/domain/calendar/checks.ts`): o **campus** corrige ou declara; a **base** (base institucional ou erro do sistema) pede a administração; a **DENTEC/PROENS** julga no critério do parecer, sem impedir o envio (instrução de revisão, ano letivo fora da referência); o resto só informa. Só o que o campus ou a base resolvem impede o envio; a publicação espera, além disso, todos os critérios avaliados.
- Sem mínimo de dias a verificar (oferta fora da norma), a falta de mínimo é aviso, não pendência.
- Calendários do mesmo campus e ano são independentes, quaisquer que sejam as ofertas: o campus os organiza como quiser (por regime de etapas, nível, turno ou num só), e vários podem estar em análise e vigentes ao mesmo tempo.
- Publicar substitui (arquiva, com **Substituído por …**) a origem de uma nova versão, se ela ainda estiver vigente. Cada outro vigente do campus e ano é decidido pela ADMIN no diálogo de publicar, sem resposta pré-marcada: **Substituído por este** ou **Continua vigente**. Uma escolha que deixou de ser vigente recusa a publicação.
- **Restabelecer** um arquivado é recusado se o calendário que o substituiu (ou o seguinte na cadeia) ou uma nova versão dele estiver vigente.
- **Despublicar** (exclusivo da ADMIN) retorna um vigente para **Revisado** mediante motivo obrigatório, registrado na auditoria e no envio. Descongela a base do calendário (que volta a seguir a base e as regras vigentes até nova publicação) e limpa os dados de publicação, mantendo o processo SEI informado. É recusado se já existir uma nova versão derivada desse calendário; calendários arquivados pela publicação anterior continuam arquivados e podem ser restabelecidos manualmente.
- O nome do calendário (ano e campus fixos, mais um complemento) não faz parte do envio nem do parecer: o campus o muda só em edição; a ADMIN, em qualquer situação, com registro no histórico.
- O processo SEI (00000.000000/0000-00) é único por **campus e ano** (relação 1:1, compartilhado por todos os calendários do campus naquele ano e também pelo acompanhamento em fluxo manual), fora do envio e do parecer: não é exigido para enviar e mudá-lo não pede reenvio nem reavaliação. O campus o informa na criação ou no editor do calendário; os pareceristas, na tela de Campi ou enquanto um calendário está em análise; a ADMIN, em qualquer situação. A publicação o exige; depois que algum calendário do campus no ano é publicado, só a ADMIN o corrige, sem poder esvaziá-lo. Cada mudança fica no histórico.
- O complemento do nome é obrigatório e distinto entre os calendários não arquivados do mesmo campus e ano (sem diferenciar maiúsculas e acentos), exceto entre uma nova versão e a origem dela. É pedido na criação (inclusive na criação a partir de cópia) e conferido ao criar, renomear, enviar, publicar e restabelecer; o editor mostra a falta como pendência, ao lado dos cursos. Calendários antigos sem complemento continuam válidos até o próximo envio ou publicação.
- Vigente nunca é editado no lugar: **Nova versão** cria um rascunho com o conteúdo dele, sem o parecer, que segue a base e as regras vigentes como qualquer rascunho; o original segue vigente até a nova versão ser publicada.
- Só rascunhos e devolvidos vão para a lixeira. Excluir um devolvido o torna rascunho; restaurar sempre devolve um rascunho. Não há descarte físico automático.
- Identificação (cursos, turmas, turnos) e complemento do nome (até 120 caracteres) são editáveis em rascunho e devolvido e não alteram a versão do conteúdo. Campus e ano são fixos no nome.

## Ofertas e organização

- Até doze ofertas por calendário, inclusive várias do mesmo tipo com nomes distintos; períodos e etapas de cada oferta são independentes.
- O tipo de uma oferta salva não muda; nome, modo e base da organização podem mudar sem alterar as exigências normativas.
- Etapas: duas, três ou quatro no ano (anual); uma ou duas por semestre (semestral). Datas sempre manuais, sem sugestão nem redistribuição automática.
- Períodos e etapas de uma oferta são aplicados juntos. Etapas não podem sair do período do ciclo, atravessar o intervalo entre semestres nem se sobrepor; o Convex revalida antes de gravar.
- Incluir uma oferta não faz as datas existentes passarem a abrangê-la.
- Remover oferta: só em rascunho e enquanto houver outra oferta. Remove as datas e etapas exclusivas dela; datas de várias ofertas conservam as demais. Um devolvido conserva as ofertas do envio.
- Períodos compartilhados antigos são separados ao aplicar a organização de uma oferta, preservando as datas das outras.
- A referência da norma do ano (ex.: 1 fev a 17 dez, início até 15 fev em 2027) só orienta; não preenche datas.

## Contagem de dias letivos

- Datas civis, intervalos inclusivos, escopo por oferta; nenhum dia conta duas vezes.
- Cada data tem efeito: incluir dias, excluir dias ou só registrar. A cor/categoria não define o efeito.
- Exclusão prevalece sobre inclusão na mesma data e gera conflito para conferência.
- Metas automáticas em 2027: 200 dias anuais e 100 por período semestral, exceto Pós-graduação. Outros anos e ofertas sem meta não recebem conformidade presumida. Atingir a meta não comprova carga horária nem atendimento integral à norma.
- A contagem usa só o estado aplicado; campos em preenchimento não entram.
- Alterar feriados, sábados ou a semana letiva atualiza a contagem sem mexer nas datas das etapas.

## Sábados letivos

- Um sábado é selecionável quando ao menos uma oferta tem período letivo nele.
- Cada data grava só as ofertas marcadas que têm período nela, para que completar uma oferta não some dias às demais. Uma data que não alcançaria nenhuma oferta marcada impede a inclusão.
- Uma oferta que já tem outra inclusão na data fica indisponível.
- Sábados nunca são incluídos automaticamente para completar metas.

## Férias

- Os dias de férias nunca contam como letivos; efeito e categoria não são escolhidos. Datas de férias só existem no passo Férias.
- **Escolares**: sem número fixo de períodos; exige presença em cada oferta. O nome pode mudar (ex.: “Recesso escolar”) e atende ao mesmo item.
- **Docentes**: únicas para o campus, alcançam todas as ofertas, inclusive as adicionadas depois. Na norma de 2027 somam exatamente 45 dias no ano. Coincidência com as escolares é orientação; parcial é válida. Copiar os períodos das escolares não cria ligação.
- Um período fica dentro do ano do calendário: férias que continuam terminam em 31/12, e o restante vai para o calendário do ano seguinte. A impressão não apresenta 31/12 como fim nesse caso.
- Escolar e docente com as mesmas datas, nome padrão e todas as ofertas saem em uma só linha impressa; continuam sendo dois registros.

## Atividades e datas

- Uma data só atende as ofertas que lista explicitamente; uma data vinculada conta como atendimento para todas elas.
- Cada atividade conta uma pendência, mesmo que falte em várias ofertas; estrutura e dias letivos contam por item. Atividade com aplicação a confirmar é aviso, não pendência.
- Exigência por regra local (ex.: matrícula de ingressantes) vale só para a oferta e o ciclo escolhidos; sem configuração não há exigência automática.
- Atividades com carga horária somam as horas das datas, por oferta quando as ofertas diferem.
- **Ordem entre atividades** (2027): o fechamento e a entrega dos diários de classe (Art. 11, XI) não podem terminar antes do prazo de lançamento dos resultados finais do mesmo ciclo (Art. 11, X) nas ofertas abrangidas pela norma. Com várias datas no ciclo (por exemplo, turmas concluintes e demais turmas), nenhuma data dos diários pode terminar antes do primeiro término dos resultados finais, e ao menos uma data dos diários precisa terminar a partir do último término dos resultados finais. A violação impede o envio e a publicação, mas permite salvar o rascunho.
- **Vínculo a conferir**: datas cujo vínculo gravado não conta como atendimento (atividade não gerada pela organização atual, etapa duplicada, etapas fora de sequência, fora do período do ciclo).
  - O vínculo nunca é apagado nem trocado por gravação, edição ou mudança de organização. Mudanças de organização nunca são recusadas por datas gravadas; a prévia lista o que irá para **Vínculo a conferir**.
  - Etapas gravadas nunca são renumeradas: conservam a posição e voltam a contar quando a organização voltar a tê-la.
  - **Corrigir atividade vinculada** troca a atividade da data inteira por uma da organização atual que abranja todas as ofertas da data; não remove o vínculo nem divide a data. Uma etapa só vai para posição livre que caiba no período.
  - Enquanto houver datas nessa situação, o calendário não pode ser publicado; um Revisado precisa ser devolvido, corrigido e revisado de novo. Um Vigente não muda.
- **Observâncias ajustáveis** (2027): Dia do Professor ajustável de acordo com a organização do campus, como diz a Resolução (o formulário mostra esse texto; o sistema só recusa datas fora do segundo semestre); Dia do Servidor em 28 ou 29/10. Escolher explicitamente uma data mantém a escolha mesmo se coincidir com a referência; restaurar faz seguir a base. Transferir o Servidor para 29/10 não remove recesso existente nessa data.
- **Data interna (art. 18)**: só para datas do campus sem efeito na contagem e nas categorias comemorativa, evento, outro evento institucional ou prazo. Fica fora do calendário oficial, não conta como atendimento, não libera publicação e é listada à parte no parecer. Efeito ou categoria incompatível desmarca a opção. Marcar não muda ID, datas, ofertas nem contagem.
- **Editais de transferência, reingresso e portadores de diploma** (Art. 11, VIII): atividade única do calendário, obrigatória em todas as ofertas, sem vínculo com ano letivo ou semestre. Basta registrar a data, que pode ser do ano anterior ao do calendário, como referência.
- **Referências de outros anos**: datas fora do ano do calendário ficam limitadas aos anos adjacentes (`ano - 1` a `ano + 1`) e são apenas informativas, sem efeito em dias letivos, horas, férias, sábados ou etapas. Datas livres do campus admitem ambos os lados; atividades vinculadas só aceitam o lado que declaram na política (em 2027: editais no ano anterior e, como exceção operacional, o prazo do RIT do 2º semestre no ano seguinte). Na impressão, saem em ordem cronológica na seção de outros anos.
- Prazos do art. 3º, § 2º: a política consulta o primeiro dia letivo subsequente por oferta quando um feriado municipal ou recesso identifica a causa, sem alterar a data cadastrada. Exclusão genérica não comprova a causa; a extensão não se aplica automaticamente aos prazos do art. 11.
- **Cópia de datas** entre calendários do mesmo campus e ano é uma fotografia: as datas copiadas viram datas comuns, sem ligação com a origem. Etapas, resultados e conselhos (ou reuniões pedagógicas) por etapa não são copiados; sábados só para ofertas com período na data.

## Base institucional e normas

- O roteiro de 2027 usa a Resolução CONSUP/IFPR nº 292, de 5/10/2026 (SEI 4422750), com política compartilhada entre editor, revisão e backend. Pós-graduação e escopos com norma própria não recebem conformidade presumida.
- A primeira/segunda semana das atividades tem mês validado e conferência humana, porque a resolução não define seu intervalo.
- Calendário em edição segue a base e as regras vigentes sem confirmação; inconsistências viram pendências. Salvar grava só o que o campus preencheu: uma base ou regras novas não criam versão. O editor avisa as versões das regras que mudam exigências adotadas desde a última alteração do calendário.
- Calendário já enviado fica como foi enviado, mas segue a base e as regras vigentes até ser publicado. Uma mudança só pede devolução quando deixa pendência de conteúdo, que só o campus corrige; nesse caso, concluir a revisão é recusado e a nota da devolução já vem com as pendências. Sem pendência, o parecerista reavalia o parecer e segue.
- A publicação congela os eventos da base e a versão das regras daquele momento: em vigente e arquivado, alterações posteriores na base não mudam os eventos, e nem elas nem regras novas desatualizam o parecer. As pendências exibidas seguem sempre as verificações atuais do sistema. Um erro da base num vigente se corrige por nova versão.
- Como a base vale sem confirmação de ninguém, a ADMIN vê, antes de salvá-la, quantos calendários em edição e em análise a mudança alcança e quantos ganham pendência; os em análise com pendência precisarão ser devolvidos. Não há rascunho da base, e cada alteração fica registrada.
- Mudanças nas regras exigem implementação e verificação; o sistema não guarda PDFs de normas.

## Revisão e parecer

- O parecer pertence ao envio em que foi salvo; os critérios só podem ser salvos com o calendário enviado ou em revisão. Após recolhimento ou reenvio, mesmo sem alteração, precisa ter a reavaliação confirmada.
- Uma nova versão das regras que cria, amplia ou antecipa uma exigência desatualiza a revisão, mesmo sem mudança nas datas; versões que só dispensam exigências ou mudam a redação, não. Alterações no calendário ou nos eventos da base também a desatualizam. Depois da publicação, nada disso a desatualiza. Em Revisado os critérios não se editam, mas a conclusão do parecer continua editável por qualquer parecerista ou ADMIN (assim como o processo SEI) enquanto o parecer estiver atual, para preparar o documento definitivo do SEI antes da publicação; só a publicação congela a conclusão. Se uma mudança na base ou nas regras desatualizar o parecer em Revisado, a edição da conclusão, a exportação e a publicação são recusadas e é preciso reabrir a revisão para reavaliar ou devolver.
- O parecer desatualizado continua sendo salvo sozinho a cada alteração, sem confirmação: recarregar a página não perde o que já foi salvo.
- Quando uma nova versão das regras aperta uma exigência, só os critérios que ela alcança voltam a “A avaliar”, marcados com “Regra alterada” e com a avaliação anterior ao lado como referência; os demais e a conclusão ficam como foram salvos. Se todos forem alcançados (ou o parecer não registrou a versão das regras), todos voltam. Nada é gravado ao abrir; a primeira alteração salva o parecer pelas novas regras, e os critérios reabertos seguem como pendentes até serem avaliados. O selo e a avaliação anterior ficam guardados no parecer enquanto ele responder ao mesmo envio, mesmo depois de reabertos e reavaliados todos. A devolução só traz os apontamentos do parecer depois de ele ser salvo pelas novas regras.
- Depois de um reenvio ou de uma mudança no calendário ou na base, o parecer salvo não vale para a situação atual até o parecerista confirmar a reavaliação: em “Confirmo que reavaliei”, no aviso de revisão desatualizada, ou na confirmação pedida ao concluir a revisão ou devolver. Até lá, ele não é exportado, não permite concluir a revisão e a devolução não leva os critérios dele. Quando a base mudou desde o envio, o aviso lista os eventos incluídos, retirados ou alterados e o efeito nos dias letivos de cada oferta.
- **Responsável**: abrir não muda nada; assumir não inicia a revisão, que começa no primeiro salvamento. Só o responsável altera o parecer: sem responsável ou com outra pessoa, ele fica em consulta até ser assumido em **Assumir parecer**. Qualquer parecerista ou ADMIN pode assumir; tirar o parecer de um colega pede confirmação. Alterações ainda não salvas quando um colega assume o parecer ficam guardadas, só para leitura, e são salvas quando o parecerista o assume de volta, mesmo depois de o colega liberá-lo. O responsável se mantém em devolução e reenvio. Concluir, devolver e reabrir não dependem de ser o responsável; confirmar a reavaliação, sim, inclusive a que acompanha a conclusão ou a devolução.
- A tela do parecer tem três abas: **Revisão** (os critérios), **Envios** (o que mudou desde o envio de base e a lista dos envios com suas decisões, quando há mais de um envio ou uma decisão; a base se escolhe em **Comparar**, na própria lista, e envios recolhidos pelo campus nunca servem de base) e **Parecer para o SEI** (conclusão, o processo SEI do calendário e o parecer salvo, para copiar ou baixar). As decisões (devolver, concluir, reabrir, publicar) ficam na barra fixa do rodapé, ao lado do estado do salvamento.
- A revisão se conclui de dois modos: **Concluir revisão** (parecer favorável; o calendário fica Revisado, pronto para preparar o documento do SEI e aguardar a publicação pela administração) ou **Devolver ao campus**. Concluir exige parecer deste envio salvo, atual (ou com a reavaliação confirmada ao concluir), com todos os critérios avaliados, nenhum não atendido e nenhuma pendência de conteúdo sob a base vigente. Com critério não atendido ou pendência de conteúdo, só resta devolver, e **Devolver ao campus** passa a ser o botão em destaque; os botões não mudam de lugar. Na fila, os revisados ficam na aba **Revisados**.
- A busca de candidatos no parecer só localiza; não comprova atendimento nem ausência.
- A devolução registra os critérios não atendidos e qualquer outro critério com observação registrada no parecer (inclusive em **A avaliar**, **Atendido** ou **Não aplicável**), sem autor nem revisão do parecer; se as observações não couberem, a devolução é recusada. Com critérios apontados, a mensagem ao campus é opcional; sem nenhum, ela é obrigatória, porque é tudo o que o campus recebe. No reenvio, os critérios daquela devolução aparecem marcados no parecer e têm a ficha **Devolvidos**.
- Comparação: reenvio compara com o último devolvido; o primeiro envio de uma nova versão compara com a publicação da origem, ainda vigente ou não. O efeito recalculado ajuda, mas não comprova que a devolução foi atendida.
- Copiar e baixar o parecer ficam na visualização, que só existe com revisão salva e atual e se fecha a qualquer nova edição; o texto copiado vai para a área de transferência, para colar no SEI. Assinatura e tramitação ocorrem fora da aplicação.

## Impressão

- A marca depende só da situação: **Rascunho — sem validade**, **Em análise na PROENS — sem validade**, **Em ajuste — sem validade**, **Revisado — aguardando publicação**, **Processo SEI nº …**, **Arquivado** ou **Substituído por …**. Só o vigente sai sem **Sem aprovação oficial**.
- Um calendário travado é impresso sem salvar.
- Com datas internas há duas versões: **oficial** (padrão, a enviada e publicada) e **completa** (marca as datas internas, avisa que não substitui a oficial, PDF com sufixo `-completo`). A contagem é a mesma.
- Ofertas entre colchetes só quando há mais de uma oferta e a data não abrange todas; datas iguais de ofertas diferentes saem numa linha só. A legenda lista só as categorias presentes na grade.
- Cursos, turmas e turnos não aparecem na impressão.

## Salvamento e sessão

- Só a confirmação do servidor representa gravação concluída; aplicar altera apenas o estado local.
- Na Semana letiva, alterações válidas são aplicadas sozinhas e salvas após 1,5 s sem novas alterações; valores inválidos não substituem o último estado válido. Nos demais formulários, aplicar inicia o salvamento.
- Atualizações de outra sessão não substituem campos não aplicados. Conflito de versão e sessão expirada mantêm as alterações na tela. No parecer, uma mudança de outra sessão sobre alterações ainda não salvas oferece “Descartar e usar a versão atual”, que pede confirmação.
- Não há armazenamento offline durável: recarregar ou fechar a aba perde o que não foi salvo. Trocar de conta, perfil ou campus limpa os dados locais da identidade anterior.
- **Sair** aguarda o salvamento das alterações aplicadas.
- A atualização do portal para nova versão nunca acontece com trabalho pendente (campos, pareceres, operações em andamento, recuperação de acesso); filtros não impedem.

## Histórico e registros

- Cada calendário tem seu histórico de operações; uma nova versão começa um histórico próprio. Campos não gravados não aparecem.
- **Criado por** e **Última alteração por** vêm desse histórico; pareceres e lixeira não contam como autoria de conteúdo. Sem evidência: **Autoria não registrada**.
- Falhas vistas no navegador ficam registradas por 90 dias, sem o conteúdo do calendário.
- **Usuários online** (só ADMIN): cada pessoa conta uma vez; sai ao fechar a última aba ou após cerca de 90 s sem conexão. Sessão de login válida sozinha não torna a pessoa online.
