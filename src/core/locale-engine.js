/**
 * Paper Accept — Runtime bilingual (zh-CN / en) localization dictionary.
 */

const MESSAGES = {
  'zh-CN': {
    appTitle: 'Paper Accept',
    appSubtitle: '多平台稿件追踪 · AI 智能选刊 · 投稿要求直达',
    navDashboard: '稿件追踪',
    navAdvisor: 'AI 选刊推荐',
    navGuidelines: '投稿指南库',
    navPortals: '平台与账号',
    navSettings: '设置与 API',

    stage_draft: '尚未提交',
    stage_processing: '处理中',
    stage_on_hold: '暂缓公开',
    stage_queued: '待公开',
    stage_submitted: '已投稿',
    stage_preprint: '预印本已公开',
    stage_editorial: '编辑处理',
    stage_consideration: '审理中',
    stage_review: '审稿中',
    stage_decision: '待决定',
    stage_revision: '需修改',
    stage_accepted: '已接收',
    stage_rejected: '已拒稿',
    stage_withdrawn: '已撤稿',
    stage_unknown: '状态待确认',

    tier_reach: '冲刺推荐',
    tier_target: '精准匹配',
    tier_safe: '稳妥保底',

    refreshAll: '立即刷新全部',
    syncing: '正在同步...',
    openWorkspace: '打开完整面板',
    addManual: '手动登记稿件',
    exportMd: '导出 Markdown',
    exportCsv: '导出 CSV',
    searchPapersPlaceholder: '搜索标题、期刊、稿件号或状态...',
    groupByJournal: '按期刊分组',
    groupByStage: '按阶段分组',
    showArchived: '显示已归档/完结',
    emptyPapersTitle: '还没有追踪中的稿件',
    emptyPapersDesc: '前往「平台与账号」连接投稿系统，或在任意投稿网站的稿件列表页点击扩展图标一键捕获，也可手动登记稿件。',
    connectNow: '去连接投稿平台',
    tryAiAdvisor: '试试 AI 智能选刊',
    activeCountLabel: '进行中',
    revisionCountLabel: '需修改',
    acceptedCountLabel: '已接收',
    changesCountLabel: '新变化',
    daysInStage: '已停留 {days} 天',
    submittedOn: '投稿于 {date}',
    updatedOn: '更新于 {date}',
    timelineTitle: '状态时间线',
    findGuidelinesBtn: '查投稿要求',
    aiRetargetBtn: 'AI 选刊/转投',
    editNotesBtn: '编辑/更新',
    archiveBtn: '归档',
    unarchiveBtn: '取消归档',
    deleteBtn: '删除',
    openPortalBtn: '打开投稿页',

    popupScanPage: '识别当前页面稿件',
    popupTrackFound: '追踪识别到的 {count} 篇稿件',
    popupTrackElsevier: '追踪此 Elsevier 稿件',
    popupNoTrackable: '当前页未识别到稿件列表',
    popupAiQuick: 'AI 选刊 & 投稿指南',
    popupLastSync: '上次同步：{time}',
    popupNeverSynced: '尚未同步',

    advisorTitle: 'AI 智能选刊顾问',
    advisorSubtitle: '输入论文摘要与投稿目标，调用您配置的大模型 API 推荐最契合的期刊/会议，并自动核验元数据与官方投稿要求网址。',
    advisorApiWarning: '尚未配置大模型 API，请先前往「设置与 API」填入 API Key（支持 OpenAI、DeepSeek、Claude、Gemini、通义千问、硅基流动、Ollama 等）。',
    goConfigureApi: '去配置大模型 API',
    importTrackedPaper: '从已追踪稿件导入',
    paperTitleLabel: '论文标题 *',
    paperAbstractLabel: '论文摘要 *',
    paperKeywordsLabel: '关键词（逗号分隔）',
    paperFieldLabel: '学科/研究方向',
    paperTypeLabel: '文章类型',
    venueTypeLabel: '目标类型',
    venueTypeBoth: '期刊 + 会议',
    venueTypeJournal: '仅期刊 (Journal)',
    venueTypeConference: '仅会议 (Conference)',
    tierPrefLabel: '目标定位 / 分区偏好',
    oaPrefLabel: '开放获取 (OA) 偏好',
    countPrefLabel: '推荐数量',
    extraNotesLabel: '补充要求（如审稿速度、排除已拒期刊、版面费预算等）',
    runRecommendBtn: '开始 AI 推荐选刊',
    recommending: '正在调用大模型分析并核验官方投稿网址...',
    guidelinesBtn: '投稿要求网址',
    submitPortalBtn: '投稿系统入口',
    homepageBtn: '期刊官网',
    aiExtractGuideBtn: 'AI 提取投稿要求',
    saveWishlistBtn: '收藏目标刊物',
    savedWishlistBtn: '已收藏',
    verifiedBadge: '官方元数据已核验',
    advisorHistoryTitle: '历史推荐记录',

    guidelinesTitle: '投稿要求与指南直达',
    guidelinesSubtitle: '搜索任意期刊或会议，直接获取官方投稿要求（Guide for Authors / Instructions for Authors）、投稿系统网址及实时 OpenAlex / Crossref 指标。',
    guidelinesSearchPlaceholder: '输入期刊或会议名称、简称或 ISSN（如 TPAMI, Applied Energy, CVPR, Nature Communications）...',
    guidelinesSearchBtn: '查找投稿网址',
    guidelinesAllCategories: '全部分类',
    wishlistTitle: '我的目标选刊清单',
    wishlistEmpty: '暂未收藏目标期刊或会议，可在 AI 推荐结果或指南库中点击收藏。',
    extractingGuidelines: '正在抓取并让 AI 提炼投稿要求...',

    portalsTitle: '投稿平台与账号连接',
    portalsSubtitle: '所有账号密码采用本机 WebCrypto AES-GCM 加密保存，仅发往所属平台白名单登录域名，全程只读查询。',
    directTrackTitle: '单稿追踪与已保存的链接',
    accountPortalsTitle: '自动登录 / 会话同步平台',
    customSitesTitle: '通用识别已添加网站（Editorial Manager / OJS / eJournalPress 等）',
    saveAndVerify: '保存并验证',
    syncNow: '立即查询',
    credentialRejectedTip: '平台拒绝了账号密码，已停止自动重试，请更新密码后重新验证。',

    settingsTitle: '偏好设置、大模型 API 与加密备份',
    llmSectionTitle: '大模型 API 配置（用于 AI 选刊推荐 & 投稿要求提炼）',
    llmTestBtn: '测试连接',
    llmSaveBtn: '保存配置',
    generalSectionTitle: '常规与后台同步',
    backupSectionTitle: '加密备份与数据管理',
    exportBackupBtn: '导出加密备份',
    importBackupBtn: '从备份恢复',
    wipeAllBtn: '清除全部本地数据',
    logsSectionTitle: '同步与运行日志',

    notifNewTitle: 'Paper Accept · 发现新投稿',
    notifChangedTitle: 'Paper Accept · 稿件状态更新',
    notifChallengeTitle: 'Paper Accept · 需要人工验证',
  },
  en: {
    appTitle: 'Paper Accept',
    appSubtitle: 'Manuscript Status Tracker · AI Venue Advisor · Direct Author Guidelines',
    navDashboard: 'Manuscripts',
    navAdvisor: 'AI Venue Advisor',
    navGuidelines: 'Guidelines Finder',
    navPortals: 'Portals & Accounts',
    navSettings: 'Settings & API',

    stage_draft: 'Incomplete',
    stage_processing: 'Processing',
    stage_on_hold: 'On hold',
    stage_queued: 'Queued for announcement',
    stage_submitted: 'Submitted',
    stage_preprint: 'Preprint posted',
    stage_editorial: 'With Editor',
    stage_consideration: 'Under Consideration',
    stage_review: 'Under Review',
    stage_decision: 'Decision Pending',
    stage_revision: 'Revision Needed',
    stage_accepted: 'Accepted',
    stage_rejected: 'Rejected',
    stage_withdrawn: 'Withdrawn',
    stage_unknown: 'Unclassified',

    tier_reach: 'Reach',
    tier_target: 'Best Fit',
    tier_safe: 'Safe Choice',

    refreshAll: 'Refresh All',
    syncing: 'Syncing...',
    openWorkspace: 'Open Full Workspace',
    addManual: 'Add Manually',
    exportMd: 'Export Markdown',
    exportCsv: 'Export CSV',
    searchPapersPlaceholder: 'Search title, journal, ID, or status...',
    groupByJournal: 'Group by Journal',
    groupByStage: 'Group by Stage',
    showArchived: 'Show archived / finished',
    emptyPapersTitle: 'No tracked manuscripts yet',
    emptyPapersDesc: 'Connect a submission portal in Portals & Accounts, click the extension icon on any submission list page to capture, or add a manuscript manually.',
    connectNow: 'Connect a Portal',
    tryAiAdvisor: 'Try AI Venue Advisor',
    activeCountLabel: 'Active',
    revisionCountLabel: 'Revision',
    acceptedCountLabel: 'Accepted',
    changesCountLabel: 'Updates',
    daysInStage: '{days}d in stage',
    submittedOn: 'Submitted {date}',
    updatedOn: 'Updated {date}',
    timelineTitle: 'Status Timeline',
    findGuidelinesBtn: 'Guidelines',
    aiRetargetBtn: 'AI Advisor',
    editNotesBtn: 'Edit',
    archiveBtn: 'Archive',
    unarchiveBtn: 'Restore',
    deleteBtn: 'Delete',
    openPortalBtn: 'Open Portal',

    popupScanPage: 'Scan Current Page',
    popupTrackFound: 'Track {count} Detected Manuscript(s)',
    popupTrackElsevier: 'Track This Elsevier Manuscript',
    popupNoTrackable: 'No manuscript table detected on this tab',
    popupAiQuick: 'AI Advisor & Guidelines',
    popupLastSync: 'Last sync: {time}',
    popupNeverSynced: 'Not synced yet',

    advisorTitle: 'AI Venue Recommender',
    advisorSubtitle: 'Enter your manuscript details and let your configured LLM recommend target journals or conferences, cross-checked against OpenAlex/Crossref with direct Guide for Authors links.',
    advisorApiWarning: 'No LLM API configured yet. Go to Settings & API to add your API key (OpenAI, DeepSeek, Claude, Gemini, Qwen, SiliconFlow, OpenRouter, or Ollama).',
    goConfigureApi: 'Configure LLM API',
    importTrackedPaper: 'Import from tracked manuscript',
    paperTitleLabel: 'Paper Title *',
    paperAbstractLabel: 'Abstract *',
    paperKeywordsLabel: 'Keywords (comma-separated)',
    paperFieldLabel: 'Discipline / Research Area',
    paperTypeLabel: 'Article Type',
    venueTypeLabel: 'Target Venue Type',
    venueTypeBoth: 'Journals & Conferences',
    venueTypeJournal: 'Journals Only',
    venueTypeConference: 'Conferences Only',
    tierPrefLabel: 'Target Tier / Indexing',
    oaPrefLabel: 'Open Access Preference',
    countPrefLabel: 'Recommendations',
    extraNotesLabel: 'Additional constraints (review speed, exclude rejected venues, APC budget, etc.)',
    runRecommendBtn: 'Recommend Venues with AI',
    recommending: 'Querying LLM and verifying official author guideline URLs...',
    guidelinesBtn: 'Author Guidelines',
    submitPortalBtn: 'Submit Portal',
    homepageBtn: 'Homepage',
    aiExtractGuideBtn: 'AI Extract Rules',
    saveWishlistBtn: 'Save to Shortlist',
    savedWishlistBtn: 'Saved',
    verifiedBadge: 'Official Metadata Verified',
    advisorHistoryTitle: 'Past Recommendations',

    guidelinesTitle: 'Submission Guidelines Finder',
    guidelinesSubtitle: 'Search any journal or conference to open official Author Guidelines, submission portals, and live OpenAlex / Crossref metrics.',
    guidelinesSearchPlaceholder: 'Search journal/conference name, acronym, or ISSN (e.g. TPAMI, Applied Energy, CVPR, Nature Communications)...',
    guidelinesSearchBtn: 'Find Guidelines',
    guidelinesAllCategories: 'All Disciplines',
    wishlistTitle: 'Saved Target Venues',
    wishlistEmpty: 'No saved target venues yet. Bookmark venues from AI Advisor or the Guidelines Finder.',
    extractingGuidelines: 'Fetching guidelines page and summarizing requirements with AI...',

    portalsTitle: 'Submission Portals & Accounts',
    portalsSubtitle: 'Credentials are encrypted locally with WebCrypto AES-GCM, strictly allowlisted to each publisher login origin, and used read-only.',
    directTrackTitle: 'Direct trackers and saved links',
    accountPortalsTitle: 'Auto-Login & Session Portals',
    customSitesTitle: 'Universal Detector Websites (Editorial Manager / OJS / eJournalPress)',
    saveAndVerify: 'Save & Verify',
    syncNow: 'Sync Now',
    credentialRejectedTip: 'Credentials were rejected by the portal; auto-retry paused until you update them.',

    settingsTitle: 'Settings, LLM API & Encrypted Backup',
    llmSectionTitle: 'LLM API Configuration (AI Venue Advisor & Guidelines Extractor)',
    llmTestBtn: 'Test Connection',
    llmSaveBtn: 'Save Profile',
    generalSectionTitle: 'General & Background Polling',
    backupSectionTitle: 'Encrypted Backup & Data Controls',
    exportBackupBtn: 'Export Encrypted Backup',
    importBackupBtn: 'Restore from Backup',
    wipeAllBtn: 'Wipe All Local Data',
    logsSectionTitle: 'Sync & Runtime Logs',

    notifNewTitle: 'Paper Accept — New Manuscript Found',
    notifChangedTitle: 'Paper Accept — Status Changed',
    notifChallengeTitle: 'Paper Accept — Verification Needed',
  },
};

export function resolveLanguage(prefLang = 'auto') {
  if (prefLang === 'zh-CN' || prefLang === 'en') return prefLang;
  const navLang = (typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage?.())
    || (typeof navigator !== 'undefined' && navigator.language)
    || 'zh-CN';
  return String(navLang).toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
}

export function createTranslator(prefLang = 'auto') {
  const lang = resolveLanguage(prefLang);
  const dict = MESSAGES[lang] || MESSAGES.en;
  return {
    lang,
    t(key, vars = null) {
      let text = dict[key] ?? MESSAGES.en[key] ?? key;
      if (vars && typeof vars === 'object') {
        for (const [k, v] of Object.entries(vars)) {
          text = text.replaceAll(`{${k}}`, String(v ?? ''));
        }
      }
      return text;
    },
  };
}

export function formatRelativeTime(timestamp, lang = 'zh-CN') {
  if (!timestamp) return lang.startsWith('zh') ? '从未' : 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  const isZh = lang.startsWith('zh');
  if (diffSec < 60) return isZh ? '刚刚' : 'just now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return isZh ? `${min} 分钟前` : `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return isZh ? `${hr} 小时前` : `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return isZh ? `${days} 天前` : `${days}d ago`;
}
