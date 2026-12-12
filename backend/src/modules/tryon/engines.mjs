// AI try-on model lifecycle. CatVTON is the current engine; the older engines stay
// selectable through VTON_ENGINE for rollback and comparison, under the same API contract.
export const CURRENT_ENGINE = 'catvton';

const ALL_SLOTS = ['top', 'outer', 'bottom', 'dress'];

export const ENGINES = Object.freeze({
  catvton: Object.freeze({
    label: 'CatVTON', generation: 3, stage: 'current',
    maxGarments: 3, supportedSlots: ALL_SLOTS, categories: ['tops', 'bottoms', 'dresses'],
  }),
  'hr-viton': Object.freeze({
    label: 'HR-VITON', generation: 2, stage: 'legacy',
    maxGarments: 1, supportedSlots: ['top'], categories: ['tops'],
  }),
  'viton-hd': Object.freeze({
    label: 'VITON-HD', generation: 1, stage: 'deprecated',
    maxGarments: 1, supportedSlots: ['top'], categories: ['tops'],
  }),
});

export const isKnownEngine = name => Object.hasOwn(ENGINES, name);

// The engine this deployment asks for; an unknown value falls back to the current one.
export function configuredEngine() {
  const name = (process.env.VTON_ENGINE || CURRENT_ENGINE).trim().toLowerCase();
  return isKnownEngine(name) ? name : CURRENT_ENGINE;
}

export const engineInfo = name => ENGINES[isKnownEngine(name) ? name : configuredEngine()];

export function lifecycle(name) {
  const engine = isKnownEngine(name) ? name : configuredEngine();
  const { label, generation, stage } = ENGINES[engine];
  return { engine, label, generation, stage, current: CURRENT_ENGINE };
}
