// index.js — Statistics Extension Entry Point

import { eventSource, event_types, saveSettingsDebounced, getRequestHeaders } from '../../../../script.js';
import { extension_settings, getContext, renderExtensionTemplateAsync } from '../../../extensions.js';
import { registerDebugFunction } from '../../../power-user.js';
import { SlashCommandParser } from '../../../slash-commands/SlashCommandParser.js';
import { SlashCommand } from '../../../slash-commands/SlashCommand.js';
import { ARGUMENT_TYPE, SlashCommandArgument } from '../../../slash-commands/SlashCommandArgument.js';

import { initStore, importHistoricalData } from './modules/data-store.js';
import { initTracker, handleMessageSent, handleMessageReceived, handleMessageDeleted, handleMessageSwiped, handleMessageEdited, handleChatChanged, handleChatLoaded, handleChatDeleted, checkPeriodBoundary, setTrackerConfig } from './modules/stat-tracker.js';
import { generateReport, generateAllHistoricalReports } from './modules/report-generator.js';
import { renderDashboard, showReportView, showChatStats, exportAllDataToFile, importDataFromFile, exportSingleReport, initTabs } from './modules/ui.js';
import { t, setLanguage, getLanguage, localizeDOM, localizeElement } from './i18n.js';

// ─── Extension Metadata ───────────────────────────────────────

const EXTENSION_NAME = 'statistics-extension';

function getFolderName() {
    try {
        const url = new URL(import.meta.url);
        const match = url.pathname.match(/extensions\/(third-party\/[\w-]+)/i);
        if (match) return match[1];
    } catch (e) { /* fallback */ }
    return 'third-party/statistics-extension';
}

const FOLDER_NAME = getFolderName();

// ─── Default Settings ─────────────────────────────────────────

const DEFAULT_SETTINGS = {
    autoGenerateReports: true,
    showNotifications: true,
    dormantDaysThreshold: 30,
    language: 'zh',
    lastCheckDate: null,
    version: '1.0.0',
    countHiddenMessages: false,
    // Tag filtering options
    tagFilterEnabled: true,
    tagFilterMode: 'include',       // 'include' | 'exclude' | 'off'
    tagIncludeList: ['content'],
    tagExcludeList: ['thinking'],
};

// ─── Helper: Notify user with i18n ────────────────────────────

async function reportWithFeedback(reportPromise) {
    try {
        const report = await reportPromise;
        if (report) {
            const agg = report.aggregate;
            const msgCount = agg?.totalMessages || 0;
            toastr.success(`${t('report_generated')}: ${report.label} (${msgCount} ${t('total_messages')})`);
        }
    } catch (e) {
        console.error('[Statistics] Report generation failed:', e);
        toastr.error(t('report_failed'));
    }
}

/**
 * Show a period picker popup and generate a report.
 * @param {'monthly'|'quarterly'|'yearly'} periodType
 * @param {function} [onComplete] - Called after report is generated
 */
function showPeriodPicker(periodType, onComplete) {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;
    // Year range: from earliest data or 3 years back, up to current year
    const years = [];
    const startYear = Math.max(2022, currentYear - 5);
    for (let y = currentYear; y >= startYear; y--) years.push(y);

    const typeLabel = periodType === 'monthly' ? t('pick_type_monthly') :
        periodType === 'quarterly' ? t('pick_type_quarterly') : t('pick_type_yearly');

    // Build period options (don't allow future periods for current year)
    const maxMonth = (periodType === 'monthly' || periodType === 'quarterly') ? currentMonth : 12;
    let periodOptions = '';
    if (periodType === 'monthly') {
        for (let m = 1; m <= 12; m++) {
            const disabled = (years[0] === currentYear && m > maxMonth) ? ' disabled' : '';
            periodOptions += `<option value="${m}"${disabled}>${m} ${t('month')}</option>`;
        }
    } else if (periodType === 'quarterly') {
        for (let q = 1; q <= 4; q++) {
            const disabled = (years[0] === currentYear && (q * 3) > maxMonth) ? ' disabled' : '';
            periodOptions += `<option value="${q}"${disabled}>Q${q}</option>`;
        }
    } else {
        periodOptions = '<option value="1">' + t('pick_type_yearly') + '</option>';
    }

    const pickerHtml = `
        <div class="statistics-overlay" id="statistics_period_picker">
            <div class="statistics-dashboard" style="max-width:400px;padding:20px;">
                <h3 style="margin:0 0 16px 0;">${t('pick_period')} — ${typeLabel}</h3>
                <div class="statistics-config-row">
                    <label style="min-width:60px;">${t('pick_year')}:</label>
                    <select id="picker_year" style="flex:1;">
                        ${years.map(y => `<option value="${y}" ${y === currentYear ? 'selected' : ''}>${y}</option>`).join('')}
                    </select>
                </div>
                <div class="statistics-config-row">
                    <label style="min-width:60px;">${periodType === 'monthly' ? t('pick_month') : periodType === 'quarterly' ? t('pick_quarter') : ''}:</label>
                    <select id="picker_period" style="flex:1;">
                        ${periodOptions}
                    </select>
                </div>
                <div class="statistics-btn-group" style="justify-content:flex-end;margin-top:16px;">
                    <button class="statistics-btn" id="picker_cancel">${t('pick_cancel')}</button>
                    <button class="statistics-btn" id="picker_confirm" style="background:var(--E2);">${t('pick_confirm')}</button>
                </div>
            </div>
        </div>`;

    // Create and show overlay
    const overlay = document.createElement('div');
    overlay.innerHTML = pickerHtml;
    const popup = overlay.firstElementChild;
    document.body.appendChild(popup);

    const cleanup = () => popup.remove();

    popup.querySelector('#picker_cancel')?.addEventListener('click', cleanup);
    popup.addEventListener('click', (e) => { if (e.target === popup) cleanup(); });

    popup.querySelector('#picker_confirm')?.addEventListener('click', async () => {
        const year = parseInt(popup.querySelector('#picker_year')?.value || currentYear, 10);
        const period = parseInt(popup.querySelector('#picker_period')?.value || 1, 10);
        cleanup();
        await reportWithFeedback(generateReport(periodType, year, period, {
            dormantDaysThreshold: extension_settings[EXTENSION_NAME]?.dormantDaysThreshold,
        }));
        if (typeof onComplete === 'function') onComplete();
    });
}

/**
 * Build tag filtering options object from settings for word counting.
 * @param {object} settings
 * @returns {object|null}
 */
function buildTagOptions(settings) {
    if (!settings.tagFilterEnabled) return null;

    const mode = settings.tagFilterMode || 'off';
    if (mode === 'off') return null;

    // Always strip HTML comments (<!-- ... -->) when tag filtering is active
    const opts = { useTagFiltering: true, filterComments: true };

    if (mode === 'include') {
        const list = settings.tagIncludeList || [];
        if (list.length > 0) {
            opts.includeTags = list;
        } else {
            return null; // include mode with no tags = no filtering
        }
    } else if (mode === 'exclude') {
        const list = settings.tagExcludeList || [];
        if (list.length > 0) {
            opts.excludeTags = list;
        } else {
            return null; // exclude mode with no tags = no filtering
        }
    }

    return opts;
}

// ─── Settings Panel ───────────────────────────────────────────

function loadSettings() {
    if (!extension_settings[EXTENSION_NAME]) {
        extension_settings[EXTENSION_NAME] = { ...DEFAULT_SETTINGS };
    }
    const settings = extension_settings[EXTENSION_NAME];

    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
        if (settings[key] === undefined) {
            settings[key] = value;
        }
    }

    // Ensure exclude list defaults to 'thinking' even if saved as empty
    if (!settings.tagExcludeList || settings.tagExcludeList.length === 0) {
        settings.tagExcludeList = ['thinking'];
    }

    // Sync settings to tracker (including tag options)
    setTrackerConfig({
        dormantDaysThreshold: settings.dormantDaysThreshold,
        tagOptions: buildTagOptions(settings),
        countHiddenMessages: settings.countHiddenMessages,
    });

    // Sync UI controls
    const syncCheckbox = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.checked = !!value;
    };
    const syncInput = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.value = value;
    };

    syncCheckbox('statistics_auto_generate', settings.autoGenerateReports);
    syncCheckbox('statistics_show_notifications', settings.showNotifications);
    syncInput('statistics_dormant_days', settings.dormantDaysThreshold);
    syncInput('statistics_language', settings.language);

    // Hidden messages toggle
    syncCheckbox('statistics_count_hidden', settings.countHiddenMessages);

    // Tag filter controls
    syncCheckbox('statistics_tag_enabled', settings.tagFilterEnabled);
    const modeRadios = document.querySelectorAll('input[name="statistics_tag_mode"]');
    modeRadios.forEach(r => { if (r.value === settings.tagFilterMode) r.checked = true; });

    // Tag list textareas
    const tagIncludeEl = document.getElementById('statistics_tag_include');
    if (tagIncludeEl) tagIncludeEl.value = (settings.tagIncludeList || []).join(', ');
    const tagExcludeEl = document.getElementById('statistics_tag_exclude');
    if (tagExcludeEl) tagExcludeEl.value = (settings.tagExcludeList || []).join(', ');

    // Apply language
    setLanguage(settings.language);

    // Expose settings for UI module
    window.statisticsExtensionSettings = settings;

    return settings;
}

function saveSettings() {
    const settings = extension_settings[EXTENSION_NAME];
    if (!settings) return;

    settings.autoGenerateReports = document.getElementById('statistics_auto_generate')?.checked ?? true;
    settings.showNotifications = document.getElementById('statistics_show_notifications')?.checked ?? true;
    settings.dormantDaysThreshold = parseInt(document.getElementById('statistics_dormant_days')?.value || '30', 10);
    settings.language = document.getElementById('statistics_language')?.value || 'zh';

    // Hidden messages
    settings.countHiddenMessages = document.getElementById('statistics_count_hidden')?.checked ?? false;

    // Tag filter settings
    settings.tagFilterEnabled = document.getElementById('statistics_tag_enabled')?.checked ?? false;
    const checkedMode = document.querySelector('input[name="statistics_tag_mode"]:checked');
    settings.tagFilterMode = checkedMode ? checkedMode.value : 'off';

    const parseTagList = (id) => {
        const el = document.getElementById(id);
        if (!el) return [];
        return el.value.split(/[,，]/).map(s => s.trim()).filter(Boolean);
    };
    settings.tagIncludeList = parseTagList('statistics_tag_include');
    settings.tagExcludeList = parseTagList('statistics_tag_exclude');

    // Sync settings to tracker (including tag options)
    setTrackerConfig({
        dormantDaysThreshold: settings.dormantDaysThreshold,
        tagOptions: buildTagOptions(settings),
        countHiddenMessages: settings.countHiddenMessages,
    });

    setLanguage(settings.language);
    saveSettingsDebounced();

    // Apply localization to the entire settings panel and DOM
    localizeDOM();
}

function bindSettingsUI() {
    // Auto-generate toggle
    document.getElementById('statistics_auto_generate')?.addEventListener('change', saveSettings);
    document.getElementById('statistics_show_notifications')?.addEventListener('change', saveSettings);
    document.getElementById('statistics_dormant_days')?.addEventListener('change', saveSettings);
    document.getElementById('statistics_language')?.addEventListener('change', () => {
        saveSettings();
        localizeDOM();
    });

    // Tag filter controls
    document.getElementById('statistics_tag_enabled')?.addEventListener('change', saveSettings);
    document.querySelectorAll('input[name="statistics_tag_mode"]').forEach(r => {
        r.addEventListener('change', saveSettings);
    });
    document.getElementById('statistics_tag_include')?.addEventListener('change', saveSettings);
    document.getElementById('statistics_tag_exclude')?.addEventListener('change', saveSettings);
    document.getElementById('statistics_count_hidden')?.addEventListener('change', saveSettings);

    // ── Import / Export ──
    document.getElementById('statistics_export_data')?.addEventListener('click', exportAllDataToFile);
    document.getElementById('statistics_import_data')?.addEventListener('click', async () => {
        const success = await importDataFromFile();
        if (success) {
            toastr.success(t('data_imported_ok'));
        }
    });

    // ── Import Historical Data (from existing chat files) ──
    document.getElementById('statistics_import_history')?.addEventListener('click', async () => {
        const btn = document.getElementById('statistics_import_history');
        const statusEl = document.getElementById('statistics_import_status');
        if (btn) btn.disabled = true;
        if (statusEl) statusEl.textContent = t('importing_data');

        try {
            // Gather tag options from settings
            const settings = extension_settings[EXTENSION_NAME] || {};
            let useTagFiltering = true;
            let includeTags = [];
            let excludeTags = [];

            if (settings.tagFilterEnabled && settings.tagFilterMode !== 'off') {
                if (settings.tagFilterMode === 'include') {
                    includeTags = settings.tagIncludeList || [];
                    useTagFiltering = includeTags.length > 0;
                } else if (settings.tagFilterMode === 'exclude') {
                    excludeTags = settings.tagExcludeList || [];
                    useTagFiltering = excludeTags.length > 0;
                }
            } else {
                useTagFiltering = false;
            }

            const result = await importHistoricalData({
                includeTags,
                excludeTags,
                useTagFiltering,
                filterComments: useTagFiltering,
                countHiddenMessages: settings.countHiddenMessages ?? false,
                onProgress: (msg) => {
                    if (statusEl) statusEl.textContent = msg;
                },
            });

            if (statusEl) {
                if (result.errors.length > 0) {
                    statusEl.textContent = t('import_complete', {
                        count: String(result.characters),
                        messages: String(result.messages),
                    }) + ` (${result.errors.length} errors)`;
                } else {
                    statusEl.textContent = t('import_complete', {
                        count: String(result.characters),
                        messages: String(result.messages),
                    });
                }
            }
            toastr.success(t('import_complete', {
                count: String(result.characters),
                messages: String(result.messages),
            }));
        } catch (e) {
            console.error('[Statistics] Historical import failed:', e);
            const statusEl = document.getElementById('statistics_import_status');
            if (statusEl) statusEl.textContent = t('import_error', { error: e.message });
            toastr.error(t('import_error', { error: e.message }));
        } finally {
            if (btn) btn.disabled = false;
        }
    });
}

async function setupSettingsPanel() {
    const settingsHtml = await renderExtensionTemplateAsync(FOLDER_NAME, 'settings');
    const target = document.getElementById('extensions_settings2');
    if (!target) {
        console.error('[Statistics] Settings target not found');
        return;
    }
    target.insertAdjacentHTML('beforeend', settingsHtml);

    loadSettings();
    bindSettingsUI();

    // Apply i18n to the settings panel
    localizeDOM(target);
    localizeDOM(document.getElementById('statistics_settings'));

    // Also render the report view template into body (hidden, for cloning)
    const reportHtml = await renderExtensionTemplateAsync(FOLDER_NAME, 'report-view');
    const templateContainer = document.createElement('div');
    templateContainer.id = 'statistics_report_view_template';
    templateContainer.style.display = 'none';
    templateContainer.innerHTML = reportHtml;
    document.body.appendChild(templateContainer);

    console.log('[Statistics] Settings panel ready');
}

// ─── Wand Menu (魔棒菜单) ───────────────────────────────────

/**
 * Add wand menu entries matching the standard SillyTavern extension format.
 */
function addWandMenuEntry() {
    if (document.getElementById('statistics_wand_container')) return;

    const menu = document.getElementById('extensionsMenu');
    if (!menu) {
        setTimeout(addWandMenuEntry, 3000);
        return;
    }

    const container = document.createElement('div');
    container.id = 'statistics_wand_container';
    container.className = 'extension_container';
    menu.appendChild(container);

    // Chat Stats button
    const statsItem = document.createElement('div');
    statsItem.className = 'list-group-item flex-container flexGap5';
    statsItem.style.cursor = 'pointer';
    statsItem.innerHTML = `
        <div class="fa-solid fa-chart-simple extensionsMenuExtensionButton" title="${t('dashboard_title')}"></div>
        <span>${t('extension_name')}</span>`;
    statsItem.addEventListener('click', () => showChatStats());
    container.appendChild(statsItem);

    // Dashboard button
    const dashItem = document.createElement('div');
    dashItem.className = 'list-group-item flex-container flexGap5';
    dashItem.style.cursor = 'pointer';
    dashItem.innerHTML = `
        <div class="fa-solid fa-gauge-high extensionsMenuExtensionButton" title="${t('dashboard_title')}"></div>
        <span>${t('dashboard_title')}</span>`;
    dashItem.addEventListener('click', () => showDashboard());
    container.appendChild(dashItem);
}

// ─── Dashboard ────────────────────────────────────────────────

async function showDashboard() {
    const existing = document.getElementById('statistics_dashboard_overlay');
    if (existing) {
        existing.remove();
        return;
    }

    const dashboardHtml = await renderExtensionTemplateAsync(FOLDER_NAME, 'dashboard');
    const overlay = document.createElement('div');
    overlay.className = 'statistics-overlay';
    overlay.id = 'statistics_dashboard_overlay';
    overlay.innerHTML = dashboardHtml;
    document.body.appendChild(overlay);

    // Localize dashboard
    localizeDOM(overlay);

    // Close button
    overlay.querySelector('#statistics_close_dashboard')?.addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

    initTabs();
    await renderDashboard();

    // Bind generate buttons inside dashboard (use period picker + auto-refresh)
    overlay.querySelector('#statistics_dash_gen_monthly')?.addEventListener('click', () => {
        showPeriodPicker('monthly', () => renderDashboard());
    });

    overlay.querySelector('#statistics_dash_gen_quarterly')?.addEventListener('click', () => {
        showPeriodPicker('quarterly', () => renderDashboard());
    });

    overlay.querySelector('#statistics_dash_gen_yearly')?.addEventListener('click', () => {
        showPeriodPicker('yearly', () => renderDashboard());
    });

    overlay.querySelector('#statistics_dash_gen_all')?.addEventListener('click', async () => {
        const btn = overlay.querySelector('#statistics_dash_gen_all');
        if (btn) { btn.disabled = true; btn.textContent = t('generating_report'); }
        try {
            const result = await generateAllHistoricalReports({
                dormantDaysThreshold: extension_settings[EXTENSION_NAME]?.dormantDaysThreshold,
            });
            toastr.success(t('batch_report_done', {
                monthly: String(result.monthly),
                quarterly: String(result.quarterly),
                yearly: String(result.yearly),
            }));
        } catch (e) {
            console.error('[Statistics] Batch gen failed:', e);
            toastr.error(t('report_failed'));
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = t('generate_all'); }
        }
        renderDashboard();
    });

    // Bind report view buttons (delegated)
    overlay.querySelector('#statistics_report_list')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-action="view-report"]');
        if (btn) {
            const key = btn.dataset.reportKey;
            showReportView(key);
        }
    });
}

// ─── Event Listeners ──────────────────────────────────────────

function subscribeToEvents() {
    eventSource.on(event_types.MESSAGE_SENT, (messageId) => {
        handleMessageSent(messageId).catch(e => console.error('[Statistics] MESSAGE_SENT error:', e));
    });

    eventSource.on(event_types.MESSAGE_RECEIVED, (messageId, type) => {
        handleMessageReceived(messageId, type).catch(e => console.error('[Statistics] MESSAGE_RECEIVED error:', e));
    });

    eventSource.on(event_types.MESSAGE_DELETED, () => {
        handleMessageDeleted().catch(e => console.error('[Statistics] MESSAGE_DELETED error:', e));
    });

    eventSource.on(event_types.MESSAGE_SWIPED, (mesId) => {
        handleMessageSwiped(mesId).catch(e => console.error('[Statistics] MESSAGE_SWIPED error:', e));
    });

    eventSource.on(event_types.MESSAGE_EDITED, (messageId) => {
        handleMessageEdited(messageId).catch(e => console.error('[Statistics] MESSAGE_EDITED error:', e));
    });

    eventSource.on(event_types.CHAT_CHANGED, () => {
        handleChatChanged().catch(e => console.error('[Statistics] CHAT_CHANGED error:', e));
    });

    eventSource.on(event_types.CHAT_LOADED, () => {
        handleChatLoaded().catch(e => console.error('[Statistics] CHAT_LOADED error:', e));
    });

    eventSource.on(event_types.CHAT_DELETED, (chatFileName) => {
        handleChatDeleted(chatFileName).catch(e => console.error('[Statistics] CHAT_DELETED error:', e));
    });
}

// ─── Debug Functions ─────────────────────────────────────────

function registerDebug() {
    registerDebugFunction('statistics', 'stats_dashboard', 'Open the statistics dashboard', () => {
        showDashboard();
    });

    registerDebugFunction('statistics', 'stats_check_boundary', 'Check period boundaries', async () => {
        await checkPeriodBoundary();
        toastr.success(t('boundary_checked'));
    });

    registerDebugFunction('statistics', 'stats_generate_monthly', 'Generate the previous month report', async () => {
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth() + 1;
        const prevMonth = month === 1 ? 12 : month - 1;
        const prevYear = month === 1 ? year - 1 : year;
        await generateReport('monthly', prevYear, prevMonth);
        toastr.success(t('report_generated'));
    });
}

// ─── Slash Commands ───────────────────────────────────────────

function registerSlashCommands() {
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'stats',
        callback: async (args, value) => {
            const sub = (value || '').trim().toLowerCase();
            switch (sub) {
                case 'dashboard':
                case 'dash':
                    showDashboard();
                    return 'Statistics dashboard opened';
                case 'report':
                case 'generate': {
                    const now = new Date();
                    const year = now.getFullYear();
                    const month = now.getMonth() + 1;
                    const prevMonth = month === 1 ? 12 : month - 1;
                    const prevYear = month === 1 ? year - 1 : year;
                    const report = await generateReport('monthly', prevYear, prevMonth);
                    return report ? 'Monthly report generated' : 'No data for this period';
                }
                case 'chat':
                    showChatStats();
                    return 'Chat statistics opened';
                case 'import':
                    const settings = extension_settings[EXTENSION_NAME] || {};
                    const result = await importHistoricalData({
                        onProgress: (msg) => console.log('[Statistics]', msg),
                    });
                    return `Imported: ${result.characters} chars, ${result.messages} msgs, ${result.errors.length} errors`;
                default:
                    showDashboard();
                    return 'Statistics dashboard opened';
            }
        },
        helpString: 'Statistics commands. Subcommands: dashboard, report, chat, import',
        namedArgumentList: [],
        unnamedArgumentList: [
            SlashCommandArgument.fromProps({
                description: 'Subcommand: dashboard, report, chat, import',
                typeList: [ARGUMENT_TYPE.STRING],
                isRequired: false,
                enumProvider: () => ['dashboard', 'dash', 'report', 'generate', 'chat', 'import'],
            }),
        ],
    }));
}

// ─── Initialization ──────────────────────────────────────────

async function initExtension() {
    try {
        console.log('[Statistics] Initializing...');
        initStore();
        initTracker();
        subscribeToEvents();
        registerSlashCommands();
        registerDebug();
        console.log('[Statistics] Extension initialized');
        // Add the wand menu entry after the UI is settled
        setTimeout(addWandMenuEntry, 3000);
    } catch (error) {
        console.error('[Statistics] Initialization failed:', error);
    }
}

// ─── Entry Point ──────────────────────────────────────────────

eventSource.on(event_types.EXTENSION_SETTINGS_LOADED, () => {
    setupSettingsPanel();
});

eventSource.on(event_types.APP_READY, () => {
    initExtension();

    setTimeout(() => {
        checkPeriodBoundary().catch(e => console.error('[Statistics] Initial boundary check failed:', e));
    }, 5000);
});
