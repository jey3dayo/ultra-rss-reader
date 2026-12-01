const JAPANESE_TEXT_PATTERN = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
// A break before these would split a Japanese phrase from its particle/inflection or detach punctuation.
const ATTACH_TO_PREVIOUS_PATTERN = /^[\p{Script=Hiragana}ー々、。，．,.!?！？…)）」』】〉》\]]/u;
const ATTACH_TO_NEXT_PATTERN = /[(（「『【〈《[]$/u;
const TRAILING_WHITESPACE_PATTERN = /\s+$/u;

const Segmenter = Intl.Segmenter;

function createSegmenters(locale: string | undefined) {
  if (typeof Segmenter !== "function") return null;
  return {
    sentence: new Segmenter(locale, { granularity: "sentence" }),
    word: new Segmenter(locale, { granularity: "word" }),
  };
}

const defaultSegmenters = createSegmenters(undefined);
const japaneseSegmenters = createSegmenters("ja");

export type ToastMessageSentence = {
  segments: string[];
  trailingWhitespace: string;
};

function joinPhraseSegments(words: string[]): string[] {
  const phrases: string[] = [];
  for (const word of words) {
    const previous = phrases.at(-1);
    if (previous !== undefined && (ATTACH_TO_PREVIOUS_PATTERN.test(word) || ATTACH_TO_NEXT_PATTERN.test(previous))) {
      phrases[phrases.length - 1] = previous + word;
    } else {
      phrases.push(word);
    }
  }
  return phrases;
}

/**
 * Splits toast copy into sentences, each holding phrase-sized segments that callers join with `<wbr>`.
 * Sentences let callers prefer a break right after 「。」 over one inside the next sentence.
 */
export function segmentToastMessage(message: string, _locale?: string): ToastMessageSentence[] | null {
  const segmenters = JAPANESE_TEXT_PATTERN.test(message) ? japaneseSegmenters : defaultSegmenters;
  if (segmenters === null) return null;

  return Array.from(segmenters.sentence.segment(message), ({ segment }) => {
    const trailingWhitespace = TRAILING_WHITESPACE_PATTERN.exec(segment)?.[0] ?? "";
    const body = segment.slice(0, segment.length - trailingWhitespace.length);
    const words = Array.from(segmenters.word.segment(body), (word) => word.segment);
    return { segments: joinPhraseSegments(words), trailingWhitespace };
  });
}
