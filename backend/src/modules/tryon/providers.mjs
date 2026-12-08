// Public capabilities for the photo-based virtual try-on flow.
// Stylist narration has its own provider in modules/stylist/llm.mjs.
export const providerSettings = () => {
  const isCatvton = (process.env.VTON_ENGINE || 'viton-hd').toLowerCase() === 'catvton';
  return {
    aiCategories: process.env.AI_SERVICE_URL ? (isCatvton ? ['tops', 'bottoms', 'dresses'] : ['tops']) : [],
    faceSwap: false,
    stylist: (process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY) ? 'llm' : 'rules',
    tryOnMethod: isCatvton ? 'catvton' : 'viton-hd',
    vtonEngine: isCatvton ? 'catvton' : 'viton-hd',
    vtonMaxGarments: isCatvton ? 3 : 1,
    vtonSupportedSlots: isCatvton ? ['top', 'outer', 'bottom', 'dress'] : ['top'],
  };
};
