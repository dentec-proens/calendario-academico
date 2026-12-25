<!-- intent-skills:start -->

## Skill Loading

Use the repository’s installed Intent. If it is unavailable, report the missing dependency instead of downloading a replacement.
Before editing files for a substantial task:

- Run `pnpm exec intent list` from the workspace root to see available local skills.
- If a listed skill matches the task, run `pnpm exec intent load <package>#<skill>` before changing files.
- Use the loaded `SKILL.md` guidance while making the change.
- Monorepos: when working across packages, run the skill check from the workspace root and prefer the local skill for the package being changed.
- Multiple matches: prefer the most specific local skill for the package or concern you are changing; load additional skills only when the task spans multiple packages or concerns.

<!-- intent-skills:end -->

## Fase do projeto

- O app está em fase alpha. Refatorações que deixem o código mais claro, simples ou coeso são desejadas no código que a tarefa já toca, mesmo que a issue não as peça: renomear conceitos, remover código morto e caminhos antigos, consolidar duplicações e ajustar os testes junto. Refatorações fora desse escopo viram issues novas.
- Não preserve compatibilidade de código: funções Convex, componentes, tipos e nomes podem mudar sem aliases, wrappers ou camadas de transição. A exceção são os dados já gravados em produção, que continuam exigindo migração conforme a seção de release.
- Novos desenvolvedores e agentes podem começar pelo mapa do ambiente em [Desenvolvimento](docs/desenvolvimento.md), [Verificação](docs/verificacao.md), [Regras da aplicação](docs/uso.md) e [Arquitetura Convex](docs/arquitetura-convex.md).

## Revisão de código

- Ao revisar código, leia [CODING_STANDARDS.md](CODING_STANDARDS.md) para os critérios que exigem julgamento.

## Fluxo de trabalho: issue → branch → PR → merge

O estado do trabalho e o histórico de planos vivem no GitHub (issues e PRs), não em arquivos locais, máquinas, threads ou assistentes.

- **Issue primeiro.** Toda tarefa tem uma issue com o problema ou objetivo e como saber que terminou. A issue pode reunir mudanças em vários lugares quando todas resolvem o mesmo problema, e detalhes desse problema entram nela em vez de virar issues próprias. Ideias que surgem no caminho, extensões adiadas e bugs fora do escopo viram issues novas, não entram na branch atual; refatorações no código que a tarefa já toca são a exceção descrita em _Fase do projeto_.
- **Uma issue, uma branch `<número>-<slug>`, um worktree, um PR.** Mantenha o checkout principal sempre na `main` (para `merge --ff-only`, `pnpm deploy:production` e correções triviais de documentação) e trabalhe em cada issue em um worktree próprio (criado pelo T3 Code ou com `gh issue develop <n> --name <n>-<slug> --base main && git worktree add ../<n>-<slug> <n>-<slug>`). Mantenha no máximo 2–3 PRs/worktrees ativos e remova o worktree após o merge.
- **Ambiente em worktrees.** Como `.env.local` fica fora do Git, copie ou linke `.env.local` no worktree apenas quando precisar rodar `pnpm dev`, Convex remoto ou E2E (`typecheck`, `lint`, `test:unit` e `test:browser` sintéticos não dependem dele). Rode `pnpm dev` em apenas um worktree por vez, pois todos compartilham o mesmo deployment de desenvolvimento do Convex e a porta `4183`.
- **PR draft desde o primeiro push**, com `Closes #<n>` no corpo: `git push -u origin HEAD && gh pr create --draft --fill --body "Closes #<n>"`. Para continuar em outra máquina ou outra thread: `gh pr checkout <pr>`.
- **Push antes de largar.** Não deixe trabalho só numa máquina ou thread. Commit `wip:` vale. Decisões relevantes vão como comentário curto no PR, para a próxima sessão ou outro desenvolvedor/agente ler o PR em vez de reconstruir a conversa.
- **Code review por subagente antes do merge.** Com a implementação pronta, um subagente sem o contexto da conversa revisa `git diff main...<branch>` contra a issue, seguindo [CODING_STANDARDS.md](CODING_STANDARDS.md). Passe a issue e o diff, não a sua conclusão. Corrija os achados na branch e registre no PR o que foi corrigido e o que ficou de fora, com o motivo.
- **Validação local antes do merge.** Depois do review, transforme os `wip:` em commits com mensagem final, atualize a branch sobre `origin/main` e, sem alterações locais, execute as verificações direcionadas da área alterada (formatação, lint, typecheck e testes afetados — ou `pnpm check` quando o usuário pedir). Com elas verdes, publique esse SHA como head do PR (`git push --force-with-lease`) e registre no PR o SHA e o resultado; qualquer commit posterior exige nova execução.
- **Merge por fast-forward local, depois do review e da validação verde.** O fast-forward integra exatamente o SHA validado; squash ou "Rebase and merge" do GitHub geram outro SHA: `git switch main && git pull --ff-only && git merge --ff-only <branch> && git push && git push origin --delete <branch>`. O GitHub marca o PR como merged e fecha a issue automaticamente.
- Correções triviais (texto, documentação) podem ir direto na `main`.

## Guias de agentes

- **Issue tracker:** issues e planos de trabalho vivem no GitHub Issues. Antes de operar issues, leia [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md).
- **Labels de triagem:** usamos as cinco labels padrão. Antes de classificar issues, leia [docs/agents/triage-labels.md](docs/agents/triage-labels.md).

## Formulários e arquitetura

- Ao criar ou alterar formulários, confira os exports e tipos da versão instalada de `@tanstack/react-form` e consulte a [composição oficial](https://tanstack.com/form/latest/docs/framework/react/guides/form-composition) e as [regras de valores assíncronos](https://tanstack.com/form/latest/docs/framework/react/guides/async-initial-values).
- Router define rotas em código e valida o estado da URL. TanStack Form possui os valores de preenchimento; comandos puros aplicam alterações ao calendário; somente confirmação Convex representa gravação concluída.
- Formulários com senhas, códigos, tokens ou arquivos têm identidade privada na instrumentação. Esses valores permanecem efêmeros; formulários mistos podem conservar somente os demais campos com `excludeFromDraft`. Use o hook compartilhado de formulários para preservar esse contrato.

## Normas

- O texto literal das normas que o sistema implementa fica em `docs/normas/`, copiado da publicação oficial, com o link de origem no topo de cada arquivo. A Resolução CONSUP/IFPR nº 292/2026 (calendário de referência de 2027) está em [`docs/normas/resolucao-consup-292-2026.md`](docs/normas/resolucao-consup-292-2026.md).
- Antes de criar ou mudar uma regra, um critério ou um texto que cite a norma, consulte o texto literal; não parta de paráfrases do código (`criteria.ts`, `requirements.ts`), que podem acrescentar o que a norma não diz. Uma leitura que vá além do texto é uma interpretação: descreva-a no `summary` da versão em `history.ts` da política. O `source` cita só o dispositivo da resolução, nunca uma decisão da gestão.
- Não edite o texto copiado. Para uma norma nova ou republicada, baixe a publicação do SEI, converta para Markdown sem alterar palavras nem numeração (o SEI pode gerar numeração por CSS) e confira que nenhuma palavra mudou.

## Documentação

- Ao concluir uma issue que altere arquitetura, regras de negócio, componentes compartilhados ou migrações, leve as decisões permanentes para `docs/` (`docs/arquitetura-convex.md`, `docs/uso.md`, `docs/componentes-interface.md`, `docs/migracao-schema.md`). Comentários de código e testes explicam a regra em vez de citar números de issue ou planos.
- `docs/uso.md` guarda só regras de negócio e decisões que o código não explica sozinho (permissões, bloqueios, contagem, normas, impressão oficial), em tópicos curtos. Não descreva ali a interface — nomes de botões, posição de controles, textos de apoio ou o caminho de cliques —, que fica no código e nos testes de navegador. Mudanças só de interface não exigem editar esse arquivo.

## Ferramentas do repositório

- **Nunca use `npx`** para formatar, verificar ou testar (`npx prettier`, `npx eslint`, `npx vitest` etc.). O `npx` pode baixar uma versão não fixada ou outra ferramenta. Vale também para comandos sugeridos pelas skills `convex-*`: use `pnpm typecheck` e `pnpm exec vitest run <arquivo>`.
- Use `pnpm` e os scripts do `package.json` com as versões do lockfile (`pnpm format`, `pnpm format:docs`, `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`, `pnpm test:browser`, ou `pnpm exec <ferramenta>` para arquivos específicos).

## Testes e validação

- Consulte [Verificação](docs/verificacao.md) para comandos, referências visuais e configuração dos ambientes de teste. Mantenha o README como apresentação e ponto de entrada; documente procedimentos nos guias de `docs/`.
- Durante o desenvolvimento, rode a menor suíte que exercite o comportamento afetado. Para corrigir um bug, acrescente uma regressão que reproduza o problema pela mesma interação ou fluxo real e confirme a falha antes da correção quando viável.
- Avalie com cuidado o sentido de testes de ausência (verificar que um texto, controle ou elemento não aparece): eles costumam ser frágeis ou tautológicos quando prendem uma frase pontual ou uma regra simples de CSS. Prefira testar o invariante positivo ou o contrato de negócio (permissão, regra normativa, conjunto esperado) e só adicione um teste de ausência quando ele trouxer proteção real.
- Execute `pnpm check` somente quando o usuário pedir — a suíte completa demora demais para rodar a qualquer hora. A IA pode sugerir quando valer a pena rodá-lo (por exemplo, ao fechar uma fase maior ou antes de uma release). Para alterações de código sem pedido de `pnpm check`, rode as verificações direcionadas da área alterada (formatação, lint, typecheck e testes afetados); para alterações apenas de documentação, confira apenas a formatação dos arquivos alterados.
- Em trabalho dividido em fases ou passos com vários commits (como issues grandes ou sub-issues), os commits intermediários rodam typecheck, lint e os testes afetados (unitários, `convex-test` e navegador das áreas tocadas), mantendo cada commit em estado verde; ao final, sugira rodar `pnpm check` e aguarde o pedido do usuário.
- A validação completa é local, neste macOS, com `pnpm check` (sob demanda). Para mudanças de UI, CSS, navegação ou infraestrutura de navegador, verifique desktop e mobile e, quando afetados, teclado, foco e controles desobstruídos, cobertos pelos testes afetados da suíte local.
- O PDF do calendário vem da impressão do navegador sobre a prévia (`window.print()`). Mudanças em `src/printing/` ou `assets/printing/calendar.css` exigem conferir a impressão no Chromium.
- Atualize referências visuais somente para mudanças intencionais: inspecione as imagens e diferenças, atualize as referências do macOS (`darwin`) conforme a Verificação e rode novamente a comparação sem atualização. Corrija defeitos na aplicação; preserve a capacidade dos testes de detectar o problema, sem contornos de interação ou tolerâncias ampliadas apenas para obter aprovação.
- Execute E2E remoto com opt-in explícito: deployment descartável ou desenvolvimento atual autorizado pelo usuário, verificado contra `.env.local` e com conta, campus, ano e registros exclusivos da suíte. Produção fica bloqueada; dados preexistentes não podem ser alterados pela suíte. Consulte em [Verificação](docs/verificacao.md#e2e-com-convex) a configuração e os limites de cada modo.
- Reutilize resultados obtidos sobre o mesmo código; repita as verificações afetadas após novas alterações. Ao concluir, informe comandos executados, resultados e limitações. Se faltar navegador ou configuração, registre a verificação pendente e sua causa; testes pulados ou não executados não contam como aprovação.

## Release para produção

- Pedidos de release, deploy ou publicação em produção usam `pnpm deploy:production`, sem `pnpm check` ou suítes adicionais. Ele preserva o typecheck do Convex e o build remoto da Vercel. A implementação de mudanças de código, inclusive nessa ferramenta, continua sujeita à validação de desenvolvimento acima.
- Mudanças que alteram dados existentes usam migrações em `convex/migrations.ts`: schema alargado com a migração em `pending` numa release, schema estreitado em qualquer release posterior. Classifique o risco pelos [níveis de migração](docs/implantacao-convex-vercel.md#níveis-de-risco) e aplique só o que o nível exige; ensaio restaurado, manutenção e verificadores próprios são do nível 2.
- Antes de publicar ou recuperar uma release parcial, consulte [Implantação e operação](docs/implantacao-convex-vercel.md), incluindo backup, reserva exclusiva e migrações.

## Commits

- Mensagens de commit devem ser explicativas, em português, não apenas uma linha curta.
- Use uma primeira linha objetiva com o resumo da mudança.
- Inclua um corpo explicando contexto, principais alterações e validação feita quando houver.

<!-- BEGIN:convex-agent-rules -->

## This is NOT the Convex you know

<!-- prettier-ignore -->
This version of Convex may differ from your training data: APIs, conventions and
recommended components may all have changed. Before writing any Convex code,
read `node_modules/convex/docs/what-to-use-when.md` first, then the relevant
guide in `node_modules/convex/docs/`. They match the installed version.

<!-- prettier-ignore -->
If your user has no Convex account, `npx convex dev` runs a backend on this
machine only. To put the app online without an account, follow
`node_modules/convex/docs/auth.md`.

`npx convex dev` adds this block back if it's removed, so commit it with your
work.

<!-- To turn this off, run npx convex ai-files disable. -->
<!-- END:convex-agent-rules -->
