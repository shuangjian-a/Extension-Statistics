// report-generator.js — Report generation engine

import {
    getDailyRecordsInRange,
    getDailyRecords,
    getCharacterMeta,
    putReport,
    getReport,
    getReports,
} from './data-store.js';
import { countWords } from './word-counter.js';

// ─── Date Utilities ─────────────────────────────────────────────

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
 * Get the last day of a month.
 * @param {number} year
 * @param {number} month - 1-12
 * @returns {number} Day of month (28-31)
 */
function getLastDayOfMonth(year, month) {
    return new Date(year, month, 0).getDate();
}

/**
 * Get quarter number for a month.
 * @param {number} month - 1-12
 * @returns {number} 1-4
 */
function getQuarter(month) {
    return Math.ceil(month / 3);
}

/**
 * Get the first month and first day of a quarter.
 * @param {number} quarter - 1-4
 * @returns {{ startMonth: number, endMonth: number }}
 */
function getQuarterMonths(quarter) {
    return {
        startMonth: (quarter - 1) * 3 + 1,
        endMonth: quarter * 3,
    };
}

/**
 * Compute date range for a period.
 * @param {'monthly'|'quarterly'|'yearly'} periodType
 * @param {number} year
 * @param {number} periodNumber - month (1-12) or quarter (1-4) or 1 for year
 * @returns {{ startDate: string, endDate: string, label: string }}
 */
function computeDateRange(periodType, year, periodNumber) {
    let startDate, endDate, label;

    switch (periodType) {
        case 'monthly': {
            const month = periodNumber;
            startDate = `${year}-${String(month).padStart(2, '0')}-01`;
            const lastDay = getLastDayOfMonth(year, month);
            endDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
            label = `${year}-${String(month).padStart(2, '0')}`;
            break;
        }
        case 'quarterly': {
            const { startMonth, endMonth } = getQuarterMonths(periodNumber);
            startDate = `${year}-${String(startMonth).padStart(2, '0')}-01`;
            const lastDay = getLastDayOfMonth(year, endMonth);
            endDate = `${year}-${String(endMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
            label = `${year}-Q${periodNumber}`;
            break;
        }
        case 'yearly': {
            startDate = `${year}-01-01`;
            endDate = `${year}-12-31`;
            label = `${year}`;
            break;
        }
        default:
            throw new Error(`Unknown period type: ${periodType}`);
    }

    return { startDate, endDate, label };
}

/**
 * Generate a period key string.
 * @param {'monthly'|'quarterly'|'yearly'} periodType
 * @param {number} year
 * @param {number} periodNumber
 * @returns {string}
 */
function makePeriodKey(periodType, year, periodNumber) {
    switch (periodType) {
        case 'monthly': return `${year}-${String(periodNumber).padStart(2, '0')}`;
        case 'quarterly': return `${year}-Q${periodNumber}`;
        case 'yearly': return `${year}`;
    }
}

/**
 * Format milliseconds into a human-readable string.
 * @param {number} ms
 * @returns {string}
 */
/**
 * Get previous period's date range for trend comparison.
 * @param {'monthly'|'quarterly'|'yearly'} periodType
 * @param {number} year
 * @param {number} periodNumber
 * @returns {{ year: number, periodNumber: number }}
 */
function getPreviousPeriod(periodType, year, periodNumber) {
    switch (periodType) {
        case 'monthly': {
            if (periodNumber === 1) {
                return { year: year - 1, periodNumber: 12 };
            }
            return { year, periodNumber: periodNumber - 1 };
        }
        case 'quarterly': {
            if (periodNumber === 1) {
                return { year: year - 1, periodNumber: 4 };
            }
            return { year, periodNumber: periodNumber - 1 };
        }
        case 'yearly': {
            return { year: year - 1, periodNumber: 1 };
        }
    }
}

// ─── Chat Streaks ───────────────────────────────────────────────

/**
 * Find chat streaks from a sorted array of date strings.
 * A streak is 2+ consecutive days with activity.
 * @param {string[]} sortedDates - Array of 'YYYY-MM-DD' strings sorted ascending
 * @returns {Array<{ start: string, end: string, days: number }>}
 */
function computeStreaks(sortedDates) {
    if (!sortedDates.length) return [];

    const streaks = [];
    let currentStreak = { start: sortedDates[0], end: sortedDates[0], days: 1 };

    for (let i = 1; i < sortedDates.length; i++) {
        const prev = new Date(sortedDates[i - 1]);
        const curr = new Date(sortedDates[i]);
        const diffDays = (curr - prev) / (1000 * 60 * 60 * 24);

        if (diffDays === 1) {
            // Consecutive day
            currentStreak.end = sortedDates[i];
            currentStreak.days++;
        } else {
            // Break
            if (currentStreak.days >= 2) {
                streaks.push({ ...currentStreak });
            }
            currentStreak = { start: sortedDates[i], end: sortedDates[i], days: 1 };
        }
    }

    // Final streak
    if (currentStreak.days >= 2) {
        streaks.push({ ...currentStreak });
    }

    return streaks;
}

// ─── Main Report Generation ─────────────────────────────────────

/**
 * Generate a statistics report for a given period.
 *
 * @param {'monthly'|'quarterly'|'yearly'} periodType
 * @param {number} year
 * @param {number} periodNumber - month (1-12), quarter (1-4), or 1 for yearly
 * @param {object} [options]
 * @param {number} [options.dormantDaysThreshold=30] - Days without chat to consider neglected
 * @returns {Promise<object>} Report object (may contain zero data)
 */
export async function generateReport(periodType, year, periodNumber, options = {}) {
    const dormantThreshold = options.dormantDaysThreshold ?? 30;
    const { startDate, endDate, label } = computeDateRange(periodType, year, periodNumber);
    const periodKey = makePeriodKey(periodType, year, periodNumber);

    // Step 1: Load daily records for this period
    const records = await getDailyRecordsInRange(startDate, endDate);
    const dateKeys = Object.keys(records).sort();

    // Step 2: Per-character aggregation (empty if no data)
    if (dateKeys.length === 0) {
        console.log(`[Statistics] No data for ${periodKey} — generating empty report`);
    }
    /** @type {Object<string, { userWordCount: number, aiWordCount: number, userMsgCount: number, aiMsgCount: number, chatDays: Set<string>, firstChatDate: number, lastChatDate: number }>} */
    const charAgg = {};

    for (const dateStr of dateKeys) {
        const dayChars = records[dateStr];
        for (const charName of Object.keys(dayChars)) {
            const stat = dayChars[charName];
            if (!charAgg[charName]) {
                charAgg[charName] = {
                    userWordCount: 0,
                    aiWordCount: 0,
                    userMsgCount: 0,
                    aiMsgCount: 0,
                    chatDays: new Set(),
                    firstChatDate: Infinity,
                    lastChatDate: 0,
                };
            }
            const entry = charAgg[charName];
            entry.userWordCount += stat.uwc || 0;
            entry.aiWordCount += stat.awc || 0;
            entry.userMsgCount += stat.umc || 0;
            entry.aiMsgCount += stat.amc || 0;
            entry.chatDays.add(dateStr);

            // Track first/last dates
            const dayTs = new Date(dateStr + 'T00:00:00').getTime();
            if (dayTs < entry.firstChatDate) entry.firstChatDate = dayTs;
            if (dayTs > entry.lastChatDate) entry.lastChatDate = dayTs;
        }
    }

    // Step 3: Load character meta for additional context
    const meta = await getCharacterMeta();
    const now = Date.now();
    const periodEndTs = new Date(endDate + 'T23:59:59').getTime();

    // Determine neglect reference time:
    // For current period reports, use today (generation date).
    // For past period reports, use the period's last day.
    const genDate = new Date();
    const currentYear = genDate.getFullYear();
    const currentMonth = genDate.getMonth() + 1;
    const currentQuarter = Math.floor((genDate.getMonth()) / 3) + 1;
    let isCurrentPeriod = false;
    if (periodType === 'monthly') {
        isCurrentPeriod = (year === currentYear && periodNumber === currentMonth);
    } else if (periodType === 'quarterly') {
        isCurrentPeriod = (year === currentYear && periodNumber === currentQuarter);
    } else { // yearly
        isCurrentPeriod = (year === currentYear);
    }
    const neglectRefTs = isCurrentPeriod ? now : periodEndTs;

    // Build sorted character list
    const sortedChars = Object.entries(charAgg)
        .map(([name, data]) => ({
            name,
            userMsgCount: data.userMsgCount,
            aiMsgCount: data.aiMsgCount,
            userWordCount: data.userWordCount,
            aiWordCount: data.aiWordCount,
            chatDays: data.chatDays.size,
            firstChatDate: data.firstChatDate,
            lastChatDate: data.lastChatDate,
        }))
        .sort((a, b) => (b.userMsgCount + b.aiMsgCount) - (a.userMsgCount + a.aiMsgCount));

    // Step 4: Compute derived sections

    // Most active (top 5 by total messages)
    const mostActive = sortedChars.slice(0, 5).map(c => c.name);

    // New characters (first chat ever within this period)
    const newCharacters = sortedChars
        .filter(c => {
            const m = meta[c.name];
            return m && m.fcd >= new Date(startDate + 'T00:00:00').getTime() &&
                   m.fcd <= new Date(endDate + 'T23:59:59').getTime();
        })
        .map(c => ({ name: c.name, firstChatDate: c.firstChatDate }));

    // Dormant characters (last chat exceeds neglect threshold)
    const dormantThresholdMs = dormantThreshold * 24 * 60 * 60 * 1000;
    const dormantCharacters = Object.entries(meta)
        .filter(([name, m]) => {
            // Must have a last chat date, and it must be before the neglect cutoff
            if (!m.lcd) return false;
            return (neglectRefTs - m.lcd) > dormantThresholdMs;
        })
        .map(([name, m]) => ({ name, lastChatDate: m.lcd }))
        .sort((a, b) => a.lastChatDate - b.lastChatDate);

    // Busiest day
    let busiestDay = dateKeys[0] || '';
    let maxMsgs = 0;
    for (const dateStr of dateKeys) {
        const dayChars = records[dateStr];
        let totalMsgs = 0;
        for (const charName of Object.keys(dayChars)) {
            totalMsgs += (dayChars[charName].umc || 0) + (dayChars[charName].amc || 0);
        }
        if (totalMsgs > maxMsgs) {
            maxMsgs = totalMsgs;
            busiestDay = dateStr;
        }
    }

    // Hourly distribution — no longer tracked (session tracking removed)
    const hourlyDistribution = new Array(24).fill(0);

    // Chat streaks (overall, any character)
    const allDaysWithActivity = new Set();
    for (const dateStr of dateKeys) {
        const dayChars = records[dateStr];
        for (const charName of Object.keys(dayChars)) {
            const stat = dayChars[charName];
            if ((stat.umc || 0) + (stat.amc || 0) > 0) {
                allDaysWithActivity.add(dateStr);
            }
        }
    }
    const sortedDays = Array.from(allDaysWithActivity).sort();
    const streaks = computeStreaks(sortedDays);

    // Step 5: Compare with previous period for trends
    const prev = getPreviousPeriod(periodType, year, periodNumber);
    const prevKey = makePeriodKey(periodType, prev.year, prev.periodNumber);
    const prevReport = await getReport(prevKey);

    /** @type {Record<string, 'rising'|'stable'|'declining'>} */
    const characterTrends = {};

    if (prevReport) {
        for (const char of sortedChars) {
            const prevChar = prevReport.characters?.find(c => c.name === char.name);
            if (prevChar) {
                const currTotal = char.userMsgCount + char.aiMsgCount;
                const prevTotal = prevChar.userMsgCount + prevChar.aiMsgCount;
                if (prevTotal > 0) {
                    const ratio = currTotal / prevTotal;
                    if (ratio > 1.2) characterTrends[char.name] = 'rising';
                    else if (ratio < 0.8) characterTrends[char.name] = 'declining';
                    else characterTrends[char.name] = 'stable';
                } else {
                    characterTrends[char.name] = currTotal > 0 ? 'rising' : 'stable';
                }
            } else {
                // New character this period (not in previous report)
                characterTrends[char.name] = 'rising';
            }
        }
    }

    // Step 6: Aggregate totals
    const totalMessages = sortedChars.reduce((s, c) => s + c.userMsgCount + c.aiMsgCount, 0);
    const totalUserWords = sortedChars.reduce((s, c) => s + c.userWordCount, 0);
    const totalAiWords = sortedChars.reduce((s, c) => s + c.aiWordCount, 0);
    const totalChatDays = sortedDays.length;

    // Step 7: Assemble report object
    const report = {
        periodKey,
        periodType,
        generatedAt: Date.now(),
        dateRange: { start: startDate, end: endDate },
        neglectRefTs,  // reference timestamp for neglect calculation (used by UI display)
        label,
        aggregate: {
            totalMessages,
            totalUserWords,
            totalAiWords,
            totalChatDays,
        },
        characters: sortedChars,
        mostActive,
        newCharacters,
        dormantCharacters,
        busiestDay,
        hourlyDistribution,
        streaks,
        characterTrends,
    };

    // Save report
    await putReport(periodKey, report);

    console.log(`[Statistics] Report generated: ${periodKey}`);
    return report;
}

/**
 * Generate all historical reports from existing data.
 * Scans all daily records and generates reports for each completed
 * month, quarter, and year.
 *
 * @param {object} [options]
 * @param {number} [options.dormantDaysThreshold=30]
 * @returns {Promise<{ monthly: number, quarterly: number, yearly: number }>}
 */
export async function generateAllHistoricalReports(options = {}) {
    const records = await getDailyRecords();
    const dateKeys = Object.keys(records).sort();

    if (dateKeys.length === 0) {
        return { monthly: 0, quarterly: 0, yearly: 0 };
    }

    const firstDate = new Date(dateKeys[0]);
    const lastDate = new Date(dateKeys[dateKeys.length - 1]);

    const firstYear = firstDate.getFullYear();
    const firstMonth = firstDate.getMonth() + 1;
    const lastYear = lastDate.getFullYear();
    const lastMonth = lastDate.getMonth() + 1;

    let countMonthly = 0;
    let countQuarterly = 0;
    let countYearly = 0;

    // Generate monthly reports
    let y = firstYear, m = firstMonth;
    while (y < lastYear || (y === lastYear && m <= lastMonth)) {
        try {
            const report = await generateReport('monthly', y, m, options);
            if (report) countMonthly++;
        } catch (e) {
            console.error(`[Statistics] Failed to generate monthly report for ${y}-${m}:`, e);
        }
        m++;
        if (m > 12) { m = 1; y++; }
    }

    // Generate quarterly reports
    const quarters = new Set();
    for (const dateStr of dateKeys) {
        const d = new Date(dateStr);
        const q = getQuarter(d.getMonth() + 1);
        quarters.add(`${d.getFullYear()}-Q${q}`);
    }
    for (const qKey of quarters) {
        const [yStr, qStr] = qKey.split('-Q');
        const year = parseInt(yStr);
        const quarter = parseInt(qStr);
        try {
            const report = await generateReport('quarterly', year, quarter, options);
            if (report) countQuarterly++;
        } catch (e) {
            console.error(`[Statistics] Failed to generate quarterly report for ${qKey}:`, e);
        }
    }

    // Generate yearly reports
    const years = new Set(dateKeys.map(d => d.substring(0, 4)));
    for (const yearStr of years) {
        const year = parseInt(yearStr);
        try {
            const report = await generateReport('yearly', year, 1, options);
            if (report) countYearly++;
        } catch (e) {
            console.error(`[Statistics] Failed to generate yearly report for ${year}:`, e);
        }
    }

    return { monthly: countMonthly, quarterly: countQuarterly, yearly: countYearly };
}

/**
 * Format a report period label for display.
 * @param {object} report - PeriodReport object
 * @returns {string}
 */
export function formatReportLabel(report) {
    return report.label || report.periodKey;
}

/**
 * Get the current period key for today.
 * @param {'monthly'|'quarterly'|'yearly'} periodType
 * @returns {string}
 */
export function getCurrentPeriodKey(periodType) {
    const now = new Date();
    const year = now.getFullYear();
    switch (periodType) {
        case 'monthly': return makePeriodKey('monthly', year, now.getMonth() + 1);
        case 'quarterly': return makePeriodKey('quarterly', year, getQuarter(now.getMonth() + 1));
        case 'yearly': return makePeriodKey('yearly', year, 1);
    }
}

export { makePeriodKey, computeDateRange };
