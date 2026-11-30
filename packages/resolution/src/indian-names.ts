export interface NormaliseIndianNameOptions {
  /**
   * Optional evidenced full-name tokens (e.g., from a verified subject name)
   * used solely to expand single-letter initials when explicitly evidenced.
   */
  expandInitialsFrom?: string[];
}

export type InitialPattern = "initial_first" | "initial_last" | "mixed" | "none";

export interface NormalisedIndianNameResult {
  original: string;
  normalised: string;
  tokens: string[];
  canonicalKey: string;
  phoneticKey: string;
  hasIndicScript: boolean;
  expandedInitials: boolean;
  kinshipContext?: string;
  initialPattern: InitialPattern;
}

export interface NameComparisonResult {
  exactNormalisedMatch: boolean;
  tokenOrderMatch: boolean;
  phoneticTransliterationMatch: boolean;
  initialExpandedMatch: boolean;
}

const HONORIFICS = new Set([
  "shri",
  "shree",
  "sri",
  "smt",
  "kumari",
  "km",
  "mr",
  "mrs",
  "ms",
  "miss",
  "dr",
  "prof",
  "adv",
  "ca",
  "cs",
  "kum",
  "er",
  "engr",
  "col",
  "maj",
  "capt",
  "lt",
  "gen",
  "justice",
  "hon",
  "ji",
  "sahib",
  "saheb"
]);

// Devanagari (\u0900-\u097F) basic phonetic transliteration map
const DEVANAGARI_MAP: Record<string, string> = {
  "अ": "a", "आ": "a", "इ": "i", "ई": "i", "उ": "u", "ऊ": "u", "ऋ": "ri",
  "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "अं": "am", "अः": "ah",
  "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "ृ": "ri",
  "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ं": "n", "ः": "h", "ँ": "n",
  "्": "",
  "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "ng",
  "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "ny",
  "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
  "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
  "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
  "य": "y", "र": "r", "ल": "l", "व": "v",
  "श": "sh", "ष": "sh", "स": "s", "ह": "h",
  "क्ष": "ksh", "त्र": "tr", "ज्ञ": "gy",
  "क़": "q", "ख़": "kh", "ग़": "g", "ज़": "z", "फ़": "f", "ड़": "r", "ढ़": "rh"
};

// Kannada (\u0C80-\u0CFF) basic phonetic transliteration map
const KANNADA_MAP: Record<string, string> = {
  "ಅ": "a", "ಆ": "a", "ಇ": "i", "ಈ": "i", "ಉ": "u", "ಊ": "u", "ಋ": "ri",
  "ಎ": "e", "ಏ": "e", "ಐ": "ai", "ಒ": "o", "ಓ": "o", "ಔ": "au",
  "ಾ": "a", "ಿ": "i", "ೀ": "i", "ು": "u", "ೂ": "u", "ೃ": "ri",
  "ೆ": "e", "ೇ": "e", "ೈ": "ai", "ೊ": "o", "ೋ": "o", "ೌ": "au",
  "ಂ": "m", "ಃ": "h", "್": "",
  "ಕ": "k", "ಖ": "kh", "ಗ": "g", "ಘ": "gh", "ಙ": "ng",
  "ಚ": "ch", "ಛ": "chh", "ಜ": "j", "ಝ": "jh", "ಞ": "ny",
  "ಟ": "t", "ಠ": "th", "ಡ": "d", "ಢ": "dh", "ಣ": "n",
  "ತ": "t", "ಥ": "th", "ದ": "d", "ಧ": "dh", "ನ": "n",
  "ಪ": "p", "ಫ": "ph", "ಬ": "b", "ಭ": "bh", "ಮ": "m",
  "ಯ": "y", "ರ": "r", "ಲ": "l", "ವ": "v",
  "ಶ": "sh", "ಷ": "sh", "ಸ": "s", "ಹ": "h", "ಳ": "l"
};

// Tamil (\u0B80-\u0BFF) basic phonetic transliteration map
const TAMIL_MAP: Record<string, string> = {
  "அ": "a", "ஆ": "a", "இ": "i", "ஈ": "i", "உ": "u", "ஊ": "u",
  "எ": "e", "ஏ": "e", "ஐ": "ai", "ஒ": "o", "ஓ": "o", "ஔ": "au",
  "ா": "a", "ி": "i", "ீ": "i", "ு": "u", "ூ": "u",
  "ெ": "e", "ே": "e", "ை": "ai", "ொ": "o", "ோ": "o", "ௌ": "au",
  "்": "", "ஃ": "h",
  "க": "k", "ங": "ng", "ச": "ch", "ஜ": "j", "ஞ": "ny",
  "ட": "t", "ண": "n", "த": "t", "ந": "n", "ன": "n",
  "ப": "p", "ம": "m", "ய": "y", "ர": "r", "ற": "r",
  "ல": "l", "ள": "l", "ழ": "zh", "வ": "v",
  "ஶ": "sh", "ஷ": "sh", "ஸ": "s", "ஹ": "h"
};

// Telugu (\u0C00-\u0C7F) basic phonetic transliteration map
const TELUGU_MAP: Record<string, string> = {
  "అ": "a", "ఆ": "a", "ఇ": "i", "ఈ": "i", "ఉ": "u", "ఊ": "u", "ఋ": "ri",
  "ఎ": "e", "ఏ": "e", "ఐ": "ai", "ఒ": "o", "ఓ": "o", "ఔ": "au",
  "ా": "a", "ి": "i", "ీ": "i", "ు": "u", "ూ": "u", "ృ": "ri",
  "ె": "e", "ే": "e", "ై": "ai", "ొ": "o", "ో": "o", "ౌ": "au",
  "ం": "m", "ః": "h", "్": "",
  "క": "k", "ఖ": "kh", "గ": "g", "ఘ": "gh", "ఙ": "ng",
  "చ": "ch", "ఛ": "chh", "జ": "j", "ఝ": "jh", "ఞ": "ny",
  "ట": "t", "ఠ": "th", "డ": "d", "ఢ": "dh", "ణ": "n",
  "త": "t", "థ": "th", "ద": "d", "ధ": "dh", "న": "n",
  "ప": "p", "ఫ": "ph", "బ": "b", "భ": "bh", "మ": "m",
  "య": "y", "ర": "r", "ల": "l", "వ": "v",
  "శ": "sh", "ష": "sh", "స": "s", "హ": "h", "ళ": "l"
};

// Bengali (\u0980-\u09FF) basic phonetic transliteration map
const BENGALI_MAP: Record<string, string> = {
  "অ": "a", "আ": "a", "ই": "i", "ঈ": "i", "উ": "u", "ঊ": "u", "ঋ": "ri",
  "এ": "e", "ঐ": "oi", "ও": "o", "ঔ": "ou",
  "া": "a", "ি": "i", "ী": "i", "ু": "u", "ূ": "u", "ৃ": "ri",
  "ে": "e", "ৈ": "oi", "ো": "o", "ৌ": "ou", "ং": "ng", "ঃ": "h", "ঁ": "n", "্": "",
  "ক": "k", "খ": "kh", "গ": "g", "ঘ": "gh", "ঙ": "ng",
  "চ": "ch", "ছ": "chh", "জ": "j", "ঝ": "jh", "ঞ": "ny",
  "ট": "t", "ঠ": "th", "ড": "d", "ঢ": "dh", "ণ": "n",
  "ত": "t", "থ": "th", "দ": "d", "ধ": "dh", "ন": "n",
  "প": "p", "ফ": "ph", "ব": "b", "ভ": "bh", "ম": "m",
  "য": "j", "র": "r", "ল": "l", "শ": "sh", "ষ": "sh", "স": "s", "হ": "h",
  "য়": "y", "ড়": "r", "ঢ়": "rh"
};

// Gujarati (\u0A80-\u0AFF) basic phonetic transliteration map
const GUJARATI_MAP: Record<string, string> = {
  "અ": "a", "આ": "a", "ઇ": "i", "ઈ": "i", "ઉ": "u", "ઊ": "u", "ઋ": "ri",
  "એ": "e", "ઐ": "ai", "ઓ": "o", "ઔ": "au",
  "ા": "a", "િ": "i", "ી": "i", "ુ": "u", "ૂ": "u", "ૃ": "ri",
  "ે": "e", "ૈ": "ai", "ો": "o", "ૌ": "au", "ં": "n", "ઃ": "h", "્": "",
  "ક": "k", "ખ": "kh", "ગ": "g", "ઘ": "gh", "ઙ": "ng",
  "ચ": "ch", "છ": "chh", "જ": "j", "ઝ": "jh", "ઞ": "ny",
  "ટ": "t", "ઠ": "th", "ડ": "d", "ઢ": "dh", "ણ": "n",
  "ત": "t", "થ": "th", "દ": "d", "ધ": "dh", "ન": "n",
  "પ": "p", "ફ": "ph", "બ": "b", "ભ": "bh", "મ": "m",
  "ય": "y", "ર": "r", "લ": "l", "વ": "v", "શ": "sh", "ષ": "sh", "સ": "s", "હ": "h", "ળ": "l"
};

// Gurmukhi (\u0A00-\u0A7F) basic phonetic transliteration map
const GURMUKHI_MAP: Record<string, string> = {
  "ਅ": "a", "ਆ": "a", "ਇ": "i", "ਈ": "i", "ਉ": "u", "ਊ": "u",
  "ਏ": "e", "ਐ": "ai", "ਓ": "o", "ਔ": "au",
  "ਾ": "a", "ਿ": "i", "ੀ": "i", "ੁ": "u", "ੂ": "u",
  "ੇ": "e", "ੈ": "ai", "ੋ": "o", "ੌ": "au", "ਂ": "n", "ੰ": "n", "੍": "",
  "ਕ": "k", "ਖ": "kh", "ਗ": "g", "ਘ": "gh", "ਙ": "ng",
  "ਚ": "ch", "ਛ": "chh", "ਜ": "j", "ਝ": "jh", "ਞ": "ny",
  "ਟ": "t", "ਠ": "th", "ਡ": "d", "ਢ": "dh", "ਣ": "n",
  "ਤ": "t", "ਥ": "th", "ਦ": "d", "ਧ": "dh", "ਨ": "n",
  "ਪ": "p", "ਫ": "ph", "ਬ": "b", "ਭ": "bh", "ਮ": "m",
  "ਯ": "y", "ਰ": "r", "ਲ": "l", "ਵ": "v", "ਸ": "s", "ਸ਼": "sh", "ਹ": "h"
};

// Malayalam (\u0D00-\u0D7F) basic phonetic transliteration map
const MALAYALAM_MAP: Record<string, string> = {
  "അ": "a", "ആ": "a", "ഇ": "i", "ഈ": "i", "ഉ": "u", "ഊ": "u", "ഋ": "ri",
  "എ": "e", "ഏ": "e", "ഐ": "ai", "ഒ": "o", "ഓ": "o", "ഔ": "au",
  "ാ": "a", "ി": "i", "ീ": "i", "ു": "u", "ൂ": "u", "ൃ": "ri",
  "െ": "e", "േ": "e", "ൈ": "ai", "ൊ": "o", "ോ": "o", "ൗ": "au", "ം": "m", "ഃ": "h", "്": "",
  "ക": "k", "ഖ": "kh", "ഗ": "g", "ഘ": "gh", "ങ": "ng",
  "ച": "ch", "ഛ": "chh", "ജ": "j", "ഝ": "jh", "ഞ": "ny",
  "ട": "t", "ഠ": "th", "ഡ": "d", "ഢ": "dh", "ണ": "n",
  "ത": "t", "ഥ": "th", "ദ": "d", "ധ": "dh", "ന": "n",
  "പ": "p", "ഫ": "ph", "ബ": "b", "ഭ": "bh", "മ": "m",
  "യ": "y", "ര": "r", "ല": "l", "വ": "v", "ശ": "sh", "ഷ": "sh", "സ": "s", "ഹ": "h", "ള": "l", "ഴ": "zh", "റ": "r"
};

// Odia (\u0B00-\u0B7F) basic phonetic transliteration map
const ODIA_MAP: Record<string, string> = {
  "ଅ": "a", "ଆ": "a", "ଇ": "i", "ଈ": "i", "ଉ": "u", "ଊ": "u", "ଋ": "ri",
  "ଏ": "e", "ଐ": "ai", "ଓ": "o", "ଔ": "au",
  "ା": "a", "ି": "i", "ୀ": "i", "ୁ": "u", "ୂ": "u", "ୃ": "ri",
  "େ": "e", "ୈ": "ai", "ୋ": "o", "ୌ": "au", "ଂ": "ng", "ଃ": "h", "ଁ": "n", "୍": "",
  "କ": "k", "ଖ": "kh", "ଗ": "g", "ଘ": "gh", "ଙ": "ng",
  "ଚ": "ch", "ଛ": "chh", "ଜ": "j", "ଝ": "jh", "ଞ": "ny",
  "ଟ": "t", "ଠ": "th", "ଡ": "d", "ଢ": "dh", "ଣ": "n",
  "ତ": "t", "ଥ": "th", "ଦ": "d", "ଧ": "dh", "ନ": "n",
  "ପ": "p", "ଫ": "ph", "ବ": "b", "ଭ": "bh", "ମ": "m",
  "ଯ": "j", "ର": "r", "ଲ": "l", "ଳ": "l", "ଶ": "sh", "ଷ": "sh", "ସ": "s", "ହ": "h"
};

const INDIC_CONSONANTS_RE =
  /[\u0915-\u0939\u0958-\u095F\u0995-\u09B9\u0A15-\u0A39\u0A95-\u0AB9\u0B15-\u0B39\u0B95-\u0BB9\u0C15-\u0C39\u0C95-\u0CB9\u0D15-\u0D39\u0CDE]/;
const INDIC_MATRA_OR_HALANT_RE =
  /[\u093E-\u094D\u09BE-\u09CD\u0A3E-\u0A4D\u0ABE-\u0ACD\u0B3E-\u0B4D\u0BBE-\u0BCD\u0C3E-\u0C4D\u0CBE-\u0CCD\u0D3E-\u0D4D]/;

function containsIndicScript(input: string): boolean {
  return /[\u0900-\u0D7F]/.test(input);
}

/**
 * Transliterates Devanagari, Kannada, Tamil, and Telugu characters to a basic Latin phonetic string.
 * Used strictly as a candidate-generation aid, never as identity proof (§14.2).
 */
export function transliterateIndicToLatin(input: string): string {
  const nfkc = input.normalize("NFKC");
  let out = "";
  const chars = Array.from(nfkc);

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i] ?? "";
    const next = chars[i + 1] ?? "";
    const pair = ch + next;

    if (DEVANAGARI_MAP[pair] !== undefined) {
      out += DEVANAGARI_MAP[pair];
      i += 1;
      continue;
    }

    const mapped =
      DEVANAGARI_MAP[ch] ??
      KANNADA_MAP[ch] ??
      TAMIL_MAP[ch] ??
      TELUGU_MAP[ch] ??
      BENGALI_MAP[ch] ??
      GUJARATI_MAP[ch] ??
      GURMUKHI_MAP[ch] ??
      MALAYALAM_MAP[ch] ??
      ODIA_MAP[ch];
    if (mapped !== undefined) {
      out += mapped;
      // Add inherent schwa 'a' for Indic consonants not followed by a matra, halant, or word end
      if (
        INDIC_CONSONANTS_RE.test(ch) &&
        next !== "" &&
        !/\s/.test(next) &&
        !INDIC_MATRA_OR_HALANT_RE.test(next)
      ) {
        out += "a";
      }
      continue;
    }

    out += ch;
  }

  return out;
}

/**
 * Folds common Indian Romanisation variations including Hindi/Marathi phonetic patterns
 * (aa->a, ee->i, oo->u, au/ou->o, ai->e, v/w, sh/s, ph/f, z/j, q/k, dny/gy/jn, aspirated stops).
 */
export function foldPhoneticLatin(input: string): string {
  return input
    .toLowerCase()
    .replace(/dny/g, "gy")
    .replace(/jn/g, "gy")
    .replace(/ksh/g, "ks")
    .replace(/aa/g, "a")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/au|ou/g, "o")
    .replace(/ai/g, "e")
    .replace(/ph/g, "f")
    .replace(/sh|zh/g, "s")
    .replace(/w/g, "v")
    .replace(/z/g, "j")
    .replace(/q/g, "k")
    .replace(/([kgcjtdpb])h/g, "$1")
    .replace(/([a-z])\1+/g, "$1")
    .trim();
}

function cleanAndTokenise(input: string): string[] {
  const nfkc = input.normalize("NFKC").toLowerCase();
  // Replace punctuation with spaces while preserving Indic/Latin letters and digits
  const cleaned = nfkc.replace(/[^\p{L}\p{N}\s]/gu, " ");
  const rawTokens = cleaned.split(/\s+/).filter((t) => t.length > 0);
  return rawTokens.filter((token) => !HONORIFICS.has(token));
}

/**
 * Deterministic Indian name normaliser (§14.2).
 * - Applies NFKC Unicode normalisation
 * - Removes common honorifics and punctuation
 * - Produces token-order-independent canonical key
 * - Optionally expands single-letter initials when explicitly evidenced
 * - Generates Indic transliteration phonetic key (capped at T2 in resolver)
 * - Never infers caste, religion, ethnicity, or gender
 */
function extractKinshipClause(input: string): {
  primaryName: string;
  kinshipContext?: string;
} {
  const match = input.match(/\b(?:s\/o|d\/o|w\/o|c\/o)\b\s+(.+)$/i);
  if (!match || match.index === undefined) {
    return { primaryName: input };
  }
  return {
    primaryName: input.slice(0, match.index).trim(),
    kinshipContext: match[1]?.trim() || undefined
  };
}

export function normaliseIndianName(
  name: string,
  options: NormaliseIndianNameOptions = {}
): NormalisedIndianNameResult {
  const { primaryName, kinshipContext } = extractKinshipClause(name);
  const hasIndicScript = containsIndicScript(primaryName);
  const latinSource = hasIndicScript ? transliterateIndicToLatin(primaryName) : primaryName;
  let tokens = cleanAndTokenise(latinSource);
  const rawPreExpansion = [...tokens];
  let expandedInitials = false;

  if (options.expandInitialsFrom && options.expandInitialsFrom.length > 0) {
    const candidatePools = options.expandInitialsFrom
      .flatMap((n) => cleanAndTokenise(containsIndicScript(n) ? transliterateIndicToLatin(n) : n))
      .filter((t) => t.length > 1);

    tokens = tokens.map((token) => {
      if (token.length === 1) {
        const matches = candidatePools.filter((cand) => cand.startsWith(token));
        if (matches.length === 1 && matches[0] !== undefined) {
          expandedInitials = true;
          return matches[0];
        }
      }
      return token;
    });
  }

  const normalised = tokens.join(" ");
  const sortedTokens = [...tokens].sort((a, b) => a.localeCompare(b));
  const canonicalKey = sortedTokens.join(" ");
  const phoneticKey = sortedTokens.map((t) => foldPhoneticLatin(t)).join(" ");

  const hasLeadingInitial = (rawPreExpansion[0]?.length ?? 0) === 1;
  const hasTrailingInitial =
    rawPreExpansion.length > 1 &&
    (rawPreExpansion[rawPreExpansion.length - 1]?.length ?? 0) === 1;
  const initialPattern: InitialPattern =
    hasLeadingInitial && hasTrailingInitial
      ? "mixed"
      : hasLeadingInitial
        ? "initial_first"
        : hasTrailingInitial
          ? "initial_last"
          : rawPreExpansion.some((t) => t.length === 1)
            ? "mixed"
            : "none";

  return {
    original: name,
    normalised,
    tokens: sortedTokens,
    canonicalKey,
    phoneticKey,
    hasIndicScript,
    expandedInitials,
    kinshipContext,
    initialPattern
  };
}

/**
 * Compares two Indian names deterministically across normalised, token-order,
 * phonetic/transliteration, and initial-expanded dimensions.
 */
export function compareIndianNames(
  a: string,
  b: string,
  options: NormaliseIndianNameOptions = {}
): NameComparisonResult {
  const normA = normaliseIndianName(a, options);
  const normB = normaliseIndianName(b, options);

  const exactNormalisedMatch =
    normA.normalised.length > 0 && normA.normalised === normB.normalised;
  const tokenOrderMatch =
    normA.canonicalKey.length > 0 && normA.canonicalKey === normB.canonicalKey;
  const phoneticTransliterationMatch =
    normA.phoneticKey.length > 0 && normA.phoneticKey === normB.phoneticKey;
  const initialExpandedMatch =
    (normA.expandedInitials || normB.expandedInitials) &&
    (tokenOrderMatch || phoneticTransliterationMatch);

  return {
    exactNormalisedMatch,
    tokenOrderMatch,
    phoneticTransliterationMatch,
    initialExpandedMatch
  };
}
