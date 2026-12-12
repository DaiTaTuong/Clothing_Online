import { configuredEngine, ENGINES } from './engines.mjs';

// Public capabilities for the photo-based virtual try-on flow.
// Stylist narration has its own provider in modules/stylist/llm.mjs.
export const providerSettings = () => {
  const engine = configuredEngine();
  const info = ENGINES[engine];
  return {
    aiCategories: process.env.AI_SERVICE_URL ? info.categories : [],
    faceSwap: false,
    stylist: (process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY) ? 'llm' : 'rules',
    tryOnMethod: engine,
    vtonEngine: engine,
    vtonMaxGarments: info.maxGarments,
    vtonSupportedSlots: info.supportedSlots,
  };
};
