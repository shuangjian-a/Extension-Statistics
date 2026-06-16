// ui.js — Dashboard and report view renderers

import {
    getDailyRecords,
    getChatDailyRecords,
    getCharacterMeta,
    getReports,
    getReport,
    deleteReport,
    exportAllData,
    importAllData,
} from './data-store.js';
import {
    generateReport,
    generateAllHistoricalReports,
    makePeriodKey,
    getCurrentPeriodKey,
} from './report-generator.js';
import { t, setLanguage, getLanguage, localizeDOM } from '../i18n.js';

// ─── Utility ──────────────────────────────────────────────────

/**
 * Get the current extension settings.
 */
function getSettings() {
    // Will be populated by index.js
    return window.statisticsExtensionSettings || {};
}

/**
 * Format a timestamp (epoch ms) for display.
 * @param {number} ts
 * @returns {string}
 */
function formatTimestamp(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

// ─── Bar Chart ────────────────────────────────────────────────

/**
 * Create a horizontal bar chart inside a container.
 * @param {HTMLElement|string} container - Element or selector
 * @param {Array<{ label: string, value: number, color?: string }>} data
 * @param {object} [options]
 * @param {number} [options.maxWidth=100] - Max fill percentage
 * @param {number} [options.minWidth=2] - Min fill percentage
 * @param {string} [options.valueSuffix=''] - Suffix for value display
 */
export function createBarChart(container, data, options = {}) {
    const el = typeof container === 'string' ? document.querySelector(container) : container;
    if (!el) return;

    const maxVal = Math.max(...data.map(d => d.value), 1);

    el.innerHTML = data.map(item => {
        const pct = Math.max((item.value / maxVal) * (options.maxWidth || 100), options.minWidth || 2);
        const color = item.color || '';
        const val = item.value.toLocaleString();
        const suffix = options.valueSuffix || '';
        return `
            <div class="statistics-bar-row">
                <div class="statistics-bar-label" title="${item.label}">${item.label}</div>
                <div class="statistics-bar-track">
                    <div class="statistics-bar-fill" style="width:${pct}%;${color ? 'background:'+color : ''}"></div>
                </div>
                <div class="statistics-bar-value">${val}${suffix}</div>
            </div>
        `;
    }).join('');
}


// ─── Summary Cards ─────────────────────────────────────────────

/**
 * Create summary info cards.
 * @param {HTMLElement|string} container
 * @param {Array<{ label: string, value: string }>} cards
 */
export function createSummaryCards(container, cards) {
    const el = typeof container === 'string' ? document.querySelector(container) : container;
    if (!el) return;

    el.innerHTML = cards.map(c => `
        <div class="statistics-summary-card">
            <div class="stat-card-value">${c.value}</div>
            <div class="stat-card-label">${c.label}</div>
        </div>
    `).join('');
}

// ─── Dashboard ────────────────────────────────────────────────

/**
 * Render the full statistics dashboard.
 */
export async function renderDashboard() {
    try {
        const [records, meta, reports] = await Promise.all([
            getDailyRecords(),
            getCharacterMeta(),
            getReports(),
        ]);

    const dateKeys = Object.keys(records).sort();
    const charNames = Object.keys(meta);

    // Compute aggregate totals
    let totalMessages = 0;
    let totalUserWords = 0;
    let totalAiWords = 0;
    let totalChatDays = dateKeys.length;

    /** @type {Object<string, { um: number, am: number, uw: number, aw: number, cd: number, lcd: number }>} */
    const charTotals = {};

    for (const dateStr of dateKeys) {
        const dayChars = records[dateStr];
        for (const charName of Object.keys(dayChars)) {
            const stat = dayChars[charName];
            if (!charTotals[charName]) {
                charTotals[charName] = { um: 0, am: 0, uw: 0, aw: 0, cd: 0, lcd: 0 };
            }
            const c = charTotals[charName];
            c.um += stat.umc || 0;
            c.am += stat.amc || 0;
            c.uw += stat.uwc || 0;
            c.aw += stat.awc || 0;
            c.cd++;
            const dayTs = new Date(dateStr + 'T00:00:00').getTime();
            if (dayTs > c.lcd) c.lcd = dayTs;
            totalMessages += (stat.umc || 0) + (stat.amc || 0);
            totalUserWords += stat.uwc || 0;
            totalAiWords += stat.awc || 0;
        }
    }

    // Summary cards
    const cards = [
        { label: t('total_messages'), value: totalMessages.toLocaleString() },
        { label: t('total_user_words'), value: totalUserWords.toLocaleString() },
        { label: t('total_ai_words'), value: totalAiWords.toLocaleString() },
        { label: t('total_chat_days'), value: totalChatDays.toLocaleString() },
        { label: t('total_characters'), value: charNames.length.toLocaleString() },
    ];
    createSummaryCards('#statistics_overview_cards', cards);

    // Most active characters (bar chart)
    const sortedChars = Object.entries(charTotals)
        .map(([name, data]) => ({
            name,
            total: data.um + data.am,
            um: data.um, am: data.am,
            uw: data.uw, aw: data.aw,
            cd: data.cd, lcd: data.lcd,
        }))
        .sort((a, b) => b.total - a.total);

    const top5 = sortedChars.slice(0, 5);
    const barData = top5.map(c => ({
        label: c.name,
        value: c.total,
    }));
    createBarChart('#statistics_most_active_chart', barData, { valueSuffix: ' ' + t('total_messages') });

    // Streaks
    const sortedDays = dateKeys.filter(d => {
        const dayChars = records[d];
        for (const cn of Object.keys(dayChars)) {
            if ((dayChars[cn].umc || 0) + (dayChars[cn].amc || 0) > 0) return true;
        }
        return false;
    });
    const streaks = computeStreaksSimple(sortedDays);
    const streaksEl = document.querySelector('#statistics_streaks_section');
    if (streaksEl) {
        if (streaks.length === 0) {
            streaksEl.innerHTML = `<span style="color:var(--SmartThemeSubtleColor)">${t('no_data')}</span>`;
        } else {
            streaksEl.innerHTML = streaks.map(s =>
                `<div style="padding:4px 0;">${s.start} → ${s.end} (${s.days} ${t('days')})</div>`
            ).join('');
        }
    }

    // Reports list
    renderReportList(reports);

    // Trends
    renderTrends(reports);
    } catch (e) {
        console.error('[Statistics] Dashboard render failed:', e);
    }
}
/**
 * Render the reports list.
 * @param {Object} reports - Reports map
 */
function renderReportList(reports) {
    const container = document.querySelector('#statistics_report_list');
    if (!container) return;

    const entries = Object.entries(reports);
    if (entries.length === 0) {
        container.innerHTML = `<span style="color:var(--SmartThemeSubtleColor)">${t('no_reports_yet')}</span>`;
        return;
    }

    // Sort: monthly first (by period asc), then quarterly, then yearly
    const typePriority = { monthly: 0, quarterly: 1, yearly: 2 };
    entries.sort((a, b) => {
        const [keyA, reportA] = a;
        const [keyB, reportB] = b;
        const typeDiff = (typePriority[reportA.periodType] ?? 0) - (typePriority[reportB.periodType] ?? 0);
        if (typeDiff !== 0) return typeDiff;
        // Same type: sort by key string (e.g. "2026-04" < "2026-05")
        return keyA.localeCompare(keyB);
    });

    container.innerHTML = entries.map(([key, report]) => {
        const date = new Date(report.generatedAt);
        const dateStr = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
        const typeLabel = report.periodType === 'monthly' ? t('monthly_report') :
            report.periodType === 'quarterly' ? t('quarterly_report') : t('yearly_report');
        return `
            <div class="statistics-report-item">
                <div>
                    <div class="report-period">${typeLabel}: ${report.label}</div>
                    <div class="report-date">${t('generated_at')}: ${dateStr}</div>
                </div>
                <div class="report-actions">
                    <button class="statistics-btn" data-report-key="${key}" data-action="view-report">${t('view_report')}</button>
                    <button class="statistics-btn" data-report-key="${key}" data-action="export-json-report">JSON</button>
                    <button class="statistics-btn" data-report-key="${key}" data-action="delete-report" style="color:#f44336;">✕</button>
                </div>
            </div>
        `;
    }).join('');

    // Bind report action buttons
    container.querySelectorAll('[data-action="view-report"]').forEach(btn => {
        btn.addEventListener('click', () => {
            const key = btn.dataset.reportKey;
            showReportView(key);
        });
    });
    container.querySelectorAll('[data-action="export-json-report"]').forEach(btn => {
        btn.addEventListener('click', () => {
            const key = btn.dataset.reportKey;
            exportSingleReport(key, 'json');
        });
    });
    container.querySelectorAll('[data-action="delete-report"]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const key = btn.dataset.reportKey;
            await deleteReport(key);
            const reports = await getReports();
            renderReportList(reports);
        });
    });
}

/**
 * Build a trend comparison table for two reports.
 * @param {object} report1
 * @param {object} report2
 * @returns {string} HTML table
 */
function buildTrendTable(report1, report2) {
    if (!report1?.characters || !report2?.characters) {
        return `<span style="color:var(--SmartThemeSubtleColor)">${t('no_data')}</span>`;
    }

    const map1 = new Map(report1.characters.map(c => [c.name, c]));
    const map2 = new Map(report2.characters.map(c => [c.name, c]));
    const allNames = new Set([...map1.keys(), ...map2.keys()]);

    let html = `<p style="margin-bottom:8px;">${report1.label} ${t('vs_previous')} ${report2.label}</p>`;
    html += `<div style="overflow-x:auto;"><table class="statistics-table">
        <thead><tr>
            <th>${t('character_name')}</th>
            <th>${t('total_messages')} (${report1.label})</th>
            <th>${t('total_messages')} (${report2.label})</th>
            <th>${t('vs_previous')}</th>
        </tr></thead><tbody>`;

    for (const name of allNames) {
        const c1 = map1.get(name);
        const c2 = map2.get(name);
        const t1 = c1 ? (c1.userMsgCount + c1.aiMsgCount) : 0;
        const t2 = c2 ? (c2.userMsgCount + c2.aiMsgCount) : 0;
        let changeClass = '';
        let changeSymbol = t('change_same');
        if (t2 > 0) {
            if (t1 > t2 * 1.2) { changeClass = 'trend-rising'; changeSymbol = t('change_up'); }
            else if (t1 < t2 * 0.8) { changeClass = 'trend-declining'; changeSymbol = t('change_down'); }
        } else if (t1 > 0) {
            changeClass = 'trend-rising';
            changeSymbol = t('change_up');
        }
        html += `<tr>
            <td><strong>${name}</strong></td>
            <td>${t1.toLocaleString()}</td>
            <td>${t2.toLocaleString()}</td>
            <td class="${changeClass}">${changeSymbol}</td>
        </tr>`;
    }
    html += '</tbody></table></div>';
    return html;
}

/**
 * Render trends section with monthly/quarterly/yearly sub-tabs.
 * Each tab shows the two most recent reports of that type for comparison.
 * @param {Object} reports - All reports
 */
function renderTrends(reports) {
    const container = document.querySelector('#statistics_trends_content');
    if (!container) return;

    const entries = Object.entries(reports);
    if (entries.length === 0) {
        container.innerHTML = `<span style="color:var(--SmartThemeSubtleColor)">${t('no_data')}</span>`;
        return;
    }

    // Group reports by type
    const grouped = { monthly: [], quarterly: [], yearly: [] };
    for (const [key, report] of entries) {
        if (grouped[report.periodType]) {
            grouped[report.periodType].push([key, report]);
        }
    }

    // Sort each group by key ascending (oldest first)
    for (const type of Object.keys(grouped)) {
        grouped[type].sort((a, b) => a[0].localeCompare(b[0]));
    }

    // Determine which type to show (default to monthly, or first that has data)
    let activeType = 'monthly';
    if (grouped.monthly.length < 2 && grouped.quarterly.length >= 2) activeType = 'quarterly';
    else if (grouped.monthly.length < 2 && grouped.quarterly.length < 2 && grouped.yearly.length >= 2) activeType = 'yearly';

    // Build all three panels
    let html = '';
    for (const type of ['monthly', 'quarterly', 'yearly']) {
        const group = grouped[type];
        const isActive = type === activeType;
        const display = isActive ? 'block' : 'none';

        html += `<div class="statistics-trend-panel" data-trend="${type}" style="display:${display};">`;

        if (group.length < 2) {
            html += `<span style="color:var(--SmartThemeSubtleColor)">${t('need_two_reports')}</span>`;
        } else {
            // Take the two most recent (last two in sorted order)
            const latest = group[group.length - 1][1];
            const previous = group[group.length - 2][1];
            html += buildTrendTable(latest, previous);
        }

        html += '</div>';
    }

    container.innerHTML = html;

    // Bind trend tab switching
    document.querySelectorAll('.statistics-trend-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            const trendType = tab.dataset.trend;
            if (!trendType) return;

            document.querySelectorAll('.statistics-trend-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');

            document.querySelectorAll('.statistics-trend-panel').forEach(p => {
                p.style.display = p.dataset.trend === trendType ? 'block' : 'none';
            });
        });
    });
}

// ─── Report View ──────────────────────────────────────────────

/**
 * Show a detailed report view overlay.
 * @param {string} periodKey
 */
export async function showReportView(periodKey) {
    const report = await getReport(periodKey);
    if (!report) {
        toastr.warning(t('report_not_found'));
        return;
    }

    // Remove any existing report overlay first (prevent stale duplicates)
    const oldOverlay = document.getElementById('statistics_report_overlay');
    if (oldOverlay) oldOverlay.remove();

    // If the dashboard overlay is open, hide it so the report shows over the tavern
    const dashboardOverlay = document.getElementById('statistics_dashboard_overlay');
    if (dashboardOverlay) {
        dashboardOverlay.style.display = 'none';
    }

    // Build overlay fresh
    const overlay = document.createElement('div');
    overlay.className = 'statistics-overlay';
    overlay.id = 'statistics_report_overlay';

    const html = document.getElementById('statistics_report_view_template')?.innerHTML;
    if (!html) {
        console.error('[Statistics] Report view template not found');
        if (dashboardOverlay) dashboardOverlay.style.display = '';
        return;
    }

    overlay.innerHTML = html;
    document.body.appendChild(overlay);

    // Localize all data-i18n attributes
    localizeDOM(overlay);

    // ── Close logic ──
    function closeReport() {
        overlay.remove();
        if (dashboardOverlay) {
            dashboardOverlay.style.display = '';
        }
    }

    // Close button (scoped to this overlay)
    const closeBtn = overlay.querySelector('#statistics_close_report');
    if (closeBtn) closeBtn.addEventListener('click', closeReport);

    // Backdrop click (only when clicking the dark area outside the dashboard card)
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeReport(); });

    // ── Title ──
    const typeLabel = report.periodType === 'monthly' ? t('monthly_report') :
        report.periodType === 'quarterly' ? t('quarterly_report') : t('yearly_report');
    const title = overlay.querySelector('#statistics_report_title');
    if (title) title.textContent = `${typeLabel}: ${report.label}`;

    // ── Meta ──
    const metaEl = overlay.querySelector('#statistics_report_meta');
    if (metaEl) {
        const genDate = new Date(report.generatedAt);
        metaEl.textContent = `${t('period')}: ${report.dateRange?.start || '—'} ~ ${report.dateRange?.end || '—'}  |  ${t('generated_at')}: ${genDate.toLocaleDateString()}`;
    }

    // ── Summary cards (inline, no document.querySelector) ──
    const cardsContainer = overlay.querySelector('#statistics_report_cards');
    if (cardsContainer) {
        const agg = report.aggregate || {};
        cardsContainer.innerHTML = [
            { label: t('total_messages'), value: (agg.totalMessages || 0).toLocaleString() },
            { label: t('total_user_words'), value: (agg.totalUserWords || 0).toLocaleString() },
            { label: t('total_ai_words'), value: (agg.totalAiWords || 0).toLocaleString() },
            { label: t('total_chat_days'), value: (agg.totalChatDays || 0).toLocaleString() },
        ].map(c =>
            `<div class="statistics-summary-card"><div class="stat-card-value">${c.value}</div><div class="stat-card-label">${c.label}</div></div>`
        ).join('');
    }

    // ── Per-character table ──
    const tbody = overlay.querySelector('#statistics_report_table_body');
    if (tbody && Array.isArray(report.characters)) {
        tbody.innerHTML = report.characters.map(c => {
            const trend = report.characterTrends?.[c.name];
            const trendSymbol = trend === 'rising' ? t('change_up') :
                trend === 'declining' ? t('change_down') : t('change_same');
            const trendClass = trend === 'rising' ? 'trend-rising' :
                trend === 'declining' ? 'trend-declining' : 'trend-stable';
            return `<tr>
                <td><strong>${c.name}</strong></td>
                <td>${(c.userMsgCount || 0).toLocaleString()}</td>
                <td>${(c.aiMsgCount || 0).toLocaleString()}</td>
                <td>${(c.userWordCount || 0).toLocaleString()}</td>
                <td>${(c.aiWordCount || 0).toLocaleString()}</td>
                <td>${c.chatDays || 0}</td>
                <td class="${trendClass}">${trendSymbol}</td>
            </tr>`;
        }).join('');
    }

    // ── New characters ──
    const newSection = overlay.querySelector('#statistics_report_new_content');
    if (newSection) {
        if (Array.isArray(report.newCharacters) && report.newCharacters.length > 0) {
            newSection.innerHTML = report.newCharacters.map(nc =>
                `<div style="padding:4px 0;"><strong>${nc.name}</strong> — ${t('first_chat')}: ${formatTimestamp(nc.firstChatDate)}</div>`
            ).join('');
        } else {
            newSection.innerHTML = `<span style="color:var(--SmartThemeSubtleColor)">${t('no_data')}</span>`;
        }
    }

    // ── Dormant characters ──
    const dormantSection = overlay.querySelector('#statistics_report_dormant_content');
    if (dormantSection) {
        if (Array.isArray(report.dormantCharacters) && report.dormantCharacters.length > 0) {
            const neglectRef = report.neglectRefTs || Date.now();
            dormantSection.innerHTML = report.dormantCharacters.map(dc => {
                const daysSince = Math.floor((neglectRef - dc.lastChatDate) / 86400000);
                return `<div style="padding:4px 0;"><strong>${dc.name}</strong> — ${t('last_chat_label')}: ${formatTimestamp(dc.lastChatDate)} (${daysSince} ${t('days_without_chat')})</div>`;
            }).join('');
        } else {
            dormantSection.innerHTML = `<span style="color:var(--SmartThemeSubtleColor)">${t('no_data')}</span>`;
        }
    }

    // ── Streaks ──
    const streaksContent = overlay.querySelector('#statistics_report_streaks_content');
    if (streaksContent) {
        if (Array.isArray(report.streaks) && report.streaks.length > 0) {
            streaksContent.innerHTML = report.streaks.map(s =>
                `<div style="padding:4px 0;">${s.start} → ${s.end} (${s.days} ${t('days')})</div>`
            ).join('');
        } else {
            streaksContent.innerHTML = `<span style="color:var(--SmartThemeSubtleColor)">${t('no_data')}</span>`;
        }
    }

    // ── Export buttons ──
    overlay.querySelector('#statistics_report_export_html')?.addEventListener('click', () => exportSingleReport(report, 'html'));
    overlay.querySelector('#statistics_report_export_json')?.addEventListener('click', () => exportSingleReport(report, 'json'));
}

// ─── Chat Stats (current character + current chat file) ──────

/**
 * Show a popup with statistics for the currently open character and chat file.
 * Two sections: (1) current chat file stats, (2) all chats combined (character total).
 */
export async function showChatStats() {
    const context = SillyTavern.getContext();
    const charName = context.name2;
    const chatId = context.chatId;

    if (!charName) {
        toastr.warning(t('no_data'));
        return;
    }

    const [records, chatRecords, meta] = await Promise.all([
        getDailyRecords(),
        getChatDailyRecords(),
        getCharacterMeta(),
    ]);

    // ── Per-character aggregate (all chats combined) ──
    const charAgg = { um: 0, am: 0, uw: 0, aw: 0, cd: 0 };
    for (const [, dayChars] of Object.entries(records)) {
        const s = dayChars[charName];
        if (s) {
            charAgg.um += s.umc || 0; charAgg.am += s.amc || 0;
            charAgg.uw += s.uwc || 0; charAgg.aw += s.awc || 0;
            charAgg.cd++;
        }
    }

    // ── Per-chat-file breakdown + current chat stats ──
    const prefix = charName + '||';
    const fileBreakdown = {};
    const chatAgg = { um: 0, am: 0, uw: 0, aw: 0 };

    for (const [, dayEntries] of Object.entries(chatRecords)) {
        for (const [compositeKey, stat] of Object.entries(dayEntries)) {
            if (!compositeKey.startsWith(prefix)) continue;
            const fileId = compositeKey.substring(prefix.length);
            if (!fileBreakdown[fileId]) {
                fileBreakdown[fileId] = { um: 0, am: 0, uw: 0, aw: 0 };
            }
            const fb = fileBreakdown[fileId];
            fb.um += stat.umc || 0; fb.am += stat.amc || 0;
            fb.uw += stat.uwc || 0; fb.aw += stat.awc || 0;

            if (chatId && fileId === chatId) {
                chatAgg.um += stat.umc || 0;
                chatAgg.am += stat.amc || 0;
                chatAgg.uw += stat.uwc || 0;
                chatAgg.aw += stat.awc || 0;
            }
        }
    }

    const charMeta = meta[charName];
    const displayChatId = chatId || '—';

    // ── Build overlay ──
    const overlay = document.createElement('div');
    overlay.className = 'statistics-overlay';
    overlay.id = 'statistics_chat_stats_overlay';

    overlay.innerHTML = `
        <div class="statistics-dashboard" style="max-width:640px;padding:20px;">
            <div class="statistics-dashboard-header">
                <h2>${charName}</h2>
                <button class="statistics-close-btn" id="chat_stats_close">&times;</button>
            </div>

            <!-- Section 1: Current Chat -->
            <h4 style="margin:0 0 8px 0;font-size:15px;">${t('current_chat_stats')}</h4>
            <div class="statistics-cards-grid" style="grid-template-columns:repeat(2,1fr);">
                <div class="statistics-summary-card">
                    <div class="stat-card-value">${chatAgg.um.toLocaleString()}</div>
                    <div class="stat-card-label">${t('user_messages')}</div>
                </div>
                <div class="statistics-summary-card">
                    <div class="stat-card-value">${chatAgg.am.toLocaleString()}</div>
                    <div class="stat-card-label">${t('ai_messages')}</div>
                </div>
                <div class="statistics-summary-card">
                    <div class="stat-card-value">${chatAgg.uw.toLocaleString()}</div>
                    <div class="stat-card-label">${t('user_words')}</div>
                </div>
                <div class="statistics-summary-card">
                    <div class="stat-card-value">${chatAgg.aw.toLocaleString()}</div>
                    <div class="stat-card-label">${t('ai_words')}</div>
                </div>
            </div>

            <!-- Section 2: All Chats Combined -->
            <h4 style="margin:16px 0 8px 0;font-size:15px;">${t('characters_chatted')}</h4>
            <div class="statistics-cards-grid" style="grid-template-columns:repeat(2,1fr);">
                <div class="statistics-summary-card" style="grid-column:1/-1;padding:10px;">
                    <div style="font-size:14px;font-weight:700;">${t('total_messages')}: ${(charAgg.um + charAgg.am).toLocaleString()}</div>
                    <div style="font-size:12px;opacity:0.85;">${charAgg.cd} ${t('days')} · ${t('first_chat')}: ${charMeta ? formatTimestamp(charMeta.fcd) : '—'} · ${t('last_chat')}: ${charMeta ? formatTimestamp(charMeta.lcd) : '—'}</div>
                </div>
                <div class="statistics-summary-card">
                    <div class="stat-card-value">${charAgg.um.toLocaleString()}</div>
                    <div class="stat-card-label">${t('user_messages')}</div>
                </div>
                <div class="statistics-summary-card">
                    <div class="stat-card-value">${charAgg.am.toLocaleString()}</div>
                    <div class="stat-card-label">${t('ai_messages')}</div>
                </div>
                <div class="statistics-summary-card">
                    <div class="stat-card-value">${charAgg.uw.toLocaleString()}</div>
                    <div class="stat-card-label">${t('user_words')}</div>
                </div>
                <div class="statistics-summary-card">
                    <div class="stat-card-value">${charAgg.aw.toLocaleString()}</div>
                    <div class="stat-card-label">${t('ai_words')}</div>
                </div>
            </div>

            <hr style="border-color:var(--SmartThemeBorderColor);margin:14px 0;">

            <!-- Per-Chat-File Breakdown Table -->
            <h4 style="margin:0 0 8px 0;font-size:14px;">${t('chat_breakdown_title')}</h4>
            <div style="overflow-x:auto;">
                <table class="statistics-table">
                    <thead><tr>
                        <th>${t('character_name')}</th>
                        <th>${t('user_messages')}</th>
                        <th>${t('ai_messages')}</th>
                        <th>${t('user_words')}</th>
                        <th>${t('ai_words')}</th>
                    </tr></thead>
                    <tbody>
                        ${Object.entries(fileBreakdown).sort((a, b) => (b[1].um + b[1].am) - (a[1].um + a[1].am)).map(([fileId, fb]) => {
                            const label = fileId === displayChatId ? t('current_chat') : (fileId.length > 22 ? fileId.slice(0, 22) + '…' : fileId);
                            return `<tr>
                                <td>${label}</td>
                                <td>${fb.um.toLocaleString()}</td>
                                <td>${fb.am.toLocaleString()}</td>
                                <td>${fb.uw.toLocaleString()}</td>
                                <td>${fb.aw.toLocaleString()}</td>
                            </tr>`;
                        }).join('') || `<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--SmartThemeSubtleColor);">${t('no_data')}</td></tr>`}
                    </tbody>
                </table>
            </div>
        </div>`;

    document.body.appendChild(overlay);

    overlay.querySelector('#chat_stats_close')?.addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
}

// ─── Export / Import ──────────────────────────────────────────

/**
 * Export all data as a JSON file download.
 */
export async function exportAllDataToFile() {
    try {
        const data = await exportAllData();
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const dateStr = new Date().toISOString().slice(0, 10);
        a.href = url;
        a.download = `statistics-export-${dateStr}.json`;
        a.click();
        URL.revokeObjectURL(url);
        toastr.success(t('exported'));
    } catch (e) {
        console.error('[Statistics] Export failed:', e);
        toastr.error(t('export_failed'));
    }
}

/**
 * Import data from a JSON file.
 */
export async function importDataFromFile() {
    const fileInput = document.getElementById('statistics_import_file');
    if (!fileInput) return;

    return new Promise((resolve) => {
        fileInput.onchange = async (e) => {
            const file = e.target.files?.[0];
            if (!file) { resolve(false); return; }

            try {
                const text = await file.text();
                const data = JSON.parse(text);
                const result = await importAllData(data);
                if (result.success) {
                    toastr.success(result.message);
                    resolve(true);
                } else {
                    toastr.error(result.message);
                    resolve(false);
                }
            } catch (err) {
                console.error('[Statistics] Import failed:', err);
                toastr.error(t('import_failed', { error: err.message }));
                resolve(false);
            }
        };
        fileInput.click();
    });
}

/**
 * Export a single report as HTML or JSON.
 * @param {object|string} report - Report object or periodKey string
 * @param {'html'|'json'} format
 */
export async function exportSingleReport(report, format) {
    if (typeof report === 'string') {
        report = await getReport(report);
    }
    if (!report) return;

    const periodKey = report.periodKey || 'report';
    let content, mime, ext;

    if (format === 'json') {
        content = JSON.stringify(report, null, 2);
        mime = 'application/json';
        ext = 'json';
    } else {
        // Generate a simple self-contained HTML report
        const typeLabel = report.periodType === 'monthly' ? t('monthly_report') :
            report.periodType === 'quarterly' ? t('quarterly_report') : t('yearly_report');
        const agg = report.aggregate || {};
        const genDate = new Date(report.generatedAt);
        content = generateReportHtml(report, typeLabel, agg);
        mime = 'text/html';
        ext = 'html';
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `statistics-report-${periodKey}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
    toastr.success(t('exported'));
}

/**
 * Generate a simple self-contained HTML report.
 */
function generateReportHtml(report, typeLabel, agg) {
    const rows = (report.characters || []).map(c => `
        <tr>
            <td>${c.name}</td>
            <td>${(c.userMsgCount || 0).toLocaleString()}</td>
            <td>${(c.aiMsgCount || 0).toLocaleString()}</td>
            <td>${(c.userWordCount || 0).toLocaleString()}</td>
            <td>${(c.aiWordCount || 0).toLocaleString()}</td>
            <td>${c.chatDays || 0}</td>
        </tr>
    `).join('');

    const newChars = (report.newCharacters || []).map(nc =>
        `<li>${nc.name} — ${formatTimestamp(nc.firstChatDate)}</li>`
    ).join('');

    const neglectRef = report.neglectRefTs || Date.now();
    const dormantChars = (report.dormantCharacters || []).map(dc => {
        const daysSince = Math.floor((neglectRef - dc.lastChatDate) / 86400000);
        return `<li>${dc.name} — ${formatTimestamp(dc.lastChatDate)} (${daysSince} ${t('days_ago')})</li>`;
    }).join('');

    return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><title>Statistics Report: ${report.label}</title>
<style>body{font-family:sans-serif;max-width:900px;margin:0 auto;padding:20px;color:#333;}
table{width:100%;border-collapse:collapse;margin:12px 0;}
th,td{padding:8px 10px;border:1px solid #ddd;text-align:left;}
th{background:#f5f5f5;}
h2{color:#555;}
.cards{display:flex;gap:12px;flex-wrap:wrap;margin:16px 0;}
.card{background:#f9f9f9;border:1px solid #ddd;border-radius:8px;padding:12px 20px;text-align:center;}
.card .val{font-size:24px;font-weight:700;}
.card .lbl{font-size:12px;color:#888;}
</style></head><body>
<h1>${typeLabel} Report: ${report.label}</h1>
<p>${t('generated_at')}: ${genDate.toISOString().slice(0, 10)} | ${t('period')}: ${report.dateRange?.start || '—'} ~ ${report.dateRange?.end || '—'}</p>
<div class="cards">
    <div class="card"><div class="val">${(agg.totalMessages || 0).toLocaleString()}</div><div class="lbl">${t('total_messages')}</div></div>
    <div class="card"><div class="val">${(agg.totalUserWords || 0).toLocaleString()}</div><div class="lbl">${t('total_user_words')}</div></div>
    <div class="card"><div class="val">${(agg.totalAiWords || 0).toLocaleString()}</div><div class="lbl">${t('total_ai_words')}</div></div>
    <div class="card"><div class="val">${(agg.totalChatDays || 0)}</div><div class="lbl">${t('total_chat_days')}</div></div>
</div>
<h2>${t('per_character_breakdown')}</h2>
<table><thead><tr><th>${t('character_name')}</th><th>${t('user_messages')}</th><th>${t('ai_messages')}</th><th>${t('user_words')}</th><th>${t('ai_words')}</th><th>${t('chat_days')}</th></tr></thead>
<tbody>${rows || `<tr><td colspan="6">${t('no_data')}</td></tr>`}</tbody></table>
${newChars ? `<h2>${t('new_characters')}</h2><ul>${newChars}</ul>` : ''}
${dormantChars ? `<h2>${t('dormant_characters')}</h2><ul>${dormantChars}</ul>` : ''}
<h2>${t('busiest_day')}</h2><p>${report.busiestDay || t('no_data')}</p>
</body></html>`;
}

// ─── Quick Summary ────────────────────────────────────────────

/**
 * Update the quick summary in the settings panel.
 */
// ─── Streak Helper ────────────────────────────────────────────

/**
 * Compute consecutive-day streaks from sorted date strings.
 * @param {string[]} sortedDates
 * @returns {Array<{ start: string, end: string, days: number }>}
 */
function computeStreaksSimple(sortedDates) {
    if (!sortedDates.length) return [];

    const streaks = [];
    let current = { start: sortedDates[0], end: sortedDates[0], days: 1 };

    for (let i = 1; i < sortedDates.length; i++) {
        const prev = new Date(sortedDates[i - 1]);
        const curr = new Date(sortedDates[i]);
        const diff = (curr - prev) / (1000 * 60 * 60 * 24);

        if (diff === 1) {
            current.end = sortedDates[i];
            current.days++;
        } else {
            if (current.days >= 2) streaks.push({ ...current });
            current = { start: sortedDates[i], end: sortedDates[i], days: 1 };
        }
    }
    if (current.days >= 2) streaks.push({ ...current });
    return streaks;
}

// ─── Tab System ───────────────────────────────────────────────

/**
 * Initialize tab switching for the dashboard.
 */
export function initTabs() {
    document.querySelectorAll('.statistics-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            const tabName = tab.dataset.tab;
            if (!tabName) return;

            // Toggle tabs
            document.querySelectorAll('.statistics-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');

            // Toggle content
            document.querySelectorAll('.statistics-tab-content').forEach(c => c.classList.remove('active'));
            const target = document.getElementById(`statistics_tab_${tabName}`);
            if (target) target.classList.add('active');
        });
    });
}

