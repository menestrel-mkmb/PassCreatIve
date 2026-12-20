// Demo fixture definitions, keyed by locale. Everything here is fictional and
// public: the demo passwords are documented in docs/demo.md for tutorials.
// scripts/demo-template.js encrypts and validates these at build time.

const ptBR = [
  {
    id: 'de00000000000001',
    name: 'Viagem',
    phases: [
      'Numa manhã de outono, peguei o trem das montanhas e comi torta de maçã na praça da cidade',
      'Outono, trem das montanhas, torta de maçã',
      'Outono, trem montanha, torta',
      'Outono Trem Montanha Torta Maçã',
      'OutonoTremMontanhaTortaMaçã',
    ],
    createdAt: '2026-10-12',
    currentStep: 2,
    lastStepChangeDate: '2026-12-05',
    stepLog: [
      { date: '2026-10-12', mode: 'unlock', success: true, newStep: 1 },
      { date: '2026-10-14', mode: 'train', success: true, similarity: 1, phaseMatched: 0 },
      { date: '2026-10-20', mode: 'unlock', success: true, newStep: 2 },
      { date: '2026-11-03', mode: 'train', success: false, similarity: 0.76, phaseMatched: 1 },
      { date: '2026-11-18', mode: 'train', success: true, similarity: 1, phaseMatched: 1 },
    ],
    unlockTimestamps: ['2026-10-12T18:00:00.000Z', '2026-10-20T18:05:00.000Z'],
  },
  {
    id: 'de00000000000002',
    name: 'Café',
    phases: [
      'Toda sexta à tarde encontro os amigos no café da esquina para jogar cartas e rir',
      'Sexta à tarde, café da esquina, cartas',
      'Sexta, café, cartas',
      'Sexta Tarde Café Esquina Cartas',
      'SextaTardeCaféEsquinaCartas',
    ],
    createdAt: '2026-11-04',
    currentStep: 1,
    lastStepChangeDate: '2026-12-10',
    stepLog: [
      { date: '2026-11-04', mode: 'unlock', success: true, newStep: 1 },
      { date: '2026-11-05', mode: 'train', success: true, similarity: 1, phaseMatched: 0 },
      { date: '2026-11-12', mode: 'unlock', success: false },
    ],
    unlockTimestamps: ['2026-11-04T12:00:00.000Z'],
  },
  {
    id: 'de00000000000003',
    name: 'Foguete',
    phases: [
      'Meu primeiro projeto de foguete de papel voou da janela até o telhado do vizinho',
      'Foguete de papel, janela, telhado',
      'Foguete papel janela',
      'Foguete Papel Janela Telhado',
      'FoguetePapelJanelaTelhado',
    ],
    createdAt: '2026-08-12',
    currentStep: 4,
    lastStepChangeDate: '2026-11-20',
    stepLog: [
      { date: '2026-08-12', mode: 'unlock', success: true, newStep: 1 },
      { date: '2026-08-13', mode: 'train', success: true, similarity: 1, phaseMatched: 0 },
      { date: '2026-08-20', mode: 'unlock', success: true, newStep: 2 },
      { date: '2026-09-10', mode: 'unlock', success: true, newStep: 3 },
      { date: '2026-10-15', mode: 'unlock', success: true, newStep: 4 },
      { date: '2026-11-05', mode: 'train', success: true, similarity: 1, phaseMatched: 2 },
    ],
    unlockTimestamps: [
      '2026-08-12T09:00:00.000Z',
      '2026-08-20T09:00:00.000Z',
      '2026-09-10T09:00:00.000Z',
      '2026-10-15T09:00:00.000Z',
    ],
  },
];

const enUS = [
  {
    id: 'de00000000000001',
    name: 'Trip',
    phases: [
      'One autumn morning I took the mountain train and ate apple pie in the town square',
      'Autumn, mountain train, apple pie',
      'Autumn, mountain, pie',
      'Autumn Mountain Train Apple Pie',
      'AutumnMountainTrainApplePie',
    ],
    createdAt: '2026-10-12',
    currentStep: 2,
    lastStepChangeDate: '2026-12-05',
    stepLog: [
      { date: '2026-10-12', mode: 'unlock', success: true, newStep: 1 },
      { date: '2026-10-14', mode: 'train', success: true, similarity: 1, phaseMatched: 0 },
      { date: '2026-10-20', mode: 'unlock', success: true, newStep: 2 },
      { date: '2026-11-03', mode: 'train', success: false, similarity: 0.76, phaseMatched: 1 },
      { date: '2026-11-18', mode: 'train', success: true, similarity: 1, phaseMatched: 1 },
    ],
    unlockTimestamps: ['2026-10-12T18:00:00.000Z', '2026-10-20T18:05:00.000Z'],
  },
  {
    id: 'de00000000000002',
    name: 'Coffee',
    phases: [
      'Every Friday afternoon I meet my friends at the corner café to play cards and laugh',
      'Friday afternoon, corner café, cards',
      'Friday, café, cards',
      'Friday Afternoon Corner Café Cards',
      'FridayAfternoonCornerCaféCards',
    ],
    createdAt: '2026-11-04',
    currentStep: 1,
    lastStepChangeDate: '2026-12-10',
    stepLog: [
      { date: '2026-11-04', mode: 'unlock', success: true, newStep: 1 },
      { date: '2026-11-05', mode: 'train', success: true, similarity: 1, phaseMatched: 0 },
      { date: '2026-11-12', mode: 'unlock', success: false },
    ],
    unlockTimestamps: ['2026-11-04T12:00:00.000Z'],
  },
  {
    id: 'de00000000000003',
    name: 'Rocket',
    phases: [
      "My first paper rocket project flew from the window to the neighbor's roof",
      'Paper rocket, window, roof',
      'Paper rocket window',
      'Paper Rocket Window Roof',
      'PaperRocketWindowRoof',
    ],
    createdAt: '2026-08-12',
    currentStep: 4,
    lastStepChangeDate: '2026-11-20',
    stepLog: [
      { date: '2026-08-12', mode: 'unlock', success: true, newStep: 1 },
      { date: '2026-08-13', mode: 'train', success: true, similarity: 1, phaseMatched: 0 },
      { date: '2026-08-20', mode: 'unlock', success: true, newStep: 2 },
      { date: '2026-09-10', mode: 'unlock', success: true, newStep: 3 },
      { date: '2026-10-15', mode: 'unlock', success: true, newStep: 4 },
      { date: '2026-11-05', mode: 'train', success: true, similarity: 1, phaseMatched: 2 },
    ],
    unlockTimestamps: [
      '2026-08-12T09:00:00.000Z',
      '2026-08-20T09:00:00.000Z',
      '2026-09-10T09:00:00.000Z',
      '2026-10-15T09:00:00.000Z',
    ],
  },
];

module.exports = { 'pt-BR': ptBR, 'en-US': enUS };
