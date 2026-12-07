/**
 * Simple string hash using the djb2 algorithm, returns a hex string.
 *
 * @param str the string to hash.
 * @returns a hex-encoded 32-bit hash.
 */
export function hashString(str: string): string {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(16);
}

/**
 * Returns the index of the first occurrence of a substring in a string that matches a regular expression.
 *
 * @param text The string to search in.
 * @param re The regular expression to search for.
 * @param startPos The position in the string at which to begin the search. Defaults to 0.
 */
export const regexIndexOf = function (
  text: string,
  re: RegExp,
  startPos?: number
) {
  startPos = startPos || 0;

  if (!re.global) {
    const flags = "g" + (re.multiline ? "m" : "") + (re.ignoreCase ? "i" : "");
    re = new RegExp(re.source, flags);
  }

  re.lastIndex = startPos;
  const match = re.exec(text);

  if (match) {
    return match.index;
  } else {
    return -1;
  }
};

/**
 * Returns the index of the last occurrence of a substring in a string that matches a regular expression.
 *
 * @param text The string to search in.
 * @param re The regular expression to search for.
 * @param startPos The position in the string at which to begin the search. Defaults to the end of the string.
 */
export const regexLastIndexOf = function (
  text: string,
  re: RegExp,
  startPos?: number
) {
  startPos = startPos === undefined ? text.length : startPos;

  if (!re.global) {
    const flags = "g" + (re.multiline ? "m" : "") + (re.ignoreCase ? "i" : "");
    re = new RegExp(re.source, flags);
  }

  let lastSuccess = -1;
  for (let pos = 0; pos <= startPos; pos++) {
    re.lastIndex = pos;

    const match = re.exec(text);
    if (!match) {
      break;
    }

    pos = match.index;
    if (pos <= startPos) {
      lastSuccess = pos;
    }
  }

  return lastSuccess;
};

/**
 * The scripts this codebase cannot tokenize: they are written without spaces
 * between words, while `buildProbeQuery` splits the prompt on whitespace and
 * drops any term shorter than two characters. A whole sentence in one of these
 * scripts therefore arrives as a single long "word" that a lexical `tsquery`
 * cannot match, so the gate refuses it for a reason that has nothing to do with
 * the workspace.
 */
const WhitespaceFreeScript =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Khmer}\p{Script=Lao}\p{Script=Myanmar}]/u;

/**
 * The share of letters that must belong to a whitespace-free script for the
 * prompt to be classified as one. Pinned at 50%: a plain majority, so an even
 * split between scripts is *not* classified as whitespace-free. The threshold is
 * a pinned decision rather than a tuned constant – the goal is to make the
 * ceiling measurable in logs, not to maximize classification accuracy.
 */
const UntokenizableScriptRatio = 0.5;

/**
 * Reports whether a prompt is written in a script the term extractor cannot
 * tokenize. The extractor splits on whitespace (`buildProbeQuery`), so a
 * whitespace-free script degrades to one long unmatchable "word". The caller
 * uses it to route such a prompt to retrieval over the raw text instead of the
 * extracted query; the retrieval result alone decides whether the prompt is
 * grounded.
 *
 * @param normalizedPrompt the prompt as returned by `normalize` – never raw user
 *   text, because the ratio is measured over letters and raw text still carries
 *   punctuation and the like.
 * @returns true when whitespace-free-script letters are at least 50% of all
 *   letters in the prompt, false otherwise.
 */
export function isUntokenizableScript(normalizedPrompt: string): boolean {
  const letters = normalizedPrompt.match(/\p{L}/gu) ?? [];

  if (!letters.length) {
    return false;
  }

  const untokenizable = letters.filter((letter) =>
    WhitespaceFreeScript.test(letter)
  ).length;

  return untokenizable / letters.length >= UntokenizableScriptRatio;
}
