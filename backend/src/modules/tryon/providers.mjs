// Public capabilities for the photo-based virtual try-on flow.
// Stylist narration has its own provider in modules/stylist/llm.mjs.
export const providerSettings = () => {
  const engine = (process.env.VTON_ENGINE || 'viton-hd').toLowerCase();
  const isCatvton = engine === 'catvton';
  // HR-VITON uses the VITON-HD person preparation and, like it, renders one top per try-on.
  const singleTop = engine === 'hr-viton' ? 'hr-viton' : 'viton-hd';
  return {
    aiCategories: process.env.AI_SERVICE_URL ? (isCatvton ? ['tops', 'bottoms', 'dresses'] : ['tops']) : [],
    faceSwap: false,
    stylist: (process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY) ? 'llm' : 'rules',
    tryOnMethod: isCatvton ? 'catvton' : singleTop,
    vtonEngine: isCatvton ? 'catvton' : singleTop,
    vtonMaxGarments: isCatvton ? 3 : 1,
    vtonSupportedSlots: isCatvton ? ['top', 'outer', 'bottom', 'dress'] : ['top'],
  };
};
