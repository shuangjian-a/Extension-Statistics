// data-store.js — localforage persistence layer for statistics extension

import { localforage } from '../../../../../lib.js';
import { getRequestHeaders } from '../../../../../script.js';

const STORE_NAME = 'SillyTavern_Statistics';
const KEYS = {
    DAILY_RECORDS: 'dailyRecords',
    CHAT_DAILY_RECORDS: 'chatDailyRecords',
    CHARACTER_META: 'characterMeta',
    REPORTS: 'reports',
    LAST_CHECK_DATE: 'lastCheckDate',
};

let store = null;

/**
 * Initialize the localforage store instance.
 * Must be called once before any other data-store functions.
 */
export function initStore() {
    if (!store) {
        store = localforage.createInstance({ name: STORE_NAME });
    }
    return store;
}

// ─── Daily Records ──────────────────────────────────────────────

/**
 * Get all daily records.
 * Shape: { [dateYYYYMMDD: string]: { [characterName: string]: DailyCharacterStats } }
 * @returns {Promise<Object>}
 */
export async function getDailyRecords() {
    if (!store) initStore();
    const data = await store.getItem(KEYS.DAILY_RECORDS);
    return data || {};
}

/**
 * Save all daily records (full replace).
 * @param {Object} records
 */
export async function putDailyRecords(records) {
    if (!store) initStore();
    await store.setItem(KEYS.DAILY_RECORDS, records);
}

/**
 * Get only the records within a date range [startDate, endDate] inclusive.
 * @param {string} startDate - 'YYYY-MM-DD'
 * @param {string} endDate - 'YYYY-MM-DD'
 * @returns {Promise<Object>} Filtered records keyed by date
 */
export async function getDailyRecordsInRange(startDate, endDate) {
    const all = await getDailyRecords();
    const filtered = {};
    for (const dateStr of Object.keys(all).sort()) {
        if (dateStr >= startDate && dateStr <= endDate) {
            filtered[dateStr] = all[dateStr];
        }
    }
    return filtered;
}

/**
 * Update (or create) a daily record entry for a specific date and character.
 * @param {string} dateStr - 'YYYY-MM-DD'
 * @param {string} characterName - Character name
 * @param {Partial<DailyCharacterStats>} delta - Stats to add
 * @returns {Promise<void>}
 */
export async function updateDailyRecord(dateStr, characterName, delta) {
    const records = await getDailyRecords();
    if (!records[dateStr]) {
        records[dateStr] = {};
    }
    if (!records[dateStr][characterName]) {
        records[dateStr][characterName] = {
            uwc: 0,  // user word count
            awc: 0,  // AI word count
            umc: 0,  // user message count
            amc: 0,  // AI message count
            gt: 0,   // generation time (ms)
        };
    }
    const entry = records[dateStr][characterName];
    if (delta.uwc != null) entry.uwc += delta.uwc;
    if (delta.awc != null) entry.awc += delta.awc;
    if (delta.umc != null) entry.umc += delta.umc;
    if (delta.amc != null) entry.amc += delta.amc;
    if (delta.gt != null) entry.gt += delta.gt;
    await putDailyRecords(records);
}

// ─── Chat Daily Records (per-chat-file granularity) ──────────

/**
 * Separator used between character name and chat ID in the composite key.
 */
const CHAT_KEY_SEP = '||';

/**
 * Build a composite key for per-chat records.
 * @param {string} charName
 * @param {string} chatId
 * @returns {string}
 */
function chatKey(charName, chatId) {
    return `${charName}${CHAT_KEY_SEP}${chatId}`;
}

/**
 * Split a composite key back into character name and chat ID.
 * @param {string} key
 * @returns {{ charName: string, chatId: string }}
 */
function splitChatKey(key) {
    const idx = key.indexOf(CHAT_KEY_SEP);
    if (idx === -1) return { charName: key, chatId: '' };
    return { charName: key.substring(0, idx), chatId: key.substring(idx + CHAT_KEY_SEP.length) };
}

/**
 * Per-chat daily records store.
 * Structure: { [dateStr]: { [charName||chatId]: DailyStat } }
 * @returns {Promise<Object>}
 */
export async function getChatDailyRecords() {
    if (!store) initStore();
    const data = await store.getItem(KEYS.CHAT_DAILY_RECORDS);
    return data || {};
}

/**
 * Save per-chat daily records.
 * @param {Object} records
 */
export async function putChatDailyRecords(records) {
    if (!store) initStore();
    await store.setItem(KEYS.CHAT_DAILY_RECORDS, records);
}

/**
 * Update (or create) a per-chat daily record entry.
 * Also updates the aggregated per-character dailyRecords automatically.
 *
 * @param {string} dateStr - 'YYYY-MM-DD'
 * @param {string} characterName - Character name
 * @param {string} chatId - Chat file identifier (filename without .jsonl)
 * @param {Partial<DailyCharacterStats>} delta - Stats to add
 */
export async function updateChatDailyRecord(dateStr, characterName, chatId, delta) {
    const records = await getChatDailyRecords();
    const compositeKey = chatKey(characterName, chatId);

    if (!records[dateStr]) {
        records[dateStr] = {};
    }
    if (!records[dateStr][compositeKey]) {
        records[dateStr][compositeKey] = {
            uwc: 0, awc: 0, umc: 0, amc: 0, gt: 0,
        };
    }

    const entry = records[dateStr][compositeKey];
    if (delta.uwc != null) entry.uwc += delta.uwc;
    if (delta.awc != null) entry.awc += delta.awc;
    if (delta.umc != null) entry.umc += delta.umc;
    if (delta.amc != null) entry.amc += delta.amc;
    if (delta.gt != null) entry.gt += delta.gt;

    await putChatDailyRecords(records);

    // Also update the aggregated per-character record
    await updateDailyRecord(dateStr, characterName, {
        uwc: delta.uwc,
        awc: delta.awc,
        umc: delta.umc,
        amc: delta.amc,
        gt: delta.gt,
    });
}

/**
 * Replace (not add to) the daily record for a specific date, character, and chat.
 * Also recalculates the per-character aggregate for that date from all chats,
 * and updates tcd in character meta if the day becomes empty.
 * Use this when deleting messages to correct accumulated stats.
 *
 * @param {string} dateStr - 'YYYY-MM-DD'
 * @param {string} characterName
 * @param {string} chatId
 * @param {{ uwc: number, awc: number, umc: number, amc: number, gt: number }} stats
 */
export async function replaceChatDailyRecord(dateStr, characterName, chatId, stats) {
    // 1. Replace per-chat record
    const chatRecords = await getChatDailyRecords();
    const compositeKey = chatKey(characterName, chatId);
    if (!chatRecords[dateStr]) chatRecords[dateStr] = {};

    const hasAny = stats.uwc || stats.awc || stats.umc || stats.amc || stats.gt;
    if (hasAny) {
        chatRecords[dateStr][compositeKey] = { ...stats };
    } else {
        delete chatRecords[dateStr][compositeKey];
    }
    if (Object.keys(chatRecords[dateStr]).length === 0) delete chatRecords[dateStr];
    await putChatDailyRecords(chatRecords);

    // 2. Recalculate per-character aggregate from ALL chats for this date+character
    const charTotal = { uwc: 0, awc: 0, umc: 0, amc: 0, gt: 0 };
    for (const [ckey, stat] of Object.entries(chatRecords[dateStr] || {})) {
        const { charName } = splitChatKey(ckey);
        if (charName === characterName) {
            for (const k of Object.keys(charTotal)) {
                charTotal[k] += stat[k] || 0;
            }
        }
    }

    // 3. Update per-character dailyRecords
    const dailyRecords = await getDailyRecords();
    if (!dailyRecords[dateStr]) dailyRecords[dateStr] = {};
    if (charTotal.umc || charTotal.amc) {
        dailyRecords[dateStr][characterName] = charTotal;
    } else {
        delete dailyRecords[dateStr][characterName];
    }
    if (Object.keys(dailyRecords[dateStr]).length === 0) delete dailyRecords[dateStr];
    await putDailyRecords(dailyRecords);

    // 4. Update tcd in character meta if day became empty
    const dayIsEmpty = !charTotal.umc && !charTotal.amc;
    if (dayIsEmpty) {
        const meta = await getCharacterMeta();
        if (meta[characterName]) {
            meta[characterName].tcd = Math.max(0, (meta[characterName].tcd || 1) - 1);
            if (!meta[characterName].tcd) delete meta[characterName];
            await putCharacterMeta(meta);
        }
    }
}

/**
 * Delete all per-chat records for a specific character+chat combination
 * and recalculate the per-character aggregates for all affected dates.
 *
 * @param {string} characterName
 * @param {string} chatId
 */
export async function deleteChatRecords(characterName, chatId) {
    const chatRecords = await getChatDailyRecords();
    const compositeKey = chatKey(characterName, chatId);
    /** @type {Set<string>} */
    const affectedDates = new Set();

    // Step 1: Remove all per-chat records matching this character+chat
    for (const [dateStr, dayEntries] of Object.entries(chatRecords)) {
        if (dayEntries[compositeKey]) {
            delete dayEntries[compositeKey];
            affectedDates.add(dateStr);
        }
        if (Object.keys(dayEntries).length === 0) {
            delete chatRecords[dateStr];
        }
    }
    await putChatDailyRecords(chatRecords);

    if (affectedDates.size === 0) return; // Nothing to delete

    // Step 2: Recalculate per-character aggregate for each affected date
    const dailyRecords = await getDailyRecords();
    for (const dateStr of affectedDates) {
        const charTotal = { uwc: 0, awc: 0, umc: 0, amc: 0 };
        const dayEntries = chatRecords[dateStr];
        if (dayEntries) {
            for (const [ckey, stat] of Object.entries(dayEntries)) {
                const { charName } = splitChatKey(ckey);
                if (charName === characterName) {
                    charTotal.uwc += stat.uwc || 0;
                    charTotal.awc += stat.awc || 0;
                    charTotal.umc += stat.umc || 0;
                    charTotal.amc += stat.amc || 0;
                }
            }
        }
        if (charTotal.umc === 0 && charTotal.amc === 0) {
            if (dailyRecords[dateStr]) {
                delete dailyRecords[dateStr][characterName];
                if (Object.keys(dailyRecords[dateStr]).length === 0) {
                    delete dailyRecords[dateStr];
                }
            }
        } else {
            if (!dailyRecords[dateStr]) dailyRecords[dateStr] = {};
            dailyRecords[dateStr][characterName] = charTotal;
        }
    }
    await putDailyRecords(dailyRecords);

    // Step 3: Update character meta from remaining data
    const meta = await getCharacterMeta();
    if (!meta[characterName]) return;

    let newFcd = Infinity, newLcd = 0, dayCount = 0;
    for (const [dateStr, chars] of Object.entries(dailyRecords)) {
        const charData = chars[characterName];
        if (charData && (charData.umc + charData.amc) > 0) {
            dayCount++;
            const ts = new Date(dateStr + 'T00:00:00').getTime();
            if (ts < newFcd) newFcd = ts;
            if (ts > newLcd) newLcd = ts;
        }
    }

    if (dayCount === 0) {
        delete meta[characterName];
    } else {
        meta[characterName].tcd = dayCount;
        if (newFcd < Infinity) meta[characterName].fcd = newFcd;
        if (newLcd > 0) meta[characterName].lcd = newLcd;
    }
    await putCharacterMeta(meta);
}

/**
 * Get per-chat records aggregated per character.
 * @param {string} dateStr
 * @returns {Promise<Object>} { [charName]: { chats: { [chatId]: DailyStat }, total: DailyStat } }
 */
export async function getCharacterChatBreakdown(dateStr) {
    const all = await getChatDailyRecords();
    const dayRecords = all[dateStr];
    if (!dayRecords) return {};

    /** @type {Object<string, { chats: Object, total: { uwc: number, awc: number, umc: number, amc: number, gt: number } }>} */
    const result = {};

    for (const [compositeKey, stat] of Object.entries(dayRecords)) {
        const { charName, chatId } = splitChatKey(compositeKey);
        if (!result[charName]) {
            result[charName] = {
                chats: {},
                total: { uwc: 0, awc: 0, umc: 0, amc: 0, gt: 0 },
            };
        }
        const displayChatId = chatId || '(current)';
        result[charName].chats[displayChatId] = { ...stat };
        result[charName].total.uwc += stat.uwc || 0;
        result[charName].total.awc += stat.awc || 0;
        result[charName].total.umc += stat.umc || 0;
        result[charName].total.amc += stat.amc || 0;
        result[charName].total.gt += stat.gt || 0;
    }

    return result;
}

// ─── Character Metadata ─────────────────────────────────────────

/**
 * Shape:
 * {
 *   [characterName: string]: {
 *     fcd: number,  // first chat date (epoch ms)
 *     lcd: number,  // last chat date (epoch ms)
 *     tcd: number   // total chat days (unique days with messages)
 *   }
 * }
 * @returns {Promise<Object>}
 */
export async function getCharacterMeta() {
    if (!store) initStore();
    const data = await store.getItem(KEYS.CHARACTER_META);
    return data || {};
}

/**
 * Save character metadata (full replace).
 * @param {Object} meta
 */
export async function putCharacterMeta(meta) {
    if (!store) initStore();
    await store.setItem(KEYS.CHARACTER_META, meta);
}

/**
 * Update metadata for a specific character after a chat event.
 * @param {string} characterName
 * @param {number} timestamp - Epoch ms of the message
 * @param {boolean} isNewChatDay - Whether this is a new day for this character
 */
export async function updateCharacterMeta(characterName, timestamp, isNewChatDay) {
    const meta = await getCharacterMeta();
    if (!meta[characterName]) {
        meta[characterName] = {
            fcd: timestamp,
            lcd: timestamp,
            tcd: 1,
        };
    } else {
        const entry = meta[characterName];
        // Update first chat date if this is earlier
        if (!entry.fcd || timestamp < entry.fcd) {
            entry.fcd = timestamp;
        }
        // Update last chat date if this is later
        if (!entry.lcd || timestamp > entry.lcd) {
            entry.lcd = timestamp;
        }
        // Increment total chat days if this is a new unique day
        if (isNewChatDay) {
            entry.tcd = (entry.tcd || 0) + 1;
        }
    }
    await putCharacterMeta(meta);
}

// ─── Reports ────────────────────────────────────────────────────

/**
 * Shape: { [periodKey: string]: PeriodReport }
 * @returns {Promise<Object>}
 */
export async function getReports() {
    if (!store) initStore();
    const data = await store.getItem(KEYS.REPORTS);
    return data || {};
}

/**
 * Save all reports (full replace).
 * @param {Object} reports
 */
export async function putReports(reports) {
    if (!store) initStore();
    await store.setItem(KEYS.REPORTS, reports);
}

/**
 * Add or update a single report entry.
 * @param {string} periodKey - e.g. '2026-06', '2026-Q2', '2026'
 * @param {Object} report - PeriodReport object
 */
export async function putReport(periodKey, report) {
    const reports = await getReports();
    reports[periodKey] = report;
    await putReports(reports);
}

/**
 * Get a single report by period key.
 * @param {string} periodKey
 * @returns {Promise<Object|null>}
 */
export async function getReport(periodKey) {
    const reports = await getReports();
    return reports[periodKey] || null;
}

/**
 * Delete a report.
 * @param {string} periodKey
 */
export async function deleteReport(periodKey) {
    const reports = await getReports();
    delete reports[periodKey];
    await putReports(reports);
}

// ─── Last Check Date ────────────────────────────────────────────

/**
 * Get the last date when period boundaries were checked.
 * @returns {Promise<string|null>} 'YYYY-MM-DD' or null
 */
export async function getLastCheckDate() {
    if (!store) initStore();
    const data = await store.getItem(KEYS.LAST_CHECK_DATE);
    return data || null;
}

/**
 * Set the last check date.
 * @param {string} dateStr - 'YYYY-MM-DD'
 */
export async function setLastCheckDate(dateStr) {
    if (!store) initStore();
    await store.setItem(KEYS.LAST_CHECK_DATE, dateStr);
}

// ─── Utility ────────────────────────────────────────────────────

// ─── Import / Export ────────────────────────────────────────────

/**
 * Get all data as a single exportable object.
 * @returns {Promise<Object>}
 */
export async function exportAllData() {
    const [dailyRecords, chatDailyRecords, characterMeta, reports, lastCheckDate] = await Promise.all([
        getDailyRecords(),
        getChatDailyRecords(),
        getCharacterMeta(),
        getReports(),
        getLastCheckDate(),
    ]);
    return {
        version: '1.0.0',
        exportedAt: new Date().toISOString(),
        dailyRecords,
        chatDailyRecords,
        characterMeta,
        reports,
        lastCheckDate,
    };
}

/**
 * Import data from an export object (replaces all existing data).
 * Validates the data format before importing.
 * @param {Object} data - Data object from exportAllData
 * @returns {Promise<{success: boolean, message: string}>}
 */
export async function importAllData(data) {
    if (!data || typeof data !== 'object') {
        return { success: false, message: 'Invalid data format' };
    }

    const warnings = [];

    if (data.dailyRecords && typeof data.dailyRecords === 'object') {
        await putDailyRecords(data.dailyRecords);
    } else {
        warnings.push('dailyRecords');
    }

    if (data.chatDailyRecords && typeof data.chatDailyRecords === 'object') {
        await putChatDailyRecords(data.chatDailyRecords);
    } else {
        warnings.push('chatDailyRecords');
    }

    if (data.characterMeta && typeof data.characterMeta === 'object') {
        await putCharacterMeta(data.characterMeta);
    } else {
        warnings.push('characterMeta');
    }

    if (data.reports && typeof data.reports === 'object') {
        await putReports(data.reports);
    }

    if (data.lastCheckDate) {
        await setLastCheckDate(data.lastCheckDate);
    }

    if (warnings.length > 0) {
        return {
            success: true,
            message: `Data imported. Missing or invalid fields: ${warnings.join(', ')}`,
        };
    }

    return { success: true, message: 'All data imported successfully.' };
}

// ─── Historical Data Import ───────────────────────────────────

/**
 * Import historical data from existing chat files via the SillyTavern API.
 * Scans all characters and their chat files, parses messages, and populates
 * dailyRecords + characterMeta.
 *
 * @param {object} [options]
 * @param {string[]} [options.includeTags] - Tags to include for word counting
 * @param {string[]} [options.excludeTags] - Tags to exclude
 * @param {boolean} [options.useTagFiltering] - Whether to apply tag filtering
 * @param {function} [options.onProgress] - Progress callback (message) => void
 * @returns {Promise<{ characters: number, messages: number, errors: string[] }>}
 */
export async function importHistoricalData(options = {}) {
    if (!store) initStore();

    const onProgress = options.onProgress || (() => {});
    const errors = [];

    // Clear old data first — import rebuilds everything from scratch.
    // This prevents data doubling when import runs multiple times.
    onProgress('Clearing old data…');
    await putDailyRecords({});
    await putChatDailyRecords({});
    await putCharacterMeta({});

    onProgress('Fetching character list…');

    // Step 1: Get all characters
    let characters;
    try {
        const response = await fetch('/api/characters/all', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify({}),
        });
        characters = await response.json();
    } catch (e) {
        errors.push('Failed to fetch characters: ' + e.message);
        return { characters: 0, messages: 0, errors };
    }

    if (!Array.isArray(characters) || characters.length === 0) {
        onProgress('No characters found.');
        return { characters: 0, messages: 0, errors };
    }

    onProgress(`Found ${characters.length} characters. Scanning chat files…`);

    // Step 2: For each character, get their chat files
    let totalMessages = 0;
    let charactersProcessed = 0;

    // Load existing character meta (daily records are managed by updateChatDailyRecord)
    const characterMeta = await getCharacterMeta();

    for (let ci = 0; ci < characters.length; ci++) {
        const char = characters[ci];
        const avatar = char.avatar || '';
        const charName = char.name || avatar.replace('.png', '');

        if (!avatar) {
            errors.push(`Character at index ${ci} has no avatar`);
            continue;
        }

        onProgress(`[${ci + 1}/${characters.length}] ${charName}: listing chats…`);

        // Get chat files for this character
        let chatFiles;
        try {
            const response = await fetch('/api/characters/chats', {
                method: 'POST',
                headers: getRequestHeaders(),
                body: JSON.stringify({ avatar_url: avatar }),
            });
            chatFiles = await response.json();
        } catch (e) {
            errors.push(`Failed to list chats for ${charName}: ${e.message}`);
            continue;
        }

        if (!Array.isArray(chatFiles) || chatFiles.length === 0) {
            continue;
        }

        // Process each chat file
        for (let fi = 0; fi < chatFiles.length; fi++) {
            const chatFile = chatFiles[fi];
            let fileName = typeof chatFile === 'string' ? chatFile : chatFile.file_name;
            if (!fileName) continue;

            // Strip .jsonl extension — the /api/chats/get endpoint adds it back
            fileName = fileName.replace(/\.jsonl$/i, '');

            onProgress(`[${ci + 1}/${characters.length}] ${charName}: reading ${fileName}…`);

            // Get chat content
            let chatData;
            try {
                const response = await fetch('/api/chats/get', {
                    method: 'POST',
                    headers: getRequestHeaders(),
                    body: JSON.stringify({ avatar_url: avatar, file_name: fileName }),
                });
                chatData = await response.json();
            } catch (e) {
                errors.push(`Failed to read chat ${fileName} for ${charName}: ${e.message}`);
                continue;
            }

            if (!Array.isArray(chatData)) continue;

            // Process each message
            for (const msg of chatData) {
                if (!msg) continue;
                // Skip system/hidden messages unless user opted to count them
                if (msg.is_system && !options.countHiddenMessages) continue;
                // Skip if no message text at all
                if (!msg.mes) continue;

                // Determine the date: use send_date if valid, fall back to today
                // (must match the runtime behavior in recalcDayStats which uses todayStr())
                let dateStr;
                if (msg.send_date) {
                    const d = new Date(msg.send_date);
                    if (!isNaN(d.getTime())) {
                        dateStr = formatDateLocal(d);
                    }
                }
                if (!dateStr) {
                    dateStr = formatDateLocal(new Date());
                }

                const messageText = msg.mes || '';

                // Extract content based on tag options (AI messages only — user msg has no tags)
                let textToCount = messageText;
                if (options.useTagFiltering && !msg.is_user) {
                    const { extractContent } = await import('./word-counter.js');
                    textToCount = extractContent(messageText, options);
                }

                // Count words
                const { countWords } = await import('./word-counter.js');
                const wordCount = countWords(textToCount);

                // Build the per-chat delta
                const delta = { uwc: 0, awc: 0, umc: 0, amc: 0, gt: 0 };

                if (msg.is_user) {
                    delta.uwc = wordCount;
                    delta.umc = 1;
                } else {
                    delta.awc = wordCount;
                    delta.amc = 1;

                    if (msg.gen_started && msg.gen_finished) {
                        const gt = new Date(msg.gen_finished).getTime() - new Date(msg.gen_started).getTime();
                        if (gt > 0) delta.gt = gt;
                    }

                    // NOTE: Swipe variants are NOT pre-counted.
                    // Only the current text (msg.mes) counts at import time.
                    // Swipe changes are handled by handleMessageSwiped at runtime.
                }

                // Write to per-chat records (auto-updates per-character aggregate too)
                await updateChatDailyRecord(dateStr, charName, fileName, delta);

                totalMessages++;
            }

            // Update character meta after processing all messages in this chat
            // Find first and last message dates
            const timestamps = chatData
                .filter(m => m && !m.is_system && m.send_date)
                .map(m => new Date(m.send_date).getTime())
                .filter(ts => !isNaN(ts));

            if (timestamps.length > 0) {
                const firstTs = Math.min(...timestamps);
                const lastTs = Math.max(...timestamps);

                if (!characterMeta[charName]) {
                    characterMeta[charName] = { fcd: firstTs, lcd: lastTs, tcd: 0 };
                } else {
                    if (firstTs < characterMeta[charName].fcd) characterMeta[charName].fcd = firstTs;
                    if (lastTs > characterMeta[charName].lcd) characterMeta[charName].lcd = lastTs;
                }
            }
        }

        charactersProcessed++;
    }

    // Recompute total chat days from fresh data (updateChatDailyRecord already saved incrementally)
    const freshRecords = await getDailyRecords();
    for (const charName of Object.keys(characterMeta)) {
        const uniqueDays = new Set();
        for (const dateStr of Object.keys(freshRecords)) {
            const dayEntry = freshRecords[dateStr][charName];
            if (dayEntry && (dayEntry.umc || 0) + (dayEntry.amc || 0) > 0) {
                uniqueDays.add(dateStr);
            }
        }
        characterMeta[charName].tcd = uniqueDays.size;
    }

    // Save character meta (daily records already saved incrementally by updateChatDailyRecord)
    await putCharacterMeta(characterMeta);

    onProgress(`Import complete: ${charactersProcessed} characters, ${totalMessages} messages.`);

    return { characters: charactersProcessed, messages: totalMessages, errors };
}

/**
 * Format a Date to 'YYYY-MM-DD' in local timezone.
 * @param {Date} date
 * @returns {string}
 */
function formatDateLocal(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/**
 * Clear all stored data (for testing / reset).
 */
export async function clearAllData() {
    if (!store) initStore();
    await store.clear();
}

/**
 * Get the total size estimate of the store (number of keys).
 * @returns {Promise<number>}
 */
export async function getStoreSize() {
    if (!store) initStore();
    let count = 0;
    await store.iterate(() => { count++; });
    return count;
}
