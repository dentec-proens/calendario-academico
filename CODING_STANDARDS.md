# Padrões de código

Critérios de julgamento para a revisão de código em todo o repositório. As instruções obrigatórias de implementação e operação estão no [AGENTS.md](./AGENTS.md); os comandos e critérios de verificação estão em [Verificação](./docs/verificacao.md).

Regras mecânicas pertencem às verificações automáticas do projeto (`oxfmt`, `oxlint`, `tsc` e testes). A revisão concentra-se nas decisões que dependem de contexto e nos riscos da mudança.

## Simplicidade e desenho

- Avalie a solução a partir do problema e do fluxo real de ponta a ponta, incluindo os callers afetados. Questione complexidade dispensável e capacidades sem necessidade atual.
- Prefira reutilizar o código existente, a biblioteca padrão, recursos nativos da plataforma ou dependências já instaladas antes de escrever uma solução ou acrescentar dependências. Respeite as escolhas arquiteturais do `AGENTS.md`.
- Prefira a menor solução que preserve correção, clareza e contratos. Elimine código e camadas dispensáveis; entre alternativas do mesmo tamanho, escolha a que trate corretamente os casos de borda.
- Introduza abstrações quando resolverem uma necessidade atual e reduzirem a complexidade para os callers; justifique a variação ou o conhecimento que concentram. Um módulo deve esconder complexidade atrás de uma interface pequena, com conhecimento e decisões próximos de quem os governa.
- Correções tratam a causa comum: busque todos os callers da função alterada e corrija o ponto compartilhado quando a mesma falha atingir caminhos irmãos.
- Simplificações deliberadas com um teto conhecido, como lock global, busca O(n²) ou heurística ingênua, deixam um comentário próximo indicando esse teto e o caminho de evolução.
- Simplicidade preserva validação nas fronteiras de confiança, tratamento de falhas que evita perda de dados, segurança, acessibilidade, calibração no ambiente real e requisitos explícitos da tarefa.

## Documentação de código

A documentação integra a interface do módulo: registre o que nomes e tipos não revelam, como intenção, invariantes, ordem das operações, modos de falha, configuração necessária e características relevantes de desempenho.

Para fluxos de domínio pouco óbvios, integrações e pontos de fronteira importantes, prefira blocos narrativos concisos em português. Explique o que chega, por que a decisão existe, quais caminhos podem seguir e o que o sistema deliberadamente evita. Registre razões, premissas e tradeoffs em vez de repetir a implementação.

Use docstrings em módulos e símbolos públicos quando o contexto se perderia; visibilidade pública, sozinha, não exige comentário. Comentários inline são curtos e explicam detalhes técnicos locais que o código não torna evidentes. O código deve permanecer legível por si só.

Mantenha a documentação perto do conhecimento que explica e atualize-a quando o comportamento mudar.

## Vocabulário e idioma

- Textos visíveis para o usuário e documentação do projeto são escritos em português, com acentuação correta.
- Siga o vocabulário do domínio e da interface registrado em [Regras da aplicação](./docs/uso.md) e [Componentes da interface](./docs/componentes-interface.md) (por exemplo, **Passo** para o editor e **Etapa** para a avaliação normativa).
