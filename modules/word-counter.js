// word-counter.js — CJK-aware word counting utility + tag content extraction

/**
 * Regex matching CJK characters.
 */
const CJK_REGEX = /[\u{4E00}-\u{9FFF}\u{3040}-\u{309F}\u{30A0}-\u{30FF}\u{AC00}-\u{D7AF}]/gu;

/**
 * Count the number of "words" in a string with CJK support.
 *
 * Rules:
 *   - Each CJK character (Chinese/Japanese/Korean) counts as 1 word.
 *   - Non-CJK text is split by whitespace; each token that contains at
 *     least one letter (Unicode) counts as 1 word. Contractions like
 *     "don't" and hyphenations like "well-known" stay as 1 word.
 *   - Numbers and punctuation alone are NOT counted.
 *   - HTML tags are stripped before counting.
 *
 * @param {string} str - The text to count words in
 * @returns {number} Word count
 *
 * @example
 * countWords('Hello World')           // → 2
 * countWords('你好世界')                // → 4
 * countWords("don't count 123")       // → 2 (don't, count)
 * countWords('well-known café')       // → 2 (well-known, café)
 * countWords('今天我们 park 散步')      // → 7
 */
export function countWords(str) {
    if (!str || typeof str !== 'string') {
        return 0;
    }

    // Strip HTML tags (they never contribute to word count)
    const text = str.replace(/<[^>]*>/g, '');

    // Count CJK characters (each = 1 word)
    const cjkChars = text.match(CJK_REGEX) || [];

    // Remove CJK characters; remaining text gets split by whitespace
    const cleaned = text.replace(CJK_REGEX, ' ');
    const tokens = cleaned.split(/\s+/).filter(t => t.length > 0);

    // A word token must contain at least one Unicode letter
    const hasLetter = /\p{L}/u;
    const engWords = tokens.filter(t => hasLetter.test(t));

    return cjkChars.length + engWords.length;
}

/**
 * Count words in a message object, handling swipe variants.
 * @param {string} mes - Message text
 * @param {boolean} isUser - Whether this is a user message
 * @param {string[]} [swipes] - Swipe variants
 * @param {object} [tagOptions] - Tag filtering options
 * @returns {{ userWords: number, aiWords: number }}
 */
export function countWordsInMessage(mes, isUser, swipes, tagOptions) {
    const result = { userWords: 0, aiWords: 0 };

    const textToCount = tagOptions ? extractContent(mes, tagOptions) : mes;

    if (!isUser && Array.isArray(swipes) && swipes.length > 1) {
        for (let i = 1; i < swipes.length; i++) {
            const swipeText = tagOptions ? extractContent(swipes[i], tagOptions) : swipes[i];
            result.aiWords += countWords(swipeText);
        }
    }

    if (isUser) {
        result.userWords += countWords(textToCount);
    } else {
        result.aiWords += countWords(textToCount);
    }

    return result;
}

/**
 * Strip HTML comments (<!-- ... -->) from a string.
 * @param {string} text
 * @returns {string}
 */
function stripHtmlComments(text) {
    return text.replace(/<!--[\s\S]*?-->/g, '');
}

/**
 * Extract content from text based on tag filtering configuration.
 *
 * Filtering happens in this order:
 *   1. HTML comments (<!-- ... -->) are stripped if `filterComments` is true OR if
 *      `comment` / `!--` is in the exclude list.
 *   2. Exclude tags: removes <tag>...</tag> blocks, keeps everything else.
 *   3. Include tags: keeps only text inside <tag>...</tag> blocks, drops everything else.
 *   4. No filtering: returns raw text unchanged.
 *      (Note: countWords strips all HTML tags regardless, so <p> etc. never add to word counts.)
 *
 * @param {string} text - Raw message text
 * @param {object} options - Tag filtering options
 * @param {string[]} [options.includeTags] - Tags to INCLUDE (only count text in these tags).
 *        If empty/not set and useTagFiltering is true, counts ALL text.
 * @param {string[]} [options.excludeTags] - Tags to EXCLUDE (skip text in these tags).
 *        Takes precedence over includeTags if both are set.
 * @param {boolean} [options.useTagFiltering=false] - Whether to apply tag filtering.
 *        If false, returns raw text as-is.
 * @param {boolean} [options.filterComments=false] - Whether to strip HTML comments.
 *        Also auto-enabled if 'comment' or '!--' is in include/exclude lists.
 * @returns {string} Filtered text content
 *
 * @example
 * // Only count <content> tag content
 * extractContent(msg, { includeTags: ['content'], useTagFiltering: true })
 *
 * // Exclude <thought> and <reasoning> tags
 * extractContent(msg, { excludeTags: ['thought', 'reasoning'], useTagFiltering: true })
 *
 * // Exclude HTML comments too
 * extractContent(msg, { excludeTags: ['thought', '!--'], useTagFiltering: true })
 *
 * // No filtering — count everything
 * extractContent(msg, { useTagFiltering: false })
 */
export function extractContent(text, options = {}) {
    if (!text || typeof text !== 'string') return '';
    if (!options.useTagFiltering) {
        // Even without tag filtering, strip HTML comments if requested
        return options.filterComments ? stripHtmlComments(text) : text;
    }

    const includeTags = options.includeTags || [];
    const excludeTags = options.excludeTags || [];
    const filterComments = options.filterComments ||
        excludeTags.includes('comment') || excludeTags.includes('!--') ||
        includeTags.includes('comment') || includeTags.includes('!--');

    let result = text;

    // Step 1: Strip HTML comments if requested
    if (filterComments) {
        result = stripHtmlComments(result);
    }

    // Step 2: Exclude mode — remove specified tags, keep everything else
    if (excludeTags.length > 0) {
        // Skip pseudo-tags used for comment control
        const realExcludeTags = excludeTags.filter(t => t !== 'comment' && t !== '!--');
        for (const tag of realExcludeTags) {
            // Remove <tag>...</tag> blocks
            const regex = new RegExp(`<${tag}[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi');
            result = result.replace(regex, '');
        }
        for (const tag of realExcludeTags) {
            const selfClosingRegex = new RegExp(`<${tag}[^>]*\\/>`, 'gi');
            result = result.replace(selfClosingRegex, '');
        }
        return result;
    }

    // Step 3: Include mode — keep only specified tags' content
    if (includeTags.length > 0) {
        const realIncludeTags = includeTags.filter(t => t !== 'comment' && t !== '!--');
        const parts = [];
        for (const tag of realIncludeTags) {
            const regex = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'gi');
            let match;
            while ((match = regex.exec(result)) !== null) {
                parts.push(match[1]);
            }
        }
        return parts.join(' ');
    }

    // No tags specified (only comment filtering), return cleaned text
    return result;
}
