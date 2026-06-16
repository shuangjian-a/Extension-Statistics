// i18n.js — 中英双语翻译映射 + DOM 本地化

const translations = {
    zh: {
        // Extension name
        'extension_name': '聊天统计',
        'dashboard_title': '完整统计',
        'settings_title': '聊天统计设置',
        'report_title': '报告',

        // Dashboard tabs
        'tab_overview': '概览',
        'current_chat_stats': '当前聊天统计',
        'current_chat': '当前聊天',
        'tab_per_character': '分角色',
        'tab_reports': '报告',
        'tab_trends': '趋势',
        'tab_settings': '设置',

        // Summary cards
        'total_messages': '总消息数',
        'total_user_words': '用户总字数',
        'total_ai_words': 'AI总字数',
        'total_chat_days': '聊天天数',
        'total_characters': '角色总数',
        'current_streak': '连续天数',
        'longest_streak': '最长连续',

        // Per-character table
        'character_name': '角色名',
        'user_messages': '用户消息',
        'ai_messages': 'AI消息',
        'user_words': '用户字数',
        'ai_words': 'AI字数',
        'chat_days': '聊天天数',
        'last_chat': '最后聊天',
        'actions': '操作',
        'no_data': '暂无数据',
        'sort_by': '排序',
        'today_placeholder': '今天',

        // Reports
        'monthly_report': '月报',
        'quarterly_report': '季报',
        'yearly_report': '年报',
        'generate_report': '生成报告',
        'generate_monthly': '生成月报',
        'generate_quarterly': '生成季报',
        'generate_yearly': '生成年报',
        'generate_all': '生成全部历史报告',
        'pick_period': '选择统计周期',
        'pick_type_monthly': '月度',
        'pick_type_quarterly': '季度',
        'pick_type_yearly': '年度',
        'pick_year': '年份',
        'pick_month': '月份',
        'pick_quarter': '季度',
        'pick_confirm': '确认生成',
        'pick_cancel': '取消',
        'report_generated': '报告已生成',
        'report_period': '统计周期',
        'generated_at': '生成时间',
        'period': '周期',
        'view_report': '查看报告',
        'no_reports_yet': '暂无已生成的报告',
        'generating_report': '正在生成报告…',
        'no_data_for_period': '该时段暂无数据，请先聊天或导入历史数据',
        'need_two_reports': '需要至少 2 份报告才能显示趋势对比',

        // Report sections
        'overview': '概览',
        'per_character_breakdown': '分角色统计',
        'chat_breakdown_title': '聊天排行榜',
        'most_active_characters': '最活跃的角色',
        'new_characters': '新增角色',
        'dormant_characters': '冷落角色',
        'chat_streaks': '连续聊天',
        'busiest_day': '最忙的一天',
        'hourly_distribution': '时段分布',
        'trends': '趋势',
        'character_trends': '角色趋势',
        'trend_rising': '上升',
        'trend_stable': '稳定',
        'trend_declining': '下降',
        'days_ago': '天前',
        'characters_chatted': '角色聊天统计',

        // Settings
        'auto_generate': '自动生成报告',
        'show_notifications': '显示通知',
        'count_hidden': '统计隐藏消息',
        'dormant_days_threshold': '冷落天数阈值',
        'language': '语言',
        'chinese': '中文',
        'english': 'English',
        'view_dashboard': '查看完整面板',
        'quick_summary': '快速摘要',
        'import_history': '导入历史聊天数据',
        'import_history_desc': '读取现有聊天文件，填充从安装扩展之前的统计数据',
        'importing_data': '正在导入历史数据…',
        'import_complete': '历史数据导入完成！共处理 {{count}} 个角色的 {{messages}} 条消息',
        'import_error': '导入失败：{{error}}',
        'tag_filter_title': '内容标签过滤',
        'tag_filter_desc': '选择要统计内容的标签块。不选任何标签则统计全部文字。',
        'tag_include': '包含标签',
        'tag_exclude': '排除标签',
        'tag_custom': '自定义标签（逗号分隔）',
        'tag_no_filter': '不筛选',
        'tag_content': 'content',
        'tag_thought': 'thought',
        'tag_reasoning': 'reasoning',
        'tag_example': '例：thinking',

        // Neglected / new
        'first_chat': '首次聊天',
        'last_chat_label': '最后聊天',
        'never': '从未',
        'days_without_chat': '天未聊',

        // Trends
        'vs_previous': '较上期变动',
        'change_up': '↑',
        'change_down': '↓',
        'change_same': '→',

        // Notifications
        'report_failed': '报告生成失败',
        'boundary_checked': '边界检查完成',
        'report_generated_ok': '报告已生成：{{label}}（{{count}} 条消息）',
        'data_imported_ok': '数据已导入，刷新仪表盘可看到变化',
        'report_not_found': '报告未找到',
        'export_failed': '导出失败',
        'import_failed': '导入失败：{{error}}',
        'batch_report_done': '已生成报告：月报 {{monthly}} 份，季报 {{quarterly}} 份，年报 {{yearly}} 份',

        // Export
        'export_data': '导出数据',
        'import_data': '导入数据',
        'export_html': '导出 HTML',
        'export_json': '导出 JSON',
        'exported': '已导出',

        // Time units
        'hours': '时',
        'minutes': '分',
        'seconds': '秒',
        'ms': '毫秒',
        'days': '天',
        'hour': '时',
        'minute': '分',
        'month': '月',
    },

    en: {
        // Extension name
        'extension_name': 'Chat Stats',
        'dashboard_title': 'Full Stats',
        'settings_title': 'Chat Stats Settings',
        'report_title': 'Report',

        // Dashboard tabs
        'tab_overview': 'Overview',
        'current_chat_stats': 'Current Chat Stats',
        'current_chat': 'Current Chat',
        'tab_per_character': 'Per Character',
        'tab_reports': 'Reports',
        'tab_trends': 'Trends',
        'tab_settings': 'Settings',

        // Summary cards
        'total_messages': 'Total Messages',
        'total_user_words': 'User Words',
        'total_ai_words': 'AI Words',
        'total_chat_days': 'Chat Days',
        'total_characters': 'Characters',
        'current_streak': 'Current Streak',
        'longest_streak': 'Longest Streak',

        // Per-character table
        'character_name': 'Character',
        'user_messages': 'User Msgs',
        'ai_messages': 'AI Msgs',
        'user_words': 'User Words',
        'ai_words': 'AI Words',
        'chat_days': 'Chat Days',
        'last_chat': 'Last Chat',
        'actions': 'Actions',
        'no_data': 'No data yet',
        'sort_by': 'Sort by',
        'today_placeholder': 'Today',

        // Reports
        'monthly_report': 'Monthly',
        'quarterly_report': 'Quarterly',
        'yearly_report': 'Yearly',
        'generate_report': 'Generate Report',
        'generate_monthly': 'Monthly Report',
        'generate_quarterly': 'Quarterly Report',
        'generate_yearly': 'Yearly Report',
        'generate_all': 'Generate All Historical Reports',
        'pick_period': 'Select Period',
        'pick_type_monthly': 'Monthly',
        'pick_type_quarterly': 'Quarterly',
        'pick_type_yearly': 'Yearly',
        'pick_year': 'Year',
        'pick_month': 'Month',
        'pick_quarter': 'Quarter',
        'pick_confirm': 'Generate',
        'pick_cancel': 'Cancel',
        'report_generated': 'Report generated',
        'report_period': 'Period',
        'generated_at': 'Generated at',
        'period': 'Period',
        'view_report': 'View Report',
        'no_reports_yet': 'No reports generated yet',
        'generating_report': 'Generating report…',
        'no_data_for_period': 'No data for this period. Chat first or import history.',
        'need_two_reports': 'Need at least 2 reports to show trends.',

        // Report sections
        'overview': 'Overview',
        'per_character_breakdown': 'Per-Character Breakdown',
        'chat_breakdown_title': 'Chat Leaderboard',
        'most_active_characters': 'Most Active Characters',
        'new_characters': 'New Characters',
        'dormant_characters': 'Neglected Characters',
        'chat_streaks': 'Chat Streaks',
        'busiest_day': 'Busiest Day',
        'hourly_distribution': 'Hourly Distribution',
        'trends': 'Trend',
        'character_trends': 'Character Trends',
        'trend_rising': 'Rising',
        'trend_stable': 'Stable',
        'trend_declining': 'Declining',
        'days_ago': 'days ago',
        'characters_chatted': 'Character Stats',

        // Settings
        'auto_generate': 'Auto-generate reports',
        'show_notifications': 'Show notifications',
        'count_hidden': 'Count hidden messages',
        'dormant_days_threshold': 'Neglect threshold (days)',
        'language': 'Language',
        'chinese': '中文',
        'english': 'English',
        'view_dashboard': 'View Full Dashboard',
        'quick_summary': 'Quick Summary',
        'import_history': 'Import Historical Chat Data',
        'import_history_desc': 'Scan existing chat files to populate statistics from before the extension was installed',
        'importing_data': 'Importing historical data…',
        'import_complete': 'Import complete! Processed {{messages}} messages across {{count}} characters.',
        'import_error': 'Import failed: {{error}}',
        'tag_filter_title': 'Content Tag Filtering',
        'tag_filter_desc': 'Select which tag blocks to count. Leave empty to count all text.',
        'tag_include': 'Include tags',
        'tag_exclude': 'Exclude tags',
        'tag_custom': 'Custom tags (comma-separated)',
        'tag_no_filter': 'No filtering',
        'tag_content': 'content',
        'tag_thought': 'thought',
        'tag_reasoning': 'reasoning',
        'tag_example': 'e.g. thinking',

        // Neglected / new
        'first_chat': 'First chat',
        'last_chat_label': 'Last chat',
        'never': 'Never',
        'days_without_chat': 'days without chat',

        // Trends
        'vs_previous': 'vs Previous',
        'change_up': '↑',
        'change_down': '↓',
        'change_same': '→',

        // Notifications
        'report_failed': 'Report generation failed',
        'boundary_checked': 'Boundary check complete',
        'report_generated_ok': 'Report generated: {{label}} ({{count}} messages)',
        'data_imported_ok': 'Data imported. Refresh dashboard to see changes.',
        'report_not_found': 'Report not found',
        'export_failed': 'Export failed',
        'import_failed': 'Import failed: {{error}}',
        'batch_report_done': 'Reports generated: {{monthly}} monthly, {{quarterly}} quarterly, {{yearly}} yearly',

        // Export
        'export_data': 'Export Data',
        'import_data': 'Import Data',
        'export_html': 'Export HTML',
        'export_json': 'Export JSON',
        'exported': 'Exported',

        // Time units
        'hours': 'h',
        'minutes': 'm',
        'seconds': 's',
        'ms': 'ms',
        'days': 'd',
        'hour': 'h',
        'minute': 'm',
        'month': 'Month',
    },
};

/** @type {string} */
let currentLang = 'zh';

/**
 * Set the current language.
 * @param {string} lang - 'zh' or 'en'
 */
export function setLanguage(lang) {
    if (translations[lang]) {
        currentLang = lang;
    }
}

/**
 * Get the current language code.
 * @returns {string}
 */
export function getLanguage() {
    return currentLang;
}

/**
 * Translate a key to the current language.
 * @param {string} key - Translation key
 * @param {object} [params] - Optional interpolation parameters
 * @returns {string}
 */
export function t(key, params) {
    const map = translations[currentLang];
    if (!map || map[key] === undefined) {
        // Fallback: try English, then return key as-is
        const enMap = translations.en;
        let text = (enMap && enMap[key] !== undefined) ? enMap[key] : key;
        if (params && typeof params === 'object') {
            for (const [k, v] of Object.entries(params)) {
                text = text.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), String(v));
            }
        }
        return text;
    }
    let text = map[key];
    if (params && typeof params === 'object') {
        for (const [k, v] of Object.entries(params)) {
            text = text.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), String(v));
        }
    }
    return text;
}

/**
 * Localize a DOM element by replacing its text/placeholder based on data-i18n attributes.
 * Handles:
 *   data-i18n="key"           → replaces textContent
 *   data-i18n-placeholder     → replaces placeholder attribute
 *   data-i18n-title           → replaces title attribute
 *   data-i18n-value           → replaces value attribute (for <option> etc.)
 *
 * @param {HTMLElement} el - Element to localize
 */
export function localizeElement(el) {
    if (!el || !el.nodeType) return;

    // Localize the element itself
    const key = el.getAttribute('data-i18n');
    if (key) {
        const translated = t(key);
        if (translated !== key) {
            // Only replace if we actually have a translation
            if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
                if (el.type === 'placeholder' || el.hasAttribute('placeholder')) {
                    el.placeholder = translated;
                }
            } else if (el.tagName === 'OPTION') {
                el.textContent = translated;
            } else {
                // For elements that contain only text (or text + child elements like <b>, <span>)
                // Walk child nodes and replace only text nodes
                let hasTextChild = false;
                for (let i = 0; i < el.childNodes.length; i++) {
                    if (el.childNodes[i].nodeType === Node.TEXT_NODE) {
                        hasTextChild = true;
                        break;
                    }
                }
                if (hasTextChild || el.children.length === 0) {
                    el.textContent = translated;
                } else {
                    // The element has child elements (like <b>text</b>), replace text only
                    for (let i = 0; i < el.childNodes.length; i++) {
                        const node = el.childNodes[i];
                        if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
                            node.textContent = translated;
                            break;
                        }
                    }
                }
            }
        }
    }

    const placeholderKey = el.getAttribute('data-i18n-placeholder');
    if (placeholderKey) {
        el.placeholder = t(placeholderKey);
    }

    const titleKey = el.getAttribute('data-i18n-title');
    if (titleKey) {
        el.title = t(titleKey);
    }

    const valueKey = el.getAttribute('data-i18n-value');
    if (valueKey) {
        el.setAttribute('value', t(valueKey));
    }

    // Recursively localize children
    for (let i = 0; i < el.children.length; i++) {
        localizeElement(el.children[i]);
    }
}

/**
 * Localize all elements with data-i18n attributes within a container.
 * @param {HTMLElement|Document} [root=document] - Root element to search from
 */
export function localizeDOM(root) {
    const container = root || document;
    const elements = container.querySelectorAll('[data-i18n]');
    elements.forEach(el => localizeElement(el));
    // Also handle placeholder/title-only elements
    const placeholderElements = container.querySelectorAll('[data-i18n-placeholder]');
    placeholderElements.forEach(el => localizeElement(el));
    const titleElements = container.querySelectorAll('[data-i18n-title]');
    titleElements.forEach(el => localizeElement(el));
}

/**
 * Get all available languages.
 * @returns {string[]}
 */
export function getAvailableLanguages() {
    return Object.keys(translations);
}
