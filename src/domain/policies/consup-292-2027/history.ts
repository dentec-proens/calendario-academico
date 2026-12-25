import { civilDate } from '../../civil-date.ts';
import type { RulesetChange } from '../contract.ts';

export const citation = 'Resolução CONSUP/IFPR nº 292, de 5 de outubro de 2026';
// Append a version for every catalogue change; `ruleset-history.test.ts` guards the catalogue.
export const rulesetChanges: readonly RulesetChange[] = [
  {
    version: 'consup-292-2027-v1',
    date: civilDate('2026-10-26'),
    effect: 'establishes',
    source: citation,
    summary: 'Requisitos estruturados para as ofertas técnicas e de graduação.',
  },
  {
    version: 'consup-292-2027-v2',
    date: civilDate('2026-10-29'),
    effect: 'relaxes',
    criteria: ['XVI'],
    source: 'Art. 11, XVI, da Resolução 292',
    summary:
      'Reunião com familiares, responsáveis e comunidade passa a ser exigida apenas no técnico integrado.',
  },
  {
    version: 'consup-292-2027-v3',
    date: civilDate('2026-10-29'),
    effect: 'editorial',
    source: 'Art. 11 da Resolução 292',
    summary:
      'Atividades aplicadas por oferta; etapas de avaliação numeradas por ciclo da organização. Sem mudança de obrigações.',
  },
  {
    version: 'consup-292-2027-v4',
    date: civilDate('2026-10-30'),
    effect: 'relaxes',
    source: 'Arts. 2º e 3º da Resolução 292',
    summary:
      'Dia do Servidor Público pode ser observado em 28 ou 29/10; preservadas as opções do Dia do Professor.',
  },
  {
    version: 'consup-292-2027-v5',
    date: civilDate('2026-11-03'),
    effect: 'tightens',
    // A transversal change, with no criterion of its own: it reopens every criterion.
    criteria: 'all',
    source: 'Art. 5º, parágrafo único, da Resolução 292',
    summary:
      'Conselhos, reuniões, formação pedagógica, planejamento coletivo, encontro de egressos, prazos e marcos não constituem dia letivo e não acrescentam dias à contagem; a fase local da OBR pode constituir.',
  },
  {
    version: 'consup-292-2027-v6',
    date: civilDate('2026-11-03'),
    effect: 'editorial',
    source: 'Art. 14 da Resolução 292',
    summary:
      'Novas datas de formação pedagógica, planejamento, eventos, semanas e reuniões começam na categoria da legenda PROENS, não em prazo. Sem mudança de obrigações.',
  },
  {
    version: 'consup-292-2027-v7',
    date: civilDate('2026-11-04'),
    effect: 'tightens',
    criteria: ['VII'],
    source: 'Art. 11, VII, da Resolução 292 e levantamento dos campi de outubro de 2026',
    summary:
      'Trancamento de curso e cancelamento de matrícula em componente passam a ser atividades distintas, cada uma com suas datas; datas já vinculadas ao prazo conjunto valem como trancamento de curso.',
  },
  {
    version: 'consup-292-2027-v8',
    date: civilDate('2026-11-04'),
    effect: 'relaxes',
    criteria: ['VIII'],
    source: 'Art. 11, VIII, da Resolução 292',
    summary:
      'Publicação dos editais de transferência, reingresso e portadores de diploma passa a ser opcional para todas as ofertas; o cadastro continua disponível.',
  },
  {
    version: 'consup-292-2027-v9',
    date: civilDate('2026-11-06'),
    effect: 'editorial',
    source: 'Textos validados pela PROENS',
    summary:
      'Critérios da revisão passam a trazer nome curto, exigência completa e fonte; o critério das atas deixa de usar busca por nome. Sem mudança de obrigações.',
  },
  {
    version: 'consup-292-2027-v10',
    date: civilDate('2026-11-06'),
    effect: 'tightens',
    criteria: ['III', 'IV'],
    source: 'Art. 11, III e IV, da Resolução 292',
    summary:
      'Férias escolares e docentes passam a ser atividades exigidas, registradas no passo Férias. As docentes têm exatamente 45 dias no ano do calendário; as escolares pedem só a presença em cada oferta.',
  },
  {
    version: 'consup-292-2027-v11',
    date: civilDate('2026-11-12'),
    effect: 'relaxes',
    criteria: ['XIII'],
    source: 'Art. 11, XIII, da Resolução 292',
    summary:
      'Conselho de classe, coletivo pedagógico e reunião pedagógica passam a ser uma só atividade por etapa, porque cada campus ou curso usa um desses termos; datas vinculadas à reunião pedagógica passam a valer para essa atividade. O inciso XIII não pede uma data por etapa: ela é exigida apenas no técnico integrado e é opcional nas demais ofertas.',
  },
  {
    version: 'consup-292-2027-v12',
    date: civilDate('2026-11-17'),
    effect: 'editorial',
    criteria: ['XXIV', 'XXV', 'XXVI'],
    source: 'Art. 11, parágrafo único, da Resolução 292 e revisão da interface em 17/11/2026',
    summary:
      'As semanas dos incisos XXIV a XXVI continuam facultativas na graduação, agora com a nota de que a norma recomenda o envolvimento de toda a comunidade acadêmica; uma nova data delas começa marcada também para a graduação, que o campus pode desmarcar. Sem mudança de obrigações.',
  },
  {
    version: 'consup-292-2027-v13',
    date: civilDate('2026-11-17'),
    effect: 'relaxes',
    source: 'Arts. 2º e 10 da Resolução 292',
    summary:
      'Os editais do Processo Seletivo 2028 são publicados pela Reitoria até 15/06/2027 (Art. 10), prazo que já consta da base institucional (Art. 2º). O campus deixa de registrar essa publicação, e a revisão deixa de ter critério próprio para ela. As datas registradas nos calendários em edição foram removidas; os envios e os calendários fora de edição as conservam.',
  },
  {
    version: 'consup-292-2027-v14',
    date: civilDate('2026-11-25'),
    effect: 'relaxes',
    criteria: ['II'],
    source: 'Resolução 292 (ajuste do Dia do Professor conforme a organização do campus)',
    summary:
      'O feriado escolar do Dia do Professor deixa de se limitar à semana de 15/10 e pode ser ajustado de acordo com a organização do campus, como prevê a Resolução 292; as escolhas já feitas continuam válidas.',
  },
  {
    version: 'consup-292-2027-v15',
    date: civilDate('2026-11-30'),
    effect: 'relaxes',
    criteria: ['VIII'],
    source: 'Art. 11, VIII, da Resolução 292',
    summary:
      'A publicação dos editais de transferência, reingresso e portadores de diploma passa a ser uma data como as outras: o campus deixa de informar situação da publicação, ano, período e destino de ingresso, que saem também das datas já registradas. Cada data continua antes do início do período letivo do ciclo a que se vincula, em cada oferta, e pode ser anterior ao ano do calendário. Um edital para o ingresso do ano seguinte vai no calendário daquele ano.',
  },
  {
    version: 'consup-292-2027-v16',
    date: civilDate('2026-11-30'),
    effect: 'relaxes',
    criteria: ['VIII'],
    source: 'Art. 11, VIII, da Resolução 292',
    summary:
      'A publicação dos editais de transferência, reingresso e portadores de diploma passa a ser uma atividade única do calendário, sem vínculo com ano letivo ou semestre: basta registrar a data, que pode ser anterior ao ano do calendário. Deixa de ser conferido se a data vem antes do início do período letivo. As datas já registradas passam para a atividade única.',
  },
  {
    version: 'consup-292-2027-v17',
    date: civilDate('2026-12-01'),
    effect: 'tightens',
    criteria: ['VIII'],
    source: 'Art. 11, VIII, da Resolução 292',
    summary:
      'A publicação dos editais de transferência, reingresso e portadores de diploma volta a ser exigida em todas as ofertas, como determina o inciso VIII, que não a deixa a critério do campus. Continua uma atividade única, cuja data pode ser anterior ao ano do calendário. O critério volta a dizer que a publicação deve ser anterior ao início do ano letivo a que o edital se refere e que a periodicidade mínima é anual nos cursos anuais e semestral nos semestrais; as duas coisas ficam com o avaliador, e o sistema não as confere.',
  },
  {
    version: 'consup-292-2027-v18',
    date: civilDate('2026-12-01'),
    effect: 'editorial',
    criteria: ['XX', 'XXI', 'XXII', 'XXIII', 'XXIV', 'XXV', 'XXVI'],
    source: 'Art. 11, XX a XXVI, da Resolução 292',
    summary:
      'Os nomes da fase local da OBR, da Mostra de Cursos, da formação pedagógica, do planejamento coletivo e das semanas dos incisos XXIV a XXVI deixam de trazer o prazo, o mês ou a carga mínima, que continuam na regra de cada atividade. As datas já registradas com o nome antigo recebem o novo; nomes escritos pelo campus ficam como estão. Sem mudança de obrigações.',
  },
  {
    version: 'consup-292-2027-v19',
    date: civilDate('2026-12-02'),
    effect: 'tightens',
    criteria: ['VII'],
    source: 'Art. 11, VII, da Resolução 292',
    summary:
      'Os prazos de trancamento de curso e de cancelamento de matrícula em componente valem só para os cursos técnicos subsequentes e de graduação, a que o inciso VII se destina, e deixam de se aplicar ao técnico integrado: não há mais cadastro dessas datas para ofertas integradas. Ao salvar, uma data já registrada deixa de alcançar as ofertas integradas e sai do calendário quando só alcançava elas.',
  },
  {
    version: 'consup-292-2027-v20',
    date: civilDate('2026-12-16'),
    effect: 'tightens',
    criteria: ['saturdays'],
    source: 'Arts. 5º e 13 da Resolução 292',
    summary:
      'A revisão passa a listar os sábados letivos cadastrados em critério próprio, para o parecerista conferir se as atividades descritas caracterizam dia letivo com efetiva participação de professores e estudantes.',
  },
  {
    version: 'consup-292-2027-v21',
    date: civilDate('2026-12-16'),
    effect: 'tightens',
    criteria: ['XI'],
    source: 'Art. 11, X e XI, da Resolução 292',
    summary:
      'As datas de fechamento e entrega dos diários de classe não podem terminar antes do prazo de lançamento dos resultados finais do mesmo ciclo. Uma data anterior bloqueia o envio e a publicação e reabre o critério XI nos pareceres.',
  },
  {
    version: 'consup-292-2027-v22',
    date: civilDate('2026-12-16'),
    effect: 'editorial',
    criteria: ['I', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XXII', 'XXIII'],
    source: 'Art. 11 da Resolução 292',
    summary:
      'As atividades do roteiro passam a ser agrupadas por assunto na sequência do ano letivo, reunindo avaliação, resultados, conselhos e diários e aproximando documentos e formação docente. Sem mudança de obrigações.',
  },
  {
    version: 'consup-292-2027-v23',
    date: civilDate('2026-12-17'),
    effect: 'relaxes',
    criteria: ['XII'],
    source: 'Art. 11, XII, da Resolução 292',
    summary:
      'Datas informativas fora do ano passam a ser aceitas também no ano seguinte (2028), limitadas ao intervalo de 2026 a 2028 e sempre sem efeito letivo.',
  },
  {
    version: 'consup-292-2027-v24',
    date: civilDate('2026-12-21'),
    effect: 'relaxes',
    criteria: ['XII'],
    source: 'Art. 11, XII, da Resolução 292',
    summary:
      'O “em cada semestre” do inciso XII passa a ser lido conforme a organização da oferta para o Plano de Ensino, que acompanha o período letivo do curso: nas ofertas anuais ele é entregue uma vez no ano, no 1º semestre, e o prazo do 2º semestre fica opcional; nas semestrais continua exigido em cada semestre. PIT e RIT, documentos do trabalho docente, continuam exigidos em cada semestre para todas as ofertas. As datas já registradas permanecem válidas.',
  },
  {
    version: 'consup-292-2027-v25',
    date: civilDate('2026-12-25'),
    effect: 'editorial',
    criteria: ['II'],
    source: 'Art. 11, II, e Arts. 2º e 3º da Resolução 292',
    summary:
      'As fontes do critério de feriados e recessos e das datas de observância passam a citar só a Resolução 292. O sistema continua aceitando o Dia do Professor em qualquer data do segundo semestre de 2027 e o Dia do Servidor Público em 28 ou 29/10. Sem mudança de obrigações.',
  },
];
export const rulesetVersion = rulesetChanges.at(-1)!.version;
/** v16 was the first version whose per-criterion fingerprints were recorded; see `CalendarPolicy`. */
export const criteriaFingerprintedSince = 'consup-292-2027-v16';
