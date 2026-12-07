import { newIdeaNotifications, receiveIdeaSnapshot, readIdeaNotification, notificationEntries, notificationSource, timestampMillis } from './idea-notifications.js';
import { newManualIdeaDraft, readManualIdeaForm, prepareManualIdea, emptyScene, emptySlide, manualIdeaModal } from './manual-idea.js';
import { INITIAL_BASELINE, PLATFORM_ORDER } from './baseline.js';
import { FIREBASE_CONFIG, OWNER_UID } from './config.js';
import { connectFirebase, listenToAuth, loginWithEmail, logout, getStoredBaseline, createStoredBaseline } from './firebase.js';
import { watchPublishingAssets, loadPublishingPlan, createPublishingPlan, updatePublishingAsset, updatePostWithAssignment, updateManyAssets, updateReviewAssetRows, importPublishingIdeas, replacePublishingIdeas, createPublishingPost, deleteAssignmentDraft } from './plan-firebase.js';
import { PEOPLE,PLATFORMS,POST_STATUSES,TASK_STATUSES,REVIEW_STATUSES,planPage,tasksPage,ideasPage,archivePage,schedulePage,postDetailPage,assetDetailPage,getIdea,taskCodes,ideaAssets,ideaIsApproved,ideaIsLinked,usageReleaseChanges,toBriefText,teamHandoffText,validatePlanSeed,nowInRiyadh } from './planner.js';
import { prepareIdeaBatch, ideaBatchTemplate, validISODate } from './idea-import.js';
import { newBridgeState, reloadBridge, bridgePage, renderStockOptions, approveBridgeIdea, assignBridgeIdea, selectBridgeIdea, selectBridgeCategory, toggleBridgeIdea, checkBridgeTask, readPlacementForm, placementForIdea, deleteBridgePlanName, resetBridgeAssignment, clearPendingDraft, bridgeIdeaMissing, bridgeAssignmentReady, validAssignmentRow, readAssignmentRow, refreshBridgeSavedDrafts, persistBridgeAssignmentDraft, resumeBridgeAssignmentDraft, discardBridgeAssignmentDraft, fetchBridgeIdeaAssignments, collectAssignmentPdfReport, collectDraftsPdfReport, validateAssignmentPdfMeta } from './marketing-bridge.js';
import { downloadAssignmentPdf } from './assignment-pdf.js';
import { newAgendaState, loadAgendaProducts, strategyAgendaPage, buildStrategicAgenda, validateStrategyAgenda, saveStrategyAgenda, strategyProducts, availableFormats } from './strategy-agenda.js';
import { newKnowledgeState, loadKnowledge, saveKnowledge } from './knowledge-panel.js';
import { newInspirationState, refreshInspirations, watchInspirations, createInspiration, updateInspiration, deleteInspiration, deleteIdeaPermanently, inspirationsPage, inspirationResults, inspirationStatusFilters } from './inspirations.js';
import { newPublicationState, publicationPage, loadPublicationAgendas, loadPublicationAgenda, closePublicationAgenda, refreshPublicationAgenda, resetPublicationMedia, previewPublicationMedia, downloadPublicationMedia, publicationEntry, openPublicationCopyEditor, closePublicationCopyEditor, savePublicationCopyEditor, openPublicationIdeaEditor, closePublicationIdeaEditor, savePublicationIdeaEditor, openPublicationDeleteConfirmation, closePublicationDeleteConfirmation, deletePublicationAgenda } from './publication.js';

// Remember the last opened screen locally; production data and API routes are untouched.
const NAV_STORAGE_KEY = 'mzj.contentStrategy.lastScreen.v1';
const RESTORABLE_VIEWS = new Set(['overview','ideas','bridge','inspirations','archive','plan','proposals','tasks','baseline','platforms','comparison','settings','schedule','post','asset','publishing']);
const restoredScreen = (() => {
  try {
    const record = JSON.parse(localStorage.getItem(NAV_STORAGE_KEY) || '{}');
    if (!RESTORABLE_VIEWS.has(record.view)) return {};
    if (record.view === 'asset' && !record.selectedAssetCode) return { view:'ideas' };
    if (record.view === 'post' && !record.selectedPostId) return { view:'plan' };
    return record;
  } catch { return {}; }
})();
function rememberScreen(screen) {
  if (!RESTORABLE_VIEWS.has(screen.view)) return;
  try {
    localStorage.setItem(NAV_STORAGE_KEY, JSON.stringify({
      view: screen.view,
      selectedAssetCode: screen.selectedAssetCode || null,
      selectedPostId: screen.selectedPostId || null,
      briefReturnView: screen.briefReturnView || 'ideas',
      platform: screen.platform || 'facebook',
    }));
  } catch { /* Browsers with blocked storage still work normally. */ }
}

const app = document.getElementById('app');
const isLocalPreview = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
  && new URLSearchParams(window.location.search).get('preview') === '1'
  && Boolean(globalThis.__MZJ_PREVIEW_DATA__);

const state = {
  ready: isLocalPreview,
  firebaseError: null,
  user: isLocalPreview ? { email: 'preview@localhost', uid: 'local-preview' } : null,
  baseline: isLocalPreview ? (globalThis.__MZJ_PREVIEW_DATA__ || INITIAL_BASELINE) : INITIAL_BASELINE,
  pendingSeed: null,
  baselineStatus: isLocalPreview ? 'preview' : 'loading',
  authError: '',
  signingIn: false,
  storing: false,
  view: restoredScreen.view || 'overview',
  platform: restoredScreen.platform || 'facebook',
  modal: null,
  mobileNav: false,
  legacyExists: false,
  upgradeRulesNeeded: false,
  dataError: '',
  plan: isLocalPreview ? (globalThis.__MZJ_PREVIEW_PLAN__ || null) : null,
  planStatus: isLocalPreview ? (globalThis.__MZJ_PREVIEW_PLAN__ ? 'preview' : 'missing') : 'loading',
  planError: '',
  pendingPlan: null,
  planSaving: false,
  planFilter: '',
  calendarMonth: '',
  calendarSelectedDate: '',
  calendarExecutor: 'all',
  calendarPlatform: 'all',
  calendarMedia: 'all',
  calendarStatus: 'all',
  scheduleIdeaCode: '',
  scheduleDate: '',
  ideaImportOpen: false,
  ideaReplaceMode: false,
  agenda: newAgendaState(),
  pendingIdeaBatch: null,
  ideaImportError: '',
  manualIdeaDraft: null,
  manualIdeaError: '',
  importExecutor: '',
  taskPerson: 'الكل',
  taskWeek: 0,
  ideaSourceTab: 'all',
  ideaUsageFilter: 'all',
  notifications: newIdeaNotifications(),
  ideaKind: 'all',
  ideaCategoryFilter: 'all',
  ideaReviewFilter: 'all',
  ideaSearch: '',
  archiveSearch: '',
  briefReturnView: restoredScreen.briefReturnView || 'ideas',
  briefReturnScrollY: 0,
  briefBaseline: '',
  selectedPostId: restoredScreen.selectedPostId || null,
  selectedAssetCode: restoredScreen.selectedAssetCode || null,
  bridge: newBridgeState(),
  inspirations: newInspirationState(),
  knowledge: newKnowledgeState(),
  publishing: newPublicationState()
};

const formatNumber = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const formatDate = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Riyadh' });
const icon = (name, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
const num = (value, approximate = false) => value == null ? '—' : `${approximate ? '≈ ' : ''}${formatNumber.format(value)}`;
const pct = value => value == null ? '—' : `${formatNumber.format(value)}%`;
const signed = value => value == null ? '—' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${num(Math.abs(value))}`;
const esc = raw => String(raw ?? '').replace(/[&<>"']/g, x => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[x]);
const platformData = key => state.baseline.platforms[key];
const dateText = input => formatDate.format(new Date(`${input}T12:00:00Z`));
const isOwnerConfigured = OWNER_UID && OWNER_UID !== '__SET_OWNER_UID__';

let toastTimeout;
function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('show');
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => el.classList.remove('show'), 3800);
}

function statusTag() {
  if (state.baselineStatus === 'saved') return `<span class="note-tag positive">${icon('shield','ic-sm')} المراجع الأربع محفوظة في Firestore</span>`;
  if (state.baselineStatus === 'saved-v1') return `<span class="note-tag pending">${icon('alert','ic-sm')} المرجع القديم محفوظ — يلزم إضافة Snapchat</span>`;
  if (state.baselineStatus === 'saving') return `<span class="note-tag pending">${icon('refresh','ic-sm')} جارٍ حفظ المرجع</span>`;
  if (state.baselineStatus === 'not-saved') return `<span class="note-tag pending">${icon('alert','ic-sm')} المرجع لم يُستورد بعد</span>`;
  if (state.baselineStatus === 'ready-to-save') return `<span class="note-tag pending">${icon('alert','ic-sm')} جاهز للتثبيت بعد المراجعة</span>`;
  if (state.baselineStatus === 'denied') return `<span class="note-tag pending">${icon('alert','ic-sm')} يلزم تحديث قواعد Firestore</span>`;
  if (state.baselineStatus === 'preview') return `<span class="note-tag pending">${icon('eye','ic-sm')} معاينة محلية — غير محفوظ</span>`;
  return `<span class="note-tag pending">${icon('refresh','ic-sm')} فحص البيانات</span>`;
}

function platformLogo(key, size = '') {
  const inner = {
    facebook: '<span aria-hidden="true">f</span>',
    instagram: `${icon('instagram','ic-lg')}`,
    tiktok: `${icon('tiktok','ic-lg')}`,
    snapchat: `${icon('snapchat','ic-lg')}`
  }[key];
  return `<span class="platform-logo ${key} ${size}" aria-hidden="true">${inner}</span>`;
}

function authView() {
  const connection = state.ready
    ? `<span class="note-tag positive">${icon('check','ic-sm')} اتصال Firebase متاح</span>`
    : state.firebaseError
      ? `<span class="note-tag pending">${icon('alert','ic-sm')} تعذر تحميل Firebase</span>`
      : `<span class="note-tag pending">${icon('refresh','ic-sm')} جارٍ تهيئة الاتصال</span>`;
  return `<div class="auth-screen">
    <section class="auth-main" aria-label="تسجيل الدخول">
      <div class="auth-content">
        <div class="auth-logo"><span class="wordmark">MZJ</span><div><strong>محمد ذعار العجمي للسيارات</strong><small>نظام استراتيجية المحتوى · مستقل</small></div></div>
        <div class="page-eyebrow">${icon('lock','ic-sm')} دخول خاص بصاحب النظام</div>
        <h1>مرحبًا بعودتك</h1>
        <p class="subtitle">سجّل الدخول للاطلاع على بيانات الأداء المرجعية، قبل انطلاق استراتيجية MZJ الجديدة.</p>
        <form class="auth-form" id="login-form">
          <div class="field"><label for="email">البريد الإلكتروني</label><input id="email" name="email" type="email" autocomplete="username" placeholder="name@example.com" required /></div>
          <div class="field"><label for="password">كلمة المرور</label><div class="password-wrap"><input id="password" name="password" type="password" autocomplete="current-password" placeholder="••••••••••" required /><button type="button" class="show-password" data-action="toggle-password">إظهار</button></div></div>
          ${state.authError ? `<div class="auth-error" role="alert">${esc(state.authError)}</div>` : ''}
          ${state.firebaseError ? `<div class="auth-error" role="alert">تعذر الاتصال بمكتبات Firebase. افتح الموقع عبر HTTPS أو localhost وتأكد من اتصال الإنترنت ثم حدّث الصفحة.</div>` : ''}
          <button class="btn btn-primary auth-submit" type="submit" ${!state.ready || state.signingIn ? 'disabled' : ''}>${icon(state.signingIn ? 'refresh':'lock','ic-sm')} ${state.signingIn ? 'جارٍ التحقق...' : 'تسجيل الدخول'}</button>
        </form>
        <div style="margin-top:18px">${connection}</div>
        <p class="auth-foot">حساب واحد فقط · Firebase Authentication · المشروع <span class="mono" dir="ltr">new-marketing-eaf85</span><br>لا توجد إمكانية لإنشاء حسابات جديدة من الواجهة.</p>
      </div>
    </section>
    <aside class="auth-visual"><div class="auth-visual-inner">
      <div class="intro-mark">MZJ / SOCIAL INTELLIGENCE</div>
      <h2>الأرقام تعرفنا<br>من أين نبدأ.</h2>
      <p>بداية استراتيجية مستمرة أساسها الأرقام الحقيقية، ومقارنة أداء الحسابات قبل وبعد — للوصول في النهاية إلى مبيعات قابلة للقياس.</p>
      <div class="auth-stat-row"><div class="auth-stat"><strong>04</strong><span>منصات لديها بيانات مرجعية</span></div><div class="auth-stat"><strong>01</strong><span>حساب إداري واحد فقط</span></div></div>
    </div></aside>
  </div>`;
}

function setupView() {
  const command = `node scripts/configure-owner.mjs ${state.user?.uid || 'FIREBASE_UID'}`;
  return `<main class="setup-screen">
    <div class="brand" style="border-bottom:0;padding-bottom:8px"><span class="wordmark">MZJ</span><span class="brand-ar">محمد ذعار العجمي للسيارات</span></div>
    <div class="setup-heading"><div class="page-eyebrow">${icon('shield','ic-sm')} خطوة حماية أخيرة</div><h1>تحديد مالك النظام</h1><p class="page-description">تم تسجيل دخولك بنجاح، لكن لم يتم تحديد UID الوحيد المسموح له بالوصول إلى بيانات Firestore بعد.</p></div>
    <div class="card panel">
      <div class="panel-head"><div><h2 class="panel-title">حساب Firebase Authentication</h2><p class="panel-desc">انسخ معرّف المستخدم الفعلي، ثم أضفه إلى ملفات المشروع وقواعد الأمان.</p></div>${icon('key','ic-lg')}</div>
      <div class="setting-row"><span class="k">البريد</span><strong class="v" dir="ltr">${esc(state.user?.email || '')}</strong></div>
      <div class="setting-row"><span class="k">Firebase UID</span><span class="v">${icon('shield','ic-sm')}</span></div>
      <div class="uid-box">${esc(state.user?.uid || '')}</div>
      <div class="header-buttons"><button class="btn btn-primary" data-action="copy-uid">${icon('copy','ic-sm')} نسخ UID</button><button class="btn" data-action="copy-setup-command">${icon('copy','ic-sm')} نسخ أمر الإعداد</button><button class="btn" data-action="logout">${icon('logout','ic-sm')} خروج</button></div>
    </div>
    <div class="card panel" style="margin-top:15px"><h2 class="panel-title">الخطوات المطلوبة</h2>
      <div class="steps" style="margin-top:20px">
        <div class="step"><span class="step-n">1</span><div>افتح مجلد سورس السيستم وشغّل الأمر التالي باستخدام Node.js:<div class="code-box" style="margin-top:8px">${esc(command)}</div></div></div>
        <div class="step"><span class="step-n">2</span><div>انسخ الملف <strong>firestore.rules</strong> بعد التعديل، والصقه في Firebase Console ← Firestore Database ← Rules ثم اضغط <strong>Publish</strong>.</div></div>
        <div class="step"><span class="step-n">3</span><div>أعد تحميل الموقع بعد التعديل، وسترى لوحة الأداء ويمكنك تثبيت المرجع مرة واحدة في Firestore.</div></div>
      </div>
    </div>
    <div class="notice">${icon('info','ic-sm')} قواعد Firestore التي أرسلتها تمنع القراءة والكتابة بالكامل حاليًا، ولذلك لا يمكن الحفظ قبل نشر القواعد الجديدة الخاصة بـ UID الخاص بك.</div>
  </main>`;
}

function upgradePanel() {
  return `<section class="card panel" style="margin-top:18px;border-color:#a7775d">
    <div class="panel-head"><div><h2 class="panel-title">استكمال Snapchat — المرجع v2</h2><p class="panel-desc">المرجع القديم v1 محفوظ كما هو؛ سننشئ وثيقة جديدة تضم الحسابات الأربع، بدون تعديل أو حذف أي تاريخ.</p></div>${icon('database','ic-lg')}</div>
    <div class="notice ${state.upgradeRulesNeeded?'warning':''}">${icon('info','ic-sm')} ${state.upgradeRulesNeeded ? 'قواعد Firestore القديمة لا تسمح بعد بقراءة المرجع v2؛ انسخ الملف firestore.rules من السورس الجديد وانشره أولًا.' : 'انشر قواعد Firestore المرفقة مع الإصدار الجديد قبل تثبيت المرجع.'}</div>
    <div class="uid-box" style="margin:12px 0">data/MZJ-baseline-2026-v2.json</div>
    <div class="field"><label for="baseline-file">اختر ملف المرجع الجديد من جهازك</label><input id="baseline-file" type="file" accept=".json,application/json" /></div>
    <p class="panel-desc" style="margin-top:12px">بعد اختيار الملف، راجع الأرقام ثم اضغط «تثبيت المرجع في Firebase»؛ لن يحدث الحفظ تلقائيًا.</p>
  </section>`;
}

function importBaselinePage() {
  return `<main class="setup-screen">
    <div class="brand" style="border-bottom:0;padding-bottom:8px"><span class="wordmark">MZJ</span><span class="brand-ar">محمد ذعار العجمي للسيارات</span></div>
    <div class="setup-heading"><div class="page-eyebrow">${icon('database','ic-sm')} تأسيس المرجع التاريخي</div><h1>استيراد المرجع المكتمل للمنصات الأربع</h1><p class="page-description">الحساب مُفعّل، وبيانات الأداء ليست ضمن ملفات الموقع العامة لحماية خصوصيتها. نستورد ملف المرجع المرفق ثم نثبته في Firestore تحت حسابك فقط.</p></div>
    <div class="card panel"><div class="panel-head"><div><h2 class="panel-title">ملف المرجع الجاهز</h2><p class="panel-desc">موجود في السورس خارج مجلد الموقع في المسار التالي</p></div>${icon('file','ic-lg')}</div>
      <div class="uid-box" style="text-align:center">data/MZJ-baseline-2026-v2.json</div>
      <div class="field" style="margin-top:15px"><label for="baseline-file">اختر ملف المرجع JSON من جهازك</label><input id="baseline-file" type="file" accept=".json,application/json" style="direction:rtl;text-align:right" /></div>
      <div class="notice">${icon('shield','ic-sm')} بيانات الحسابات لن تُرفع لأي نظام آخر، والحفظ لا يتم إلا عندما تراجع الأرقام وتؤكّد تثبيتها.</div>
      <div class="header-buttons" style="margin-top:16px"><button class="btn" data-action="logout">${icon('logout','ic-sm')} خروج</button><button class="btn" data-nav="settings">${icon('settings','ic-sm')} الإعدادات</button></div>
    </div>
    <div class="notice">${icon('info','ic-sm')} إذا لم تُنشر قواعد Firestore الجديدة بعد، قد تظهر رسالة رفض الوصول. ثبّت قواعد UID الخاصة بك أولًا كما في README.</div>
  </main>`;
}

async function isValidSeed(data) {
  if (!data || typeof data !== 'object' || data.id !== 'baseline-2026-v2' || data.schemaVersion !== 2 || data.status !== 'pre-strategy') return false;
  if (!Array.isArray(data.methodology) || !data.platforms || typeof data.platforms !== 'object') return false;
  if (!PLATFORM_ORDER.every(key => data.platforms[key] && data.platforms[key].name && Array.isArray(data.platforms[key].notes))) return false;
  // SHA-256 of the reviewed canonical seed. The file itself is not bundled
  // into the public website; it is imported once by the authenticated owner.
  const canonical = new TextEncoder().encode(JSON.stringify(data));
  const digest = await crypto.subtle.digest('SHA-256', canonical);
  const signature = [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
  return signature === '5323fbb326113fb1d5f1bfd8106dbb2f0bab4d0d21b50266d9f020c7eec92f9e';
}

function navButton(id, title, symbol, extra = '') {
  return `<button class="nav-btn ${state.view === id ? 'active' : ''}" data-nav="${id}" ${state.view === id ? 'aria-current="page"' : ''}>${icon(symbol,'ic-sm')} <span>${title}</span>${extra ? `<span class="nav-end">${extra}</span>`:''}</button>`;
}
function sidebar() {
  return `<div class="side-scrim ${state.mobileNav ? 'is-open':''}" data-action="close-menu"></div>
  <aside class="sidebar ${state.mobileNav ? 'is-open':''}" aria-label="القائمة الرئيسية">
    <div class="brand"><span class="wordmark">MZJ</span><span class="brand-ar">محمد ذعار العجمي للسيارات</span><span class="brand-sub">استراتيجية المحتوى | منظومة مستقلة</span></div>
    <div class="menu-label">مساحة العمل</div>
    <nav class="nav-group" aria-label="الأقسام">${navButton('overview','الداش بورد','grid')}${navButton('ideas','الأفكار','file')}${navButton('bridge','إنشاء التكليفات','compare')}${navButton('inspirations','الأفكار الجديدة','file')}${navButton('archive','أرشيف الأفكار','layers')}${navButton('plan','تقويم النشر والتنشيط','calendar')}${navButton('proposals','جدول النشر الاستراتيجي','calendar')}${navButton('publishing','النشر','file')}${navButton('tasks','التسليمات والإنتاج','clock')}</nav>
    <div class="menu-label">البيانات والتحليل</div>
    <nav class="nav-group" aria-label="بيانات الأداء">${navButton('baseline','المرجع الأساسي','database')}${navButton('platforms','تحليل المنصات','chart')}${navButton('comparison','مقارنة الأداء','compare','قريبًا')}</nav>
    <div class="menu-label">النظام</div>
    <nav class="nav-group">${navButton('settings','الإعدادات والأمان','settings')}</nav>
    <div class="sidebar-bottom">
      <div class="owner-card"><div class="avatar">M</div><div class="owner-info"><strong>مالك النظام</strong><small>${state.baselineStatus === 'preview' ? 'معاينة محلية' : esc(state.user?.email || '')}</small></div>${icon('shield','ic-sm')}</div>
      ${state.baselineStatus !== 'preview' ? `<button class="logout-btn" data-action="logout">${icon('logout','ic-sm')} تسجيل الخروج</button>` : `<span class="minor" style="display:block;text-align:center;margin-top:12px">عرض تجريبي محلي فقط</span>`}
    </div>
  </aside>`;
}

function ideaNotificationMarkup() {
  const n=state.notifications, count=n.unread.size;
  const entries=notificationEntries(n);
  const rows=[...entries.filter(idea=>n.unread.has(idea.code)),...entries.filter(idea=>!n.unread.has(idea.code)).slice(0,60)].map(idea=>{
    const unread=n.unread.has(idea.code), stamp=timestampMillis(idea.createdAt);
    return `<button type="button" class="idea-notice-row ${unread?'is-unread':''}" data-action="notice-open-idea" data-id="${esc(idea.code)}"><span class="idea-notice-dot" aria-hidden="true"></span><span class="idea-notice-detail"><strong>${esc(idea.title)}</strong><small>${esc(notificationSource(idea))} · ${idea.kind==='video'?'فيديو':'صورة'}${stamp?' · '+esc(formatDate.format(new Date(stamp))):''}</small></span>${icon('arrow','ic-sm')}</button>`;
  }).join('');
  return `<button type="button" class="idea-bell" data-action="notice-toggle" aria-label="الإشعارات${count?'، '+count+' جديدة':''}" aria-expanded="${n.open}">${icon('bell')}${count?`<span class="idea-bell-count">${count>99?'99+':count}</span>`:''}</button>${n.open?`<section class="idea-notice-panel" aria-label="إشعارات الأفكار"><header><div><strong>الإشعارات</strong><small>${count} غير مقروء</small></div><button class="btn p-small" data-action="notice-read-all" ${count?'':'disabled'}>قراءة الكل</button><button class="idea-notice-close" data-action="notice-toggle" aria-label="إغلاق">${icon('close','ic-sm')}</button></header>${n.status==='error'?'<div class="idea-notice-empty">تعذر الاتصال بالإشعارات المباشرة.</div>':n.status==='loading'?'<div class="idea-notice-empty">جارٍ تحميل الإشعارات…</div>':''}<div class="idea-notice-list">${rows||(n.status==='live'?'<div class="idea-notice-empty">لا توجد إشعارات جديدة</div>':'')}</div></section>`:''}`;
}
function updateNotificationPanel() {
  const target=app.querySelector?.('#idea-notifications');
  if(target) target.innerHTML=ideaNotificationMarkup();
}
function updateIdeaViewFromSnapshot() {
  if(state.view!=='ideas'||!state.plan||!latestIdeaAssets||state.planSaving||state.manualIdeaDraft||state.ideaImportOpen||state.modal)return;
  // The live idea collection is only applied to the read-only idea list. Never
  // replace plan rows while a brief, assignment or other editor is in progress.
  state.plan.assets=latestIdeaAssets.slice().sort((a,b)=>a.code.localeCompare(b.code));
  const search=app.querySelector?.('#idea-search');
  if(search && search===document.activeElement)return;
  const list=app.querySelector?.('.ideas-v15-grid');
  if(list && typeof document.createElement==='function'){
    const template=document.createElement('template');
    template.innerHTML=ideasPage(state);
    const next=template.content?.querySelector('.ideas-v15-grid');
    const controls=template.content?.querySelector('.ideas-controls-center');
    const oldControls=app.querySelector('.ideas-controls-center');
    if(next)list.replaceWith(next);
    if(controls&&oldControls)oldControls.replaceWith(controls);
  }
}
let latestIdeaAssets=null, stopAssetWatch=null, stopInspirationWatch=null, inspirationWatchStarting=false, authGeneration=0;
async function startIdeaWatch(user, generation) {
  const isCurrent=()=>generation===authGeneration&&state.user?.uid===user.uid;
  try{
    const stop=await watchPublishingAssets(assets=>{
      if(!isCurrent())return;
      latestIdeaAssets=assets;
      receiveIdeaSnapshot(state.notifications,assets);
      updateNotificationPanel();
      updateIdeaViewFromSnapshot();
    },()=>{if(isCurrent()){state.notifications.status='error';updateNotificationPanel();}});
    if(isCurrent())stopAssetWatch=stop;else stop();
  }catch{if(isCurrent()){state.notifications.status='error';updateNotificationPanel();}}
}
function topbar() {
  const viewName = ({overview:'الداش بورد',plan:'تقويم النشر والتنشيط',proposals:'جدول النشر الاستراتيجي',publishing:'النشر',tasks:'التسليمات والإنتاج',ideas:'الأفكار',archive:'أرشيف الأفكار',post:'تفاصيل النشر',asset:'مراجعة البريف',baseline:'المرجع الأساسي',platforms:'تحليل المنصات',comparison:'مقارنة الأداء',settings:'الإعدادات والأمان',bridge:'إنشاء التكليفات',inspirations:'الأفكار الجديدة'})[state.view] || 'الداش بورد';
  return `<header class="topbar">
    <div style="display:flex;align-items:center;gap:11px"><button class="menu-toggle" data-action="toggle-menu" aria-label="فتح القائمة">${icon('menu')}</button><div class="crumbs"><span>MZJ</span>${icon('arrow','ic-sm')}<span>استراتيجية المحتوى</span>${icon('arrow','ic-sm')}<b>${viewName}</b></div></div>
    <div class="top-actions"><span class="small-pill">${icon('calendar','ic-sm')} <span>${formatDate.format(new Date())}</span></span><span class="small-pill"><span class="dot ${state.baselineStatus==='saved' ? 'solid-dot':''}"></span> مركز إدارة المحتوى</span><div class="idea-notification-anchor" id="idea-notifications">${ideaNotificationMarkup()}</div></div>
  </header>`;
}

function platformTile(key) {
  const p = platformData(key);
  const empty = p.followers == null;
  const movementText = key === 'snapchat' && !empty
    ? `<strong dir="ltr">${pct(p.followersChangePercent)}</strong>`
    : `<strong class="${p.netFollows < 0?'warn-text':'positive-text'}" dir="ltr">${empty ? '—' : signed(p.netFollows)}</strong>`;
  return `<button class="platform-tile ${empty ? 'empty':''}" data-action="platform" data-platform="${key}" aria-label="فتح تفاصيل ${esc(p.name)}">
    <div class="platform-head"><div class="platform-identity">${platformLogo(key)}<div><div class="platform-name">${esc(p.name)}</div><div class="platform-caption">${empty ? 'البيانات غير متاحة' : 'متابعو الحساب'}</div></div></div>${icon('arrow','ic-sm')}</div>
    <div class="platform-stat"><bdi dir="ltr">${empty ? '—' : num(p.followers,p.followersApprox)}</bdi></div>
    <div class="platform-foot"><span class="label">${empty ? 'بانتظار بيانات موثوقة' : key === 'snapchat' ? 'تغير المتابعين حسب Snapchat' : 'صافي حركة المتابعين'}</span>${movementText}</div>
  </button>`;
}

function viewsPanel() {
  const facebook = platformData('facebook');
  const instagram = platformData('instagram');
  const snapchatStories = platformData('snapchat').profileStories;
  const segment = (p) => {
    const nonPaidName = p.isSnapchat ? 'غير إعلاني' : 'عضوي';
    const o = p.organicViews / p.views * 100;
    const paid = p.paidViews / p.views * 100;
    return `<div class="view-row">
      <div class="view-row-top"><strong>${esc(p.name)}</strong><small>إجمالي <bdi dir="ltr">${num(p.views)}</bdi> مشاهدة</small></div>
      <div class="stacked" role="img" aria-label="${p.name}: ${pct(o)} ${nonPaidName}، ${pct(paid)} ممول"><div class="organic" style="width:${o}%"></div><div class="paid" style="width:${paid}%"></div></div>
      <div class="legend"><span><i class="legend-dot organic"></i> ${nonPaidName} <bdi dir="ltr">${num(p.organicViews)}</bdi> (${pct(Math.round(o*10)/10)})</span><span><i class="legend-dot paid"></i> ممول <bdi dir="ltr">${num(p.paidViews)}</bdi> (${pct(Math.round(paid*10)/10)})</span></div>
    </div>`;
  };
  return `<section class="card panel"><div class="panel-head"><div><h2 class="panel-title">توزيع المشاهدات: عضوي وممول</h2><p class="panel-desc">مقارنات داخل كل منصة وبفترات مختلفة، بدون جمع النتائج بينها</p></div><span class="rounded-icon">${icon('eye')}</span></div>${segment(facebook)}${segment(instagram)}${snapchatStories ? `<div class="divider"></div><p class="panel-desc" style="margin:15px 0">Snapchat — قصص الملف الشخصي فقط (${esc(platformData('snapchat').period)})</p>${segment({name:'Snapchat · قصص الملف الشخصي',isSnapchat:true,views:snapchatStories.views,organicViews:snapchatStories.nonAdViews,paidViews:snapchatStories.paidViews})}` : ''}<div class="notice">${icon('info','ic-sm')} سناب: الرسم يخص قصص الملف فقط، ولا يشمل القصص العامة أو Spotlight. ولا يتوفر فصل مؤكد للعضوي والممول في TikTok.</div></section>`;
}
function followerPanel() {
  const keys = ['facebook','instagram','tiktok'];
  const list = keys.map(key => [key, platformData(key).netFollows]);
  const max = Math.max(...list.map(([,v]) => Math.abs(v || 0)), 1);
  const rows = list.map(([key,v]) => `<div class="follower-row"><div class="follower-name">${platformData(key).name}</div><div class="follower-bar"><div class="fill ${v < 0?'neg':'pos'}" style="width:${Math.abs(v || 0)/max*100}%"></div></div><div class="follower-metric ${v < 0?'warn-text':'positive-text'}" dir="ltr">${signed(v)}</div></div>`).join('');
  return `<section class="card panel"><div class="panel-head"><div><h2 class="panel-title">صافي حركة المتابعين</h2><p class="panel-desc">لكل منصة بحسب نافذة القياس الأصلية</p></div><span class="rounded-icon">${icon('users')}</span></div>${rows}<div class="divider"></div><div class="panel-head" style="margin-bottom:12px"><div><h2 class="panel-title">نسبة المتابعين من السعودية</h2><p class="panel-desc">مؤشر ملاءمة الجمهور في لقطات الحساب</p></div></div>
    ${keys.map(key => {
       const p = platformData(key);
       return `<div class="country-row"><div class="country-label">${p.name}</div><div class="country-track"><div class="country-progress" style="width:${p.saudiFollowersPercent || 0}%"></div></div><strong class="country-value">${pct(p.saudiFollowersPercent)}</strong></div>`;
    }).join('')}
    <p class="panel-desc" style="margin-top:15px">Snapchat عرض تغير المتابعين +0.0% فقط، ولم يوفر عدد الصافي؛ لذلك لم نضفه إلى مخطط صافي المتابعين. باقي النوافذ لا تعني فترة زمنية واحدة.</p>
  </section>`;
}

function insightCards() {
  const fb = platformData('facebook');
  const ig = platformData('instagram');
  const tt = platformData('tiktok');
  const v = tt.featuredVideo;
  const snap = platformData('snapchat');
  return `<div class="insights">
    <article class="card insight"><div class="insight-number">INSIGHT / 01</div><h3>فيسبوك: الوصول يعتمد أساسًا على التمويل</h3><p>من إجمالي <bdi dir="ltr">${num(fb.views)}</bdi> مشاهدة، هناك <bdi dir="ltr">${num(fb.paidViews)}</bdi> مشاهدة ممولة مقابل <bdi dir="ltr">${num(fb.organicViews)}</bdi> عضوية. سنحتاج لاحقًا لقياس قدرة المحتوى الجديد على رفع العضوي.</p></article>
    <article class="card insight"><div class="insight-number">INSIGHT / 02</div><h3>إنستغرام: الحفاظ على الجمهور أولوية</h3><p>سُجّل صافي <bdi dir="ltr">${signed(ig.netFollows)}</bdi> متابعًا خلال لقطة المرجع، مع <bdi dir="ltr">${num(ig.unfollows)}</bdi> إلغاء متابعة مقابل <bdi dir="ltr">${num(ig.follows)}</bdi> متابعة جديدة.</p></article>
    <article class="card insight"><div class="insight-number">INSIGHT / 03</div><h3>تيك توك: بداية الفيديو تستحق الاختبار</h3><p>الفيديو المرجعي عن توسان بلغ متوسط مشاهدة <bdi dir="ltr">${num(v.averageWatchSeconds)}</bdi> ثانية ونسبة إكمال <bdi dir="ltr">${pct(v.fullWatchPercent)}</bdi>. هذه أرقام لفيديو واحد، وليست لجميع فيديوهات الحساب.</p></article>
    ${snap.profileStories ? `<article class="card insight"><div class="insight-number">INSIGHT / 04</div><h3>سناب شات: افصل العضوي عن المدفوع</h3><p>قصص الملف سجلت <bdi dir="ltr">${num(snap.profileStories.views)}</bdi> مشاهدة، منها <bdi dir="ltr">${num(snap.profileStories.paidViews)}</bdi> مدفوعة. أما القصص العامة وSpotlight فلهما تقارير منفصلة.</p></article>` : ''}
  </div>`;
}

function overviewPage() {
  const ideaList=state.plan?[...state.plan.assets.filter(a=>a.kind!=='carousel_slide'&&!a.retiredFromIdeaBank),...(state.plan.carousels||[]).filter(group=>taskCodes(state.plan,group.code).some(code=>!state.plan.assets.find(asset=>asset.code===code)?.retiredFromIdeaBank))]:[];
  const approvedCount=ideaList.filter(a=>ideaIsApproved(state.plan,a.code)).length;
  const pendingCount=ideaList.filter(a=>!ideaIsApproved(state.plan,a.code)&&!['مطلوب تعديل','مرفوض'].includes(ideaAssets(state.plan,a.code)[0]?.reviewStatus)).length;
  const linkedCount=ideaList.filter(a=>ideaIsLinked(state.plan,a.code)).length;
  const postCount=state.plan?.posts.length||0;
  const count=ideaList.length;
  // Donuts show a share of the eligible idea bank; dates use unique ideas with a publishing slot.
  const publishingIdeas=new Set((state.plan?.posts||[]).map(post=>post.ideaCode)).size;
  const percent=value=>count?Math.min(100,Math.max(0,Math.round(value/count*100))):0;
  const kpis=[
    {label:'في انتظار المراجعة',value:pendingCount,share:percent(pendingCount),icon:'clock',target:'ideas'},
    {label:'الأفكار المعتمدة',value:approvedCount,share:percent(approvedCount),icon:'check',target:'ideas'},
    {label:'مرتبطة بتاسك',value:linkedCount,share:percent(linkedCount),icon:'compare',target:'bridge'},
    {label:'مواعيد النشر',value:postCount,share:percent(publishingIdeas),icon:'calendar',target:'plan'}
  ];
  const loading=label=>`<div class="strategy-loading" role="status">${icon('refresh','ic-lg')}<strong>${label}</strong></div>`;
  const metrics=`<section class="workspace-kpis" aria-label="مؤشرات سير عمل المحتوى">${kpis.map(item=>`<button class="card workspace-kpi" data-nav="${item.target}" aria-label="${item.label}: ${item.value}"><span class="workspace-kpi-head"><span>${item.label}</span>${icon(item.icon,'ic-sm')}</span><span class="workspace-kpi-body"><span class="workspace-kpi-donut" style="--kpi-fill:${item.share}%" aria-hidden="true"><span class="workspace-kpi-donut-center">${icon(item.icon,'ic-sm')}</span></span><strong>${item.value}</strong></span></button>`).join('')}</section>`;
  const history=state.baselineStatus==='loading'?'':`<div class="section-heading"><div><h2>الحسابات تحت المتابعة</h2></div><button class="btn btn-text" data-nav="platforms">التفاصيل ${icon('arrow','ic-sm')}</button></div>
  <div class="platform-grid">${PLATFORM_ORDER.map(platformTile).join('')}</div>
  <div class="section-heading"><div><h2>قراءة الأداء قبل الانطلاق</h2></div><span class="note-tag">${icon('clock','ic-sm')} مرجع تاريخي</span></div>
  <div class="two-cols">${viewsPanel()}${followerPanel()}</div>
  <div class="section-heading"><div><h2>ما الذي تخبرنا به الأرقام؟</h2></div></div>
  ${insightCards()}
  `;
  return (state.planStatus==='loading'?loading('جارٍ تحميل مؤشرات المحتوى…'):metrics)+(state.baselineStatus==='loading'?loading('جارٍ تحميل مرجع الأداء…'):history);
}

function metricRows() {
  const metrics = [
    ['المتابعون', p => num(p.followers, p.followersApprox)],
    ['إجمالي المشاهدات', p => num(p.views, p.viewsApprox)],
    ['المشاهدات العضوية', p => num(p.organicViews)],
    ['المشاهدات الممولة', p => num(p.paidViews)],
    ['التفاعلات الإجمالية*', p => num(p.interactions)],
    ['صافي نمو المتابعين', p => signed(p.netFollows)],
    ['المتابعون من السعودية', p => pct(p.saudiFollowersPercent)],
    ['زيارات الملف الشخصي', p => num(p.profileViews)],
    ['مشاهدات قصص الملف — Snapchat فقط', p => num(p.profileStories?.views)],
    ['من قصص الملف: مشاهدات إعلانية', p => num(p.profileStories?.paidViews)],
    ['مشاهدات القصص العامة — Snapchat فقط', p => num(p.publicStories?.views)],
    ['مشاهدات Spotlight — Snapchat فقط', p => num(p.spotlight?.views)]
  ];
  return metrics.map(([name, fn])=> `<tr><td><strong>${name}</strong></td>${PLATFORM_ORDER.map(key=>`<td dir="ltr" style="text-align:right">${fn(platformData(key))}</td>`).join('')}</tr>`).join('');
}

function baselinePage() {
  return `<div class="page-header"><div><div class="page-eyebrow">${icon('lock','ic-sm')} المرجع التاريخي · إصدار ${state.baseline.schemaVersion || 2}</div><h1 class="page-title">بيانات الحسابات قبل الاستراتيجية</h1><p class="page-description">توثيق المؤشرات الأصلية مع مصادرها ومددها، لا يُحدَّث تلقائيًا ولا يُستبدل بعد بدء النشر.</p></div>
    <div class="header-buttons"><button class="btn" data-action="download-json">${icon('download','ic-sm')} تصدير JSON</button><button class="btn" data-action="print">${icon('print','ic-sm')} طباعة</button></div>
  </div>
  <div class="mini-grid">
    <div class="card mini-card"><div class="label">المنصات المرصودة</div><div class="value">${PLATFORM_ORDER.filter(k=>platformData(k).followers!=null).length.toString().padStart(2,'0')}</div><div class="sub">Facebook · Instagram · TikTok · Snapchat</div></div>
    <div class="card mini-card"><div class="label">المنصات بانتظار بيانات</div><div class="value">${PLATFORM_ORDER.filter(k=>platformData(k).followers==null).length.toString().padStart(2,'0')}</div><div class="sub">${platformData('snapchat').followers != null ? 'مرجع المنصات الأربع جاهز' : 'Snapchat بانتظار استيراد الإصدار الجديد'}</div></div>
    <div class="card mini-card"><div class="label">إصدار المرجع</div><div class="value" dir="ltr" style="text-align:right">v${state.baseline.schemaVersion || 2}.0</div><div class="sub">معرّف ثابت داخل النظام</div></div>
    <div class="card mini-card"><div class="label">تاريخ إعداد السجل</div><div class="value" style="font-size:18px;margin-top:12px">${dateText(state.baseline.registrationDate)}</div><div class="sub">لا يساوي فترة قياس المؤشرات</div></div>
  </div>
  <div class="section-heading"><div><h2>المقاييس الأصلية</h2><p>— تعني غير متاح، و≈ تعني قيمة تقريبية</p></div>${statusTag()}</div>
  <div class="table-wrapper"><table><thead><tr><th>المؤشر</th><th>Facebook</th><th>Instagram</th><th>TikTok</th><th>Snapchat</th></tr></thead><tbody>${metricRows()}</tbody></table></div>
  <div class="notice">${icon('info','ic-sm')} * إجمالي تفاعلات Meta هو ${num(platformData('facebook').interactions)} لفيسبوك و${num(platformData('instagram').interactions)} لإنستغرام، وليس التفاعل العضوي وحده. مؤشرات تفاعل TikTok متاحة في شكل لا يماثل تعريف المؤشرين السابقين، لذلك لا توجد قيمة مفترضة في هذا الصف.</div>
  <div class="section-heading"><div><h2>المصادر وفترات القياس</h2><p>الفروق بين الفترات موثّقة في السجل حتى لا تُستخدم أرقام غير قابلة للمقارنة</p></div></div>
  <div class="card panel"><div class="source-list">${PLATFORM_ORDER.map(key=>{
    const p = platformData(key); const valid = p.followers != null;
    return `<div class="source-item"><div>${platformLogo(key)} <strong style="margin-right:8px">${esc(p.name)}</strong><p>${esc(p.source)}</p></div><div class="period">${esc(p.period)}<div class="table-note">${esc(p.countAccuracy)}</div></div><span class="note-tag ${valid?'positive':'pending'}">${valid?'بيانات مرجعية':'لم تكتمل'}</span></div>`;
  }).join('')}</div></div>
  <div class="section-heading"><div><h2>حالة التثبيت في Firebase</h2><p>التثبيت النهائي يتم مرة واحدة فقط مع حماية الوثيقة بقواعد Firestore</p></div></div>
  <div class="card panel">
    <div class="panel-head"><div><h2 class="panel-title">مرجع محمي من الاستبدال</h2><p class="panel-desc">المسار: <bdi dir="ltr" class="mono">baselines/${esc(state.baseline.id)}</bdi></p></div>${statusTag()}</div>
    <p class="page-description" style="margin:0 0 13px">${state.baselineStatus === 'saved' ? 'المرجع المكتمل للمنصات الأربع محفوظ في Firestore، والتعديل أو الحذف ممنوعان في القواعد.' : state.baselineStatus === 'saved-v1' ? 'المرجع القديم ما زال محفوظًا، ولم يتم حفظ المرجع المكتمل بعد.' : 'الملف الجديد جاهز للمراجعة. لن تحفظ أي أرقام إلا بعد موافقتك.'}</p>
    <div class="header-buttons">${state.baselineStatus === 'saved'
      ? `<span class="note-tag positive">${icon('check','ic-sm')} تم التثبيت — لا يمكن تعديل النسخة</span>`
      : `<button class="btn btn-primary" data-action="open-save-modal" ${state.baselineStatus !== 'ready-to-save' ? 'disabled':''}>${icon('lock','ic-sm')} تثبيت المرجع في Firebase</button>`}
      <button class="btn" data-nav="settings">${icon('settings','ic-sm')} إعدادات الربط</button>
    </div>
    ${state.baselineStatus === 'denied' || state.dataError ? `<div class="notice warning">${icon('alert','ic-sm')} ${esc(state.dataError || 'قواعد Firestore تمنع الوصول، راجع نشر قواعد الإصدار v2.')}</div>`:''}
  </div>
  ${state.baselineStatus === 'saved-v1' ? upgradePanel() : ''}
  <div class="section-heading"><div><h2>قواعد توثيق البيانات</h2></div></div>
  <div class="card panel"><ul class="methodology">${state.baseline.methodology.map(t=>`<li>${icon('check','ic-sm')}<span>${esc(t)}</span></li>`).join('')}</ul></div>
`;
}

function detailMetric(label, value, hint = '') {
  return `<div class="card detail-metric"><div class="metric-label">${esc(label)}</div><div class="metric-value"><bdi dir="ltr">${value}</bdi></div>${hint ? `<div class="metric-sub">${esc(hint)}</div>`:''}</div>`;
}
function platformPage() {
  const key = state.platform;
  const p = platformData(key);
  const empty = p.followers == null;
  const metrics = empty ? [] : key === 'snapchat' ? [
    detailMetric('المتابعون',num(p.followers),'تغير معروض +0.0% في آخر 28 يومًا'),
    detailMetric('زيارات الملف الشخصي',num(p.profileViews),`${signed(p.profileViewsChangePercent)}% مقارنة بالفترة السابقة`),
    detailMetric('مشاهدات قصص الملف',num(p.profileStories.views),`منها ${num(p.profileStories.paidViews)} مشاهدة من الإعلانات`),
    detailMetric('قصص الملف — دون إعلانات',num(p.profileStories.nonAdViews),'حسب الفرق المعروض، وليست مشاهدات جميع محتويات سناب'),
    detailMetric('مشاهدات القصص العامة',num(p.publicStories.views),`${signed(p.publicStories.viewsChangePercent)}% مقارنة بالفترة السابقة`),
    detailMetric('مشاهدات Spotlight',num(p.spotlight.views),`${signed(p.spotlight.viewsChangePercent)}% مقارنة بالفترة السابقة`),
    detailMetric('متوسط مشاهدة القصص العامة',`${num(p.publicStories.averageWatchSeconds)} ثوانٍ`,'محتوى القصص العامة فقط'),
    detailMetric('متوسط مشاهدة Spotlight',`${num(p.spotlight.averageWatchSeconds)} ثوانٍ`,'محتوى Spotlight فقط')
  ] : [
    detailMetric('المتابعون',num(p.followers,p.followersApprox),p.followersApprox?'رقم تقريبي':'عدد الحسابات المتابعة'),
    detailMetric('إجمالي المشاهدات',num(p.views,p.viewsApprox),p.viewsApprox?'رقم تقريبي':'إجمالي الفترة المرجعية'),
    detailMetric('صافي المتابعين',signed(p.netFollows),'من نافذة القياس الأصلية'),
    detailMetric('المتابعون من السعودية',pct(p.saudiFollowersPercent),'وفق لقطة مرجع الحساب'),
    ...(key === 'facebook'||key === 'instagram' ? [
      detailMetric('المشاهدات العضوية',num(p.organicViews),'بدون المشاهدات الممولة'),
      detailMetric('المشاهدات الممولة',num(p.paidViews),'من إجمالي المشاهدات'),
      detailMetric('إجمالي التفاعلات',num(p.interactions),'يشمل العضوي والممول'),
      detailMetric(key==='instagram'?'الوصول':'متابعات جديدة',num(key==='instagram'?p.reach:p.follows),key==='instagram'?'Reach':'فترة لقطة المرجع')
    ] : [
      detailMetric('زيارات الملف الشخصي',num(p.profileViews),'حسب تقرير TikTok'),
      detailMetric('الإعجابات',num(p.likes),'مؤشر تفاعل'),
      detailMetric('التعليقات',num(p.comments),'مؤشر تفاعل'),
      detailMetric('المشاركات',num(p.shares),'مؤشر تفاعل')
    ])
  ];
  return `<div class="page-header"><div><div class="page-eyebrow">${icon('chart','ic-sm')} تحليل المنصات</div><h1 class="page-title">تفاصيل بيانات كل حساب</h1><p class="page-description">المؤشرات المحفوظة من المراجعة السابقة — مع تفصيل نطاق كل رقم.</p></div><button class="btn" data-nav="baseline">${icon('database','ic-sm')} المرجع الكامل</button></div>
  <div class="platform-tabs" role="tablist" aria-label="اختر المنصة">${PLATFORM_ORDER.map(k=>`<button role="tab" class="platform-tab ${key===k?'active':''}" aria-selected="${key===k}" data-platform="${k}" data-action="platform-tab">${esc(platformData(k).name)}</button>`).join('')}</div>
  <section class="card detail-hero"><div><div class="page-eyebrow">${esc(p.name)} | خط الأساس</div><h2>${esc(p.name)}</h2><p>${esc(p.source)}</p><p><strong>فترة القياس:</strong> ${esc(p.period)}</p></div>${platformLogo(key,'logo')}</section>
  ${empty ? `<div class="compare-placeholder" style="margin-top:16px"><div class="rounded-icon">${icon('database','ic-lg')}</div><h2>بيانات Snapchat لم تُستورد بعد</h2><p>مرجع الإصدار القديم v1 لا يتضمن بيانات Snapchat. اختر ملف v2 من المرجع الأساسي حتى تظهر البيانات مع الاحتفاظ بالنسخة التاريخية.</p></div>` : `<div class="detail-grid">${metrics.join('')}</div>`}
  ${key === 'tiktok' ? tiktokExtras(p) : key === 'snapchat' && !empty ? snapchatExtras(p) : ''}

`;
}


function snapchatExtras(p) {
  const pub = p.publicStories;
  const spot = p.spotlight;
  const profile = p.profileStories;
  const traffic = p.trafficSources;
  const ages = p.engagedStoryAudience.agePercent;
  const delta = x => x == null ? '—' : `${signed(x)}%`;
  const row = (label, value) => `<div class="setting-row"><span class="k">${label}</span><strong class="v" dir="ltr">${value}</strong></div>`;
  const agesEntries = [['35+','35 سنة فأكثر'],['25-34','25–34 سنة'],['21-24','21–24 سنة'],['18-20','18–20 سنة'],['13-17','13–17 سنة']];
  return `<div class="section-heading"><div><h2>التفصيل المرجعي لـ Snapchat Insights</h2><p>الفترة ${esc(p.period)} · لا نجمع مساحات العرض المختلفة في رقم مشاهدات واحد</p></div></div>
    <div class="two-cols">
      <section class="card panel"><h3 class="panel-title">قصص الملف الشخصي · Profile Stories</h3>
        ${row('المشاهدات',num(profile.views))}
        ${row('من الإعلانات',num(profile.paidViews))}
        ${row('تغير المشاهدات',`أكثر من +${num(profile.viewsChangeUpperBoundPercent)}%`)}
        ${row('مشاهدات غير المتابعين',pct(profile.nonFollowerViewsPercent))}
        ${row('غير إعلانية (الفرق)',num(profile.nonAdViews))}
        ${row('حصة المشاهدات الممولة',pct(Math.round(profile.paidViews/profile.views*1000)/10))}
        ${row('المشاهدون',num(profile.viewers))}
        ${row('المشاهدون القادمون من إعلانات',num(profile.viewersFromAds))}
        ${row('متوسط المشاهدة',`${num(profile.averageWatchSeconds)} ثوانٍ`)}
        ${row('تغير متوسط المشاهدة',delta(profile.averageWatchChangePercent))}
        <div class="notice warning">${icon('alert','ic-sm')} إجمالي وقت المشاهدة الظاهر في الصورة <bdi dir="ltr">${num(profile.totalWatchMinutesReported)}</bdi> دقيقة، لكنه لا يتوافق حسابيًا مع حجم المشاهدات. القيمة محفوظة كمعلومة تحتاج تحققًا، ولا تُستخدم للحسابات.</div>
      </section>
      <section class="card panel"><h3 class="panel-title">القصص العامة · Public Stories</h3>
        ${row('المشاهدات',num(pub.views))}
        ${row('تغير المشاهدات',delta(pub.viewsChangePercent))}
        ${row('المشاهدات من غير المتابعين',pct(pub.nonFollowerViewsPercent))}
        ${row('المشاهدون',num(pub.viewers))}
        ${row('تغير المشاهدين',delta(pub.viewersChangePercent))}
        ${row('متوسط المشاهدة',`${num(pub.averageWatchSeconds)} ثوانٍ`)}
        ${row('تغير متوسط المشاهدة',delta(pub.averageWatchChangePercent))}
        ${row('إجمالي وقت المشاهدة',`${num(pub.totalWatchMinutes)} دقيقة`)}
        ${row('تغير إجمالي وقت المشاهدة',delta(pub.totalWatchChangePercent))}
      </section>
      <section class="card panel"><h3 class="panel-title">Spotlight · أداء الفيديوهات القصيرة</h3>
        ${row('المشاهدات',num(spot.views))}
        ${row('تغير المشاهدات',delta(spot.viewsChangePercent))}
        ${row('المشاهدون',num(spot.viewers))}
        ${row('تغير المشاهدين',delta(spot.viewersChangePercent))}
        ${row('متوسط وقت المشاهدة',`${num(spot.averageWatchSeconds)} ثوانٍ`)}
        ${row('تغير متوسط المشاهدة',delta(spot.averageWatchChangePercent))}
        ${row('معدل المشاهدة',pct(spot.averageViewRatePercent))}
        ${row('إجمالي وقت المشاهدة',`${num(spot.totalWatchMinutes)} دقيقة`)}
        ${row('تغير إجمالي وقت المشاهدة',delta(spot.totalWatchChangePercent))}
        ${row('إضافات للمفضلة',num(spot.favorites))}
        ${row('تغير المفضلة',delta(spot.favoritesChangePercent))}
        ${row('مشاركات',num(spot.shares))}
        ${row('تغير المشاركات',delta(spot.sharesChangePercent))}
        ${row('متابعون جدد من Spotlight',num(spot.follows))}
        <div class="notice">${icon('info','ic-sm')} أعلى فيديوهات الحساب تاريخيًا: ${p.historicalTopSpotlight.viewsApprox.map(v => num(v,true)).join('، ')} مشاهدة؛ ليست حصيلة فترة الـ28 يومًا.</div>
      </section>
      <section class="card panel"><h3 class="panel-title">الملف الشخصي ومصادر الزيارة</h3>
        ${row('إجمالي المتابعين',num(p.followers))}
        ${row('تغير المتابعين المعروض',delta(p.followersChangePercent))}
        ${row('زيارات الملف',num(p.profileViews))}
        ${row('تغير زيارات الملف',delta(p.profileViewsChangePercent))}
        ${row('زيارات الملف من الإعلانات',num(p.profileViewsFromAds))}
        ${row('زيارات مصدرها Spotlight',pct(traffic.spotlightPercent))}
        ${row('زيارات مصدرها Discover',pct(traffic.discoverPercent))}
        ${row('زيارات مصدرها Chat',pct(traffic.chatPercent))}
        ${row('زيارات من مصادر أخرى',pct(traffic.otherPercent))}
        ${row('زيارات من البحث',`أقل من ${num(traffic.searchPercentUpperBound)}%`)}
        <div class="notice">${icon('info','ic-sm')} نسب مصادر الزيارات معروضة بعد التقريب في Snapchat، ولا يلزم أن يكون مجموعها 100% بالضبط.</div>
      </section>
    </div>
    <div class="section-heading"><div><h2>الجمهور المتفاعل مع القصص</h2><p>توزيع أعمار الجمهور المتفاعل في آخر 28 يومًا، وليس أعمار جميع متابعي الحساب</p></div></div>
    <section class="card panel" style="max-width:680px">
      ${agesEntries.map(([key,label])=>`<div class="country-row"><div class="country-label">${label}</div><div class="country-track"><div class="country-progress" style="width:${ages[key]}%"></div></div><strong class="country-value">${pct(ages[key])}</strong></div>`).join('')}
      <div class="notice">${icon('alert','ic-sm')} فلتر الجنس في لقطة الشاشة غير مؤكد؛ لا نعتبر هذه النسب وصفًا لجميع المتابعين.</div>
    </section>`;
}

function tiktokExtras(p) {
  const video = p.featuredVideo;
  return `<div class="section-heading"><div><h2>تفاصيل إضافية من TikTok Studio</h2><p>مؤشرات عامة وفيديو مرجعي واحد — ولا تعادل جميعها نفس نافذة القياس</p></div></div>
  <div class="two-cols">
    <section class="card panel"><h3 class="panel-title">مصادر الزيارات وخصائص الجمهور</h3>
      <div class="setting-row"><span class="k">صفحة «لك» For You</span><strong class="v" dir="ltr">${pct(p.forYouTrafficPercent)}</strong></div>
      <div class="setting-row"><span class="k">البحث</span><strong class="v" dir="ltr">${pct(p.searchTrafficPercent)}</strong></div>
      <div class="setting-row"><span class="k">الجمهور عمر 25–34</span><strong class="v" dir="ltr">${pct(p.age25to34Percent)}</strong></div>
      <div class="setting-row"><span class="k">الجمهور عمر 35–44</span><strong class="v" dir="ltr">${pct(p.age35to44Percent)}</strong></div>
      <div class="setting-row"><span class="k">مشاهدون فريدون (آخر 7 أيام تقريبًا)</span><strong class="v" dir="ltr">${num(p.uniqueViewersSevenDays,true)}</strong></div>
      <div class="setting-row"><span class="k">إجمالي الفيديوهات بالحساب وقت المراجعة</span><strong class="v" dir="ltr">${num(p.allTimeAccountVideos)}</strong></div>
    </section>
    <section class="card panel"><h3 class="panel-title">${esc(video.name)}</h3><p class="panel-desc" style="margin-bottom:17px">قياس فيديو واحد؛ لا يجوز تعميمه على كامل الحساب.</p>
      <div class="video-grid">
        <div class="video-stat"><div class="l">المشاهدات</div><div class="v" dir="ltr">${num(video.views,true)}</div></div>
        <div class="video-stat"><div class="l">متوسط المشاهدة</div><div class="v" dir="ltr">${num(video.averageWatchSeconds)}s</div></div>
        <div class="video-stat"><div class="l">نسبة مشاهدة الفيديو كاملًا</div><div class="v" dir="ltr">${pct(video.fullWatchPercent)}</div></div>
        <div class="video-stat"><div class="l">متابعون جدد من الفيديو</div><div class="v" dir="ltr">+${num(video.gainedFollowers)}</div></div>
      </div>
      <p class="panel-desc" style="margin-top:14px">إعجابات ${num(video.likes)} · تعليقات ${num(video.comments)} · مشاركات ${num(video.shares)} · حفظ ${num(video.saves)}</p>
    </section>
  </div>`;
}

function comparisonPage() {
  return `<div class="page-header"><div><div class="page-eyebrow">${icon('compare','ic-sm')} قبل وبعد الاستراتيجية</div><h1 class="page-title">المقارنة القادمة تبدأ من هنا</h1><p class="page-description">خط الأساس جاهز، لكن لا توجد بيانات بعد تطبيق أسلوب النشر الجديد حتى الآن.</p></div>${statusTag()}</div>
  <div class="compare-placeholder">
    <div class="rounded-icon">${icon('compare','ic-lg')}</div><h2>لن نختلق أرقامًا لمرحلة لم تبدأ بعد</h2>
    <p>بعد نشر المحتوى واعتماده، تُسجل النتائج الفعلية وتبدأ المقارنة بمرجع المنصات الأربع. الخطة التشغيلية متاحة حاليًا في قسم خطة النشر.</p>
    <div class="compare-preview"><div class="compare-preview-box"><small>قبل الاستراتيجية</small><strong>مرجع ${state.baseline.schemaVersion === 2 ? 'المنصات الأربع v2' : 'الإصدار القديم v1'}</strong><div style="margin-top:9px">${statusTag()}</div></div>${icon('compare','ic-lg')}<div class="compare-preview-box"><small>بعد بدء الاستراتيجية</small><strong style="color:#a68a7b">بانتظار نتائج حقيقية</strong><div style="margin-top:9px"><span class="note-tag pending">لم يبدأ القياس</span></div></div></div>
  </div>
  <div class="section-heading"><div><h2>متى نضيف نتائج المقارنة؟</h2><p>فترات تشغيل ومراجعة وليست تواريخ إطلاق مفترضة</p></div></div>
  <div class="mini-grid">
    ${[['15 يومًا','اختبار أولي لأداء المحتوى'],['30 يومًا','قراءة شهر تشغيل فعلي'],['90 يومًا','مراجعة اتجاه الأداء'],['شهريًا','تحسين واستمرار']].map(([v,d],i)=>`<div class="card mini-card"><div class="label">${['المراجعة الأولى','المراجعة الثانية','المراجعة الثالثة','المتابعة المستمرة'][i]}</div><div class="value" style="font-size:22px">${v}</div><div class="sub">${d}</div></div>`).join('')}
  </div>
  <div class="notice">${icon('info','ic-sm')} قياس أثر المحتوى على مبيعات السيارات لن يُنسب تلقائيًا إلى المشاهدات. ذلك يحتاج تتبعًا موثوقًا لمصدر الليدات والطلبات داخل CRM في المرحلة اللاحقة، بعد الاتفاق على نطاق الربط.</div>
`;
}

function themeChooser() {
  const manager = window.MZJTheme;
  if (!manager) return '';
  const applied = manager.applied();
  const preview = manager.previewed();
  const options = manager.catalog.map(theme => {
    const active = theme.id === preview;
    const saved = theme.id === applied;
    const [side, bg, card, primary] = theme.palette;
    const style = `--pick-side:${esc(side)};--pick-bg:${esc(bg)};--pick-card:${esc(card)};--pick-primary:${esc(primary)};--pick-radius:${theme.radius || 16}px`;
    return `<button type="button" class="theme-pick ${active?'is-previewed':''} ${saved?'is-applied':''}"
      data-action="theme-preview" data-theme="${theme.id}" aria-pressed="${active?'true':'false'}" style="${style}">
      <span class="theme-pick-header"><strong>${theme.id} · ${esc(theme.name)}</strong>
        ${saved?`<span class="theme-pick-label">مُطبّق</span>`:''}
      </span>
      <span class="theme-pick-canvas" aria-hidden="true"><span class="theme-pick-sidebar"><i></i><i></i><i></i></span>
        <span class="theme-pick-main"><i class="theme-pick-heading"></i><span class="theme-pick-tiles"><i></i><i></i></span><span class="theme-pick-controls"><i></i><i></i></span></span></span>
      <span class="theme-pick-caption">${esc(theme.subtitle)}</span>
      <span class="theme-pick-palette">${theme.palette.map(color=>`<i style="background:${esc(color)}"></i>`).join('')}</span>
    </button>`;
  }).join('');
  const current = manager.catalog.find(t=>t.id===applied);
  const selected = manager.catalog.find(t=>t.id===preview);
  const hasChanged=Boolean(preview && preview !== applied);
  return `<section class="card panel theme-settings-panel" aria-labelledby="theme-title">
    <div class="theme-settings-heading"><h2 id="theme-title">تصميم الواجهة</h2>
      <span class="theme-current">${current?esc(current.name):'التصميم الحالي'}</span></div>
    <div class="theme-picker-grid">${options}</div>
    <div class="theme-picker-actions"><button type="button" class="btn btn-primary" data-action="theme-apply" data-theme="${esc(preview)}" ${!hasChanged?'disabled':''}>${icon('check','ic-sm')} تطبيق التصميم${selected?' · '+esc(selected.name):''}</button>
      ${hasChanged?`<button class="btn" type="button" data-action="theme-cancel">إلغاء المعاينة</button>`:''}
      ${applied?`<button class="btn" type="button" data-action="theme-original">استعادة التصميم الأصلي</button>`:''}</div>
  </section>`;
}

function settingsPage() {
  return `${themeChooser()}
  <div class="settings-grid">
    <section class="card panel"><div class="panel-head"><h2 class="panel-title">مشروع Firebase</h2><span class="rounded-icon">${icon('database')}</span></div>
      <div class="setting-row"><span class="k">Project ID</span><strong class="v mono" dir="ltr">${esc(FIREBASE_CONFIG.projectId)}</strong></div>
      <div class="setting-row"><span class="k">Authentication</span><strong class="v">Email / Password</strong></div>
      <div class="setting-row"><span class="k">مستخدم النظام</span><strong class="v" dir="ltr">${esc(state.user?.email || '—')}</strong></div>
      <div class="setting-row"><span class="k">حالة المرجع</span><span>${statusTag()}</span></div>
    </section>
    <section class="card panel"><div class="panel-head"><h2 class="panel-title">حماية Firestore</h2><span class="rounded-icon">${icon('shield')}</span></div>
      <div class="setting-row"><span class="k">مالك النظام</span><strong class="v">حساب واحد</strong></div>
      <div class="setting-row"><span class="k">صلاحية القراءة</span><strong class="v">مرجع v1 وv2 وخطة النشر للمالك فقط</strong></div>
      <div class="setting-row"><span class="k">إنشاء المرجع</span><strong class="v">مرة واحدة</strong></div>
      <div class="setting-row"><span class="k">التعديل</span><strong class="v">مرجع الأداء ثابت؛ خطة النشر قابلة للتحديث</strong></div>
    </section>
  </div>
  ${state.baselineStatus === 'not-saved' ? `<div class="notice warning">${icon('alert','ic-sm')} المرجع غير موجود في Firestore بعد. انتقل إلى النظرة العامة لاستيراد ملف البيانات.</div>` : ''}
  <section class="card panel settings-owner-panel"><h2 class="panel-title">معرّف صاحب الحساب</h2><div class="uid-box">${esc(state.user?.uid || '')}</div><button class="btn" data-action="copy-uid">${icon('copy','ic-sm')} نسخ UID</button></section>`;
}

function modalView() {
  if (state.modal !== 'save') return '';
  return `<div class="modal-overlay" role="presentation" data-action="close-modal"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
    <div class="modal-head"><div class="rounded-icon">${icon('lock','ic-lg')}</div><h2 id="modal-title">تثبيت المرجع المكتمل للمنصات الأربع</h2></div>
    <p>سيُحفظ الإصدار <bdi dir="ltr">baseline-2026-v2</bdi> في Firestore. القواعد تمنع تحديثه أو حذفه، ولا تمس الإصدار التاريخي v1 حتى لو كان محفوظًا سابقًا. تأكد من بيانات الحسابات الأربع وفترات قياسها.</p>
    <div class="notice">${icon('info','ic-sm')} لا يوجد أي اتصال بنظام التسويق الحالي أو CRM في هذه العملية.</div>
    <div class="modal-actions"><button class="btn" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="save-baseline" ${state.storing?'disabled':''}>${icon('lock','ic-sm')} ${state.storing?'جارٍ الحفظ':'تأكيد وتثبيت المرجع'}</button></div>
  </div></div>`;
}

function render() {
  if (state.view !== 'settings' && window.MZJTheme && window.MZJTheme.previewed() !== window.MZJTheme.applied()) window.MZJTheme.cancel();
  if (state.user) rememberScreen(state);
  document.title = `MZJ | ${state.user ? 'استراتيجية المحتوى' : 'تسجيل الدخول'}`;
  if (!state.user) {
    app.innerHTML = authView(); return;
  }
  if (!isLocalPreview && (!isOwnerConfigured || state.user.uid !== OWNER_UID)) {
    app.innerHTML = !isOwnerConfigured ? setupView() : `<main class="setup-screen"><div class="card panel"><h1 class="page-title">هذا الحساب غير مصرح له</h1><p class="page-description">التطبيق مخصص لمستخدم واحد فقط. معرّف هذا الحساب لا يطابق معرّف مالك النظام المحدد.</p><p class="uid-box">${esc(state.user.uid)}</p><button class="btn" data-action="logout">${icon('logout','ic-sm')} تسجيل الخروج</button></div></main>`;
    return;
  }
  const baselineViews=new Set(['overview','baseline','platforms','comparison']);
  const planViews=new Set(['overview','plan','tasks','ideas','archive','schedule','post','asset','bridge','proposals','publishing']);
  const loadingBaseline=state.view!=='overview'&&baselineViews.has(state.view)&&state.baselineStatus==='loading';
  const loadingPlan=state.view!=='overview'&&planViews.has(state.view)&&state.planStatus==='loading';
  const missingBaseline=baselineViews.has(state.view)&&['not-saved','denied'].includes(state.baselineStatus)&&!state.pendingSeed;
  const pages = { overview: overviewPage, plan: ()=>planPage(state), tasks: ()=>tasksPage(state), ideas: ()=>ideasPage(state), archive: ()=>archivePage(state), schedule: ()=>schedulePage(state), post: ()=>postDetailPage(state), asset: ()=>assetDetailPage(state), baseline: baselinePage, platforms: platformPage, comparison: comparisonPage, settings: settingsPage, bridge: ()=>bridgePage(state), proposals: ()=>strategyAgendaPage(state), inspirations: ()=>inspirationsPage(state), publishing: ()=>publicationPage(state.publishing,state.plan) };
  const page=loadingBaseline||loadingPlan?`<div class="strategy-loading" role="status">${icon('refresh','ic-lg')}<strong>${loadingPlan?'جارٍ تحميل بيانات المحتوى…':'جارٍ تحميل المرجع…'}</strong></div>`:missingBaseline?importBaselinePage():(pages[state.view]||overviewPage)();
  app.innerHTML = `<div class="shell">${sidebar()}<div class="main">${topbar()}<div class="content">${page}</div></div>${modalView()}</div>${manualIdeaModal(state.manualIdeaDraft,state.planSaving,state.manualIdeaError)}`;
  if(state.view==='publishing'){
    // Native showModal() enters the browser top layer. Existing content motion
    // transforms no longer shift publication dialogs when the user scrolls.
    app.querySelectorAll('dialog.pub-native-dialog').forEach(dialog=>{
      dialog.addEventListener('cancel',event=>{
        event.preventDefault();
        if(dialog.id==='pub-files-dialog')state.publishing.fileListEntryId='';
        if(dialog.id==='pub-media-dialog')resetPublicationMedia(state.publishing);
        if(dialog.id==='pub-copy-dialog'&&!state.publishing.copyEditor?.saving)closePublicationCopyEditor(state.publishing);
        if(dialog.id==='pub-idea-dialog'&&!state.publishing.ideaEditor?.saving)closePublicationIdeaEditor(state.publishing);
        if(dialog.id==='pub-delete-dialog'&&!state.publishing.deleteConfirmation?.deleting)closePublicationDeleteConfirmation(state.publishing);
        render();
      },{once:true});
      dialog.showModal();
    });
  }
}

// Each authenticated read is independent; navigation and unrelated pages no
// longer wait for the historical baseline. Only relevant content is gated.
function renderInspirationList(){
  if(state.view!=='inspirations')return;
  const filters=app.querySelector?.('#ins-status-filters'),results=app.querySelector?.('#ins-results');
  if(!filters||!results){render();return;}
  filters.innerHTML=inspirationStatusFilters(state.inspirations);results.innerHTML=inspirationResults(state.inspirations);
  const refresh=app.querySelector?.('[data-action="ins-refresh"]');if(refresh)refresh.disabled=state.inspirations.loading;
}
function reloadInspirationList(){
  const current=state.inspirations;
  const pending=refreshInspirations(current);renderInspirationList();
  return pending.then(()=>{if(state.inspirations===current)renderInspirationList();});
}
async function startInspirationWatch(){
  if(stopInspirationWatch||inspirationWatchStarting)return;
  const generation=authGeneration, current=state.inspirations;
  const isCurrent=()=>generation===authGeneration&&state.inspirations===current;
  const failed=()=>{if(isCurrent()){stopInspirationWatch?.();stopInspirationWatch=null;inspirationWatchStarting=false;current.loading=false;current.error='تعذر تحميل الأفكار. أعد المحاولة من زر التحديث.';renderInspirationList();}};
  inspirationWatchStarting=true;current.loading=!current.loaded;current.error='';renderInspirationList();
  try{
    const stop=await watchInspirations(items=>{
      if(!isCurrent())return;
      current.items=items;current.loaded=true;current.loading=false;current.error='';renderInspirationList();
    },failed);
    if(isCurrent())stopInspirationWatch=stop;else stop();
  }catch{failed();}
  finally{if(isCurrent())inspirationWatchStarting=false;}
}
function loadCurrentPageData(){
  if(isLocalPreview||!state.user||state.user.uid!==OWNER_UID)return;
  const generation=authGeneration;
  const redraw=view=>{if(generation===authGeneration&&state.view===view)render();};
  if(state.view==='inspirations')void startInspirationWatch();
  if(state.view==='publishing'&&!state.publishing.loading&&state.publishing.loadState==='idle')void loadPublicationAgendas(state.publishing).then(()=>redraw('publishing'));
  if(state.view==='bridge'&&!state.bridge.stock.length&&!state.bridge.loading)void reloadBridge(state.bridge).then(()=>redraw('bridge'));
  if(state.view==='proposals'&&!state.agenda.loading)void loadAgendaProducts(state).then(()=>redraw('proposals'));
}
async function boot() {
  render();
  if (isLocalPreview) return;
  try {
    await connectFirebase();
    state.ready = true;
    render();
    listenToAuth(async (user, error) => {
      const generation=++authGeneration;
      stopAssetWatch?.();stopAssetWatch=null;latestIdeaAssets=null;
      stopInspirationWatch?.();stopInspirationWatch=null;inspirationWatchStarting=false;
      if(error){state.firebaseError=error.message;render();return;}
      state.user=user;state.authError='';
      state.baseline=INITIAL_BASELINE;state.baselineStatus='loading';
      state.plan=null;state.planStatus='loading';
      state.inspirations=newInspirationState();state.knowledge=newKnowledgeState();
      state.notifications=newIdeaNotifications();
      if(!user||!isOwnerConfigured||user.uid!==OWNER_UID){render();return;}
      const isCurrent=()=>generation===authGeneration&&state.user?.uid===user.uid;
      state.notifications=newIdeaNotifications(user.uid);
      state.baselineStatus='loading';state.planStatus='loading';
      render();
      loadCurrentPageData();
      const baselineWork=async()=>{
        try {
          let completed = null;
          let previous = null;
          let v2Error = null;
          try { completed = await getStoredBaseline('baseline-2026-v2'); }
          catch (err) { v2Error = err; }
          if (!completed) {
            try { previous = await getStoredBaseline('baseline-2026-v1'); }
            catch (err) {
              if (v2Error) throw v2Error;
              // Missing legacy access is nonfatal when v2 access works.
            }
          }
          if (!isCurrent()) return;
          state.legacyExists = Boolean(previous);
          state.upgradeRulesNeeded = Boolean(v2Error);
          state.pendingSeed = null;
          state.dataError = '';
          if (completed) {
            state.baseline = completed;
            state.baselineStatus = 'saved';
          } else if (previous) {
            state.baseline = previous;
            state.baselineStatus = 'saved-v1';
            if(['overview','baseline','platforms','comparison'].includes(state.view))state.view = 'baseline';
          } else if (v2Error) {
            state.baseline = INITIAL_BASELINE;
            state.baselineStatus = 'denied';
            state.dataError = 'قواعد Firestore تمنع قراءة المرجع الجديد. انشر firestore.rules المرفق ثم أعد تحميل الصفحة.';
          } else {
            state.baseline = INITIAL_BASELINE;
            state.baselineStatus = 'not-saved';
          }
        } catch(err) {
          if (!isCurrent()) return;
          state.baselineStatus = 'denied';
          state.dataError = 'تعذر الوصول إلى Firestore؛ تحقق من حسابك ونشر قواعد v2.';
          console.warn('Firestore access failed:', err.code || err.message);
        }
        if(!isCurrent())return;
        if(['overview','baseline','platforms','comparison','settings'].includes(state.view))render();
        else app.querySelector?.('.top-actions .dot')?.classList.toggle('solid-dot',state.baselineStatus==='saved');
      };
      const planWork=async()=>{
        try{
          const loaded=await loadPublishingPlan();
          if(!isCurrent())return;
          state.plan=loaded;
          state.planStatus=loaded?'saved':'missing';state.planError='';
          if(loaded&&state.view==='ideas'&&latestIdeaAssets)state.plan.assets=latestIdeaAssets.slice().sort((a,b)=>a.code.localeCompare(b.code));
        }catch(err){
          if(!isCurrent())return;
          state.plan=null;state.planStatus='denied';state.planError='تعذر قراءة خطة النشر. تحقق من نشر قواعد firestore.rules الجديدة.';
          console.warn('Publishing-plan access failed:',err.code||err.message);
        }
        if(!isCurrent())return;
        if(['overview','plan','tasks','ideas','archive','schedule','post','asset','bridge','proposals','publishing'].includes(state.view))render();
        if(state.plan&&state.view==='asset'&&state.selectedAssetCode){state.briefBaseline=readBriefDraft();void loadBriefTaskHistory(state.selectedAssetCode);}
      };
      void startIdeaWatch(user,generation);
      await Promise.all([baselineWork(),planWork()]);
    });
  } catch(err) {
    state.firebaseError=err.message||'Firebase module loading failed';state.ready=false;render();
  }
}

function readableAuthError(error) {
  switch (error?.code) {
    case 'auth/invalid-email': return 'صيغة البريد الإلكتروني غير صحيحة.';
    case 'auth/invalid-credential': return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
    case 'auth/user-disabled': return 'هذا الحساب معطل في Firebase Authentication.';
    case 'auth/too-many-requests': return 'تم تقييد محاولات تسجيل الدخول مؤقتًا. حاول لاحقًا.';
    case 'auth/network-request-failed': return 'حدثت مشكلة في الاتصال بالإنترنت.';
    case 'auth/operation-not-allowed': return 'تسجيل الدخول بالإيميل والباسورد غير مفعل في Firebase Authentication.';
    default: return 'تعذر تسجيل الدخول. راجع الحساب وإعدادات Firebase.';
  }
}

async function handleLogin(form) {
  if (!state.ready || state.signingIn) return;
  const email = form.querySelector('#email')?.value.trim();
  const password = form.querySelector('#password')?.value;
  if (!email || !password) return;
  state.signingIn = true;
  state.authError = '';
  const submit = form.querySelector('button[type="submit"]');
  if (submit) { submit.disabled = true; submit.textContent = 'جارٍ التحقق...'; }
  try { await loginWithEmail(email, password); }
  catch (err) {
    state.authError = readableAuthError(err);
    state.signingIn = false;
    render();
  }
  finally { state.signingIn = false; }
}

async function copyValue(textToCopy) {
  try { await navigator.clipboard.writeText(textToCopy); toast('تم النسخ إلى الحافظة'); }
  catch { toast('تعذر النسخ التلقائي. يمكنك تحديد النص ونسخه يدويًا.'); }
}
function downloadJson(data, file) {
  const payload = new Blob([JSON.stringify(data, null, 2)], { type:'application/json;charset=utf-8' });
  const url = URL.createObjectURL(payload);
  const a = document.createElement('a');
  a.href = url; a.download = file; document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
  toast('تم تجهيز ملف المرجع للتصدير');
}

async function saveBaseline() {
  if (!state.user || !isOwnerConfigured || state.user.uid !== OWNER_UID || state.storing || state.baselineStatus !== 'ready-to-save' || isLocalPreview) return;
  state.storing = true;
  state.baselineStatus = 'saving';
  render();
  try {
    if (!state.pendingSeed || !await isValidSeed(state.pendingSeed)) throw Error('Missing valid baseline data');
    await createStoredBaseline(state.pendingSeed, state.user.uid);
    const stored = await getStoredBaseline('baseline-2026-v2');
    if (!stored) throw Error('v2 was not found after creating');
    state.baseline = stored;
    state.baselineStatus = 'saved';
    state.pendingSeed = null;
    state.dataError = '';
    state.upgradeRulesNeeded = false;
    state.modal = null;
    toast('تم تثبيت مرجع المنصات الأربع في Firestore بنجاح');
  } catch(err) {
    console.warn('Save failed:', err.code || err.message);
    state.baselineStatus = 'ready-to-save';
    if (err.code === 'permission-denied') {
      state.dataError = 'رفض Firestore عملية إنشاء المرجع v2. انشر قواعد firestore.rules الجديدة ثم أعد المحاولة، ولا تحذف v1.';
      toast('قواعد Firestore ترفض إنشاء المرجع v2. راجع قواعد النسخة الجديدة.');
    } else {
      state.dataError = 'تعذر إتمام الحفظ. تحقق من اتصال Firebase، ولم نفقد الملف المستورد.';
      toast('تعذر إتمام الحفظ. الملف ما زال جاهزًا لإعادة المحاولة.');
    }
    state.modal = null;
  } finally { state.storing = false; render(); }
}


// Production plan import; the source file is user-selected and never fetched from the public site.
async function importPublishingPlan(){
  if(!state.pendingPlan||state.planSaving||!state.user||isLocalPreview)return;
  if(!validatePlanSeed(state.pendingPlan)){toast('فشل التحقق من بنية خطة النشر.');return;}
  state.planSaving=true;state.planError='';render();
  try{
    const saved=await createPublishingPlan(state.pendingPlan,state.user.uid);
    if(!saved||saved.assets.length!==48||saved.posts.length!==28)throw Error('Incomplete imported data');
    state.plan=saved;state.planStatus='saved';state.pendingPlan=null;
    toast('تم استيراد خطة النشر والبريفات والتكليفات في Firestore بنجاح.');
  }catch(err){
    console.warn('Plan import failed:',err.code||err.message);
    state.planError=err.message==='plan-already-exists'?
      'الخطة موجودة مسبقًا. حدّث الصفحة لقراءتها؛ الاستيراد لا يستبدل تكليفاتك الحالية.':
      'فشل حفظ الخطة. انشر قواعد Firestore المرفقة وتحقق من اتصال الشبكة ثم أعد المحاولة.';
    toast('تعذر حفظ خطة النشر. لم تتغير بيانات المرجع الأساسي.');
  }finally{state.planSaving=false;render();}
}
function downloadText(text,filename){
  const blob=new Blob(['\ufeff'+text],{type:'text/plain;charset=utf-8'});
  const url=URL.createObjectURL(blob);const link=document.createElement('a');
  link.href=url;link.download=filename;document.body.appendChild(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
  toast('تم تجهيز ملف التكليف للتحميل');
}
async function saveAssetEditor(form){
  if(!state.plan||state.planSaving||isLocalPreview)return;
  const code=form.elements.namedItem('assetCode')?.value;
  const codes=taskCodes(state.plan,code);
  const executor=form.elements.namedItem('executor')?.value;
  const status=form.elements.namedItem('status')?.value;
  const comments=form.elements.namedItem('comments')?.value ?? state.plan.assets.find(a=>a.code===taskCodes(state.plan,code)[0])?.comments ?? '';
  const dueDate=form.elements.namedItem('dueDate')?.value||'';
  if(!codes.length||ideaAssets(state.plan,code).some(a=>a.marketingTaskId||a.integrationRequestKey)||
     (executor!==''&&!PEOPLE.includes(executor))||!TASK_STATUSES.includes(status)||
     (dueDate&&!validISODate(dueDate))){toast('تحقق من معلومات التخطيط؛ لا يمكن تعديل تاسك تم ربطه.');return;}
  const changes={executor,status,comments,dueDate};
  state.planSaving=true;
  const submit=form.querySelector('button[type=submit]');if(submit){submit.disabled=true;submit.textContent='جارٍ الحفظ…';}
  try{
    if(codes.length>1)await updateManyAssets(codes,changes);
    else await updatePublishingAsset(code,changes);
    state.plan.assets=state.plan.assets.map(a=>codes.includes(a.code)?{...a,...changes}:a);
    toast('تم حفظ معلومات تخطيط الإنتاج داخل الاستراتيجية.');render();state.briefBaseline=readBriefDraft();
  }catch(err){toast('فشل حفظ معلومات التخطيط. راجع صلاحيات Firebase والاتصال.');console.warn(err);}
  finally{state.planSaving=false;if(submit){submit.disabled=false;submit.textContent='حفظ التخطيط داخل الاستراتيجية';}}
}
async function confirmSourceRequirements(form){
  if(!state.plan||state.planSaving||isLocalPreview||!state.user)return;
  const code=form.elements.namedItem('ideaCode')?.value||'';
  const assets=ideaAssets(state.plan,code);
  if(!assets.length||!assets.some(asset=>asset.requiresVerification||asset.sourceStatus==='موقوف')){
    toast('الفكرة لا تحتاج إلى اعتماد شروط إضافية.');return;
  }
  if(assets.some(asset=>asset.integrationRequestKey&&!asset.marketingTaskId)){
    toast('فيه طلب تكليف غير محسوم. تحقق من نتيجته أولًا.');return;
  }
  // Pre-flight: mirror Firestore rules validation on the full document state BEFORE write
  const allowedExecutors=['','محمود','بلال','عبدالله'];
  const allowedStatuses=['لم يبدأ','قيد التنفيذ','قيد المراجعة','مطلوب تعديل','قيد التعديل','معتمد','مرفوض'];
  const allowedReviewStatuses=['بانتظار المراجعة','مطلوب تعديل','معتمد','مرفوض'];
  for(const asset of assets){
    if(!allowedExecutors.includes(asset.executor??'')){toast(`تعذر الاعتماد: المنفذ «${asset.executor}» غير مقبول في القواعد (${asset.code}).`);return;}
    if(!allowedStatuses.includes(asset.status)){toast(`تعذر الاعتماد: حالة الإنتاج «${asset.status}» غير مقبولة في القواعد (${asset.code}).`);return;}
    if('reviewStatus' in asset && asset.reviewStatus!=null && !allowedReviewStatuses.includes(asset.reviewStatus)){toast(`تعذر الاعتماد: حالة المراجعة «${asset.reviewStatus}» غير مقبولة في القواعد (${asset.code}).`);return;}
  }
  if(!window.confirm('هل راجعت المعلومات والشروط الناقصة في بريف الفكرة وتأكدت من استيفائها؟ سيتم تسجيل الاعتماد باسمك، دون تغيير التكليفات السابقة.'))return;
  const at=new Date().toISOString();
  const rows=assets.map(asset=>({code:asset.code,changes:{
    requiresVerification:false,
    sourceStatus:asset.sourceStatus==='موقوف'?'تم التحقق':(asset.sourceStatus||''),
    sourceVerifiedAt:at,
    sourceVerifiedByUid:state.user.uid
  }}));
  state.planSaving=true;
  try{
    await updateReviewAssetRows(rows);
    const updates=new Map(rows.map(row=>[row.code,row.changes]));
    state.plan.assets=state.plan.assets.map(asset=>updates.has(asset.code)?{...asset,...updates.get(asset.code)}:asset);
    toast('تم اعتماد المعلومات والشروط. يمكنك الآن اعتماد الفكرة أو تجهيز تكليف جديد لو كانت معتمدة.');
    state.briefBaseline='';
  }catch(error){
    const fc=error?.code||'';const fm=error?.message||'';
    console.error('Verification save failed:',fc,fm,'\nassets:',JSON.stringify(assets.map(a=>({code:a.code,executor:a.executor,status:a.status,reviewStatus:a.reviewStatus,requiresVerification:a.requiresVerification,sourceStatus:a.sourceStatus}))));
    if(fc==='permission-denied')toast('تعذر حفظ الاعتماد: القواعد رفضت التحديث. راجع الكونسول لتفاصيل الأصول.');
    else toast(`تعذر حفظ اعتماد المعلومات (${fc||fm||'خطأ غير معروف'}).`);
  }
  finally{state.planSaving=true;render();if(state.view==='asset')state.briefBaseline=readBriefDraft();state.planSaving=false;}
}

async function saveIdeaReview(form,decision){
  if(decision==='اعتماد الشروط'){await confirmSourceRequirements(form);return;}
  if(!state.plan||state.planSaving||isLocalPreview)return;
  const code=form.elements.namedItem('ideaCode')?.value||'';
  const assets=ideaAssets(state.plan,code);
  if(!assets.length||!REVIEW_STATUSES.includes(decision)){toast('قرار المراجعة غير صالح.');return;}
  const reviewIdea=getIdea(state.plan,code);
  if(decision==='معتمد' && (reviewIdea?.requiresVerification || reviewIdea?.sourceStatus==='موقوف')){toast('هذه الفكرة موقوفة لحين اعتماد شروطها ومعلوماتها الأصلية.');return;}
  const current=ideaIsApproved(state.plan,code)?'معتمد':assets.every(a=>a.reviewStatus==='مرفوض')?'مرفوض':'بانتظار المراجعة';
  const restoring=decision==='بانتظار المراجعة';
  if(assets.some(a=>a.integrationRequestKey&&!a.marketingTaskId)){
    toast('فيه طلب تكليف غير محسوم. لازم نتحقق من حالته قبل تغيير مراجعة الفكرة علشان ما يتكررش التاسك.');return;
  }
  if(restoring && !['معتمد','مرفوض'].includes(current)){toast('الفكرة أصلًا بانتظار المراجعة.');return;}
  if(current==='مرفوض'&&!restoring){toast('استرجع الفكرة من الأرشيف أولًا ثم قرر اعتمادها.');return;}
  const hasLinked=assets.some(a=>Boolean(a.marketingTaskId));
  if(restoring && !window.confirm(hasLinked?
    'إعادة الفكرة للمراجعة؟ سيتم الاحتفاظ برقم التاسك الحالي في سجل التكليفات السابقة، ولن يتم حذفه أو تعديله داخل سيستم التسويق. عند إعادة اعتماد الفكرة تقدر تعمل تكليف جديد.':
    'إعادة الفكرة للمراجعة؟ سيظل البريف وسجل القرارات محفوظين.'))return;
  if(decision==='مرفوض'&&!window.confirm('رفض الفكرة ونقلها إلى أرشيف الأفكار؟ يمكنك استرجاعها للمراجعة في أي وقت.'))return;
  const time=new Date().toISOString();
  const rows=assets.map(asset=>{
    const history=[...(Array.isArray(asset.reviewHistory)?asset.reviewHistory:[]).slice(-49),{status:decision,at:time,reviewedByUid:state.user.uid}];
    const changes={reviewStatus:decision,reviewNotes:'',reviewedAt:restoring?null:time,reviewedByUid:restoring?'':state.user.uid,reviewHistory:history};
    if(decision!=='معتمد')Object.assign(changes,{creativeApprovedAt:null,approvedCarMode:'',approvedVehicles:[]});
    if(restoring){
      if(asset.marketingTaskId){
        const record={taskId:asset.marketingTaskId,taskNo:asset.marketingTaskNo||'',itemId:asset.marketingItemId||'',executorName:asset.marketingExecutorName||'',linkedAt:asset.marketingLinkedAt||'',dueDate:asset.dueDate||'',requestKey:asset.integrationRequestKey||'',archivedAt:time};
        changes.previousMarketingTasks=[...(Array.isArray(asset.previousMarketingTasks)?asset.previousMarketingTasks:[]).slice(-29),record];
      }
      Object.assign(changes,{marketingTaskId:'',marketingTaskNo:'',marketingItemId:'',marketingExecutorName:'',marketingLinkedAt:null,integrationRequestKey:'',integrationDraft:null});
    }
    return {code:asset.code,changes};
  });
  state.planSaving=true;
  try{
    await updateReviewAssetRows(rows);
    const updates=new Map(rows.map(row=>[row.code,row.changes]));
    state.plan.assets=state.plan.assets.map(a=>updates.has(a.code)?{...a,...updates.get(a.code)}:a);
    if(restoring){state.bridge.ideaCode='';toast(hasLinked?'تمت إعادة الفكرة للمراجعة وحفظ التاسك السابق في السجل.':'تمت إعادة الفكرة للمراجعة.');}
    else if(decision==='مرفوض'){state.view='archive';toast('تم حفظ الفكرة في الأرشيف.');}
    else toast('تم اعتماد الفكرة. يمكنك تجهيز التكليف.');
    state.briefBaseline='';
  }catch(error){console.warn('Review save failed:',error?.code||error?.message);toast('تعذر حفظ قرار المراجعة. تحقق من قواعد Firebase.');}
  finally{state.planSaving=false;render();if(state.view==='asset')state.briefBaseline=readBriefDraft();}
}

async function savePostEditor(form){
  if(!state.plan||state.planSaving||isLocalPreview)return;
  const post=state.plan.posts.find(p=>p.id===state.selectedPostId);if(!post)return;
  const val=n=>form.elements.namedItem(n)?.value||'';
  const ideaCode=val('ideaCode');const idea=getIdea(state.plan,ideaCode);
  const executor=val('executor');const status=val('status');
  const date=val('publicationDate');const time=val('time');
  const platforms=Object.keys(PLATFORMS).filter(k=>form.elements.namedItem('platform_'+k)?.checked);
  if(!idea||(executor&&!PEOPLE.includes(executor))||!POST_STATUSES.includes(status)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{2}:\d{2}$/.test(time)||!platforms.length){toast('اختر فكرة ومنصة وتاريخ نشر صالحين.');return;}
  if(!ideaIsApproved(state.plan,ideaCode)&&(!post||post.ideaCode!==ideaCode||['جاهز للنشر','منشور'].includes(status))){toast('الفكرة لم تُعتمد بعد. راجعها قبل تجهيز النشر أو تغيير الفكرة.');return;}
  const captionsByPlatform={},hashtagsByPlatform={};
  for(const key of Object.keys(PLATFORMS)){
    captionsByPlatform[key]=val('caption_'+key);
    hashtagsByPlatform[key]=val('hashtags_'+key);
  }
  const url=val('publishedUrl').trim();
  if(status==='منشور' && !/^https:\/\/[^\s]+$/.test(url)){toast('لحالة منشور، أضف رابط المنشور الصحيح أولًا.');return;}
  const changes={publicationDate:date,time,ideaCode,ideaTitle:idea.title,platforms,
    captionsByPlatform,hashtagsByPlatform,status,publishedUrl:url,notes:form.elements.namedItem('notes')?.value ?? post.notes ?? '',
    actualPublicationDate:post.actualPublicationDate||(status==='منشور'?new Date().toISOString().slice(0,10):null),
    story:{...post.story,frame1:val('storyFrame1'),frame2:val('storyFrame2')}
  };
  const codes=ideaIsLinked(state.plan,ideaCode)?[]:taskCodes(state.plan,ideaCode);
  state.planSaving=true;
  const submit=form.querySelector('button[type=submit]');if(submit){submit.disabled=true;submit.textContent='جارٍ الحفظ…';}
  try{
    await updatePostWithAssignment(post.id,changes,codes,executor);
    state.plan.posts=state.plan.posts.map(p=>p.id===post.id?{...p,...changes}:p);
    state.plan.assets=state.plan.assets.map(a=>codes.includes(a.code)?{...a,executor}:a);
    toast('تم حفظ فكرة اليوم والمنفذ والمنصات والكابشن في Firestore.');render();
  }catch(err){toast('تعذر حفظ النشر في Firestore. لم تُسجّل التعديلات.');console.warn(err);}
  finally{state.planSaving=false;if(submit){submit.disabled=false;submit.textContent='حفظ تعديلات النشر والتكليف';}}
}

// Preserve the single full-screen composer scroll area when its fields are re-rendered.
function renderManualIdeaAt(sectionSelector='') {
  const before=app.querySelector('#manual-idea-form');
  const offset=before?.scrollTop||0;
  render();
  const scroller=app.querySelector('#manual-idea-form');
  if(!scroller)return;
  if(sectionSelector){
    const target=scroller.querySelector(sectionSelector);
    if(target){
      scroller.scrollTop=Math.max(0,scroller.scrollTop+target.getBoundingClientRect().top-scroller.getBoundingClientRect().top-16);
      return;
    }
  }
  scroller.scrollTop=offset;
}

// Manual ideas use the same Firestore write path and review workflow as JSON ideas.
async function saveManualIdea(form) {
  if(!state.plan||state.planSaving||!state.user||isLocalPreview)return;
  const draft=readManualIdeaForm(form,state.manualIdeaDraft);
  state.manualIdeaDraft=draft;
  let idea;
  try { idea=prepareManualIdea(draft,state.plan,'MANUAL'+Date.now().toString(36).toUpperCase()); }
  catch(error){state.manualIdeaError=error?.message||'راجع بيانات الفكرة.';render();return;}
  state.planSaving=true;state.manualIdeaError='';render();
  try {
    state.plan=await importPublishingIdeas([idea]);
    state.manualIdeaDraft=null;state.ideaSourceTab='manual';state.ideaUsageFilter='all';state.ideaKind='all';
    state.ideaReviewFilter='بانتظار المراجعة';state.ideaSearch='';
    toast('تم حفظ الفكرة الجديدة في بنك الأفكار وإرسالها للمراجعة.');
  }catch(error){
    state.manualIdeaError=error?.message==='idea-already-exists'?'كود الفكرة موجود بالفعل. حاول الحفظ مرة أخرى.':
      'تعذر حفظ الفكرة في Firestore؛ لم تتغير الأفكار الأخرى. تحقق من الاتصال وصلاحيات المستخدم.';
  }finally {state.planSaving=false;render();}
}

// Reusable idea import: validate, preview, skip duplicates, then add only new assets.
async function saveIdeaBatch(){
  if(!state.pendingIdeaBatch||state.planSaving||!state.user||isLocalPreview)return;
  const pending=state.pendingIdeaBatch;
  const entries=pending.items.map(idea=>({...idea,reviewStatus:'بانتظار المراجعة',reviewNotes:'',reviewedAt:null,reviewedByUid:'',reviewHistory:[]}));
  if(!entries.length){toast('كل الأفكار مكررة؛ لا يوجد شيء جديد للحفظ.');return;}
  state.planSaving=true;state.ideaImportError='';render();
  try {
    const loaded=await importPublishingIdeas(entries);
    state.plan=loaded;state.pendingIdeaBatch=null;state.ideaImportOpen=false;
    state.ideaSourceTab='all';state.ideaUsageFilter='all';state.ideaKind='all';state.ideaReviewFilter='بانتظار المراجعة';state.ideaSearch='';
    toast(`تم حفظ ${entries.length} فكرة جديدة، وتخطي ${pending.duplicates.length} مكررة. لم تتغير المنشورات القديمة.`);
  }catch(error){
    console.warn('Idea batch import failed:',error?.code||error?.message);
    state.ideaImportError=error?.message==='idea-already-exists'?'ظهر كود مكرر أثناء الحفظ. حمّل الصفحة واستورد الدفعة مرة أخرى.':'تعذر حفظ الأفكار الجديدة؛ لم تتغير الأفكار السابقة. تحقق من قواعد Firestore والاتصال.';
    toast('فشل حفظ دفعة الأفكار الجديدة.');
  }finally{state.planSaving=false;render();}
}
// Explicit replacement never deletes Marketing tasks, old posts or history.
// A complete plan snapshot downloads before the Firestore write.
async function saveReplacementBatch(){
  if(!state.plan||!state.pendingIdeaBatch||state.planSaving||isLocalPreview)return;
  const confirmation=app.querySelector('#idea-replace-verify')?.value?.trim();
  if(confirmation!=='استبدال'){state.ideaImportError='اكتب كلمة استبدال للتأكيد.';render();return;}
  const entries=state.pendingIdeaBatch.items;
  if(!entries.length){toast('لا توجد أفكار جديدة صالحة للاستيراد.');return;}
  if(!window.confirm('سيتم إخفاء بنك الأفكار الحالي من العرض النشط، وإضافة الأفكار الجديدة. سيبقى سجل النشر وروابط التاسكات محفوظًا. هل تؤكد؟'))return;
  // All current assets, post schedules and historical task links are included.
  downloadJson(state.plan,'MZJ-Idea-Bank-FULL-BACKUP-'+nowInRiyadh()+'.json');
  state.planSaving=true;state.ideaImportError='';render();
  try{
    const loaded=await replacePublishingIdeas(entries,state.pendingIdeaBatch.batchId);
    state.plan=loaded;state.pendingIdeaBatch=null;state.ideaReplaceMode=false;state.ideaImportOpen=false;
    state.ideaSourceTab='all';state.ideaUsageFilter='all';state.ideaKind='all';state.ideaReviewFilter='بانتظار المراجعة';state.ideaSearch='';
    toast('تم استبدال بنك الأفكار النشط مع الاحتفاظ بالتاريخ والمنشورات والتكليفات القديمة.');
  }catch(error){
    console.warn('Idea bank replacement failed:',error?.code||error?.message);
    state.ideaImportError=error?.message==='pending-marketing-assignment'
      ? 'هناك تكليف تسويق معلق لم يحسم رقمه؛ استكمله قبل الاستبدال لتجنب فقد الربط.'
      : 'تعذر استبدال الأفكار. لم تتغير السجلات في حالة فشل المعاملة؛ تحقق من القواعد والأكواد.';
    toast('فشل استبدال بنك الأفكار.');
  }finally{state.planSaving=false;render();}
}
async function saveSchedule(form){
  if(!state.plan||state.planSaving||isLocalPreview)return;
  const value=name=>form.elements.namedItem(name)?.value||'';
  const ideaCode=value('ideaCode'),idea=getIdea(state.plan,ideaCode);
  const date=value('publicationDate'),time=value('time');
  const platforms=Object.keys(PLATFORMS).filter(key=>form.elements.namedItem('platform_'+key)?.checked);
  if(!idea||!ideaIsApproved(state.plan,ideaCode)|| !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T12:00:00Z`)) || !/^\d{2}:\d{2}$/.test(time) || !platforms.length){
    toast('اعتمد الفكرة أولًا، ثم اختر تاريخًا ووقتًا ومنصة للنشر.');return;
  }
  const id=`P${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2,6).toUpperCase()}`;
  const post={id,publicationDate:date,time,ideaCode,ideaTitle:idea.title,platforms,
    captionsByPlatform:{...(idea.captionsByPlatform||{})},hashtagsByPlatform:{...(idea.hashtagsByPlatform||{})},
    status:'مخطط',publishedUrl:'',notes:'',actualPublicationDate:null,
    story:{code:'',frame1:'',frame2:''}
  };
  state.planSaving=true;
  try {
    await createPublishingPost(post);
    state.plan.posts.push(post);state.calendarMonth=date.slice(0,7);state.calendarSelectedDate=date;
    state.plan.posts.sort((a,b)=>a.publicationDate.localeCompare(b.publicationDate)||a.id.localeCompare(b.id));
    state.view='plan';state.scheduleIdeaCode='';state.scheduleDate='';
    toast('تمت إضافة موعد النشر إلى التقويم بدون تنفيذ أي نشر تلقائي.');
  }catch(error){console.warn('Schedule creation failed:',error?.code||error?.message);toast('تعذر حفظ موعد النشر؛ لم تتغير المواعيد القديمة.');}
  finally{state.planSaving=false;render();}
}

async function submitBridgeApproval(form) {
  if (state.bridge.busy || isLocalPreview) return;
  rememberBridgeAssignmentForm(app.querySelector('#bridge-assign'));
  const currentCode=state.bridge.ideaCode;
  const selected=[...state.bridge.chosenStocks];
  state.bridge.busy=true;state.bridge.error='';
  try {
    // Persist the fully selected per-idea assignment configuration before
    // confirming its vehicles. Refresh or later return must restore every field.
    // An incomplete assignment may still be saved separately at any time.
    await persistBridgeAssignmentDraft(state);
    await approveBridgeIdea(state,form.elements.namedItem('carMode').value,selected);
    const outstanding=state.bridge.selectedCodes.find(code=>code!==currentCode &&
      taskCodes(state.plan,code).some(id=>!state.plan.assets.find(asset=>asset.code===id)?.creativeApprovedAt));
    if(outstanding) selectBridgeIdea(state,outstanding,false);
    toast(outstanding?'تم تأكيد السيارات. انتقل لتأكيد الفكرة التالية.':'اكتمل تأكيد السيارات. انتقل لإنشاء التاسك.');
    state.bridge.focusAfterSave=outstanding?'bridge-approved-ideas':'bridge-assign';
  } catch(error) {
    state.bridge.error=error?.message||'تعذر تأكيد السيارات. لم يتم إنشاء تاسك.';
  } finally {
    // Always render after removing busy, otherwise the form stays disabled forever.
    state.bridge.busy=false;
    render();
    const target=state.bridge.focusAfterSave;
    state.bridge.focusAfterSave='';
    if(target)document.getElementById(target)?.scrollIntoView({behavior:'smooth',block:'start'});
  }
}
app.addEventListener('input', event => {
  if(event.target?.closest?.('#bridge-assign'))refreshBridgeConfirmButton();
});

function rememberBridgeAssignmentForm(form) {
  if(!form)return;
  state.bridge.taskTypeId=form.elements.namedItem('taskTypeId')?.value||'';
  for(const section of form.querySelectorAll('[data-idea-code]')){
    const code=section.dataset.ideaCode;
    const rows=[...section.querySelectorAll('.bridge-assignee-row')];
    state.bridge.assignmentsByIdea[code]=rows.map((row,index)=>readAssignmentRow(form,code,index));
  }
  // Each idea owns its output sizes. Keep the active selections in memory when
  // switching between approved ideas; older formatIdsByKind remains readable.
  const code=state.bridge.ideaCode;
  // Strategy flow: agenda/campaign destination of the idea currently open.
  const placement=code?readPlacementForm(form,code,null):null;
  if(placement){
    if(placement.kind!=='agenda'&&placement.kind!=='campaign'){placement.draftId='';placement.name='';placement.date='';}
    state.bridge.placementsByIdea[code]=placement;
    if(placement.kind)state.bridge.lastPlacement={...placement};
  }
  if(code){
    state.bridge.formatIdsByIdea[code]=[...form.querySelectorAll('input[name="format_'+code+'"]:checked')].map(input=>input.value);
  }
}

async function submitBridgeAssignment(form) {
  if(state.bridge.busy||isLocalPreview)return;
  // All idea panels belong to this one form, including panels hidden behind tabs.
  // Native required validation cannot focus a hidden panel, so open the first
  // incomplete idea before attempting the existing central assignment validator.
  rememberBridgeAssignmentForm(form);
  const missingCode=state.bridge.selectedCodes.find(code=>{
    const rows=state.bridge.assignmentsByIdea[code]||[];
    return !rows.length||rows.some(row=>!validAssignmentRow(state.bridge,row));
  });
  if(missingCode){
    selectBridgeIdea(state,missingCode,false);
    state.bridge.error='حدد المنفذ وتاريخ التسليم المطلوب لكل فكرة قبل إنشاء التاسك (التاريخ اختياري لأحمد ناجي فقط).';
    render();return;
  }
  const missingPlacement=state.bridge.selectedCodes.find(code=>!state.bridge.placementsByIdea[code]?.kind);
  if(missingPlacement){
    selectBridgeIdea(state,missingPlacement,false);
    state.bridge.placementsByIdea[missingPlacement]=placementForIdea(state.bridge,missingPlacement);
    state.bridge.error='حدد في «نوع التاسك في التسويق» الأجندة أو الحملة (أو تاسك فقط) لهذه الفكرة ثم أعد الضغط على إنشاء التاسك.';
    render();return;
  }
  state.bridge.busy=true;state.bridge.error='';
  try {
    const savedDraftId=state.bridge.currentDraftId;
    const result=await assignBridgeIdea(state,form);
    toast('تم إنشاء تاسك '+result.taskNo+' وربطه بالأفكار المختارة.');
    resetBridgeAssignment(state);
    if(savedDraftId){try{await deleteAssignmentDraft(savedDraftId);await refreshBridgeSavedDrafts(state.bridge);}
      catch(error){console.warn('The task was created, but its completed draft could not be cleaned:',error?.message||error);}}

    state.bridge.lastCreatedTask={name:result.taskNo,title:result.name||'',id:result.id};
  } catch(error) {
    state.bridge.error=error?.message||'تعذر إنشاء التاسك. لم تتم إعادة المحاولة تلقائيًا لمنع التكرار.';
  } finally {
    state.bridge.busy=false;render();
    if(state.bridge.error)document.getElementById('bridge-error')?.scrollIntoView({behavior:'smooth',block:'center'});
  }
}

app.addEventListener('submit', event => {
  if(event.target.id==='pub-idea-form' && state.view==='publishing'){
    event.preventDefault();
    const title=String(event.target.elements.namedItem('ideaTitle')?.value||'');
    if(state.publishing.ideaEditor)state.publishing.ideaEditor.title=title;
    void (async()=>{
      const success=await savePublicationIdeaEditor(state.publishing,title);
      render();if(success)toast('تم حفظ اسم الفكرة في الاستراتيجية لكل منشورات المطلوب');
    })();
    render();return;
  }
  if(event.target.id==='pub-copy-form' && state.view==='publishing'){
    event.preventDefault();
    const form=event.target;
    const caption=form.elements.namedItem('caption')?.value??'';
    const hashtags=form.elements.namedItem('hashtags')?.value??'';
    if(state.publishing.copyEditor){
      state.publishing.copyEditor.caption=caption;
      state.publishing.copyEditor.hashtags=hashtags;
    }
    void (async()=>{
      const success=await savePublicationCopyEditor(state.publishing,caption,hashtags);
      render();
      if(success)toast('تم حفظ الكابشن والهاشتاج في الاستراتيجية');
    })();
    render();return;
  }
  if(event.target.id==='login-form'){
    event.preventDefault();handleLogin(event.target);return;
  }
  if(event.target.id==='asset-editor'){
    event.preventDefault();saveAssetEditor(event.target);return;
  }
  if(event.target.id==='idea-review-form'){
    event.preventDefault();void saveIdeaReview(event.target,event.submitter?.value||'');return;
  }
  if(event.target.id==='manual-idea-form'){event.preventDefault();void saveManualIdea(event.target);return;}
  if(event.target.id==='bridge-approval'){
    event.preventDefault();void submitBridgeApproval(event.target);return;
  }
  if(event.target.id==='bridge-assign'){
    event.preventDefault();void submitBridgeAssignment(event.target);return;
  }
  if(event.target.id==='post-editor'){
    event.preventDefault();savePostEditor(event.target);return;
  }
  if(event.target.id==='inspiration-form'){
    event.preventDefault();
    const form=event.target;
    const text=form.elements.namedItem('text')?.value?.trim()||'';
    if(!text){toast('اكتب الفكرة أو الموضوع المطلوب.');return;}
    const checked=name=>[...form.querySelectorAll(`input[name="${name}"]:checked`)].map(x=>x.value);
    const request={count:Number(form.elements.namedItem('count')?.value)||3,kinds:checked('kinds'),categories:checked('cats'),notes:[form.elements.namedItem('nopeople')?.checked?'بدون ممثلين أو أشخاص حقيقيين: الأفكار تعتمد على السيارة والمعرض والتصميم والنصوص والموشن جرافيك ومشاهد ذكاء اصطناعي بدون أشخاص مميزين.':'',form.elements.namedItem('notes')?.value||''].filter(Boolean).join(' | ')};
    if(!request.kinds.length){toast('اختر النوع: صور أو فيديو أو الاثنين.');return;}
    state.inspirations.saving=true;render();
    createInspiration({type:'other',text,tags:[],request}).then(item=>{
      if(!state.inspirations.items.some(row=>row.id===item.id))state.inspirations.items.unshift(item);
      Object.assign(state.inspirations,{formOpen:false,formText:'',formNotes:'',formNoPeople:false,formCount:3,formKinds:['image','video'],formCats:[]});
      toast('تم حفظ طلب الأفكار. اطلب من Claude التوليد من الملهمات الجديدة.');
    }).catch(err=>{toast(err?.message||'تعذر الحفظ');})
    .finally(()=>{state.inspirations.saving=false;render();});
    return;
  }
  if(event.target.id==='schedule-editor'){
    event.preventDefault();void saveSchedule(event.target);return;
  }
});

app.addEventListener('input', event => {
  if(event.target?.id !== 'bridge-stock-search')return;
  state.bridge.stockSearch=event.target.value;
  const results=document.getElementById('bridge-cars');
  if(results)results.innerHTML=renderStockOptions(state.bridge) || '<p class="bridge-search-empty">لا توجد سيارات مطابقة للبحث.</p>';
});

app.addEventListener('change', async event => {
  if(state.view!=='publishing')return;
  if(event.target?.id==='pub-agenda-select'){
    resetPublicationMedia(state.publishing);
    state.publishing.platform='all';state.publishing.status='all';state.publishing.search='';
    await loadPublicationAgenda(state.publishing,event.target.value);
    render();
  }
  if(event.target?.id==='pub-platform'){
    state.publishing.platform=event.target.value;render();
  }
  if(event.target?.id==='pub-status'){
    state.publishing.status=event.target.value;render();
  }
});
app.addEventListener('input', event => {
  if(event.target?.closest?.('#inspiration-form')){if(event.target.name==='text')state.inspirations.formText=event.target.value;if(event.target.name==='notes')state.inspirations.formNotes=event.target.value;}
  if(event.target?.dataset?.knKey){state.knowledge.drafts[event.target.dataset.knKey]=event.target.value;return;}
  if(state.view==='publishing' && event.target?.id==='pub-search'){
    state.publishing.search=event.target.value;
    // Preserve focus and caret while filtering. A full re-render would lose both.
    const pos=event.target.selectionStart;
    render();
    const next=app.querySelector('#pub-search');
    if(next){next.focus();try{next.setSelectionRange(pos,pos);}catch{}}
  }
});
app.addEventListener('change', async event => {
  if(event.target.id==='calendar-month'){
    if(/^\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value)){state.calendarMonth=event.target.value;state.calendarSelectedDate='';render();}return;
  }
  if(event.target.id==='calendar-platform'){state.calendarPlatform=event.target.value;render();return;}
  if(event.target.id==='calendar-executor'){state.calendarExecutor=event.target.value;render();return;}
  if(event.target.id==='calendar-media'){state.calendarMedia=event.target.value;render();return;}
  if(event.target.id==='calendar-status'){state.calendarStatus=event.target.value;render();return;}
  if(event.target.id==='idea-import-executor'){state.importExecutor=event.target.value;return;}
  if(event.target.id==='idea-import-file'){
    const file=event.target.files?.[0];if(!file)return;
    if(file.size>1_800_000){state.ideaImportError='الحد الأقصى لملف الأفكار 1.8 ميجابايت.';render();return;}
    try{
      const raw=JSON.parse(await file.text());
      state.pendingIdeaBatch=prepareIdeaBatch(raw,state.plan,{replace:state.ideaReplaceMode});
      state.ideaImportError='';
      toast(`تمت معاينة ${state.pendingIdeaBatch.items.length} فكرة جديدة، وتخطي ${state.pendingIdeaBatch.duplicates.length} مكررة.`);
    }catch(err){state.pendingIdeaBatch=null;state.ideaImportError=err?.message||'ملف JSON غير صالح. استخدم النموذج المعتمد.';}
    render();return;
  }

  if(event.target.dataset?.knKey){state.knowledge.drafts[event.target.dataset.knKey]=event.target.value;return;}
  if(event.target.id==='ins-type-filter'){state.inspirations.typeFilter=event.target.value;render();return;}
  if(event.target.name==='text'&&event.target.closest('#inspiration-form')){state.inspirations.formText=event.target.value;return;}
  if(event.target.closest('#inspiration-form')){const f=state.inspirations,n=event.target.name;
    if(n==='count'){f.formCount=Number(event.target.value)||3;return;}
    if(n==='notes'){f.formNotes=event.target.value;return;}
    if(n==='nopeople'){f.formNoPeople=event.target.checked;return;}
    if(n==='kinds'||n==='cats'){const key=n==='kinds'?'formKinds':'formCats';const list=new Set(f[key]);event.target.checked?list.add(event.target.value):list.delete(event.target.value);f[key]=[...list];return;}}
  if(event.target.name==='type'&&event.target.closest('#inspiration-form')){state.inspirations.formType=event.target.value;return;}
  if(event.target.name==='tags'&&event.target.closest('#inspiration-form')){state.inspirations.formTags=event.target.value;return;}
  if(event.target.id==='agenda-product-search'){state.agenda.search=event.target.value;return;}
  if(event.target.id==='agenda-name'){state.agenda.name=event.target.value;return;}
  if(event.target.id==='agenda-start'){state.agenda.start=event.target.value;state.agenda.generated=false;render();return;}
  if(event.target.id==='agenda-days'){state.agenda.days=Number(event.target.value);state.agenda.generated=false;render();return;}
  if(event.target.matches?.('input[name="agenda-platform"]')){
    state.agenda.platformIds=[...app.querySelectorAll('input[name="agenda-platform"]:checked')].map(x=>x.value);
    state.agenda.generated=false;render();return;
  }
  if(event.target.matches?.('input[name^="agenda-date-"]')){
    const index=Number(event.target.name.slice('agenda-date-'.length));
    if(state.agenda.entries[index])state.agenda.entries[index].date=event.target.value;
    return;
  }
  if(event.target.matches?.('input[name^="agenda-format-"]')){
    const index=Number(event.target.name.slice('agenda-format-'.length));
    const row=state.agenda.entries[index],p=strategyProducts(state).find(x=>x.productId===row?.productId);
    if(!row||!p)return;
    const selected=[...app.querySelectorAll('input[name="agenda-format-'+index+'"]:checked')].map(x=>x.value);
    const map=new Map();
    for(const format of availableFormats(p).filter(x=>selected.includes(x.id))){
      if(!map.has(format.platformId))map.set(format.platformId,{platformId:format.platformId,postTypes:[]});
      map.get(format.platformId).postTypes.push({postTypeId:format.id,budget:0});
    }
    row.platforms=[...map.values()];return;
  }
  if(event.target.id==='bridge-category'){selectBridgeCategory(state,event.target.value);render();return;}
  if(event.target.id==='bridge-idea-search'){state.bridge.ideaSearch=event.target.value;return;}
  if(event.target.closest?.('#bridge-assign')){
    rememberBridgeAssignmentForm(event.target.closest('#bridge-assign'));
    refreshBridgeConfirmButton();
    if(event.target.matches?.('select[name^="assignee_"]'))render();
    if(event.target.matches?.('select[data-placement]'))render();
    return;
  }
  if(event.target.closest?.('#manual-idea-form')&&event.target.name==='kind'){
    state.manualIdeaDraft=readManualIdeaForm(event.target.form,state.manualIdeaDraft);
    state.manualIdeaDraft.kind=event.target.value;
    state.manualIdeaError='';renderManualIdeaAt();return;
  }
  if(event.target.matches?.('input[name="bridge-select-idea"]')){rememberBridgeAssignmentForm(app.querySelector('#bridge-assign'));const _sb=app.querySelector('.bridge-approved-list');const _st=_sb?.scrollTop||0;try{toggleBridgeIdea(state,event.target.value,event.target.checked);if(event.target.checked)selectBridgeIdea(state,event.target.value,false);render();const _sb2=app.querySelector('.bridge-approved-list');if(_sb2)_sb2.scrollTop=_st;}catch(err){toast(err.message);}return;}
  if(event.target.id==='bridge-idea'){selectBridgeIdea(state,event.target.value,false);render();return;}
  if(event.target.id==='bridge-mode'){rememberBridgeAssignmentForm(app.querySelector('#bridge-assign'));state.bridge.mode=event.target.value;state.bridge.chosenStocks=[];render();return;}
  if(event.target.matches?.('input[name="cars"]')){
    const value=event.target.value;
    if(event.target.checked){if(!state.bridge.chosenStocks.includes(value))state.bridge.chosenStocks.push(value);}
    else{state.bridge.chosenStocks=state.bridge.chosenStocks.filter(v=>v!==value);}
    const summary=document.querySelector('.bridge-stock-summary strong');
    if(summary)summary.textContent=String(state.bridge.chosenStocks.length);
    refreshBridgeConfirmButton();
    return;
  }
  if(event.target.id==='publishing-plan-file'){
    const file=event.target.files?.[0]; if(!file)return;
    if(file.size>950_000){toast('ملف JSON أكبر من الحد المدعوم.');return;}
    try {
      const plan=JSON.parse(await file.text());
      if(!validatePlanSeed(plan))throw Error('invalid schema');
      state.pendingPlan=plan;state.planError='';render();
      toast('تمت قراءة خطة الشهر. راجع الملخص ثم اضغط تأكيد الاستيراد.');
    }catch(err){state.pendingPlan=null;state.planError='ملف غير صالح أو غير متوافق مع خطة الشهر. اختر ملف الاستيراد الأصلي.';render();}
    return;
  }
  if(event.target.id==='task-person'){state.taskPerson=event.target.value;render();return;}
  if(event.target.id==='task-week'){state.taskWeek=Number(event.target.value)||0;render();return;}
  if(event.target.id==='idea-kind'){state.ideaKind=event.target.value;render();return;}
  if(event.target.id==='idea-category'){state.ideaCategoryFilter=event.target.value;render();return;}
  if(event.target.id==='idea-review-filter'){state.ideaReviewFilter=event.target.value;render();return;}
  if(event.target.id==='post-idea-select'){
    const target=getIdea(state.plan,event.target.value); if(!target)return;
    const form=event.target.form;
    for(const key of Object.keys(PLATFORMS)){
      const box=form.elements.namedItem('platform_'+key);
      const caption=form.elements.namedItem('caption_'+key);
      const hashtags=form.elements.namedItem('hashtags_'+key);
      if(box)box.checked=(target.platforms||[]).includes(key);
      if(caption)caption.value=target.captionsByPlatform?.[key]||'';
      if(hashtags)hashtags.value=target.hashtagsByPlatform?.[key]||'';
    }
    toast('تم تحميل نصوص الفكرة المختارة إلى الحقول؛ اضغط حفظ لتثبيت التغيير.');return;
  }
  if (event.target.id !== 'baseline-file') return;
  const file = event.target.files?.[0];
  if (!file) return;
  if (file.size > 256_000) { toast('حجم ملف المرجع أكبر من المسموح.'); return; }
  try {
    const data = JSON.parse(await file.text());
    if (!await isValidSeed(data)) { toast('ملف المرجع غير صحيح أو يختلف عن الإصدار الذي تمت مراجعته.'); return; }
    state.pendingSeed = data;
    state.dataError = '';
    state.baseline = data;
    state.baselineStatus = 'ready-to-save';
    state.view = 'baseline';
    render();
    toast('تم استيراد المرجع للمراجعة، ولم يُحفظ في Firebase بعد.');
  } catch(err) { toast('تعذر قراءة ملف JSON. تأكد من اختيار الملف الأصلي.'); }
});

function readBriefDraft(){
  return JSON.stringify([...app.querySelectorAll('#idea-review-form [name], #asset-editor [name]')].map(field=>[field.name,field.type==='checkbox'?field.checked:field.value]));
}
function canLeaveBrief(){
  return state.view!=='asset'||!state.briefBaseline||readBriefDraft()===state.briefBaseline||window.confirm('فيه تغييرات في البريف لسه ما اتحفظتش. ترجع من غير حفظ؟');
}
async function loadBriefTaskHistory(code){
  if((typeof isLocalPreview !== 'undefined' && isLocalPreview)||!code||!state.bridge?.historyLoading||state.bridge.historyLoading[code])return;
  await fetchBridgeIdeaAssignments(state,code);
  if(state.view==='asset'&&state.selectedAssetCode===code){const y=window.scrollY;render();window.scrollTo({top:y,behavior:'instant'});}
}
function refreshBridgeConfirmButton(){
  if(state.view!=='bridge'||!state.bridge.ideaCode)return;
  const form=app.querySelector('#bridge-assign');if(form)rememberBridgeAssignmentForm(form);
  const missing=bridgeIdeaMissing(state,state.bridge.ideaCode);
  const button=app.querySelector('#bridge-approval .bridge-confirm');
  if(button)button.disabled=Boolean(state.bridge.busy||missing.length||state.plan?.assets.some(asset=>asset.code===state.bridge.ideaCode && asset.integrationDraft?.pending));
  const submit=form?.querySelector('.bridge-submit');
  if(submit)submit.disabled=Boolean(state.bridge.busy||!bridgeAssignmentReady(state));
  const pdfButton=form?.querySelector('.bridge-pdf-export');
  if(pdfButton)pdfButton.disabled=Boolean(state.bridge.busy||state.bridge.pdfExporting||!bridgeAssignmentReady(state));
  const message=app.querySelector('#bridge-completion-hint');
  if(message){message.textContent=missing.length?'أكمل المطلوب لتفعيل الحفظ: '+missing.join(' · '):'اكتملت بيانات هذه الفكرة. يمكنك تأكيد السيارات الآن.';
    message.classList.toggle('is-missing',missing.length>0);message.classList.toggle('is-ready',!missing.length);}
}
function openBrief(code){
  const previous=state.view;
  if(previous!=='asset'){state.briefReturnView=previous;state.briefReturnScrollY=window.scrollY||0;}
  if(state.notifications?.unread?.has(code))readIdeaNotification(state.notifications,code);
  state.selectedAssetCode=code;
  state.view='asset';render();state.briefBaseline=readBriefDraft();
  void loadBriefTaskHistory(code);
  window.scrollTo({top:0,behavior:'instant'});
}
app.addEventListener('click', async event => {
  const nav = event.target.closest('[data-nav]');
  if(nav){
    if(!canLeaveBrief())return;
    state.briefBaseline='';
    if(state.view==='publishing'&&nav.dataset.nav!=='publishing')resetPublicationMedia(state.publishing);
    state.view=nav.dataset.nav;state.mobileNav=false;state.modal=null;state.notifications.open=false;
    if(state.view==='ideas'&&state.plan&&latestIdeaAssets&&!state.planSaving)state.plan.assets=latestIdeaAssets.slice().sort((a,b)=>a.code.localeCompare(b.code));
    render();loadCurrentPageData();
    window.scrollTo({top:0,behavior:'instant'});return;
  }
  const control = event.target.closest('[data-action]');
  // Only the new publishing screen handles these actions. All prior flows remain intact.
  if(control?.dataset.action?.startsWith('pub-')){
    const action=control.dataset.action;
    const pub=state.publishing;
    if(action==='pub-open-agenda'){
      resetPublicationMedia(pub);
      pub.search='';pub.platform='all';pub.status='all';
      await loadPublicationAgenda(pub,control.dataset.agenda||'');
      render();window.scrollTo({top:0,behavior:'instant'});return;
    }
    if(action==='pub-delete-ask'){
      if(openPublicationDeleteConfirmation(pub,control.dataset.agenda||''))render();
      return;
    }
    if(action==='pub-delete-close'){
      if(control.classList.contains('pub-native-dialog')&&event.target.closest('.pub-modal'))return;
      if(closePublicationDeleteConfirmation(pub))render();return;
    }
    if(action==='pub-delete-confirm'){
      const pending=deletePublicationAgenda(pub);
      render();
      const deleted=await pending;
      render();
      if(deleted){toast('تم حذف نسخة الأجندة من النشر في الاستراتيجية فقط');window.scrollTo({top:0,behavior:'instant'});}
      return;
    }
    if(action==='pub-back'){
      closePublicationAgenda(pub);render();window.scrollTo({top:0,behavior:'instant'});return;
    }
    if(action==='pub-files-open'){
      pub.fileListEntryId=control.dataset.entry||'';render();return;
    }
    if(action==='pub-files-close'){
      if(control.classList.contains('pub-native-dialog')&&event.target.closest('.pub-modal'))return;
      pub.fileListEntryId='';render();return;
    }
    if(action==='pub-close-media'){
      // An overlay click should close only when it is outside the dialog.
      if(event.target.closest('.pub-modal') && control.classList.contains('pub-native-dialog'))return;
      resetPublicationMedia(pub);render();return;
    }
    if(action==='pub-idea-open'){
      if(openPublicationIdeaEditor(pub,control.dataset.entry||''))render();
      return;
    }
    if(action==='pub-idea-close'){
      if(pub.ideaEditor?.saving)return;
      if(control.classList.contains('pub-native-dialog')&&event.target.closest('.pub-modal'))return;
      closePublicationIdeaEditor(pub);render();return;
    }
    if(action==='pub-copy-open'){
      if(openPublicationCopyEditor(pub,control.dataset.entry||''))render();
      return;
    }
    if(action==='pub-copy-close'){
      if(pub.copyEditor?.saving)return;
      if(control.classList.contains('pub-native-dialog')&&event.target.closest('.pub-modal'))return;
      closePublicationCopyEditor(pub);render();return;
    }
    if(action==='pub-reload'){
      await loadPublicationAgendas(pub);render();return;
    }
    if(action==='pub-refresh'){
      await refreshPublicationAgenda(pub);render();return;
    }
    if(action==='pub-copy'){
      const row=publicationEntry(pub,control.dataset.entry||'');
      if(!row)return;
      try{await navigator.clipboard.writeText([row.caption,row.hashtags].filter(Boolean).join('\n\n'));toast('تم نسخ الكابشن والهاشتاج');}
      catch{toast('تعذر النسخ؛ انسخ النص يدويًا من الجدول');}
      return;
    }
    if(['pub-preview','pub-download','pub-use'].includes(action)){
      const entryId=control.dataset.entry||'',fileId=control.dataset.file||'';
      if(action==='pub-preview'){
        pub.fileListEntryId='';
        void previewPublicationMedia(pub,entryId,fileId).then(render).catch(err=>{pub.mediaError=err.message;render();});render();return;
      }
      try{const msg=await downloadPublicationMedia(pub,entryId,fileId,action==='pub-use');toast(msg);}
      catch(err){toast(err.message||'تعذر تنزيل الملف النهائي');}
      render();return;
    }
  }
  if(control?.dataset.action==='bridge-pdf-options-open'){
    app.querySelector('#bridge-pdf-options')?.showModal();return;
  }
  if(control?.dataset.action==='bridge-pdf-options-close'){
    app.querySelector('#bridge-pdf-options')?.close();return;
  }
  if(control?.dataset.action==='bridge-pdf-options-save'){
    const dialog=app.querySelector('#bridge-pdf-options');if(!dialog)return;
    try{
      const data=Object.fromEntries(['title','season','seasonFrom','seasonTo','campaignEnd'].map(key=>[key,dialog.querySelector('#bridge-pdf-'+key)?.value||'']));
      state.bridge.pdfReportMeta=validateAssignmentPdfMeta(data);
      dialog.close();toast('تم حفظ بيانات التقرير للتصدير فقط.');
    }catch(error){toast(error.message||'راجع بيانات التقرير.');}
    return;
  }
  if(control?.dataset.action==='bridge-export-pdf'){
    if(state.bridge.pdfExporting||state.bridge.busy)return;
    const form=app.querySelector('#bridge-assign');if(!form)return;
    try{
      rememberBridgeAssignmentForm(form);
      const report=collectAssignmentPdfReport(state,form);
      state.bridge.pdfExporting=true;control.disabled=true;
      await downloadAssignmentPdf(report);toast('تم تجهيز ملف PDF للتنزيل.');
    }catch(error){toast(error?.message||'تعذر تصدير ملف PDF.');}
    finally{state.bridge.pdfExporting=false;refreshBridgeConfirmButton();}
    return;
  }
  if(control?.dataset.action==='bridge-export-drafts-pdf'){
    if(state.bridge.pdfExporting||state.bridge.busy)return;
    try{
      const report=collectDraftsPdfReport(state,state.bridge.savedDrafts);
      state.bridge.pdfExporting=true;control.disabled=true;
      await downloadAssignmentPdf(report);toast('تم تجهيز ملف PDF واحد لكل المسودات.');
    }catch(error){toast(error?.message||'تعذر تصدير ملف PDF.');}
    finally{state.bridge.pdfExporting=false;control.disabled=false;}
    return;
  }
  if(control?.dataset.action==='bridge-show-history-task'){
    state.bridge.expandedTaskId=state.bridge.expandedTaskId===control.dataset.task?'':control.dataset.task||'';
    const y=window.scrollY;render();window.scrollTo({top:y,behavior:'instant'});return;
  }
  if(control?.dataset.action==='bridge-open-drafts'){
    rememberBridgeAssignmentForm(app.querySelector('#bridge-assign'));
    state.bridge.draftsOpen=!state.bridge.draftsOpen;render();return;
  }
  if(control?.dataset.action==='bridge-save-draft'){
    rememberBridgeAssignmentForm(app.querySelector('#bridge-assign'));
    if(state.bridge.draftSaving)return;
    state.bridge.draftSaving=true;render();
    try{await persistBridgeAssignmentDraft(state);toast('تم حفظ مسودة التكليف في Firestore. تقدر تستكملها في أي وقت.');}
    catch(error){state.bridge.error=String(error?.message||error);}
    finally{state.bridge.draftSaving=false;render();}
    return;
  }
  if(control?.dataset.action==='bridge-resume-draft'){
    if(state.bridge.selectedCodes.length&&!window.confirm('استكمال هذه المسودة سيستبدل الاختيارات غير المحفوظة حاليًا. هل تريد المتابعة؟'))return;
    try{resumeBridgeAssignmentDraft(state,control.dataset.draft||'');render();toast('تم استعادة مسودة التكليف.');}
    catch(error){state.bridge.error=String(error?.message||error);render();}return;
  }
  if(control?.dataset.action==='idea-release-usage'){
    const code=control.dataset.id||'',assets=state.plan?ideaAssets(state.plan,code):[];
    if(!assets.length||state.planSaving||isLocalPreview)return;
    if(assets.some(a=>a.integrationRequestKey&&!a.marketingTaskId)){toast('فيه طلب تكليف غير محسوم. تحقق منه أولًا.');return;}
    if(!window.confirm('إتاحة الفكرة للاستخدام من جديد؟ سيتم فك ارتباطها بالتاسك السابق وتظهر «غير مستخدمة» في الاستراتيجية والتسويق والمدير. التاسك نفسه في التسويق لا يتأثر، ويُحفظ رقمه في سجل المراجعات.'))return;
    const time=new Date().toISOString();
    const rows=assets.map(a=>({code:a.code,changes:usageReleaseChanges(a,time,state.user.uid)}));
    state.planSaving=true;
    try{
      await updateReviewAssetRows(rows);
      const updates=new Map(rows.map(r=>[r.code,r.changes]));
      state.plan.assets=state.plan.assets.map(a=>updates.has(a.code)?{...a,...updates.get(a.code)}:a);
      toast('أصبحت الفكرة غير مستخدمة ويمكن استخدامها من جديد.');
    }catch(error){console.warn('Release usage failed:',error?.code||error?.message);toast('تعذر حفظ إتاحة الفكرة. تحقق من قواعد Firebase.');}
    finally{state.planSaving=false;render();}return;
  }
  if(control?.dataset.action==='idea-delete'){
    const code=control.dataset.id||'',assets=state.plan?ideaAssets(state.plan,code):[];
    if(!assets.length||state.planSaving||isLocalPreview)return;
    const title=getIdea(state.plan,code)?.title||code;
    if(!window.confirm(`مسح الفكرة نهائيًا؟\n${title} (${code})\nلا يمكن التراجع. التاسكات في سيستم التسويق لا تتأثر.`))return;
    state.planSaving=true;
    try{
      const result=await deleteIdeaPermanently(assets.map(a=>a.code));
      if(result.protected?.length&&!result.deleted?.length){toast('لا يمكن مسح هذه الفكرة من هنا لأنها ليست من أفكار Claude.');}
      else{
        const gone=new Set(result.deleted||[]);
        state.plan.assets=state.plan.assets.filter(a=>!gone.has(a.code));
        state.view='ideas';state.bridge.ideaCode='';
        toast('تم مسح الفكرة نهائيًا.');
      }
    }catch(error){toast(String(error?.message||'تعذر مسح الفكرة.'));}
    finally{state.planSaving=false;render();}return;
  }
  if(control?.dataset.action==='bridge-delete-saved-draft'){
    if(!window.confirm('حذف مسودة التكليف المحفوظة؟ لن يتم حذف التكليفات التي أُنشئت بالفعل.'))return;
    state.bridge.draftSaving=true;render();
    try{await discardBridgeAssignmentDraft(state,control.dataset.draft||'');toast('تم حذف مسودة التكليف.');}
    catch(error){state.bridge.error=String(error?.message||error);}
    finally{state.bridge.draftSaving=false;render();}return;
  }
  if(control?.dataset.action==='bridge-reload'){state.bridge.error='';void reloadBridge(state.bridge).then(render);return;}
  if(control?.dataset.action==='bridge-check-task'){void checkBridgeTask(state).then(()=>{toast('\u062a\u0645 \u062a\u062d\u062f\u064a\u062b \u062d\u0627\u0644\u0629 \u0627\u0644\u062a\u0643\u0644\u064a\u0641');render()}).catch(error=>toast(error.message||'\u062a\u0639\u0630\u0631 \u062a\u062d\u062f\u064a\u062b \u0627\u0644\u062d\u0627\u0644\u0629'));return;}
  if(control?.dataset.action==='bridge-stock-filter'){state.bridge.stockSearch=document.getElementById('bridge-stock-search')?.value||'';render();return;}
  if(control?.dataset.action==='bridge-open-asset'){selectBridgeIdea(state,control.dataset.id||'');state.view='bridge';state.mobileNav=false;render();if(!state.bridge.stock.length)void reloadBridge(state.bridge).then(render);return;}
  if (!control) return;
  const action = control.dataset.action;
  if(action==='notice-toggle'){state.notifications.open=!state.notifications.open;updateNotificationPanel();return;}
  if(action==='notice-read-all'){readIdeaNotification(state.notifications);updateNotificationPanel();updateIdeaViewFromSnapshot();return;}
  if(action==='notice-open-idea'){
    const code=control.dataset.id, idea=state.notifications.ideas.get(code);
    if(!state.plan||state.planSaving||state.bridge.busy){toast('انتظر اكتمال تحميل البيانات أو الحفظ الحالي.');return;}
    if(!idea||!canLeaveBrief())return;
    const existing=state.plan.assets.findIndex(row=>row.code===code);
    if(existing<0)state.plan.assets.push(idea);else state.plan.assets[existing]=idea;
    readIdeaNotification(state.notifications,code);state.notifications.open=false;
    openBrief(code);return;
  }
  if (action === 'theme-preview') {
    if (state.view === 'settings' && window.MZJTheme?.preview(control.dataset.theme || '')) render();
    return;
  }
  if (action === 'theme-apply') {
    if (state.view === 'settings' && window.MZJTheme?.apply(control.dataset.theme || '')) {
      render(); toast('تم تطبيق التصميم.');
    }
    return;
  }
  if (action === 'theme-cancel') {
    window.MZJTheme?.cancel(); render(); return;
  }
  if (action === 'theme-original') {
    window.MZJTheme?.restoreDefault(); render(); toast('تمت استعادة التصميم الأصلي.'); return;
  }
  if(action==='ins-open-form'){state.inspirations.formOpen=!state.inspirations.formOpen;render();return;}
  if(action==='ins-cancel-form'){state.inspirations.formOpen=false;state.inspirations.formText='';state.inspirations.formTags='';render();return;}
  if(action==='kn-toggle'){const kn=state.knowledge;kn.open=!kn.open;render();if(kn.open&&!kn.loaded){void loadKnowledge(kn).then(render);}return;}
  if(action==='kn-save'||action==='kn-reset'){const kn=state.knowledge;const key=control.dataset.key;if(!key)return;if(action==='kn-reset'&&!confirm('الرجوع للنص الافتراضي؟ سيُحذف تعديلك على هذا المرجع.'))return;void saveKnowledge(kn,key,{reset:action==='kn-reset'}).then(render);render();return;}
  if(action==='ins-refresh'){if(stopInspirationWatch)void reloadInspirationList();else if(!isLocalPreview)void startInspirationWatch();return;}
  if(action==='ins-filter-status'){state.inspirations.filter=control.dataset.status||'all';render();return;}
  if(action==='ins-archive'){
    const id=control.dataset.id;if(!id)return;
    try{await updateInspiration(id,{status:'مؤرشف'});const item=state.inspirations.items.find(x=>x.id===id);if(item)item.status='مؤرشف';toast('تم أرشفة مصدر الإلهام.');}catch(err){toast(err?.message||'تعذرت الأرشفة');}
    render();return;
  }
  if(action==='ins-delete'){
    const id=control.dataset.id;if(!id)return;
    const gen=Number(control.dataset.gen||0);
    if(!window.confirm('حذف مصدر الإلهام نهائيًا؟ لا يمكن التراجع.'))return;
    const withIdeas=gen>0&&window.confirm(`هذا المصدر له ${gen} فكرة مولّدة. تحذف الأفكار كمان؟\n(موافق = حذف الأفكار، إلغاء = الإبقاء عليها)\nالأفكار المرتبطة بتاسك في التسويق لن تُحذف.`);
    try{
      const res=await deleteInspiration(id,{deleteIdeas:withIdeas});
      state.inspirations.items=state.inspirations.items.filter(x=>x.id!==id);
      const n=res?.ideas?.deleted?.length||0;
      toast(n?`تم حذف المصدر و${n} فكرة.`:'تم حذف مصدر الإلهام.');
    }catch(err){toast(err?.message||'تعذر الحذف');}
    render();return;
  }
  if(action==='ins-reactivate'){
    const id=control.dataset.id;if(!id)return;
    try{await updateInspiration(id,{status:'جديد'});const item=state.inspirations.items.find(x=>x.id===id);if(item)item.status='جديد';toast('تم استرجاع مصدر الإلهام.');}catch(err){toast(err?.message||'تعذر الاسترجاع');}
    render();return;
  }
  if(action==='agenda-reload'){await loadAgendaProducts(state);render();return;}
  if(action==='agenda-build'){
    try{
      state.agenda.name=app.querySelector('#agenda-name')?.value||state.agenda.name;
      state.agenda.start=app.querySelector('#agenda-start')?.value||state.agenda.start;
      state.agenda.days=Number(app.querySelector('#agenda-days')?.value||state.agenda.days);
      state.agenda.platformIds=[...app.querySelectorAll('input[name="agenda-platform"]:checked')].map(x=>x.value);
      buildStrategicAgenda(state);state.agenda.error='';
    }catch(error){state.agenda.error=error?.message||'تعذر بناء الجدول';}
    render();return;
  }
  if(action==='agenda-remove-entry'){
    state.agenda.entries.splice(Number(control.dataset.index),1);state.agenda.requestKey='';
    render();return;
  }
  if(action==='agenda-check'){
    try{validateStrategyAgenda(state);state.agenda.error='';toast('تم فحص التواريخ والمنتجات والمقاسات والتعارضات بنجاح.');}
    catch(error){state.agenda.error=error?.message||'يوجد تعارض في الجدول';render();}
    return;
  }
  if(action==='agenda-create'){
    if(isLocalPreview)return;
    // Persist any unsaved input values before making a single idempotent request.
    state.agenda.name=app.querySelector('#agenda-name')?.value||state.agenda.name;
    for(const [index,row] of state.agenda.entries.entries()){
      row.date=app.querySelector('input[name="agenda-date-'+index+'"]')?.value||row.date;
    }
    try{await saveStrategyAgenda(state);toast('تم إنشاء الأجندة وإرسالها إلى المراجعة في التسويق.');}
    catch(error){state.agenda.error=error?.message||'تعذر إنشاء أجندة في التسويق';}
    render();return;
  }
  if(action==='bridge-focus-idea'){
    const code=control.dataset.idea||'';
    if(!code)return;
    rememberBridgeAssignmentForm(app.querySelector('#bridge-assign'));
    const _sb=app.querySelector('.bridge-approved-list');const _st=_sb?.scrollTop||0;
    try{
      if(!state.bridge.selectedCodes.includes(code))toggleBridgeIdea(state,code,true);
      selectBridgeIdea(state,code,false);
      state.bridge.error='';render();
      const _sb2=app.querySelector('.bridge-approved-list');if(_sb2)_sb2.scrollTop=_st;
    }catch(error){state.bridge.error=error?.message||'تعذر اختيار الفكرة';render();}
    return;
  }
  if(action==='bridge-delete-plan-name'){
    rememberBridgeAssignmentForm(app.querySelector('#bridge-assign'));
    const draft=(state.bridge.planDrafts||[]).find(row=>row.id===control.dataset.draft);
    if(!draft||!window.confirm('حذف «'+draft.name+'» من القائمة؟ لن يتم حذف أي تاسك.'))return;
    state.bridge.busy=true;render();
    try{await deleteBridgePlanName(state,draft.id);toast('تم حذف «'+draft.name+'»');state.bridge.error='';}
    catch(error){state.bridge.error=String(error?.message||error).replace(/^Invalid placement:\s*/,'');}
    finally{state.bridge.busy=false;render();}
    return;
  }
  if(action==='bridge-add-assignee'){
    rememberBridgeAssignmentForm(app.querySelector('#bridge-assign'));
    const code=control.dataset.idea||state.bridge.selectedCodes[0];
    if(!code||!state.bridge.selectedCodes.includes(code))return;
    const rows=state.bridge.assignmentsByIdea[code]||[{assignee:'',dueOn:nowInRiyadh()}];
    if(rows.length<10){state.bridge.assignmentsByIdea[code]=[...rows,{assignee:'',dueOn:nowInRiyadh()}];render();}
    return;
  }
  if(action==='bridge-remove-assignee'){
    rememberBridgeAssignmentForm(app.querySelector('#bridge-assign'));
    const code=control.dataset.idea||state.bridge.selectedCodes[0];
    const rows=state.bridge.assignmentsByIdea[code]||[];
    const index=Number(control.dataset.index);
    if(index>0&&index<rows.length){rows.splice(index,1);render();}
    return;
  }
  if(action==='bridge-pick-category'){
    rememberBridgeAssignmentForm(app.querySelector('#bridge-assign'));
    try{selectBridgeCategory(state,control.dataset.category||'');render();}
    catch(error){state.bridge.error=error?.message||'تعذر اختيار التصنيف';render();}
    return;
  }
  if(action==='bridge-filter-ideas'){
    state.bridge.ideaSearch=document.getElementById('bridge-idea-search')?.value||'';
    render();return;
  }
  if(action==='bridge-usage-filter'){
    state.bridge.ideaUsageFilter=control.dataset.filter||'all';
    render();return;
  }
  if(action==='bridge-clear-draft'){
    if(!window.confirm('هل تريد مسح التكليف المحفوظ غير المكتمل؟ سيتم إلغاء الحفظ وستتمكن من إنشاء تكليف جديد.'))return;
    state.bridge.busy=true;render();
    try{await clearPendingDraft(state);toast('تم مسح التكليف المحفوظ.');state.bridge.error='';}
    catch(error){state.bridge.error=error?.message||'تعذر مسح التكليف المحفوظ';}
    finally{state.bridge.busy=false;render();}
    return;
  }
  if(action==='bridge-toggle-cars'){state.bridge.carsExpanded=!state.bridge.carsExpanded;render();return;}
  if(action==='bridge-edit-cars'){
    const ideaCode=control.dataset.id||'';
    if(!state.bridge.selectedCodes.includes(ideaCode)){
      state.bridge.error='حدد الفكرة من الجدول أولًا حتى تتمكن من تأكيد سياراتها.';
      render();return;
    }
    selectBridgeIdea(state,ideaCode,false);state.bridge.carsExpanded=true;state.bridge.error='';
    render();return;
  }
  if(action==='brief-back'){
    if(!canLeaveBrief())return;
    state.view=state.briefReturnView||'ideas';state.briefBaseline='';render();
    window.scrollTo({top:state.briefReturnScrollY||0,behavior:'instant'});return;
  }
  if(action==='archive-search'){state.archiveSearch=app.querySelector('#archive-search')?.value||'';render();return;}
  if(action==='calendar-prev'||action==='calendar-next'){
    const current=state.calendarMonth||[...state.plan.posts].sort((a,b)=>a.publicationDate.localeCompare(b.publicationDate))[0]?.publicationDate.slice(0,7)||nowInRiyadh().slice(0,7);
    const [y,m]=current.split('-').map(Number);
    const next=new Date(Date.UTC(y,m-1+(action==='calendar-prev'?-1:1),1,12));
    state.calendarMonth=`${next.getUTCFullYear()}-${String(next.getUTCMonth()+1).padStart(2,'0')}`;
    state.calendarSelectedDate='';render();return;
  }
  if(action==='calendar-today'){state.calendarMonth=nowInRiyadh().slice(0,7);state.calendarSelectedDate=nowInRiyadh();render();return;}
  if(action==='calendar-select-day'){state.calendarSelectedDate=control.dataset.date||'';render();return;}
  if(action==='calendar-new-post'||action==='schedule-idea'){
    state.scheduleDate=control.dataset.date||state.calendarSelectedDate||nowInRiyadh();
    state.scheduleIdeaCode=action==='schedule-idea'?(control.dataset.id||''):'';
    state.view='schedule';render();window.scrollTo({top:0,behavior:'instant'});return;
  }
  if(action==='manual-open'){
    if(!state.plan){toast('حمّل خطة المحتوى أولًا.');return;}
    state.manualIdeaDraft=newManualIdeaDraft();state.manualIdeaError='';render();return;
  }
  if(action==='manual-jump'){
    const scroller=app.querySelector('#manual-idea-form');
    const target=app.querySelector('#'+control.dataset.target);
    if(scroller&&target&&scroller.contains(target)){
      const distance=target.getBoundingClientRect().top-scroller.getBoundingClientRect().top;
      scroller.scrollTo({top:Math.max(0,scroller.scrollTop+distance-16),behavior:'smooth'});
    }
    return;
  }
  if(action==='manual-close'){
    if(!state.planSaving){state.manualIdeaDraft=null;state.manualIdeaError='';render();}
    return;
  }
  if(action?.startsWith('manual-add-')||action?.startsWith('manual-remove-')){
    const form=app.querySelector('#manual-idea-form');if(!form||!state.manualIdeaDraft||state.planSaving)return;
    state.manualIdeaDraft=readManualIdeaForm(form,state.manualIdeaDraft);
    const isScene=action.endsWith('scene');
    const key=isScene?'scenes':'imageSlides';
    const rows=state.manualIdeaDraft[key];
    if(action.startsWith('manual-add-')){
      if(rows.length<(isScene?30:24))rows.push(isScene?emptyScene():emptySlide());
    } else {
      const index=Number(control.dataset.index);
      if(rows.length>1&&index>=0&&index<rows.length)rows.splice(index,1);
    }
    renderManualIdeaAt(action.startsWith('manual-add-')?'[data-manual-group="'+(isScene?'scene':'image')+'"]:last-child':'');return;
  }
  if(action==='open-idea-import'){state.view='ideas';state.ideaImportOpen=true;state.pendingIdeaBatch=null;state.ideaImportError='';render();window.scrollTo({top:0,behavior:'instant'});return;}
  if(action==='toggle-idea-import'){state.ideaImportOpen=!state.ideaImportOpen;state.ideaImportError='';render();return;}
  if(action==='idea-import-mode'){state.ideaReplaceMode=control.dataset.mode==='replace';state.pendingIdeaBatch=null;state.ideaImportError='';render();return;}
  if(action==='replace-idea-batch'){await saveReplacementBatch();return;}
  if(action==='cancel-idea-batch'){state.pendingIdeaBatch=null;state.ideaImportError='';render();return;}
  if(action==='confirm-idea-batch'){await saveIdeaBatch();return;}
  if(action==='download-idea-template'){downloadJson(ideaBatchTemplate(),'MZJ-New-Ideas-IMPORT-TEMPLATE.json');return;}

  if(action==='confirm-plan-import'){await importPublishingPlan();return;}
  if(action==='open-post'){
    state.selectedPostId=control.dataset.id;state.view='post';render();window.scrollTo({top:0,behavior:'instant'});return;
  }
  if(action==='open-asset'){
    openBrief(control.dataset.id);return;
  }
  if(action==='apply-plan-filter'){state.planFilter=app.querySelector('#plan-filter')?.value||'';render();return;}
  if(action==='clear-plan-filter'){state.planFilter='';state.calendarExecutor='all';state.calendarPlatform='all';state.calendarMedia='all';state.calendarStatus='all';render();return;}
  if(action==='apply-idea-search'){state.ideaSearch=app.querySelector('#idea-search')?.value||'';render();return;}
  if(action==='ideas-source-tab'){state.ideaSourceTab=control.dataset.source||'all';render();return;}
  if(action==='ideas-usage-tab'){state.ideaUsageFilter=control.dataset.usage||'all';render();return;}
  if(action==='ideas-filter-review'){state.ideaReviewFilter=control.dataset.status||'all';render();return;}
  if(action==='copy-brief'){await copyValue(toBriefText(state.plan,control.dataset.id));return;}
  if(action==='download-brief'){
    downloadText(toBriefText(state.plan,control.dataset.id),`MZJ-Brief-${control.dataset.id}.txt`);return;
  }
  if(action==='download-handoff'){
    const person=control.dataset.person||'الكل';
    downloadText(teamHandoffText(state.plan,person,state.taskWeek),`MZJ-Handoff-${person==='الكل'?'ALL':person}-W${state.taskWeek||'ALL'}.txt`);return;
  }
  if(action==='export-plan'){
    const {ownerUid,assetCount,postCount,createdAt,...seed}=state.plan;
    seed.assets=seed.assets.map(({updatedAt,...a})=>a);
    seed.posts=seed.posts.map(({updatedAt,...p})=>p);
    downloadJson(seed,'MZJ-Plan-Backup.json');return;
  }
  if (action === 'close-modal' && event.target.closest('.modal') && event.target !== control) return;
  if (action === 'toggle-password') {
    const el = app.querySelector('#password');
    if (el) { el.type = el.type === 'password' ? 'text' : 'password'; control.textContent = el.type === 'password' ? 'إظهار' : 'إخفاء'; }
    return;
  }
  if (action === 'toggle-menu') { state.mobileNav = !state.mobileNav; render(); return; }
  if (action === 'close-menu') { state.mobileNav = false; render(); return; }
  if (action === 'platform' || action === 'platform-tab') {
    state.platform = control.dataset.platform;
    state.view = 'platforms';
    render();
    window.scrollTo({ top:0, behavior:'instant' });
    return;
  }
  if (action === 'logout') { await logout(); return; }
  if (action === 'copy-uid') { await copyValue(state.user?.uid || ''); return; }
  if (action === 'copy-setup-command') { await copyValue(`node scripts/configure-owner.mjs ${state.user?.uid || ''}`); return; }
  if (action === 'download-json') { downloadJson(state.baseline,'MZJ-Baseline-2026-v2.json'); return; }
  if (action === 'print') { window.print(); return; }
  if (action === 'open-save-modal') { if (state.baselineStatus==='ready-to-save' && state.pendingSeed) { state.modal = 'save'; render(); } return; }
  if (action === 'close-modal') { state.modal = null; render(); return; }
  if (action === 'save-baseline') { await saveBaseline(); return; }
});

// Read-only against Marketing: refresh active synced agenda while this owner tab is open.
// Never schedules automatic publication or touches the existing posts collection.
if (typeof window.setInterval==='function') window.setInterval(async()=>{
  if(document.hidden||state.view!=='publishing'||!state.user||isLocalPreview||state.publishing.refreshing||state.publishing.loading||!state.publishing.agendaId||state.publishing.copyEditor||state.publishing.ideaEditor||state.publishing.media||state.publishing.fileListEntryId||state.publishing.deleteConfirmation)return;
  await refreshPublicationAgenda(state.publishing);if(state.view==='publishing')render();
},120000);

window.addEventListener('keydown', event => {
  if(event.key!=='Escape')return;
  if(state.notifications.open){state.notifications.open=false;updateNotificationPanel();return;}
  if(state.modal){state.modal=null;render();return;}
  if(state.view==='publishing'&&state.publishing.deleteConfirmation){
    if(closePublicationDeleteConfirmation(state.publishing))render();
    return;
  }
  if(state.view==='publishing'&&state.publishing.copyEditor){
    if(!state.publishing.copyEditor.saving){closePublicationCopyEditor(state.publishing);render();}
    return;
  }
  if(state.view==='publishing'&&state.publishing.ideaEditor){
    if(!state.publishing.ideaEditor.saving){closePublicationIdeaEditor(state.publishing);render();}
    return;
  }
  if(state.view==='publishing'&&state.publishing.media){resetPublicationMedia(state.publishing);render();return;}
  if(state.view==='publishing'&&state.publishing.fileListEntryId){state.publishing.fileListEntryId='';render();return;}
  if(state.view!=='asset')return;
  // Escape is an explicit back action; do not discard uncommitted review fields.
  if(!canLeaveBrief())return;
  event.preventDefault();
  state.view=state.briefReturnView||'ideas';state.briefBaseline='';
  render();
  window.scrollTo({top:state.briefReturnScrollY||0,behavior:'instant'});
});
boot();
