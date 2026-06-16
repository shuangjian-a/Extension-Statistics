// stat-tracker.js — Real-time event listeners for statistics tracking

import { countWords, extractContent } from './word-counter.js';
import {
    updateChatDailyRecord,
    replaceChatDailyRecord,
    deleteChatRecords,
    updateCharacterMeta,
    getDailyRecords,
    getLastCheckDate,
    setLastCheckDate,
} from './data-store.js';

/**
 * @typedef {Object} TrackerState
 * @property {Function|null} debounceTimer - Debounce timer for storage writes
 */

/** @type {TrackerState} */
const state = {
    debounceTimer: null,
};

const DEBOUNCE_MS = 2000;
const SESSION_TIMEOUT_MS = 30 * 60 * 1000; // 30 min inactivity ends session

/**
 * Format a Date to 'YYYY-MM-DD'.
 * @param {Date} date
 * @returns {string}
 */
function formatDate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/**
 * Get today's date string in local timezone.
 * @returns {string}
 */
function todayStr() {
    return formatDate(new Date());
}

/**
 * Debounce wrapper for storage writes.
 * @param {Function} fn
 */
function debouncedWrite(fn) {
    if (state.debounceTimer) {
        clearTimeout(state.debounceTimer);
    }
    state.debounceTimer = setTimeout(() => {
        fn();
        state.debounceTimer = null;
    }, DEBOUNCE_MS);
}

/**
 * Get the entity name for tracking (character name or group identifier).
 * @param {object} context - SillyTavern getContext() result
 * @returns {{ name: string, isGroup: boolean }}
 */
function getTrackingEntity(context) {
    if (context.groupId) {
        // Group chat — use group ID as the tracking key
        return { name: `__group__${context.groupId}`, isGroup: true };
    }
    // Use the character's name2 (display name) or fall back
    const charName = context.name2 || context.characters?.[context.characterId]?.name;
    return { name: charName || 'unknown', isGroup: false };
}

/**
 * Check if a message event type should be counted.
 * @param {string} type - Event type string
 * @returns {boolean}
 */
function shouldCountEvent(type) {
    // Skip: swipe (preexisting message), impersonate (testing characters),
    // continue (appending to existing message — word diff handled separately)
    if (!type) return true;
    const skipTypes = ['swipe', 'impersonate', 'continue'];
    return !skipTypes.includes(type);
}

/**
 * Handle MESSAGE_SENT event.
 * @param {number} messageId
 */
export async function handleMessageSent(messageId) {
    const context = SillyTavern.getContext();
    const message = context.chat?.[messageId];
    if (!message) return;
    if (message.is_system && !trackerConfig.countHiddenMessages) return;

    const { name, isGroup } = getTrackingEntity(context);
    if (!name) return;

    const now = Date.now();
    const dateStr = todayStr();
    // User messages never have tags — always count full text
    const wordCount = countWords(message.mes || '');

    // Get the chat ID for per-chat-file tracking
    const chatId = context.chatId || 'current';

    // Update per-chat daily record (also aggregates to per-character)
    await updateChatDailyRecord(dateStr, name, chatId, {
        uwc: wordCount,
        umc: 1,
    });

    // Update character meta
    const records = await getDailyRecords();
    const existing = records[dateStr]?.[name];
    const isNewDay = !existing || (existing.umc + existing.amc <= 1);

    await updateCharacterMeta(name, now, isNewDay);

    // Check period boundaries after tracking
    debouncedWrite(() => checkPeriodBoundary());
}

/**
 * Handle MESSAGE_RECEIVED event.
 * @param {number} messageId
 * @param {string} type - Event type ('swipe', 'normal', etc.)
 */
export async function handleMessageReceived(messageId, type) {
    const context = SillyTavern.getContext();
    const message = context.chat?.[messageId];
    if (!message || message.is_user) return;
    if (message.is_system && !trackerConfig.countHiddenMessages) return;

    const { name } = getTrackingEntity(context);
    if (!name) return;
    const chatId = context.chatId || 'current';
    const tagOpts = getTagOptions();
    const textToCount = tagOpts ? extractContent(message.mes || '', tagOpts) : (message.mes || '');
    const wordCount = countWords(textToCount);

    // Handle new swipe generation separately:
    // MESSAGE_SWIPED already recalculated stats removing the old text.
    // Now add the new swipe's word count WITHOUT incrementing message count.
    if (type === 'swipe') {
        const dateStr = message.send_date ? formatDate(new Date(message.send_date)) : todayStr();
        await updateChatDailyRecord(dateStr, name, chatId, {
            awc: wordCount,
            amc: 0,   // Don't increment — message already counted
        });
        return;
    }

    if (!shouldCountEvent(type)) return;

    const dateStr = todayStr();

    // Count only the current message text — NOT all swipe variants.
    // Swipe changes are handled by handleMessageSwiped on MESSAGE_SWIPED.
    await updateChatDailyRecord(dateStr, name, chatId, {
        awc: wordCount,
        amc: 1,
    });

    // Check period boundaries
    debouncedWrite(() => checkPeriodBoundary());
}

/**
 * Shared helper: recalculate stats for a single date from the chat array
 * and replace stored records (both per-chat and per-character).
 */
async function recalcDayStats(dateStr, chat, name, chatId, tagOpts) {
    const s = { uwc: 0, awc: 0, umc: 0, amc: 0 };
    for (const m of chat) {
        if (!m) continue;
        if (m.is_system && !trackerConfig.countHiddenMessages) continue;
        const d = m.send_date ? formatDate(new Date(m.send_date)) : todayStr();
        if (d !== dateStr) continue;

        if (m.is_user) {
            s.uwc += countWords(m.mes || '');
            s.umc++;
        } else {
            const textToCount = tagOpts ? extractContent(m.mes || '', tagOpts) : (m.mes || '');
            s.awc += countWords(textToCount);
            s.amc++;
            // NOTE: Swipe variants are NOT counted individually.
            // Only the current text (m.mes) counts. Swipe changes
            // trigger handleMessageSwiped which recalculates.
        }
    }
    await replaceChatDailyRecord(dateStr, name, chatId, s);
}

/**
 * Handle MESSAGE_DELETED event.
 * Recalculates stats from remaining chat messages to maintain data integrity.
 * Handles: single message deletion, bulk delete, swipe deletion, regenerate.
 */
export async function handleMessageDeleted() {
    const context = SillyTavern.getContext();
    const chat = context.chat || [];
    const { name } = getTrackingEntity(context);
    if (!name) return;
    const chatId = context.chatId || 'current';
    const tagOpts = getTagOptions();

    // Collect unique dates from remaining messages
    const dates = new Set();
    for (const msg of chat) {
        if (!msg) continue;
        if (msg.is_system && !trackerConfig.countHiddenMessages) continue;
        dates.add(msg.send_date ? formatDate(new Date(msg.send_date)) : todayStr());
    }

    // Recalculate stats for each affected date
    for (const dateStr of dates) {
        await recalcDayStats(dateStr, chat, name, chatId, tagOpts);
    }
}

/**
 * Handle MESSAGE_SWIPED event.
 * Recalculates stats for the affected date when user views a different swipe variant.
 * @param {number} mesId
 */
export async function handleMessageSwiped(mesId) {
    const context = SillyTavern.getContext();
    const chat = context.chat || [];
    const { name } = getTrackingEntity(context);
    if (!name) return;
    const chatId = context.chatId || 'current';
    const tagOpts = getTagOptions();

    const msg = chat[mesId];
    // Don't check !msg.mes here — during new swipe generation the text is
    // temporarily empty, and we still need to recalculate to remove old word counts.
    if (!msg) return;
    const dateStr = msg.send_date ? formatDate(new Date(msg.send_date)) : todayStr();

    await recalcDayStats(dateStr, chat, name, chatId, tagOpts);
}

/**
 * Handle MESSAGE_EDITED event.
 * Recalculates stats for the affected date when a message is edited.
 * @param {number} messageId
 */
export async function handleMessageEdited(messageId) {
    const context = SillyTavern.getContext();
    const chat = context.chat || [];
    const { name } = getTrackingEntity(context);
    if (!name) return;
    const chatId = context.chatId || 'current';
    const tagOpts = getTagOptions();

    const msg = chat[messageId];
    if (!msg) return;
    const dateStr = msg.send_date ? formatDate(new Date(msg.send_date)) : todayStr();

    await recalcDayStats(dateStr, chat, name, chatId, tagOpts);
}

/**
 * Handle CHAT_CHANGED event — no-op (session tracking removed).
 */
export async function handleChatChanged() {
    // Session tracking has been removed
}

/**
 * Handle CHAT_LOADED event — no-op (session tracking removed).
 */
export async function handleChatLoaded() {
    // Session tracking has been removed
}

/**
 * Handle CHAT_DELETED event.
 * Removes all stored records for the deleted chat file and recalculates
 * per-character aggregates and character meta from remaining data.
 * @param {string} chatFileName - Chat file name (without .jsonl extension)
 */
export async function handleChatDeleted(chatFileName) {
    if (!chatFileName) return;
    const context = SillyTavern.getContext();
    const { name } = getTrackingEntity(context);
    if (!name) return;

    await deleteChatRecords(name, chatFileName);
}

// ─── Tracker Configuration ────────────────────────────────────

/** @type {{ dormantDaysThreshold: number, tagOptions: object|null, countHiddenMessages: boolean }} */
let trackerConfig = {
    dormantDaysThreshold: 30,
    tagOptions: null,
    countHiddenMessages: false,
};

/**
 * Update tracker configuration (called from index.js after settings load).
 * @param {Partial<typeof trackerConfig>} config
 */
export function setTrackerConfig(config) {
    if (config.dormantDaysThreshold != null) {
        trackerConfig.dormantDaysThreshold = config.dormantDaysThreshold;
    }
    if (config.tagOptions !== undefined) {
        trackerConfig.tagOptions = config.tagOptions;
    }
    if (config.countHiddenMessages !== undefined) {
        trackerConfig.countHiddenMessages = config.countHiddenMessages;
    }
}

/**
 * Get current tag filtering options for word counting.
 * @returns {object|null} Tag options or null if no filtering
 */
function getTagOptions() {
    return trackerConfig.tagOptions;
}

/**
 * Check if a period boundary has been crossed (month, quarter, year).
 * If so, trigger report generation for the completed period.
 * This is exported so index.js can call it on APP_READY too.
 */
export async function checkPeriodBoundary() {
    const today = new Date();
    const todayStrDate = formatDate(today);
    const lastCheck = await getLastCheckDate();

    if (lastCheck === todayStrDate) {
        return; // Already checked today
    }

    let needsUpdate = false;
    const reportOptions = { dormantDaysThreshold: trackerConfig.dormantDaysThreshold };

    if (lastCheck) {
        const lastDate = new Date(lastCheck + 'T00:00:00');

        // Month boundary
        if (lastDate.getMonth() !== today.getMonth() || lastDate.getFullYear() !== today.getFullYear()) {
            const prevYear = lastDate.getFullYear();
            const prevMonth = lastDate.getMonth() + 1;
            // Import dynamically to avoid circular deps at module level
            const { generateReport } = await import('./report-generator.js');
            try {
                const report = await generateReport('monthly', prevYear, prevMonth, reportOptions);
                if (report) {
                    console.log(`[Statistics] Generated monthly report: ${prevYear}-${String(prevMonth).padStart(2, '0')}`);
                }
            } catch (e) {
                console.error('[Statistics] Failed to generate monthly report:', e);
            }
            needsUpdate = true;
        }

        // Quarter boundary
        const lastQuarter = Math.floor(lastDate.getMonth() / 3);
        const todayQuarter = Math.floor(today.getMonth() / 3);
        if (lastQuarter !== todayQuarter || lastDate.getFullYear() !== today.getFullYear()) {
            const prevYear = lastDate.getFullYear();
            const prevQuarter = lastQuarter + 1;
            const { generateReport } = await import('./report-generator.js');
            try {
                const report = await generateReport('quarterly', prevYear, prevQuarter, reportOptions);
                if (report) {
                    console.log(`[Statistics] Generated quarterly report: ${prevYear}-Q${prevQuarter}`);
                }
            } catch (e) {
                console.error('[Statistics] Failed to generate quarterly report:', e);
            }
            needsUpdate = true;
        }

        // Year boundary
        if (lastDate.getFullYear() !== today.getFullYear()) {
            const prevYear = lastDate.getFullYear();
            const { generateReport } = await import('./report-generator.js');
            try {
                const report = await generateReport('yearly', prevYear, 1, reportOptions);
                if (report) {
                    console.log(`[Statistics] Generated yearly report: ${prevYear}`);
                }
            } catch (e) {
                    console.error('[Statistics] Failed to generate yearly report:', e);
            }
            needsUpdate = true;
        }
    }

    // Always update the last check date
    await setLastCheckDate(todayStrDate);
}

/**
 * Initialize the stat tracker. Called once at extension startup.
 * Should be subscribed to the following events:
 *   - MESSAGE_SENT
 *   - MESSAGE_RECEIVED
 *   - CHAT_CHANGED
 *   - CHAT_LOADED
 */
export function initTracker() {
    console.log('[Statistics] Tracker initialized');
}
