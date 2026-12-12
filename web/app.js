/* =============================================================================
 * MCLink Web UI（原生 JS，无构建、无第三方依赖）
 * 结构：常量 → 工具 → API → 状态 → 全局组件（toast/modal）→ Markdown
 *       → 可搜索下拉 → 健康检查/任务轮询 → 路由 → 各视图 → 全局事件 → 启动
 * 接口契约：docs/API.md（同源 /api/...，相对路径请求）
 * ========================================================================== */
(() => {
  'use strict';

  /* ==========================================================================
   * 一、常量
   * ======================================================================== */
  const ICONS = {
    compass:
      '<circle cx="12" cy="12" r="9"/><path d="m15.6 8.4-2.2 5-5 2.2 2.2-5 5-2.2Z"/>',
    gamepad:
      '<path d="M6 8h12a4 4 0 0 1 4 4v3a3 3 0 0 1-5.4 1.8L15 15H9l-1.6 1.8A3 3 0 0 1 2 15v-3a4 4 0 0 1 4-4Z"/><path d="M8 10v4M6 12h4"/><circle cx="16.5" cy="11.5" r=".8"/><circle cx="18" cy="13.2" r=".8"/>',
    package:
      '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z"/><path d="M4 7.5 12 12l8-4.5"/><path d="M12 12v9"/>',
    download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 19h16"/>',
    settings:
      '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    'chevron-down': '<path d="m6 9 6 6 6-6"/>',
    'chevron-right': '<path d="m9 18 6-6-6-6"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
    play: '<path d="m8 5 11 7-11 7V5Z"/>',
    folder:
      '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>',
    pencil:
      '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    trash:
      '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
    terminal: '<path d="m4 17 6-6-6-6"/><path d="M12 19h8"/>',
    heart:
      '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8Z"/>',
    external:
      '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    check: '<path d="m20 6-11 11-5-5"/>',
    'check-circle':
      '<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    'x-circle':
      '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
    alert:
      '<circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16h.01"/>',
    info:
      '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
    gauge:
      '<path d="M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"/><path d="m13.4 10.6 4.1-4.1"/><path d="M4.6 19a9 9 0 1 1 14.8 0"/>',
    zap: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z"/>',
    layers:
      '<path d="m12 3 8.5 4.5L12 12 3.5 7.5 12 3Z"/><path d="m3.5 12 8.5 4.5 8.5-4.5"/><path d="m3.5 16.5 8.5 4.5 8.5-4.5"/>',
    image:
      '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="1.6"/><path d="m21 15-5-5L5 21"/>',
    sparkles:
      '<path d="m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3Z"/><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z"/>',
    database:
      '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.2 1.2"/><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.2-1.2"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    clock:
      '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Z"/><path d="M14 3v6h6"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M7 3v6h9V3"/><path d="M7 21v-7h10v7"/>',
    'arrow-right': '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
    server:
      '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
    sliders:
      '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3"/><path d="M1 14h6M9 8h6M17 16h6"/>',
    globe:
      '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18Z"/>',
    shield:
      '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>',
    filter: '<path d="M3 5h18l-7 8v6l-4 2v-8L3 5Z"/>',
    'more-horizontal':
      '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    cpu: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
    memory:
      '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10v4M11 10v4M15 10v4M19 10v4"/>',
    folderOpen:
      '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H6.6a2 2 0 0 0-1.9 1.4L3 17V7Z"/><path d="M5.6 19h14.2a1.5 1.5 0 0 0 1.4-1l2-6H7.3a1.5 1.5 0 0 0-1.4 1l-2.3 5.9"/>',
  };

  const TYPE_META = [
    { id: 'mod', label: '模组', icon: 'package' },
    { id: 'modpack', label: '整合包', icon: 'layers' },
    { id: 'resourcepack', label: '资源包', icon: 'image' },
    { id: 'shader', label: '光影', icon: 'sparkles' },
    { id: 'datapack', label: '数据包', icon: 'database' },
  ];
  const TYPE_LABELS = Object.fromEntries(TYPE_META.map((t) => [t.id, t.label]));
  const DISCOVER_TABS = [...TYPE_META, { id: 'vanilla', label: '原版', icon: 'gamepad' }];
  const DISCOVER_LABELS = Object.fromEntries(DISCOVER_TABS.map((t) => [t.id, t.label]));

  const SORT_OPTIONS = [
    { value: 'relevance', label: '相关度' },
    { value: 'downloads', label: '下载量' },
    { value: 'follows', label: '关注量' },
    { value: 'newest', label: '最新发布' },
    { value: 'updated', label: '最近更新' },
  ];

  const LOADER_LABELS = {
    fabric: 'Fabric',
    forge: 'Forge',
    neoforge: 'NeoForge',
    quilt: 'Quilt',
    liteloader: 'LiteLoader',
    rift: 'Rift',
    modloader: 'ModLoader',
    'bta-babric': 'BTA Fabric',
  };

  const CATEGORY_LABELS = {
    adventure: '冒险',
    cursed: '整活',
    decoration: '装饰',
    economy: '经济',
    equipment: '装备',
    food: '食物',
    'game-mechanics': '游戏机制',
    library: '前置库',
    magic: '魔法',
    optimization: '优化',
    social: '社交',
    storage: '存储',
    technology: '科技',
    transportation: '交通',
    utility: '实用工具',
    worldgen: '世界生成',
    challenging: '挑战',
    combat: '战斗',
    'kitchen-sink': '全家桶',
    light: '轻量',
    multiplayer: '多人',
    quests: '任务',
    audio: '音效',
    blocks: '方块',
    'core-shaders': '核心光影',
    fonts: '字体',
    gui: '界面',
    models: '模型',
    realistic: '写实',
    simplistic: '简约',
    themed: '主题',
    tweaks: '微调',
    'vanilla-like': '原版风',
    atmosphere: '氛围',
    bloom: '泛光',
    cartoon: '卡通',
    colorful: '多彩',
    fantasy: '奇幻',
    foliage: '植被',
    low: '低配',
    medium: '中配',
    high: '高配',
    potato: '土豆',
    reflection: '反射',
    'semi-realistic': '半写实',
    shadows: '阴影',
  };

  const MIRROR_GROUP_META = {
    modrinthApi: { label: 'Modrinth API', description: '项目搜索、详情与版本数据接口。' },
    modrinthCdn: { label: 'Modrinth CDN', description: '图标、封面与模组文件下载加速。' },
    minecraft: { label: 'Minecraft 官方资源', description: '版本清单、客户端、依赖库与资源文件。' },
    fabricMeta: { label: 'Fabric 元数据', description: 'Fabric 加载器版本信息。' },
    fabricMaven: { label: 'Fabric Maven', description: 'Fabric 加载器依赖库下载。' },
    quiltMeta: { label: 'Quilt 元数据', description: 'Quilt 加载器版本信息。' },
    quiltMaven: { label: 'Quilt Maven', description: 'Quilt 依赖库下载。' },
    forgeMaven: { label: 'Forge Maven', description: 'Forge 依赖库与安装器。' },
    forgeInstaller: { label: 'Forge 安装器', description: 'Forge 安装器 jar 下载。' },
    neoforgeMaven: { label: 'NeoForge Maven', description: 'NeoForge 依赖库与安装器。' },
    adoptium: { label: 'Adoptium（Java）', description: '自动下载缺失的 Java 运行时。' },
  };

  const JOB_TYPE_META = {
    download: { label: '下载', icon: 'download' },
    install: { label: '安装', icon: 'package' },
    launch: { label: '启动', icon: 'play' },
    prepare: { label: '准备', icon: 'layers' },
  };

  const JOB_STATUS_LABELS = {
    queued: '排队中',
    running: '进行中',
    done: '已完成',
    error: '失败',
    cancelled: '已取消',
  };

  const AUTH_MODE_LABELS = { offline: '离线登录', yggdrasil: '外置登录' };

  const MIRROR_MODES = [
    { value: 'auto', label: '自动', hint: '镜像优先（按延迟排序），镜像不可用时回退官方源（推荐）' },
    { value: 'official', label: '仅官方', hint: '不使用任何镜像，全部直连官方源' },
    { value: 'mirror', label: '仅镜像', hint: '只通过镜像下载，尽量不直连官方' },
  ];

  const PLACEHOLDER_IMG =
    'data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">' +
        '<rect width="96" height="96" rx="20" fill="#1a212b"/>' +
        '<path d="M48 27 31 36.5v19L48 65l17-9.5v-19L48 27Z" fill="none" stroke="#3c4a5c" stroke-width="3" stroke-linejoin="round"/>' +
        '<path d="M31 36.5 48 46l17-9.5M48 46v19" fill="none" stroke="#3c4a5c" stroke-width="3" stroke-linejoin="round"/>' +
        '</svg>'
    );

  const MAX_TERMINAL_LINES = 800;

  /* ==========================================================================
   * 二、工具函数
   * ======================================================================== */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => {
      switch (c) {
        case '&': return '&amp;';
        case '<': return '&lt;';
        case '>': return '&gt;';
        case '"': return '&quot;';
        default: return '&#39;';
      }
    });
  }

  function icon(name, cls = '') {
    const body = ICONS[name] || '';
    return `<svg class="icon${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
  }

  function imgProxy(src, group = 'modrinthCdn') {
    if (!src) return PLACEHOLDER_IMG;
    return `/api/image?src=${encodeURIComponent(src)}&group=${encodeURIComponent(group)}`;
  }

  function imgTag(src, alt = '', cls = '', group = 'modrinthCdn') {
    const url = src ? imgProxy(src, group) : PLACEHOLDER_IMG;
    return `<img class="img${cls ? ' ' + cls : ''}" src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fallback="1" />`;
  }

  const fullNumber = new Intl.NumberFormat('zh-CN');

  function fmtNum(n) {
    const num = Number(n);
    if (!Number.isFinite(num) || num <= 0) return '0';
    if (num >= 1e8) return `${trimZero((num / 1e8).toFixed(1))}亿`;
    if (num >= 1e4) {
      const wan = num / 1e4;
      return `${trimZero(wan >= 1000 ? String(Math.round(wan)) : wan.toFixed(1))}万`;
    }
    return fullNumber.format(num);
  }

  function trimZero(text) {
    return String(text).replace(/\.0$/, '');
  }

  function fmtCount(n) {
    const num = Number(n);
    if (!Number.isFinite(num) || num <= 0) return '0';
    return fullNumber.format(num);
  }

  function fmtBytes(bytes) {
    const num = Number(bytes);
    if (!Number.isFinite(num) || num <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let value = num;
    let i = 0;
    while (value >= 1024 && i < units.length - 1) {
      value /= 1024;
      i += 1;
    }
    return `${value.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
  }

  const dateFmt = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'short', day: 'numeric' });
  const timeFmt = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });

  function fmtDate(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return dateFmt.format(d);
  }

  function fmtDateTime(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return `${dateFmt.format(d)} ${timeFmt.format(d)}`;
  }

  function fmtRelative(value) {
    if (!value) return '从未';
    const t = new Date(value).getTime();
    if (!Number.isFinite(t)) return '—';
    const diff = Date.now() - t;
    if (diff < 0) return fmtDateTime(value);
    if (diff < 60 * 1000) return '刚刚';
    if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前`;
    if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)} 小时前`;
    if (diff < 30 * 24 * 60 * 60 * 1000) return `${Math.floor(diff / 86400000)} 天前`;
    return fmtDate(value);
  }

  function safeHttpUrl(raw) {
    if (!raw) return '';
    try {
      const url = new URL(String(raw));
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
    } catch {
      /* 非法 URL */
    }
    return '';
  }

  function debounce(fn, delay) {
    let timer = null;
    function debounced(...args) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn.apply(null, args);
      }, delay);
    }
    debounced.cancel = () => {
      clearTimeout(timer);
      timer = null;
    };
    debounced.flush = (...args) => {
      clearTimeout(timer);
      timer = null;
      fn.apply(null, args);
    };
    return debounced;
  }

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  function loaderLabel(name) {
    if (!name) return '';
    return LOADER_LABELS[String(name).toLowerCase()] || String(name);
  }

  function categoryLabel(name) {
    if (!name) return '';
    return CATEGORY_LABELS[String(name).toLowerCase()] || String(name).replace(/-/g, ' ');
  }

  function escapeAttr(value) {
    return escapeHtml(value);
  }

  function normalizeTags(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const gameVersions = (Array.isArray(src.gameVersions) ? src.gameVersions : [])
      .map((v) => {
        if (typeof v === 'string') return { version: v, type: 'release' };
        return { version: String(v.version || ''), type: v.type || v.version_type || 'release' };
      })
      .filter((v) => v.version);
    const loaders = (Array.isArray(src.loaders) ? src.loaders : [])
      .map((l) => {
        if (typeof l === 'string') return { name: l, supported: null };
        return {
          name: String(l.name || ''),
          supported: Array.isArray(l.supported)
            ? l.supported
            : Array.isArray(l.supported_project_types)
              ? l.supported_project_types
              : null,
        };
      })
      .filter((l) => l.name);

    let categories = [];
    if (Array.isArray(src.categories)) {
      categories = src.categories.map((c) => ({
        name: String(c.name || ''),
        projectType: String(c.projectType || c.project_type || 'mod'),
        icon: c.icon || '',
      }));
    } else if (src.categories && typeof src.categories === 'object') {
      for (const [type, list] of Object.entries(src.categories)) {
        if (!Array.isArray(list)) continue;
        for (const c of list) {
          categories.push({
            name: String(c.name || ''),
            projectType: String(c.project_type || c.projectType || type),
            icon: c.icon || '',
          });
        }
      }
    }
    categories = categories.filter((c) => c.name);
    return { gameVersions, loaders, categories };
  }

  function categoriesForType(type) {
    if (!state.tags) return [];
    const list = state.tags.categories.filter((c) => c.projectType === type);
    return (list.length ? list : state.tags.categories).map((c) => ({
      value: c.name,
      label: categoryLabel(c.name),
    }));
  }

  function loadersForType(type) {
    if (!state.tags) return [];
    const meta = TYPE_META.find((t) => t.id === type);
    if (!meta) return [];
    if (type !== 'mod' && type !== 'modpack') return [];
    const list = state.tags.loaders.filter((l) => {
      if (!l.supported) return true;
      return l.supported.includes(type);
    });
    return list.map((l) => ({ value: l.name, label: loaderLabel(l.name) }));
  }

  function normalizeProject(raw, membersRaw) {
    const p = raw && typeof raw === 'object' ? raw : {};
    const galleryRaw = p.gallery ?? p.gallery_urls ?? [];
    const gallery = (Array.isArray(galleryRaw) ? galleryRaw : []).map((g) => {
      if (typeof g === 'string') return { url: g, featured: false, title: '' };
      return { url: g.url || '', featured: !!g.featured, title: g.title || '' };
    });
    let license = p.license;
    if (typeof license === 'string') license = { id: license, name: license };
    const project = {
      id: String(p.id || ''),
      slug: String(p.slug || ''),
      title: String(p.title || '未命名项目'),
      description: String(p.description || ''),
      body: String(p.body || ''),
      iconUrl: String(p.iconUrl || p.icon_url || ''),
      gallery,
      downloads: Number(p.downloads) || 0,
      followers: Number(p.followers ?? p.follows) || 0,
      categories: Array.isArray(p.categories) ? p.categories.map(String) : [],
      loaders: Array.isArray(p.loaders) ? p.loaders.map(String) : [],
      gameVersions: Array.isArray(p.gameVersions ?? p.game_versions)
        ? (p.gameVersions ?? p.game_versions).map(String)
        : [],
      license: license && typeof license === 'object' ? license : null,
      sourceUrl: String(p.sourceUrl || p.source_url || ''),
      issuesUrl: String(p.issuesUrl || p.issues_url || ''),
      wikiUrl: String(p.wikiUrl || p.wiki_url || ''),
      projectType: String(p.projectType || p.project_type || 'mod'),
      dateModified: p.dateModified || p.date_modified || '',
      datePublished: p.datePublished || p.date_published || '',
      clientSide: p.clientSide || p.client_side || 'unknown',
      serverSide: p.serverSide || p.server_side || 'unknown',
      color: p.color || null,
    };
    const members = (Array.isArray(membersRaw) ? membersRaw : []).map((m) => ({
      name: String(m.name || (m.user && m.user.name) || '未知'),
      role: String(m.role || 'member'),
      avatarUrl: String(m.avatarUrl || m.avatar_url || ''),
    }));
    return { project, members };
  }

  function normalizeVersion(raw) {
    const v = raw && typeof raw === 'object' ? raw : {};
    return {
      id: String(v.id || ''),
      projectId: String(v.projectId || v.project_id || ''),
      name: String(v.name || v.versionNumber || '未命名版本'),
      versionNumber: String(v.versionNumber || v.version_number || ''),
      gameVersions: Array.isArray(v.gameVersions ?? v.game_versions)
        ? (v.gameVersions ?? v.game_versions).map(String)
        : [],
      loaders: Array.isArray(v.loaders) ? v.loaders.map(String) : [],
      datePublished: v.datePublished || v.date_published || '',
      downloads: Number(v.downloads) || 0,
      changelog: String(v.changelog || ''),
      status: String(v.status || ''),
      versionType: String(v.versionType || v.version_type || 'release'),
      files: Array.isArray(v.files) ? v.files : [],
      dependencies: Array.isArray(v.dependencies) ? v.dependencies : [],
    };
  }

  function normalizeInstance(raw) {
    const i = raw && typeof raw === 'object' ? raw : {};
    let loader = null;
    if (i.loader && typeof i.loader === 'object' && i.loader.type) {
      loader = { type: String(i.loader.type), version: i.loader.version ? String(i.loader.version) : '' };
    } else if (typeof i.loader === 'string' && i.loader) {
      loader = { type: i.loader, version: '' };
    }
    let source = null;
    if (i.source && typeof i.source === 'object') {
      source = { projectId: String(i.source.projectId || ''), title: String(i.source.title || '') };
    }
    return {
      id: String(i.id || ''),
      name: String(i.name || '未命名实例'),
      dir: String(i.dir || ''),
      mcVersion: i.mcVersion ? String(i.mcVersion) : '',
      loader,
      createdAt: i.createdAt || '',
      lastPlayed: i.lastPlayed || null,
      sizeBytes: Number(i.sizeBytes) || 0,
      sizeText: i.sizeText || '',
      icon: i.icon || null,
      installState: i.installState || 'ready',
      source,
      memoryMB: Number(i.memoryMB) || 0,
      javaPath: i.javaPath || '',
    };
  }

  function jobIsActive(job) {
    return !!job && (job.status === 'running' || job.status === 'queued');
  }

  function normalizeJob(raw) {
    const j = raw && typeof raw === 'object' ? raw : {};
    return {
      id: String(j.id || ''),
      type: String(j.type || 'download'),
      title: String(j.title || '任务'),
      status: String(j.status || 'queued'),
      progress: clamp(Number(j.progress) || 0, 0, 100),
      totalBytes: Number(j.totalBytes) || 0,
      doneBytes: Number(j.doneBytes) || 0,
      totalBytesText: j.totalBytesText || '',
      doneBytesText: j.doneBytesText || '',
      totalFiles: Number(j.totalFiles) || 0,
      doneFiles: Number(j.doneFiles) || 0,
      speed: Number(j.speed) || 0,
      speedText: j.speedText || '',
      message: String(j.message || ''),
      error: j.error ? String(j.error) : null,
      logs: Array.isArray(j.logs) ? j.logs.map(String) : [],
      createdAt: j.createdAt || '',
      startedAt: j.startedAt || null,
      finishedAt: j.finishedAt || null,
      meta: j.meta && typeof j.meta === 'object' ? j.meta : {},
    };
  }

  /* ==========================================================================
   * 三、API 封装（同源相对路径）
   * ======================================================================== */
  async function apiRequest(path, options = {}) {
    const { method = 'GET', body } = options;
    const init = { method, headers: {} };
    if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(path, init);
    } catch (err) {
      const e = new Error('无法连接到 MCLink 服务，请确认服务已启动');
      e.cause = err;
      e.offline = true;
      throw e;
    }
    let text = '';
    try {
      text = await res.text();
    } catch {
      text = '';
    }
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (!res.ok) {
      const message =
        (data && typeof data === 'object' && data.error) || `请求失败（HTTP ${res.status}）`;
      const err = new Error(String(message));
      err.status = res.status;
      throw err;
    }
    return data;
  }

  const apiGet = (path) => apiRequest(path, { method: 'GET' });
  const apiPost = (path, body = {}) => apiRequest(path, { method: 'POST', body });
  const apiPatch = (path, body = {}) => apiRequest(path, { method: 'PATCH', body });
  const apiDelete = (path) => apiRequest(path, { method: 'DELETE' });

  function friendlyError(err) {
    if (!err) return '操作失败';
    const msg = String(err.message || err);
    if (err.offline) return '无法连接到 MCLink 服务，请确认服务已启动';
    if (/Failed to fetch|NetworkError|fetch failed|Load failed|ECONNREFUSED/i.test(msg)) {
      return '无法连接到 MCLink 服务，请确认服务已启动';
    }
    return msg;
  }

  /* ==========================================================================
   * 四、全局状态
   * ======================================================================== */
  const state = {
    route: 'discover',
    viewSeq: 0,
    health: { online: false, version: '', timer: null, loading: false },
    tags: null,
    tagsPromise: null,
    news: { items: [], loading: false, loaded: false, error: null },
    discover: {
      type: 'mod',
      q: '',
      gameVersion: '',
      loader: '',
      category: '',
      sort: 'relevance',
      showSnapshots: false,
      limit: 24,
      offset: 0,
      hits: [],
      total: 0,
      rendered: 0,
      reqSeq: 0,
      loading: false,
      loadingMore: false,
      error: null,
      vanilla: { versions: [], loading: false, loaded: false, error: null },
    },
    drawer: {
      open: false,
      id: '',
      loading: true,
      error: null,
      versionsLoading: false,
      versionsError: null,
      project: null,
      members: [],
      versions: [],
      versionLimit: 20,
      expanded: new Set(),
      token: 0,
      returnFocus: null,
      selectedInstanceId: '',
      onlyCompatible: true,
    },
    instances: { list: [], loaded: false, loading: false, error: null, promise: null },
    jobs: [],
    jobStatuses: new Map(),
    downloadsExpanded: new Set(),
    settingsData: null,
    settingsDraft: null,
    settingsSaving: false,
    settingsFocus: null,
    log: {
      open: false,
      jobId: '',
      instanceId: '',
      instanceName: '',
      title: '',
      jobStatus: '',
      jobError: null,
      pid: null,
      lines: [],
      autoScroll: true,
      timer: null,
      token: 0,
      done: false,
    },
  };

  const MODAL_LIMIT_NOTE = '操作不可撤销，请确认。';
  const PLACEHOLDER_ACTIONS = Object.freeze({});

  /* ==========================================================================
   * 五、Toast 通知
   * ======================================================================== */
  function toast(message, type = 'info', duration = 3600) {
    const root = $('#toasts');
    if (!root) return;
    while (root.children.length >= 4) root.removeChild(root.firstElementChild);
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.setAttribute('role', 'status');
    const iconName =
      type === 'success' ? 'check-circle' : type === 'error' ? 'x-circle' : type === 'warn' ? 'alert' : 'info';
    el.innerHTML =
      `<span class="toast-icon">${icon(iconName)}</span>` +
      `<span class="toast-msg">${escapeHtml(message)}</span>` +
      `<button type="button" class="toast-close" aria-label="关闭通知">${icon('x')}</button>`;
    const remove = () => {
      el.classList.remove('is-visible');
      setTimeout(() => el.remove(), 220);
    };
    el.querySelector('.toast-close').addEventListener('click', remove);
    root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('is-visible'));
    const timer = setTimeout(remove, duration);
    el.addEventListener('mouseenter', () => clearTimeout(timer), { once: true });
    el.addEventListener('mouseleave', remove, { once: true });
  }

  /* ==========================================================================
   * 六、Modal / Confirm / Prompt（不使用原生 alert/confirm）
   * ======================================================================== */
  let modalContext = null;

  function showModalError(modal, message) {
    if (!modal) return;
    const box = $('.modal-error', modal);
    if (!box) return;
    const text = $('.modal-error-text', box) || box;
    text.textContent = message;
    box.hidden = false;
  }

  function openModal(options = {}) {
    if (modalContext) modalContext.close(null);
    const root = $('#modalRoot');
    if (!root) return Promise.resolve(null);

    const actions = Array.isArray(options.actions) ? options.actions : [];
    const previousFocus = document.activeElement;

    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'modal-overlay';
      const actionHtml = actions
        .map(
          (a, i) =>
            `<button type="button" class="btn ${a.variant || 'btn-secondary'}" data-modal-action="${i}"${a.primary ? ' data-modal-primary="1"' : ''}>${escapeHtml(a.label)}</button>`
        )
        .join('');
      overlay.innerHTML =
        `<div class="modal${options.danger ? ' modal-danger' : ''}" role="dialog" aria-modal="true" aria-labelledby="modalTitle" style="--modal-w:${escapeAttr(options.width || '460px')}">` +
        `<div class="modal-head"><h2 id="modalTitle">${escapeHtml(options.title || '')}</h2>` +
        `<button type="button" class="btn btn-ghost btn-icon btn-sm" data-modal-close aria-label="关闭弹窗">${icon('x')}</button></div>` +
        `<div class="modal-body">${options.body || ''}<div class="modal-error" hidden>${icon('alert')}<span class="modal-error-text"></span></div></div>` +
        `<div class="modal-foot">${actionHtml}</div>` +
        `</div>`;

      const modal = $('.modal', overlay);
      let finished = false;

      const finish = (value) => {
        if (finished) return;
        finished = true;
        document.removeEventListener('keydown', onKeyDown, true);
        overlay.remove();
        document.body.classList.remove('modal-open');
        modalContext = null;
        if (previousFocus && typeof previousFocus.focus === 'function') {
          try {
            previousFocus.focus({ preventScroll: true });
          } catch {
            /* ignore */
          }
        }
        resolve(value);
      };

      const onKeyDown = (event) => {
        if (event.key === 'Escape') {
          if (options.dismissible === false) return;
          event.preventDefault();
          event.stopPropagation();
          finish(null);
          return;
        }
        if (event.key === 'Tab') {
          const focusables = $$(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
            modal
          ).filter((el) => el.offsetParent !== null);
          if (!focusables.length) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
          return;
        }
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          const primary = $('[data-modal-primary]', modal);
          if (primary) primary.click();
        }
      };

      modalContext = { close: finish };
      overlay.addEventListener('mousedown', (event) => {
        if (event.target === overlay && options.dismissible !== false) finish(null);
      });
      $('[data-modal-close]', overlay).addEventListener('click', () => finish(null));

      $$('[data-modal-action]', overlay).forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (finished) return;
          const index = Number(btn.dataset.modalAction);
          const action = actions[index];
          if (!action) return;
          const actionButtons = $$('[data-modal-action]', modal);
          const restore = () => {
            if (finished) return;
            actionButtons.forEach((b) => {
              b.disabled = false;
            });
          };
          actionButtons.forEach((b) => {
            b.disabled = true;
          });
          if (action.handler) {
            try {
              const result = await action.handler(modal);
              if (result === false) {
                restore();
                return;
              }
            } catch (err) {
              showModalError(modal, friendlyError(err));
              restore();
              return;
            }
          }
          if (typeof options.onAction === 'function') {
            let keepOpen = false;
            try {
              const result = await options.onAction(action.value === undefined ? true : action.value, modal);
              keepOpen = result === false;
            } catch (err) {
              showModalError(modal, friendlyError(err));
              restore();
              return;
            }
            if (keepOpen) {
              restore();
              return;
            }
          }
          finish(action.value === undefined ? true : action.value);
        });
      });

      document.body.classList.add('modal-open');
      root.appendChild(overlay);
      document.addEventListener('keydown', onKeyDown, true);

      if (typeof options.onMount === 'function') {
        try {
          options.onMount(modal, overlay);
        } catch (err) {
          console.error('[MCLink] modal onMount 失败', err);
        }
      }

      const autoFocus =
        $('[data-autofocus]', modal) ||
        $('input:not([disabled]), select:not([disabled]), textarea:not([disabled])', modal) ||
        $('[data-modal-primary]', modal) ||
        $('button', modal);
      setTimeout(() => {
        if (autoFocus && document.contains(autoFocus)) {
          try {
            autoFocus.focus({ preventScroll: true });
            if (autoFocus instanceof HTMLInputElement) autoFocus.select();
          } catch {
            /* ignore */
          }
        }
      }, 30);
    });
  }

  async function confirmDialog(opts = {}) {
    const message = opts.message || '';
    const note = opts.note || '';
    let body = message ? `<p class="modal-text">${escapeHtml(message)}</p>` : '';
    if (note) {
      body += `<div class="modal-note">${icon('alert')}<span>${escapeHtml(note)}</span></div>`;
    }
    const value = await openModal({
      title: opts.title || '确认操作',
      width: '450px',
      danger: !!opts.danger,
      body,
      actions: [
        { label: opts.cancelText || '取消', value: false, variant: 'btn-secondary' },
        {
          label: opts.confirmText || '确认',
          value: true,
          variant: opts.danger ? 'btn-danger' : 'btn-primary',
          primary: true,
        },
      ],
    });
    return value === true;
  }

  async function promptDialog(opts = {}) {
    let input = null;
    const value = await openModal({
      title: opts.title || '请输入',
      width: opts.width || '460px',
      body:
        `<label class="field"><span class="field-label">${escapeHtml(opts.label || '')}</span>` +
        `<input class="input" id="modalPromptInput" type="text" maxlength="${Number(opts.maxLength) || 120}" ` +
        `value="${escapeAttr(opts.value || '')}" placeholder="${escapeAttr(opts.placeholder || '')}" data-autofocus /></label>` +
        (opts.hint ? `<p class="field-hint">${escapeHtml(opts.hint)}</p>` : ''),
      actions: [
        { label: opts.cancelText || '取消', value: false, variant: 'btn-secondary' },
        { label: opts.confirmText || '确定', value: true, variant: 'btn-primary', primary: true },
      ],
      onMount: (modal) => {
        input = $('#modalPromptInput', modal);
      },
      onAction: (actionValue, modal) => {
        if (actionValue !== true) return true;
        const text = input ? input.value.trim() : '';
        const error = typeof opts.validate === 'function' ? opts.validate(text) : !text ? '内容不能为空' : '';
        if (error) {
          showModalError(modal, error);
          if (input) input.focus();
          return false;
        }
        return true;
      },
    });
    return value === true && input ? input.value.trim() : null;
  }

  /* ==========================================================================
   * 七、Markdown 渲染（先转义，再处理行内语法，防注入）
   * ======================================================================== */
  function inlineMarkdown(rawText) {
    let text = escapeHtml(rawText);
    const codeSpans = [];

    text = text.replace(/`([^`]+)`/g, (match, code) => {
      codeSpans.push(code);
      return `\u0000${codeSpans.length - 1}\u0000`;
    });

    text = text.replace(
      /!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g,
      (match, alt, url) => {
        const safe = safeHttpUrl(url.replace(/&amp;/g, '&'));
        if (!safe) return alt;
        return `<img src="${escapeAttr(imgProxy(safe))}" alt="${escapeAttr(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fallback="1" />`;
      }
    );

    text = text.replace(
      /\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g,
      (match, label, url) => {
        const safe = safeHttpUrl(url.replace(/&amp;/g, '&'));
        if (!safe) return label;
        return `<a href="${escapeAttr(safe)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
      }
    );

    text = text
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_]+)__/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
      .replace(/(^|[^_])_([^_\n]+)_/g, '$1<em>$2</em>')
      .replace(/~~([^~]+)~~/g, '<del>$1</del>');

    text = text.replace(/\u0000(\d+)\u0000/g, (match, index) => `<code>${escapeHtml(codeSpans[Number(index)] || '')}</code>`);
    return text;
  }

  function renderMarkdown(source) {
    if (!source || typeof source !== 'string') {
      return '<p class="muted">暂无简介</p>';
    }
    const lines = source.replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0;

    const isBlockStart = (line) =>
      /^\s*```/.test(line) ||
      /^\s{0,3}#{1,6}\s/.test(line) ||
      /^\s*([-*+])\s+/.test(line) ||
      /^\s*\d+[.)]\s+/.test(line) ||
      /^\s*>\s?/.test(line) ||
      /^\s*(---+|\*\*\*+|___+)\s*$/.test(line);

    while (i < lines.length) {
      const line = lines[i];

      if (/^\s*$/.test(line)) {
        i += 1;
        continue;
      }

      const fence = line.match(/^\s*```(.*)$/);
      if (fence) {
        i += 1;
        const buffer = [];
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
          buffer.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) i += 1;
        out.push(`<pre><code>${escapeHtml(buffer.join('\n'))}</code></pre>`);
        continue;
      }

      const heading = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);
      if (heading) {
        const level = Math.min(heading[1].length + 1, 6);
        out.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
        i += 1;
        continue;
      }

      const hr = line.match(/^\s*(---+|\*\*\*+|___+)\s*$/);
      if (hr) {
        out.push('<hr />');
        i += 1;
        continue;
      }

      if (/^\s*>\s?/.test(line)) {
        const quote = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          quote.push(lines[i].replace(/^\s*>\s?/, ''));
          i += 1;
        }
        out.push(`<blockquote><p>${quote.map(inlineMarkdown).join('<br />')}</p></blockquote>`);
        continue;
      }

      if (/^\s*([-*+])\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*([-*+])\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
          i += 1;
        }
        out.push(`<ul>${items.map((t) => `<li>${inlineMarkdown(t)}</li>`).join('')}</ul>`);
        continue;
      }

      if (/^\s*\d+[.)]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
          i += 1;
        }
        out.push(`<ol>${items.map((t) => `<li>${inlineMarkdown(t)}</li>`).join('')}</ol>`);
        continue;
      }

      const paragraph = [];
      while (i < lines.length && !/^\s*$/.test(lines[i]) && !isBlockStart(lines[i])) {
        paragraph.push(lines[i]);
        i += 1;
      }
      if (!paragraph.length) {
        paragraph.push(lines[i]);
        i += 1;
      }
      out.push(`<p>${paragraph.map((t) => inlineMarkdown(t)).join('<br />')}</p>`);
    }

    return out.join('\n') || '<p class="muted">暂无简介</p>';
  }

  function markdownClassFor(size) {
    return size === 'sm' ? 'markdown markdown-md' : 'markdown';
  }

  /* ==========================================================================
   * 八、可搜索下拉组件
   * ======================================================================== */
  function searchSelectHtml(opts) {
    const options = Array.isArray(opts.options) ? opts.options : [];
    const current = options.find((o) => String(o.value) === String(opts.value || ''));
    const label = current ? current.label : opts.allLabel || '全部';
    const listHtml = options
      .map(
        (o) =>
          `<li role="option" class="sselect-opt${String(o.value) === String(opts.value || '') ? ' is-active' : ''}" ` +
          `data-value="${escapeAttr(o.value)}" aria-selected="${String(o.value) === String(opts.value || '')}">${escapeHtml(o.label)}</li>`
      )
      .join('');
    return (
      `<div class="sselect" data-sselect="${escapeAttr(opts.id || '')}">` +
      `<button type="button" class="sselect-trigger" aria-haspopup="listbox" aria-expanded="false" ` +
      `aria-label="${escapeAttr(opts.ariaLabel || opts.searchPlaceholder || '选择筛选条件')}">` +
      `<span class="sselect-value${current ? '' : ' sselect-placeholder'}">${escapeHtml(label)}</span>` +
      icon('chevron-down', 'sselect-caret') +
      `</button>` +
      `<div class="sselect-pop" hidden>` +
      `<div class="sselect-search">${icon('search')}<input type="text" class="input input-sm" data-sselect-input placeholder="${escapeAttr(opts.searchPlaceholder || '搜索…')}" autocomplete="off" aria-label="${escapeAttr(opts.searchPlaceholder || '搜索选项')}" /></div>` +
      `<ul class="sselect-list" role="listbox">${opts.allLabel ? `<li role="option" class="sselect-opt${!opts.value ? ' is-active' : ''}" data-value="" aria-selected="${!opts.value}">${escapeHtml(opts.allLabel)}</li>` : ''}${listHtml}</ul>` +
      `<div class="sselect-empty" hidden>没有匹配项</div>` +
      `</div></div>`
    );
  }

  function closeAllSselect(except) {
    $$('.sselect.is-open').forEach((box) => {
      if (except && box === except) return;
      box.classList.remove('is-open');
      const pop = $('.sselect-pop', box);
      if (pop) pop.hidden = true;
      const trigger = $('.sselect-trigger', box);
      if (trigger) trigger.setAttribute('aria-expanded', 'false');
    });
  }

  function initSearchSelects(container, onChange) {
    $$('.sselect', container).forEach((box) => {
      const trigger = $('.sselect-trigger', box);
      const pop = $('.sselect-pop', box);
      const input = $('[data-sselect-input]', box);
      const list = $('.sselect-list', box);
      const empty = $('.sselect-empty', box);
      const valueEl = $('.sselect-value', box);
      if (!trigger || !pop || !list) return;

      const options = $$('.sselect-opt', list);
      const applyFilter = () => {
        const keyword = (input ? input.value : '').trim().toLowerCase();
        let visibleCount = 0;
        options.forEach((opt) => {
          const match = !keyword || opt.textContent.toLowerCase().includes(keyword);
          opt.hidden = !match;
          if (match) visibleCount += 1;
        });
        if (empty) empty.hidden = visibleCount > 0;
      };

      const open = () => {
        closeAllSselect(box);
        box.classList.add('is-open');
        pop.hidden = false;
        trigger.setAttribute('aria-expanded', 'true');
        if (input) {
          input.value = '';
          applyFilter();
          setTimeout(() => input.focus(), 0);
        }
      };

      const close = (focusTrigger) => {
        box.classList.remove('is-open');
        pop.hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
        if (focusTrigger) trigger.focus();
      };

      trigger.addEventListener('click', (event) => {
        event.stopPropagation();
        if (box.classList.contains('is-open')) close(false);
        else open();
      });

      trigger.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
        }
      });

      if (input) {
        input.addEventListener('input', applyFilter);
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            close(true);
          } else if (event.key === 'Enter') {
            event.preventDefault();
            const first = options.find((opt) => !opt.hidden);
            if (first) first.click();
          }
        });
      }

      options.forEach((opt) => {
        opt.addEventListener('click', () => {
          const value = opt.dataset.value || '';
          if (valueEl) {
            valueEl.textContent = opt.textContent;
            valueEl.classList.toggle('sselect-placeholder', !value);
          }
          options.forEach((o) => {
            const active = o === opt;
            o.classList.toggle('is-active', active);
            o.setAttribute('aria-selected', String(active));
          });
          close(true);
          if (typeof onChange === 'function') onChange(box.dataset.sselect || '', value);
        });
      });
    });
  }

  /* ==========================================================================
   * 九、服务健康检查
   * ======================================================================== */
  async function loadHealth() {
    if (state.health.loading) return;
    state.health.loading = true;
    try {
      const data = await apiGet('/api/health');
      setHealth(true, data && data.version);
    } catch {
      setHealth(false);
    } finally {
      state.health.loading = false;
    }
  }

  function setHealth(online, version) {
    state.health.online = !!online;
    if (version) state.health.version = String(version);
    const box = $('#serverStatus');
    const text = $('#serverText');
    const versionText = $('#versionText');
    if (box) {
      box.classList.toggle('is-online', !!online);
      box.classList.toggle('is-offline', !online);
    }
    if (text) text.textContent = online ? '服务在线' : '服务离线';
    if (versionText) versionText.textContent = `MCLink v${state.health.version || '—'}`;
    clearTimeout(state.health.timer);
    state.health.timer = null;
    if (!online) {
      state.health.timer = setTimeout(() => {
        if (!document.hidden) loadHealth();
      }, 8000);
    }
  }

  /* ==========================================================================
   * 十、任务轮询（有 running 时 800ms，空闲 4000ms；页面隐藏暂停）
   * ======================================================================== */
  const jobPoller = {
    timer: null,
    inFlight: false,
    schedule(delay) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.tick(), delay);
    },
    stop() {
      clearTimeout(this.timer);
      this.timer = null;
    },
    async tick() {
      this.timer = null;
      if (document.hidden || this.inFlight) return;
      this.inFlight = true;
      try {
        const data = await apiGet('/api/jobs');
        if (!state.health.online) loadHealth();
        applyJobs(Array.isArray(data && data.jobs) ? data.jobs : []);
      } catch {
        if (state.health.online) setHealth(false);
      } finally {
        this.inFlight = false;
        this.schedule(nextJobDelay());
      }
    },
    async refreshNow() {
      try {
        const data = await apiGet('/api/jobs');
        applyJobs(Array.isArray(data && data.jobs) ? data.jobs : []);
      } catch {
        /* ignore */
      }
    },
  };

  function nextJobDelay() {
    return state.jobs.some(jobIsActive) ? 800 : 4000;
  }

  function applyJobs(rawJobs) {
    const jobs = (Array.isArray(rawJobs) ? rawJobs : []).map(normalizeJob);
    const previousStatuses = state.jobStatuses;
    const nextStatuses = new Map();
    let completedAny = false;

    jobs.forEach((job) => {
      nextStatuses.set(job.id, job.status);
      const before = previousStatuses.get(job.id);
      if (
        completedAny === false &&
        before &&
        (before === 'running' || before === 'queued') &&
        job.status !== 'running' &&
        job.status !== 'queued'
      ) {
        completedAny = true;
      }
    });

    state.jobStatuses = nextStatuses;
    state.jobs = jobs;

    updateDownloadBar();

    if (state.route === 'downloads') {
      const list = $('#jobList');
      if (list) renderJobList(list);
    }
    if (state.route === 'instances') {
      updateInstanceJobIndicators();
    }

    if (completedAny) {
      const needsRefresh = jobs.some(
        (j) =>
          (j.type === 'install' || j.type === 'prepare' || j.type === 'launch') &&
          j.status !== 'running' &&
          j.status !== 'queued'
      );
      if (needsRefresh) {
        ensureInstances(true).then(() => {
          if (state.route === 'instances') renderInstancesList();
        });
        if (state.drawer.open && state.drawer.project) {
          // 安装完成后刷新版本列表（文件可能变化不大，但保持一致性）
        }
      }
    }
  }

  function activeJobs() {
    return state.jobs.filter(jobIsActive);
  }

  function updateDownloadBar() {
    const bar = $('#dlbar');
    if (!bar) return;
    const running = state.jobs.filter((j) => j.status === 'running');
    const queued = state.jobs.filter((j) => j.status === 'queued');
    const active = running.concat(queued);
    if (!active.length) {
      if (!bar.hidden) {
        bar.hidden = true;
        document.body.classList.remove('has-dlbar');
      }
      return;
    }
    const primary = running[0] || queued[0];
    const pct = running.length
      ? running.reduce((sum, j) => sum + j.progress, 0) / running.length
      : 0;
    const iconName = JOB_TYPE_META[primary.type] ? JOB_TYPE_META[primary.type].icon : 'download';
    const meta = JOB_TYPE_META[primary.type] || { label: '任务' };
    const subParts = [];
    if (running.length) {
      subParts.push(primary.message || `${meta.label}中…`);
      if (primary.speedText) subParts.push(primary.speedText);
    } else {
      subParts.push('等待开始…');
    }
    if (active.length > 1) subParts.push(`另有 ${active.length - 1} 个任务`);
    bar.innerHTML =
      `<span class="dlbar-icon">${icon(iconName)}</span>` +
      `<span class="dlbar-main">` +
      `<span class="dlbar-line"><span class="dlbar-title">${escapeHtml(primary.title)}</span>` +
      `<span class="dlbar-pct">${pct.toFixed(0)}%</span></span>` +
      `<span class="progress"><span class="progress-fill" style="width:${clamp(pct, 0, 100)}%"></span></span>` +
      `<span class="dlbar-sub">${escapeHtml(subParts.join(' · '))}</span>` +
      `</span>` +
      `<span class="dlbar-arrow">${icon('chevron-right')}<span>任务</span></span>`;
    if (bar.hidden) {
      bar.hidden = false;
      document.body.classList.add('has-dlbar');
    }
  }

  /* ==========================================================================
   * 十一、路由
   * ======================================================================== */
  const ROUTES = {
    discover: { title: '发现', sub: '探索 Modrinth 上的模组与整合包' },
    instances: { title: '实例', sub: '管理本地 Minecraft 实例与运行状态' },
    downloads: { title: '下载', sub: '查看下载与安装任务的实时进度' },
    settings: { title: '设置', sub: '配置启动器、Java 与下载镜像' },
  };

  function parseRoute() {
    const raw = String(location.hash || '')
      .replace(/^#\/?/, '')
      .split(/[/?]/)[0]
      .toLowerCase();
    return Object.prototype.hasOwnProperty.call(ROUTES, raw) ? raw : 'discover';
  }

  function updateChromeForRoute(route) {
    const meta = ROUTES[route] || ROUTES.discover;
    const title = $('#pageTitle');
    const sub = $('#pageSub');
    if (title) title.textContent = meta.title;
    if (sub) sub.textContent = meta.sub;
    document.title = `MCLink · ${meta.title}`;
    $$('.nav-item').forEach((item) => {
      const active = item.dataset.nav === route;
      item.classList.toggle('is-active', active);
      if (active) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    const refreshBtn = $('#topRefresh');
    if (refreshBtn) refreshBtn.setAttribute('aria-label', `刷新${meta.title}视图`);
    const kbdHint = $('.kbd-hint');
    if (kbdHint) kbdHint.style.display = route === 'discover' ? '' : 'none';
  }

  function onRouteChange() {
    const route = parseRoute();
    if (!/^#\/(discover|instances|downloads|settings)$/.test(String(location.hash || ''))) {
      try {
        history.replaceState(null, '', `#/${route}`);
      } catch {
        location.hash = `#/${route}`;
      }
    }
    closeDetailDrawer();
    closeLogDrawer();
    closeAllSselect();
    if (modalContext) modalContext.close(null);
    state.route = route;
    state.viewSeq += 1;
    updateChromeForRoute(route);
    window.scrollTo({ top: 0, behavior: 'auto' });
    const view = $('#view');
    if (!view) return;
    view.scrollTop = 0;
    switch (route) {
      case 'instances':
        renderInstancesView();
        break;
      case 'downloads':
        renderDownloadsView();
        break;
      case 'settings':
        renderSettingsView();
        break;
      case 'discover':
      default:
        renderDiscoverView();
        break;
    }
  }

  async function refreshCurrentView(showToast = true) {
    switch (state.route) {
      case 'instances':
        await ensureInstances(true);
        renderInstancesList();
        break;
      case 'downloads':
        await jobPoller.refreshNow();
        if (showToast) toast('任务列表已刷新', 'info', 1800);
        break;
      case 'settings':
        await renderSettingsView(true);
        break;
      case 'discover':
      default:
        await ensureTags(true).catch(() => {});
        loadSearch({ reset: true });
        break;
    }
  }

  /* ==========================================================================
   * 十二、通用骨架屏
   * ======================================================================== */
  function skeletonGrid(count = 8) {
    const cards = Array.from({ length: count })
      .map(
        () =>
          `<div class="sk-card"><div class="skeleton sk-icon"></div>` +
          `<div class="skeleton sk-line title"></div>` +
          `<div class="skeleton sk-line w-90"></div>` +
          `<div class="skeleton sk-line w-70"></div>` +
          `<div class="skeleton sk-line w-40 h-8"></div></div>`
      )
      .join('');
    return `<div class="card-grid" aria-hidden="true">${cards}</div>`;
  }

  function emptyStateHtml(opts) {
    return (
      `<div class="empty-state">` +
      `<div class="empty-icon">${icon(opts.icon || 'search')}</div>` +
      `<h3>${escapeHtml(opts.title || '暂无内容')}</h3>` +
      `<p>${escapeHtml(opts.text || '')}</p>` +
      (opts.actions ? `<div class="empty-actions">${opts.actions}</div>` : '') +
      `</div>`
    );
  }

  function errorStateHtml(message, retryAction, retryLabel = '重试') {
    return (
      `<div class="error-box">${icon('alert')}<div><div>${escapeHtml(message)}</div>` +
      (retryAction ? `<button type="button" class="btn btn-secondary btn-sm" data-action="${escapeAttr(retryAction)}">${icon('refresh')}${escapeHtml(retryLabel)}</button>` : '') +
      `</div></div>`
    );
  }

  /* ==========================================================================
   * 十三、标签（筛选项）加载
   * ======================================================================== */
  function ensureTags(force = false) {
    if (state.tags && !force) return Promise.resolve(state.tags);
    if (state.tagsPromise && !force) return state.tagsPromise;
    state.tagsPromise = apiGet('/api/tags')
      .then((raw) => {
        state.tags = normalizeTags(raw);
        state.tagsPromise = null;
        if (state.route === 'discover') refreshDiscoverFilters();
        return state.tags;
      })
      .catch((err) => {
        state.tagsPromise = null;
        throw err;
      });
    return state.tagsPromise;
  }

  /* ==========================================================================
   * 十四、发现页
   * ======================================================================== */
  function discoverFiltersHtml() {
    const d = state.discover;
    if (d.type === 'vanilla') {
      const versions = d.vanilla.versions || [];
      const visible = versions.filter(
        (v) => (d.showSnapshots || v.type === 'release') && (!d.q || v.id.toLowerCase().includes(d.q.toLowerCase()))
      );
      const countText = d.vanilla.loading
        ? '加载中…'
        : visible.length
          ? `共 ${fmtCount(visible.length)} 个原版版本`
          : '';
      return (
        `<label class="filter-check"><input type="checkbox" id="showSnapshots"${d.showSnapshots ? ' checked' : ''} /><span>显示快照</span></label>` +
        `<button type="button" class="btn btn-ghost btn-sm" data-action="refresh-vanilla">${icon('refresh')}刷新版本列表</button>` +
        `<div class="filters-spacer"></div>` +
        `<div class="result-count" id="resultCount">${escapeHtml(countText)}</div>`
      );
    }
    const versionOptions = (state.tags ? state.tags.gameVersions : [])
      .filter((v) => d.showSnapshots || v.type === 'release' || !v.type)
      .map((v) => {
        const suffix =
          v.type === 'snapshot'
            ? '（快照）'
            : v.type === 'old_beta'
              ? '（旧版 Beta）'
              : v.type === 'old_alpha'
                ? '（旧版 Alpha）'
                : '';
        return { value: v.version, label: `${v.version}${suffix}` };
      });
    const loaders = loadersForType(d.type);
    const categories = categoriesForType(d.type);
    const countText = d.loading && !d.hits.length ? '搜索中…' : d.total ? `共 ${fmtCount(d.total)} 个结果` : d.hits.length ? `${fmtCount(d.hits.length)} 个结果` : '';
    return (
      searchSelectHtml({
        id: 'gameVersion',
        options: versionOptions,
        value: d.gameVersion,
        allLabel: '全部版本',
        searchPlaceholder: '搜索游戏版本…',
        ariaLabel: '按游戏版本筛选',
      }) +
      `<label class="filter-check"><input type="checkbox" id="showSnapshots"${d.showSnapshots ? ' checked' : ''} /><span>显示快照</span></label>` +
      (loaders.length
        ? `<select class="select" data-filter="loader" aria-label="按加载器筛选"><option value="">全部加载器</option>${loaders
            .map(
              (o) =>
                `<option value="${escapeAttr(o.value)}"${d.loader === o.value ? ' selected' : ''}>${escapeHtml(o.label)}</option>`
            )
            .join('')}</select>`
        : '') +
      `<select class="select" data-filter="category" aria-label="按分类筛选"><option value="">全部分类</option>${categories
        .map(
          (o) =>
            `<option value="${escapeAttr(o.value)}"${d.category === o.value ? ' selected' : ''}>${escapeHtml(o.label)}</option>`
        )
        .join('')}</select>` +
      `<select class="select" data-filter="sort" aria-label="排序方式">${SORT_OPTIONS.map(
        (o) => `<option value="${o.value}"${d.sort === o.value ? ' selected' : ''}>${escapeHtml(o.label)}</option>`
      ).join('')}</select>` +
      `<button type="button" class="btn btn-ghost btn-sm" data-action="reset-filters" id="resetFilters">${icon('refresh')}重置</button>` +
      `<div class="filters-spacer"></div>` +
      `<div class="result-count" id="resultCount">${escapeHtml(countText)}</div>`
    );
  }

  function updateDiscoverCount() {
    const el = $('#resultCount');
    if (!el) return;
    const d = state.discover;
    if (d.loading && !d.hits.length) el.textContent = '搜索中…';
    else if (d.total > d.hits.length) el.textContent = `已显示 ${fmtCount(d.hits.length)} / 共 ${fmtCount(d.total)} 个结果`;
    else if (d.hits.length) el.textContent = `共 ${fmtCount(d.hits.length)} 个结果`;
    else el.textContent = '';
  }

  function bindDiscoverFilters() {
    const bar = $('#filterBar');
    if (!bar) return;
    initSearchSelects(bar, (id, value) => {
      if (id !== 'gameVersion') return;
      state.discover.gameVersion = value;
      state.discover.offset = 0;
      loadSearch({ reset: true });
    });
    const snapshotsToggle = $('#showSnapshots', bar);
    if (snapshotsToggle) {
      snapshotsToggle.addEventListener('change', () => {
        const d = state.discover;
        d.showSnapshots = snapshotsToggle.checked;
        let cleared = false;
        if (!d.showSnapshots && d.gameVersion && state.tags) {
          const tag = state.tags.gameVersions.find((v) => v.version === d.gameVersion);
          if (tag && tag.type === 'snapshot') {
            d.gameVersion = '';
            cleared = true;
          }
        }
        refreshDiscoverFilters();
        if (cleared) loadSearch({ reset: true });
      });
    }
    $$('[data-filter]', bar).forEach((select) => {
      select.addEventListener('change', () => {
        const key = select.dataset.filter;
        if (!key) return;
        state.discover[key] = select.value;
        state.discover.offset = 0;
        loadSearch({ reset: true });
      });
    });
  }

  function refreshDiscoverFilters() {
    if (state.route !== 'discover') return;
    const bar = $('#filterBar');
    if (!bar) return;
    const d = state.discover;
    if (!d.showSnapshots && d.gameVersion && state.tags) {
      const tag = state.tags.gameVersions.find((v) => v.version === d.gameVersion);
      if (tag && tag.type === 'snapshot') d.gameVersion = '';
    }
    bar.innerHTML = discoverFiltersHtml();
    bindDiscoverFilters();
    updateDiscoverCount();
  }

  function renderDiscoverView() {
    const view = $('#view');
    if (!view) return;
    const d = state.discover;
    const isVanilla = d.type === 'vanilla';
    view.innerHTML =
      `<section class="hero">` +
      `<div class="hero-copy"><span class="eyebrow">MCLink · ${isVanilla ? 'Minecraft 原版' : 'Modrinth'}</span>` +
      (isVanilla
        ? `<h2>安装 <span class="accent">原版 Minecraft</span> 并创建实例</h2>` +
          `<p>选择任意正式版或快照版本，一键创建实例；创建时可继续搭配 Forge / Fabric / Quilt 与 OptiFine。</p>`
        : `<h2>发现新的 <span class="accent">${escapeHtml(TYPE_LABELS[d.type] || '模组')}</span> 与更多内容</h2>` +
          `<p>搜索 Modrinth 上海量的 Minecraft 内容，查看版本与依赖，一键安装到本地实例。</p>`) +
      `</div>` +
      `<form class="searchbar" data-form="search" role="search">` +
      `${icon('search', 'searchbar-icon')}` +
      `<input id="searchInput" class="searchbar-input" type="search" placeholder="${isVanilla ? '搜索版本号，例如 1.20.1…' : '搜索模组、整合包、资源包……'}" value="${escapeAttr(d.q)}" autocomplete="off" spellcheck="false" aria-label="${isVanilla ? '搜索 Minecraft 版本' : '搜索项目'}" />` +
      `<button class="btn btn-primary searchbar-btn" type="submit">${icon('search')}<span class="btn-label">搜索</span></button>` +
      `</form></section>` +
      newsStripHtml() +
      `<div class="tabs" role="tablist" aria-label="内容类型">` +
      DISCOVER_TABS.map(
        (t) =>
          `<button type="button" class="tab${d.type === t.id ? ' is-active' : ''}" role="tab" aria-selected="${d.type === t.id}" data-action="set-type" data-type="${t.id}">${icon(t.icon)}<span>${t.label}</span></button>`
      ).join('') +
      `</div>` +
      `<div class="filters" id="filterBar">${discoverFiltersHtml()}</div>` +
      `<div id="results" class="results" aria-live="polite">${skeletonGrid(isVanilla ? 6 : 8)}</div>`;

    bindDiscoverFilters();

    const form = $('form[data-form="search"]', view);
    const input = $('#searchInput', view);
    let debounced = null;
    if (input) {
      debounced = debounce(() => {
        state.discover.q = input.value.trim();
        state.discover.offset = 0;
        loadSearch({ reset: true });
      }, 400);
      input.addEventListener('input', () => {
        if (debounced) debounced();
      });
    }
    if (form) {
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (debounced) debounced.cancel();
        state.discover.q = input ? input.value.trim() : '';
        state.discover.offset = 0;
        loadSearch({ reset: true });
      });
    }

    if (!isVanilla) {
      ensureTags().catch((err) => {
        toast(`加载筛选标签失败：${friendlyError(err)}`, 'error', 5000);
      });
    }
    if (state.news.loaded && state.news.items.length) renderNewsStrip();
    else loadNews();
    loadSearch({ reset: true });
  }

  /* ---------------- 新闻栏 ---------------- */
  function newsStripHtml() {
    if (state.news.loaded && !state.news.items.length) return '';
    return (
      `<section class="news-strip" id="newsStrip" aria-label="Minecraft 新闻">` +
      `<div class="news-head"><h3>${icon('globe')}新闻</h3><span class="hint">来自 Minecraft 官方</span><div class="spacer"></div>` +
      `<button type="button" class="btn btn-ghost btn-sm" data-action="refresh-news">${icon('refresh')}刷新</button></div>` +
      `<div class="news-track">${Array.from({ length: 3 }).map(() => `<div class="news-card news-skeleton" aria-hidden="true"><div class="skeleton news-img"></div><div class="news-body"><div class="skeleton sk-line title"></div><div class="skeleton sk-line w-60 h-8"></div></div></div>`).join('')}</div>` +
      `</section>`
    );
  }

  function newsCardHtml(item) {
    const image = item.imageUrl ? `<div class="news-thumb">${imgTag(item.imageUrl, item.title, 'news-img', 'news')}</div>` : '';
    const body =
      `<div class="news-body"><div class="news-meta"><span class="chip">${escapeHtml(item.category || item.tag || 'Minecraft')}</span>` +
      `<span class="news-date">${escapeHtml(fmtDate(item.date))}</span></div>` +
      `<h4 title="${escapeAttr(item.title)}">${escapeHtml(item.title)}</h4>` +
      `<p>${escapeHtml(item.text || '')}</p></div>`;
    if (item.link) {
      return `<a class="news-card" href="${escapeAttr(item.link)}" target="_blank" rel="noopener noreferrer">${image}${body}</a>`;
    }
    return `<article class="news-card">${image}${body}</article>`;
  }

  function renderNewsStrip() {
    const strip = $('#newsStrip');
    if (!strip) return;
    const n = state.news;
    if (!n.items.length) {
      if (n.loading) return;
      strip.hidden = true;
      return;
    }
    strip.hidden = false;
    strip.innerHTML =
      `<div class="news-head"><h3>${icon('globe')}新闻</h3><span class="hint">来自 Minecraft 官方</span><div class="spacer"></div>` +
      `<button type="button" class="btn btn-ghost btn-sm" data-action="refresh-news">${icon('refresh')}刷新</button></div>` +
      `<div class="news-track">${n.items.map(newsCardHtml).join('')}</div>`;
  }

  async function loadNews(force = false) {
    const n = state.news;
    if (n.loading) return;
    if (n.loaded && !force) return;
    n.loading = true;
    try {
      const data = await apiGet('/api/news?limit=12');
      n.items = Array.isArray(data && data.items) ? data.items : [];
      n.loaded = true;
      n.error = null;
    } catch (e) {
      n.error = friendlyError(e);
      n.loaded = true;
    } finally {
      n.loading = false;
      renderNewsStrip();
    }
  }

  /* ---------------- 原版 Minecraft ---------------- */
  function vanillaCardHtml(v) {
    const typeLabel =
      v.type === 'release'
        ? '正式版'
        : v.type === 'snapshot'
          ? '快照'
          : v.type === 'old_beta'
            ? '旧版 Beta'
            : v.type === 'old_alpha'
              ? '旧版 Alpha'
              : v.type;
    const badge = v.type === 'release' ? 'badge-done' : 'badge-queued';
    return (
      `<article class="vcard">` +
      `<div class="vcard-top"><span class="vcard-id">${escapeHtml(v.id)}</span><span class="badge ${badge}">${escapeHtml(typeLabel)}</span></div>` +
      `<div class="vcard-date">${escapeHtml(fmtDate(v.releaseTime))}</div>` +
      `<button type="button" class="btn btn-primary btn-sm" data-action="install-vanilla" data-id="${escapeAttr(v.id)}">${icon('plus')}创建实例</button>` +
      `</article>`
    );
  }

  function renderVanillaResults() {
    if (state.route !== 'discover' || state.discover.type !== 'vanilla') return;
    const results = $('#results');
    if (!results) return;
    const d = state.discover;
    const v = d.vanilla;
    if (v.error) {
      results.innerHTML = errorStateHtml(v.error, 'retry-vanilla', '重试');
      return;
    }
    const q = (d.q || '').trim().toLowerCase();
    const visible = (v.versions || []).filter(
      (ver) => (d.showSnapshots || ver.type === 'release') && (!q || String(ver.id).toLowerCase().includes(q))
    );
    if (!visible.length) {
      results.innerHTML = emptyStateHtml({
        icon: 'gamepad',
        title: '没有匹配的原版版本',
        text: '调整搜索关键词，或勾选「显示快照」后重试。',
      });
    } else {
      results.innerHTML = `<div class="vanilla-grid">${visible.map(vanillaCardHtml).join('')}</div>`;
    }
    const el = $('#resultCount');
    if (el) el.textContent = `共 ${fmtCount(visible.length)} 个原版版本`;
  }

  async function loadVanilla({ force = false } = {}) {
    const d = state.discover;
    const v = d.vanilla;
    if (v.loading) return;
    if (v.loaded && !force) {
      renderVanillaResults();
      return;
    }
    v.loading = true;
    v.error = null;
    const results = $('#results');
    if (results) results.innerHTML = skeletonGrid(6);
    try {
      const data = await apiGet('/api/minecraft/versions?type=all&limit=1000');
      if (state.route !== 'discover' || state.discover.type !== 'vanilla') return;
      v.versions = Array.isArray(data && data.versions) ? data.versions : [];
      v.loaded = true;
    } catch (e) {
      v.error = friendlyError(e);
    } finally {
      v.loading = false;
      renderVanillaResults();
    }
  }

  function projectCardHtml(hit) {
    const id = hit.slug || hit.projectId || '';
    return (
      `<article class="pcard" role="button" tabindex="0" data-action="open-project" data-id="${escapeAttr(id)}" data-project-id="${escapeAttr(hit.projectId || '')}" aria-label="查看 ${escapeAttr(hit.title || '')} 的详情">` +
      `<div class="pcard-img">${imgTag(hit.iconUrl, hit.title || '', 'pcard-icon')}</div>` +
      `<div class="pcard-body">` +
      `<h3 class="pcard-title" title="${escapeAttr(hit.title || '')}">${escapeHtml(hit.title || '未命名项目')}</h3>` +
      `<p class="pcard-desc">${escapeHtml(hit.description || '暂无简介')}</p>` +
      `<div class="pcard-meta">` +
      `<span class="meta-item" title="下载量 ${fmtCount(hit.downloads)}">${icon('download')}${fmtNum(hit.downloads)}</span>` +
      `<span class="meta-item" title="关注数 ${fmtCount(hit.follows)}">${icon('heart')}${fmtNum(hit.follows)}</span>` +
      `<span class="pcard-type">${escapeHtml(TYPE_LABELS[hit.projectType] || hit.projectType || '')}</span>` +
      `</div></div></article>`
    );
  }

  function searchMoreBarHtml() {
    const d = state.discover;
    if (!d.hits.length) return '';
    const remaining = Math.max(0, d.total - d.hits.length);
    if (d.loadingMore) {
      return `<div class="more-bar" id="moreBar"><span class="spinner"></span><span>正在加载更多…</span></div>`;
    }
    if (remaining > 0) {
      return (
        `<div class="more-bar" id="moreBar"><span>已显示 ${fmtCount(d.hits.length)} / ${fmtCount(d.total)}</span>` +
        `<button type="button" class="btn btn-secondary btn-sm" data-action="load-more">${icon('chevron-down')}加载更多</button></div>`
      );
    }
    return `<div class="more-bar" id="moreBar"><span>已加载全部 ${fmtCount(d.hits.length)} 个结果</span></div>`;
  }

  function renderSearchResults() {
    const results = $('#results');
    if (!results) return;
    const d = state.discover;
    if (d.error) {
      results.innerHTML = errorStateHtml(d.error, 'retry-search', '重新搜索');
      updateDiscoverCount();
      return;
    }
    if (!d.hits.length) {
      results.innerHTML = emptyStateHtml({
        icon: 'search',
        title: d.q ? '没有找到匹配的项目' : '这个分类下暂时没有内容',
        text: d.q
          ? `没有与「${d.q}」匹配的结果，试试更换关键词或放宽筛选条件。`
          : '换一个内容类型，或者调整筛选条件后再看看。',
        actions: `<button type="button" class="btn btn-secondary" data-action="reset-filters">${icon('refresh')}重置筛选</button>`,
      });
      updateDiscoverCount();
      return;
    }
    results.innerHTML =
      `<div class="card-grid">${d.hits.map(projectCardHtml).join('')}</div>` + searchMoreBarHtml();
    updateDiscoverCount();
  }

  async function loadSearch(options = {}) {
    const append = !!options.append;
    const reset = options.reset !== false && !append;
    const d = state.discover;
    if (state.route !== 'discover') return;
    if (d.type === 'vanilla') {
      await loadVanilla({ force: reset });
      return;
    }
    const results = $('#results');
    if (!results) return;

    if (append && (d.loading || d.loadingMore)) return;
    if (!append && d.loadingMore) d.loadingMore = false;

    if (reset) {
      d.reqSeq += 1;
      d.offset = 0;
      d.hits = [];
      d.total = 0;
      d.error = null;
      d.loading = true;
      results.innerHTML = skeletonGrid(8);
      updateDiscoverCount();
    } else {
      d.loadingMore = true;
      const bar = $('#moreBar');
      if (bar) {
        bar.innerHTML = `<span class="spinner"></span><span>正在加载更多…</span>`;
      }
    }

    const seq = d.reqSeq;
    const params = new URLSearchParams();
    params.set('type', d.type);
    if (d.q) params.set('q', d.q);
    if (d.gameVersion) params.set('gameVersion', d.gameVersion);
    if (d.loader) params.set('loader', d.loader);
    if (d.category) params.set('category', d.category);
    params.set('sort', d.sort || 'relevance');
    params.set('limit', String(d.limit));
    params.set('offset', String(append ? d.offset : 0));

    try {
      const data = await apiGet(`/api/search?${params.toString()}`);
      if (seq !== d.reqSeq || state.route !== 'discover') return;
      const hits = Array.isArray(data && data.hits) ? data.hits : [];
      d.total = Number(data && data.total) || 0;
      d.hits = append ? d.hits.concat(hits) : hits;
      d.offset = (append ? d.offset : 0) + hits.length;
      d.error = null;
      d.loading = false;
      d.loadingMore = false;
      renderSearchResults();
    } catch (err) {
      if (seq !== d.reqSeq || state.route !== 'discover') return;
      d.error = friendlyError(err);
      d.loading = false;
      d.loadingMore = false;
      setHealth(false);
      renderSearchResults();
    }
  }

  /* ==========================================================================
   * 十五、详情抽屉
   * ======================================================================== */
  function showDrawerBackdrop() {
    const backdrop = $('#drawerBackdrop');
    if (backdrop) backdrop.classList.add('is-open');
  }

  function hideDrawerBackdropIfIdle() {
    if (state.drawer.open || state.log.open) return;
    const backdrop = $('#drawerBackdrop');
    if (backdrop) backdrop.classList.remove('is-open');
  }

  function closeDetailDrawer() {
    const drawer = state.drawer;
    const panel = $('#detailDrawer');
    if (!drawer.open && !(panel && panel.classList.contains('is-open'))) return;
    drawer.open = false;
    drawer.token += 1;
    if (panel) {
      panel.classList.remove('is-open');
      panel.setAttribute('aria-hidden', 'true');
    }
    hideDrawerBackdropIfIdle();
    const focusTarget = drawer.returnFocus;
    drawer.returnFocus = null;
    if (focusTarget && document.contains(focusTarget)) {
      try {
        focusTarget.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    }
  }

  function drawerBannerUrl(project) {
    if (!project) return '';
    const gallery = Array.isArray(project.gallery) ? project.gallery : [];
    const featured = gallery.find((g) => g.featured && g.url) || gallery.find((g) => g.url);
    return featured ? featured.url : '';
  }

  function drawerMemberText() {
    const members = state.drawer.members;
    if (!members.length) return '未知作者';
    const owner = members.find((m) => m.role === 'owner') || members[0];
    const others = members.length - 1;
    return others > 0 ? `${owner.name} 等 ${members.length} 人` : owner.name;
  }

  function drawerTypeLink(project) {
    if (!project || !project.slug) return '';
    const typeMap = {
      mod: 'mod',
      modpack: 'modpack',
      resourcepack: 'resourcepack',
      shader: 'shader',
      datapack: 'datapack',
    };
    const segment = typeMap[project.projectType] || 'mod';
    return safeHttpUrl(`https://modrinth.com/${segment}/${project.slug}`);
  }

  function ensureDrawerSelectedInstance() {
    const list = state.instances.list || [];
    const selected = state.drawer.selectedInstanceId;
    if (!list.length) return;
    if (!selected || !list.some((inst) => inst.id === selected)) {
      state.drawer.selectedInstanceId = list[0].id;
    }
  }

  function selectedDrawerInstance() {
    const id = state.drawer.selectedInstanceId;
    if (!id) return null;
    return (state.instances.list || []).find((inst) => inst.id === id) || null;
  }

  function versionMatchesInstance(version, instance) {
    if (!version || !instance) return false;
    if (instance.mcVersion && !version.gameVersions.includes(instance.mcVersion)) return false;
    if (instance.loader && instance.loader.type && !version.loaders.includes(instance.loader.type)) return false;
    return true;
  }

  function compatibleVersionFor(instance) {
    if (!instance) return null;
    return state.drawer.versions.find((version) => versionMatchesInstance(version, instance)) || null;
  }

  function drawerCompatibilityApplies() {
    return (
      !!state.drawer.project &&
      state.drawer.project.projectType === 'mod' &&
      (state.instances.list || []).length > 0
    );
  }

  function drawerVisibleVersions() {
    const d = state.drawer;
    if (d.project && d.project.projectType === 'mod' && d.onlyCompatible) {
      const instance = selectedDrawerInstance();
      if (instance) return d.versions.filter((version) => versionMatchesInstance(version, instance));
    }
    return d.versions;
  }

  function drawerVersionCountText() {
    const d = state.drawer;
    if (!d.project) return '';
    if (d.versionsLoading) return '加载中…';
    if (d.versionsError) return '加载失败';
    if (d.project.projectType === 'mod' && d.onlyCompatible && selectedDrawerInstance()) {
      return `${drawerVisibleVersions().length} 个兼容版本`;
    }
    return `${d.versions.length} 个版本`;
  }

  function versionSkeletonHtml() {
    return (
      `<div class="version-list" aria-hidden="true">` +
      Array.from({ length: 3 })
        .map(
          () =>
            `<div class="version-row"><div class="skeleton sk-line" style="height:15px;width:45%"></div>` +
            `<div class="skeleton sk-line h-8" style="width:65%;margin-top:10px"></div>` +
            `<div class="skeleton sk-line h-8" style="width:35%;margin-top:10px"></div></div>`
        )
        .join('') +
      `</div>`
    );
  }

  function rerenderDrawerPreservingScroll() {
    const panel = $('#detailDrawer');
    const scrollEl = panel ? $('.drawer-scroll', panel) : null;
    const scrollTop = scrollEl ? scrollEl.scrollTop : 0;
    renderDetailDrawer(null, false);
    const newPanel = $('#detailDrawer');
    const newScroll = newPanel ? $('.drawer-scroll', newPanel) : null;
    if (newScroll) newScroll.scrollTop = scrollTop;
  }

  async function retryDrawerVersions() {
    const d = state.drawer;
    if (!d.open || !d.project) return;
    d.versionsLoading = true;
    d.versionsError = null;
    rerenderDrawerPreservingScroll();
    const token = d.token;
    try {
      const encoded = encodeURIComponent(d.project.id || d.id);
      const versions = await apiGet(`/api/project/${encoded}/versions`);
      if (!d.open || token !== d.token) return;
      d.versions = (Array.isArray(versions) ? versions : []).map(normalizeVersion);
      d.versionsLoading = false;
      ensureDrawerSelectedInstance();
      rerenderDrawerPreservingScroll();
    } catch (err) {
      if (!d.open || token !== d.token) return;
      d.versionsLoading = false;
      d.versionsError = friendlyError(err);
      rerenderDrawerPreservingScroll();
    }
  }

  function instanceSelectHtml(extraClass = '') {
    const list = state.instances.list || [];
    const selectedId = state.drawer.selectedInstanceId || '';
    const options = list
      .map(
        (inst) =>
          `<option value="${escapeAttr(inst.id)}"${inst.id === selectedId ? ' selected' : ''}>${escapeHtml(inst.name)}${inst.mcVersion ? ` · ${escapeHtml(inst.mcVersion)}` : ''}${inst.loader && inst.loader.type ? ` · ${escapeHtml(loaderLabel(inst.loader.type))}` : ''}</option>`
      )
      .join('');
    return (
      `<select class="select select-sm${extraClass ? ' ' + extraClass : ''}" data-role="instance-select" ` +
      `aria-label="选择目标实例"${list.length ? '' : ' disabled'}>` +
      (list.length ? options : `<option value="">暂无实例</option>`) +
      `</select>`
    );
  }

  function syncDrawerCompatibility() {
    const d = state.drawer;
    if (!d.open || !d.project) return;
    if (d.project.projectType !== 'mod') return;
    const instance = selectedDrawerInstance();
    const hasInstances = (state.instances.list || []).length > 0;
    const compat = compatibleVersionFor(instance);
    const primaryBtn = $('[data-drawer-primary-install]');
    const hint = $('[data-drawer-primary-hint]');
    if (primaryBtn) {
      if (compat) primaryBtn.dataset.versionId = compat.id;
      else primaryBtn.dataset.versionId = '';
      primaryBtn.disabled = !hasInstances || !compat;
      primaryBtn.title = !hasInstances
        ? '请先创建一个实例'
        : !compat
          ? '所选实例无兼容版本，请在下方版本列表手动选择'
          : '';
    }
    if (hint) {
      hint.textContent = !hasInstances
        ? '暂无实例，请先创建实例'
        : compat
          ? `兼容版本 ${compat.name}`
          : '所选实例无兼容版本，请在下方版本列表手动选择';
    }
    $$('#detailDrawer .version-row').forEach((row) => {
      const version = d.versions.find((item) => item.id === row.dataset.versionId);
      if (!version) return;
      const compatible = instance ? versionMatchesInstance(version, instance) : false;
      row.classList.toggle('is-incompatible', !!instance && !compatible);
      const installBtn = $('[data-action="install-mod"]', row);
      if (installBtn) {
        installBtn.disabled = !instance || !compatible;
        installBtn.title = !instance
          ? '请先创建一个实例'
          : !compatible
            ? '与所选实例的游戏版本/加载器不兼容'
            : '';
      }
    });
  }

  function bindDrawerInteractions(panel) {
    if (!panel) return;
    const select = $('[data-role="instance-select"]', panel);
    if (select) {
      select.addEventListener('change', () => {
        state.drawer.selectedInstanceId = select.value;
        syncDrawerCompatibility();
        if (state.drawer.onlyCompatible && drawerCompatibilityApplies()) renderDrawerVersions();
      });
    }
    const toggle = $('#onlyCompatible', panel);
    if (toggle) {
      toggle.addEventListener('change', () => {
        state.drawer.onlyCompatible = toggle.checked;
        renderDrawerVersions();
      });
    }
  }

  function patchInstanceSelects() {
    if (!state.drawer.open) return;
    ensureDrawerSelectedInstance();
    const list = state.instances.list || [];
    $$('#detailDrawer [data-role="instance-select"]').forEach((select) => {
      select.innerHTML = list.length
        ? list
            .map(
              (inst) =>
                `<option value="${escapeAttr(inst.id)}">${escapeHtml(inst.name)}${inst.mcVersion ? ` · ${escapeHtml(inst.mcVersion)}` : ''}${inst.loader && inst.loader.type ? ` · ${escapeHtml(loaderLabel(inst.loader.type))}` : ''}</option>`
            )
            .join('')
        : `<option value="">暂无实例</option>`;
      select.disabled = !list.length;
      if (list.length && state.drawer.selectedInstanceId) select.value = state.drawer.selectedInstanceId;
    });
    syncDrawerCompatibility();
  }

  function versionActionsHtml(version, projectType) {
    const versionId = escapeAttr(version.id);
    if (projectType === 'modpack') {
      return (
        `<button type="button" class="btn btn-primary btn-sm" data-action="install-modpack" data-version-id="${versionId}">${icon('layers')}一键安装</button>` +
        `<span class="hint">将创建新实例并安装整合包</span>`
      );
    }
    if (projectType === 'mod') {
      const instance = selectedDrawerInstance();
      const compatible = instance ? versionMatchesInstance(version, instance) : false;
      const disabled = !instance || !compatible;
      const reason = !instance
        ? '请先创建一个实例'
        : !compatible
          ? '与所选实例的游戏版本/加载器不兼容'
          : '';
      return (
        `<button type="button" class="btn btn-primary btn-sm" data-action="install-mod" data-version-id="${versionId}"${disabled ? ' disabled' : ''}${reason ? ` title="${escapeAttr(reason)}"` : ''}>${icon('package')}安装到实例</button>` +
        `<button type="button" class="btn btn-secondary btn-sm" data-action="download-library" data-version-id="${versionId}">${icon('download')}仅下载</button>`
      );
    }
    return (
      `<button type="button" class="btn btn-primary btn-sm" data-action="download-library" data-version-id="${versionId}">${icon('download')}下载</button>` +
      `<span class="hint">保存到本地下载目录</span>`
    );
  }

  function versionRowHtml(version, projectType) {
    const expanded = state.drawer.expanded.has(version.id);
    const instance = selectedDrawerInstance();
    const incompatible =
      projectType === 'mod' && !!instance && !versionMatchesInstance(version, instance);
    const gameChips = version.gameVersions
      .slice(0, 6)
      .map((v) => `<span class="chip">${escapeHtml(v)}</span>`)
      .join('');
    const moreGames =
      version.gameVersions.length > 6
        ? `<span class="chip chip-more" title="${escapeAttr(version.gameVersions.join(', '))}">+${version.gameVersions.length - 6}</span>`
        : '';
    const loaderChips = version.loaders
      .slice(0, 4)
      .map((l) => `<span class="chip chip-accent">${escapeHtml(loaderLabel(l))}</span>`)
      .join('');
    const file = version.files.find((f) => f && f.primary) || version.files[0] || null;
    const fileMeta = file
      ? `<span class="chip" title="${escapeAttr(file.filename || '')}">${icon('file')}${escapeHtml(file.filename || '文件')}${file.size ? ` · ${fmtBytes(file.size)}` : ''}</span>`
      : '';
    return (
      `<article class="version-row${incompatible ? ' is-incompatible' : ''}" data-version-id="${escapeAttr(version.id)}">` +
      `<div class="version-top">` +
      `<div class="version-info">` +
      `<div class="version-title-line">` +
      `<span class="version-name">${escapeHtml(version.name)}</span>` +
      (version.versionNumber && version.versionNumber !== version.name
        ? `<span class="version-number">${escapeHtml(version.versionNumber)}</span>`
        : '') +
      `<span class="version-date" title="${escapeAttr(fmtDateTime(version.datePublished))}">${escapeHtml(fmtDate(version.datePublished))}</span>` +
      `</div>` +
      `<div class="version-chips">${loaderChips}${gameChips}${moreGames}${fileMeta}</div>` +
      `</div>` +
      `<div class="version-side"><span class="version-downloads" title="该版本下载量">${icon('download')}${fmtNum(version.downloads)}</span></div>` +
      `</div>` +
      `<div class="version-actions">${versionActionsHtml(version, projectType)}` +
      (version.changelog
        ? `<span class="spacer"></span><button type="button" class="btn btn-ghost btn-xs" data-action="toggle-changelog" aria-expanded="${expanded}">${icon('chevron-right')}更新日志</button>`
        : '') +
      `</div>` +
      (version.changelog
        ? `<div class="changelog"${expanded ? '' : ' hidden'}><div class="${markdownClassFor('sm')}">${renderMarkdown(version.changelog)}</div></div>`
        : '') +
      `</article>`
    );
  }

  function drawerPrimaryHtml() {
    const d = state.drawer;
    const project = d.project;
    if (!project) return '';
    if (d.versionsLoading) {
      return `<div class="drawer-primary">${icon('info')}<span class="hint">正在加载版本列表…</span></div>`;
    }
    if (d.versionsError) {
      return (
        `<div class="drawer-primary">${icon('alert')}<span class="hint">版本列表加载失败：${escapeHtml(d.versionsError)}</span>` +
        `<button type="button" class="btn btn-secondary btn-sm" data-action="retry-versions">${icon('refresh')}重试</button></div>`
      );
    }
    const latest = d.versions[0] || null;
    if (!latest) {
      return `<div class="drawer-primary">${icon('info')}<span class="hint">该项目暂时没有可用的下载版本。</span></div>`;
    }
    const type = project.projectType;
    const versionId = escapeAttr(latest.id);
    if (type === 'modpack') {
      return (
        `<div class="drawer-primary">${icon('layers')}` +
        `<button type="button" class="btn btn-primary" data-action="install-modpack" data-version-id="${versionId}">一键安装整合包</button>` +
        `<span class="hint">最新版本 ${escapeHtml(latest.name)} · 将创建新实例</span></div>`
      );
    }
    if (type === 'mod') {
      const instance = selectedDrawerInstance();
      const hasInstances = (state.instances.list || []).length > 0;
      const compat = compatibleVersionFor(instance);
      const disabled = !hasInstances || !compat;
      const reason = !hasInstances
        ? '请先创建一个实例'
        : !compat
          ? '所选实例无兼容版本，请在下方版本列表手动选择'
          : '';
      const hintText = !hasInstances
        ? '暂无实例，请先创建实例'
        : compat
          ? `兼容版本 ${compat.name}`
          : '所选实例无兼容版本，请在下方版本列表手动选择';
      return (
        `<div class="drawer-primary">${icon('package')}${instanceSelectHtml()}` +
        `<button type="button" class="btn btn-primary btn-sm" data-action="install-mod" data-drawer-primary-install data-version-id="${compat ? escapeAttr(compat.id) : ''}"${disabled ? ' disabled' : ''}${reason ? ` title="${escapeAttr(reason)}"` : ''}>安装到实例</button>` +
        `<button type="button" class="btn btn-secondary btn-sm" data-action="download-library" data-version-id="${versionId}">${icon('download')}仅下载最新</button>` +
        `<span class="hint" data-drawer-primary-hint>${escapeHtml(hintText)}</span></div>`
      );
    }
    return (
      `<div class="drawer-primary">${icon('download')}` +
      `<button type="button" class="btn btn-primary" data-action="download-library" data-version-id="${versionId}">下载最新版本</button>` +
      `<span class="hint">最新版本 ${escapeHtml(latest.name)} · 保存到本地下载目录</span></div>`
    );
  }

  function versionSectionHtml() {
    const d = state.drawer;
    if (d.versionsLoading) return versionSkeletonHtml();
    if (d.versionsError) {
      return (
        `<div class="version-empty">加载版本列表失败：${escapeHtml(d.versionsError)} ` +
        `<button type="button" class="btn btn-secondary btn-sm" data-action="retry-versions">${icon('refresh')}重试</button></div>`
      );
    }
    if (!d.versions.length) {
      return `<div class="version-empty">暂无可用的版本。</div>`;
    }
    ensureDrawerSelectedInstance();
    const visible = drawerVisibleVersions();
    if (!visible.length) {
      return (
        `<div class="version-empty">所选实例没有兼容的版本。` +
        `关闭上方「仅显示兼容所选实例」可以查看全部版本，或在实例页切换实例。</div>`
      );
    }
    const remaining = visible.length - d.versionLimit;
    return (
      `<div class="version-list" id="versionList">${visible
        .slice(0, d.versionLimit)
        .map((v) => versionRowHtml(v, d.project ? d.project.projectType : 'mod'))
        .join('')}</div>` +
      `<div id="versionMore" style="text-align:center;margin-top:14px">${
        remaining > 0
          ? `<button type="button" class="btn btn-secondary btn-sm" data-action="more-versions">${icon('chevron-down')}显示更多版本（剩余 ${remaining} 个）</button>`
          : ''
      }</div>`
    );
  }

  function renderDrawerVersions() {
    const d = state.drawer;
    const listEl = $('#versionList');
    if (!listEl) {
      renderDetailDrawer(null, false);
      return;
    }
    ensureDrawerSelectedInstance();
    const visible = drawerVisibleVersions();
    listEl.innerHTML = visible
      .slice(0, d.versionLimit)
      .map((v) => versionRowHtml(v, d.project ? d.project.projectType : 'mod'))
      .join('');
    const moreEl = $('#versionMore');
    if (moreEl) {
      const remaining = visible.length - d.versionLimit;
      moreEl.innerHTML =
        remaining > 0
          ? `<button type="button" class="btn btn-secondary btn-sm" data-action="more-versions">${icon('chevron-down')}显示更多版本（剩余 ${remaining} 个）</button>`
          : '';
    }
    const countEl = $('#versionCount');
    if (countEl) countEl.textContent = drawerVersionCountText();
    syncDrawerCompatibility();
  }

  function renderDrawerSkeleton(prefillHit) {
    const panel = $('#detailDrawer');
    if (!panel) return;
    const title = prefillHit && prefillHit.title ? prefillHit.title : '';
    panel.innerHTML =
      `<button type="button" class="drawer-close" data-action="close-drawer" aria-label="关闭详情">${icon('x')}</button>` +
      `<div class="drawer-loading">` +
      `<div class="skeleton drawer-skeleton-banner"></div>` +
      `<div style="display:flex;gap:14px;align-items:center">` +
      `<div class="skeleton" style="width:80px;height:80px;border-radius:18px;flex:none"></div>` +
      `<div style="flex:1;display:flex;flex-direction:column;gap:9px">` +
      `<div class="skeleton sk-line" style="height:22px;width:60%"></div>` +
      `<div class="skeleton sk-line w-40"></div>` +
      `</div></div>` +
      (title ? `<p class="muted">正在加载「${escapeHtml(title)}」的详情…</p>` : `<p class="muted">正在加载项目详情…</p>`) +
      `<div class="skeleton" style="height:14px;width:100%"></div>` +
      `<div class="skeleton" style="height:14px;width:92%"></div>` +
      `<div class="skeleton" style="height:14px;width:78%"></div>` +
      `<div class="skeleton" style="height:80px;border-radius:13px"></div>` +
      `<div class="skeleton" style="height:80px;border-radius:13px"></div>` +
      `</div>`;
  }

  function renderDetailDrawer(prefillHit, loading) {
    const panel = $('#detailDrawer');
    if (!panel) return;
    if (loading) {
      renderDrawerSkeleton(prefillHit);
      return;
    }
    const d = state.drawer;
    if (d.error) {
      panel.innerHTML =
        `<button type="button" class="drawer-close" data-action="close-drawer" aria-label="关闭详情">${icon('x')}</button>` +
        `<div class="drawer-scroll"><div class="drawer-section" style="padding-top:64px">` +
        errorStateHtml(`加载项目详情失败：${d.error}`, 'retry-project', '重新加载') +
        `</div></div>`;
      return;
    }
    const project = d.project;
    if (!project) return;
    ensureDrawerSelectedInstance();
    const banner = drawerBannerUrl(project);
    const owner = d.members.find((m) => m.role === 'owner') || d.members[0] || null;
    const categoryChips = project.categories
      .slice(0, 8)
      .map((c) => `<span class="chip">${escapeHtml(categoryLabel(c))}</span>`)
      .join('');
    const loaderChips = project.loaders
      .slice(0, 5)
      .map((l) => `<span class="chip chip-accent">${escapeHtml(loaderLabel(l))}</span>`)
      .join('');
    const links = [];
    const modrinthLink = drawerTypeLink(project);
    if (modrinthLink) {
      links.push(
        `<a class="btn btn-secondary btn-sm" href="${escapeAttr(modrinthLink)}" target="_blank" rel="noopener noreferrer">${icon('globe')}在 Modrinth 查看</a>`
      );
    }
    const sourceUrl = safeHttpUrl(project.sourceUrl);
    if (sourceUrl) {
      links.push(
        `<a class="btn btn-ghost btn-sm" href="${escapeAttr(sourceUrl)}" target="_blank" rel="noopener noreferrer">${icon('link')}源代码</a>`
      );
    }
    const issuesUrl = safeHttpUrl(project.issuesUrl);
    if (issuesUrl) {
      links.push(
        `<a class="btn btn-ghost btn-sm" href="${escapeAttr(issuesUrl)}" target="_blank" rel="noopener noreferrer">${icon('alert')}问题反馈</a>`
      );
    }

    panel.innerHTML =
      `<button type="button" class="drawer-close" data-action="close-drawer" aria-label="关闭详情">${icon('x')}</button>` +
      `<div class="drawer-scroll">` +
      `<div class="detail-banner">${banner ? imgTag(banner, project.title, '', 'modrinthCdn') : ''}</div>` +
      `<div class="detail-head">` +
      `<div class="detail-icon">${imgTag(project.iconUrl, project.title)}</div>` +
      `<div class="detail-head-main">` +
      `<div class="chip-row" style="margin:0 0 8px">${loaderChips}<span class="chip">${escapeHtml(TYPE_LABELS[project.projectType] || project.projectType)}</span></div>` +
      `<h2 class="detail-title">${escapeHtml(project.title)}</h2>` +
      `<div class="detail-author">${icon('user')}<span>${escapeHtml(owner ? owner.name : '未知作者')}</span>` +
      (d.members.length > 1 ? `<span class="faint">· 共 ${d.members.length} 位作者</span>` : '') +
      `</div>` +
      `<p class="detail-desc">${escapeHtml(project.description || '暂无简介')}</p>` +
      `</div></div>` +
      `<div class="drawer-section">` +
      `<div class="detail-stats">` +
      `<div class="stat"><b>${fmtNum(project.downloads)}</b><span class="stat-label">下载量</span></div>` +
      `<div class="stat"><b>${fmtNum(project.followers)}</b><span class="stat-label">关注数</span></div>` +
      `<div class="stat"><b>${project.gameVersions.length}</b><span class="stat-label">游戏版本</span></div>` +
      `<div class="stat"><b>${escapeHtml(project.license ? project.license.id || project.license.name || '—' : '—')}</b><span class="stat-label">许可协议</span></div>` +
      `<div class="stat"><b>${escapeHtml(fmtRelative(project.dateModified))}</b><span class="stat-label">最近更新</span></div>` +
      `</div>` +
      (categoryChips ? `<div class="chip-row">${categoryChips}</div>` : '') +
      (links.length ? `<div class="detail-links">${links.join('')}</div>` : '') +
      `</div>` +
      drawerPrimaryHtml() +
      `<div class="drawer-section">` +
      `<div class="section-head"><h3>${icon('file')}简介</h3></div>` +
      `<div class="${markdownClassFor()}">${renderMarkdown(project.body)}</div>` +
      `</div>` +
      `<div class="drawer-section">` +
      `<div class="section-head"><h3>${icon('list')}版本</h3>` +
      `<div class="version-head-tools">` +
      (project.projectType === 'mod'
        ? `<label class="only-compatible" title="只显示与所选实例游戏版本/加载器兼容的版本"><input type="checkbox" id="onlyCompatible"${d.onlyCompatible ? ' checked' : ''}${(state.instances.list || []).length && !d.versionsLoading && !d.versionsError ? '' : ' disabled'} /><span>仅显示兼容所选实例</span></label>`
        : '') +
      `<span class="count" id="versionCount">${escapeHtml(drawerVersionCountText())}</span></div></div>` +
      versionSectionHtml() +
      `</div>` +
      `</div>`;

    bindDrawerInteractions(panel);
    syncDrawerCompatibility();
  }

  async function openProject(idOrSlug, hit) {
    if (!idOrSlug) return;
    closeLogDrawer();
    const drawer = state.drawer;
    drawer.open = true;
    drawer.id = String(idOrSlug);
    drawer.loading = true;
    drawer.error = null;
    drawer.project = null;
    drawer.members = [];
    drawer.versions = [];
    drawer.versionsLoading = true;
    drawer.versionsError = null;
    drawer.versionLimit = 20;
    drawer.expanded = new Set();
    drawer.selectedInstanceId = '';
    drawer.onlyCompatible = true;
    drawer.token += 1;
    drawer.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const token = drawer.token;

    const panel = $('#detailDrawer');
    if (panel) {
      panel.classList.add('is-open');
      panel.setAttribute('aria-hidden', 'false');
    }
    showDrawerBackdrop();
    renderDrawerSkeleton(hit || null);
    const closeBtn = $('#detailDrawer .drawer-close');
    if (closeBtn) {
      try {
        closeBtn.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    }

    ensureInstances()
      .then(() => {
        if (!drawer.open || token !== drawer.token) return;
        ensureDrawerSelectedInstance();
        patchInstanceSelects();
        if (drawer.project && drawer.onlyCompatible && drawerCompatibilityApplies()) {
          ensureDrawerSelectedInstance();
          renderDrawerVersions();
        }
      })
      .catch(() => {});

    const encoded = encodeURIComponent(idOrSlug);
    const projectPromise = apiGet(`/api/project/${encoded}`);
    const versionsPromise = apiGet(`/api/project/${encoded}/versions`);

    projectPromise
      .then((detail) => {
        if (token !== drawer.token) return;
        const normalized = normalizeProject(detail && detail.project, detail && detail.members);
        drawer.project = normalized.project;
        drawer.members = normalized.members;
        drawer.loading = false;
        drawer.error = null;
        ensureDrawerSelectedInstance();
        renderDetailDrawer(null, false);
        patchInstanceSelects();
        if (!drawer.versionsLoading) {
          if (drawer.onlyCompatible && drawerCompatibilityApplies()) renderDrawerVersions();
        }
      })
      .catch((err) => {
        if (token !== drawer.token) return;
        drawer.loading = false;
        drawer.versionsLoading = false;
        drawer.error = friendlyError(err);
        renderDetailDrawer(null, false);
        if (err && err.offline) setHealth(false);
      });

    versionsPromise
      .then((versions) => {
        if (token !== drawer.token) return;
        drawer.versions = (Array.isArray(versions) ? versions : []).map(normalizeVersion);
        drawer.versionsLoading = false;
        drawer.versionsError = null;
        if (drawer.project) {
          ensureDrawerSelectedInstance();
          rerenderDrawerPreservingScroll();
          if (drawer.onlyCompatible && drawerCompatibilityApplies()) renderDrawerVersions();
        }
      })
      .catch((err) => {
        if (token !== drawer.token) return;
        drawer.versionsLoading = false;
        drawer.versionsError = friendlyError(err);
        if (drawer.project) rerenderDrawerPreservingScroll();
      });
  }

  /* ==========================================================================
   * 十六、实例页
   * ======================================================================== */
  async function ensureInstances(force = false) {
    const box = state.instances;
    if (box.loaded && !force) return box.list;
    if (box.promise && !force) return box.promise;
    box.loading = true;
    const request = apiGet('/api/instances')
      .then((data) => {
        box.list = (Array.isArray(data && data.instances) ? data.instances : []).map(normalizeInstance);
        box.loaded = true;
        box.error = null;
        return box.list;
      })
      .catch((err) => {
        box.error = friendlyError(err);
        throw err;
      })
      .finally(() => {
        box.loading = false;
        if (box.promise === request) box.promise = null;
      });
    box.promise = request;
    return request;
  }

  function findInstance(id) {
    return (state.instances.list || []).find((inst) => inst.id === id) || null;
  }

  function instanceJobFor(instanceId) {
    return (
      state.jobs.find(
        (job) => jobIsActive(job) && job.meta && (job.meta.instanceId === instanceId || job.meta.instance_id === instanceId)
      ) || null
    );
  }

  function skeletonInstanceCards(count = 3) {
    return Array.from({ length: count })
      .map(
        () =>
          `<div class="icard" aria-hidden="true">` +
          `<div class="icard-head"><div class="skeleton" style="width:48px;height:48px;border-radius:14px;flex:none"></div>` +
          `<div style="flex:1;display:flex;flex-direction:column;gap:8px"><div class="skeleton sk-line title"></div><div class="skeleton sk-line w-40 h-8"></div></div></div>` +
          `<div class="skeleton" style="height:58px;border-radius:13px"></div>` +
          `<div style="display:flex;gap:8px"><div class="skeleton" style="height:32px;width:32%;border-radius:999px"></div><div class="skeleton" style="height:32px;width:32%;border-radius:999px"></div><div class="skeleton" style="height:32px;width:32%;border-radius:999px"></div></div>` +
          `</div>`
      )
      .join('');
  }

  function pageToolbarHtml(opts) {
    return (
      `<div class="page-toolbar">` +
      `<h2>${icon(opts.icon)}${escapeHtml(opts.title)}</h2>` +
      `<span class="count" id="${escapeAttr(opts.countId || '')}">${escapeHtml(opts.countText || '')}</span>` +
      `<div class="spacer"></div>` +
      (opts.actions || '') +
      `</div>`
    );
  }

  function instancesToolbarActions() {
    return (
      `<button type="button" class="btn btn-secondary btn-sm" data-action="refresh-instances">${icon('refresh')}刷新</button>` +
      `<button type="button" class="btn btn-primary btn-sm" data-action="create-instance">${icon('plus')}新建实例</button>`
    );
  }

  function instanceStatusMeta(instance) {
    if (!instance) return { label: '待安装', badge: 'badge-queued', installing: false };
    if (instance.installState === 'installing') return { label: '安装中', badge: 'badge-running', installing: true };
    if (instance.installState === 'error') return { label: '异常', badge: 'badge-error', installing: false };
    if (instance.mcVersion) return { label: '就绪', badge: 'badge-done', installing: false };
    return { label: '待安装', badge: 'badge-queued', installing: false };
  }

  function instanceCardHtml(instance) {
    const job = instanceJobFor(instance.id);
    const status = instanceStatusMeta(instance);
    const loaderText = instance.loader
      ? `${loaderLabel(instance.loader.type)}${instance.loader.version ? ` ${instance.loader.version}` : ''}`
      : '原版';
    const installLabel = status.label;
    const installClass = status.badge;
    const busy = !!job || status.installing;
    const iconHtml = instance.icon
      ? imgTag(instance.icon, instance.name)
      : icon('gamepad');
    return (
      `<article class="icard" data-instance-id="${escapeAttr(instance.id)}">` +
      `<div class="icard-head">` +
      `<div class="icard-icon">${iconHtml}</div>` +
      `<div class="icard-title"><h3 title="${escapeAttr(instance.name)}">${escapeHtml(instance.name)}</h3>` +
      `<div class="icard-chips">` +
      (instance.mcVersion ? `<span class="chip">${escapeHtml(instance.mcVersion)}</span>` : `<span class="chip">未指定版本</span>`) +
      `<span class="chip chip-accent">${escapeHtml(loaderText)}</span>` +
      (instance.optifine
        ? `<span class="chip chip-accent">OptiFine ${escapeHtml(instance.optifine.patch || instance.optifine.type || '')}</span>`
        : '') +
      `<span class="badge ${installClass}">${escapeHtml(installLabel)}</span>` +
      `</div></div></div>` +
      `<dl class="icard-stats">` +
      `<div><dt>目录大小</dt><dd title="${escapeAttr(fmtBytes(instance.sizeBytes))}">${escapeHtml(instance.sizeText || fmtBytes(instance.sizeBytes))}</dd></div>` +
      `<div><dt>最近启动</dt><dd>${escapeHtml(fmtRelative(instance.lastPlayed))}</dd></div>` +
      `<div><dt>来源</dt><dd title="${escapeAttr(instance.source && instance.source.title ? instance.source.title : '本地创建')}">${escapeHtml(instance.source && instance.source.title ? instance.source.title : '本地创建')}</dd></div>` +
      `</dl>` +
      `<div class="icard-job" data-instance-job${job ? '' : ' hidden'}>` +
      `<div class="icard-job-line"><span data-job-message>${escapeHtml(job ? job.message || job.title : '')}</span><span class="pct" data-job-pct>${job ? job.progress.toFixed(0) : 0}%</span></div>` +
      `<div class="progress"><div class="progress-fill" data-job-fill style="width:${job ? job.progress : 0}%"></div></div>` +
      `</div>` +
      `<div class="icard-actions">` +
      `<button type="button" class="btn btn-primary btn-sm" data-action="launch-instance" data-id="${escapeAttr(instance.id)}"${busy ? ' disabled' : ''}>${icon('play')}<span data-launch-label>${job ? '进行中…' : status.installing ? '安装中…' : '启动'}</span></button>` +
      `<button type="button" class="btn btn-secondary btn-sm" data-action="open-instance-folder" data-id="${escapeAttr(instance.id)}">${icon('folder')}文件夹</button>` +
      `<button type="button" class="btn btn-ghost btn-sm" data-action="rename-instance" data-id="${escapeAttr(instance.id)}">${icon('pencil')}重命名</button>` +
      `<span class="spacer"></span>` +
      `<button type="button" class="btn btn-danger-ghost btn-sm" data-action="delete-instance" data-id="${escapeAttr(instance.id)}" aria-label="删除实例 ${escapeAttr(instance.name)}">${icon('trash')}</button>` +
      `</div></article>`
    );
  }

  function renderInstancesList() {
    if (state.route !== 'instances') return;
    const view = $('#view');
    if (!view) return;
    let grid = $('#instanceGrid');
    if (!grid) {
      view.innerHTML =
        pageToolbarHtml({
          icon: 'gamepad',
          title: '我的实例',
          countId: 'instanceCount',
          countText: '',
          actions: instancesToolbarActions(),
        }) + `<div id="instanceGrid" class="instance-grid"></div>`;
      grid = $('#instanceGrid');
    }
    const count = $('#instanceCount');
    if (count) count.textContent = `${state.instances.list.length} 个实例`;
    if (!grid) return;
    if (state.instances.error && !state.instances.list.length) {
      grid.className = '';
      grid.innerHTML = errorStateHtml(`加载实例失败：${state.instances.error}`, 'retry-instances', '重新加载');
      return;
    }
    if (!state.instances.list.length) {
      grid.className = '';
      grid.innerHTML = emptyStateHtml({
        icon: 'gamepad',
        title: '还没有任何实例',
        text: '去发现页安装一个整合包，或者手动新建实例。首次启动时会自动下载游戏文件。',
        actions:
          `<a class="btn btn-primary" href="#/discover">${icon('compass')}去发现页</a>` +
          `<button type="button" class="btn btn-secondary" data-action="create-instance">${icon('plus')}新建实例</button>`,
      });
      return;
    }
    grid.className = 'instance-grid';
    grid.innerHTML = state.instances.list.map(instanceCardHtml).join('');
  }

  function updateInstanceJobIndicators() {
    if (state.route !== 'instances') return;
    $$('.icard[data-instance-id]').forEach((card) => {
      const id = card.dataset.instanceId;
      const job = instanceJobFor(id);
      const box = $('[data-instance-job]', card);
      const message = $('[data-job-message]', card);
      const pct = $('[data-job-pct]', card);
      const fill = $('[data-job-fill]', card);
      const launch = $('[data-action="launch-instance"]', card);
      const label = $('[data-launch-label]', card);
      const instance = findInstance(id);
      const status = instanceStatusMeta(instance);
      if (job) {
        if (box) box.hidden = false;
        if (message) message.textContent = job.message || job.title;
        if (pct) pct.textContent = `${job.progress.toFixed(0)}%`;
        if (fill) fill.style.width = `${job.progress}%`;
        if (launch) launch.disabled = true;
        if (label) label.textContent = job.type === 'launch' ? '启动中…' : '进行中…';
      } else if (status.installing) {
        if (box) {
          box.hidden = false;
          if (message) message.textContent = '正在安装游戏文件…';
          if (pct) pct.textContent = '…';
          const activeFill = $('[data-job-fill]', card);
          if (activeFill) activeFill.style.width = '100%';
        }
        if (launch) launch.disabled = true;
        if (label) label.textContent = '安装中…';
      } else {
        if (box) box.hidden = true;
        if (launch) launch.disabled = false;
        if (label) label.textContent = '启动';
      }
    });
  }

  async function renderInstancesView() {
    const view = $('#view');
    if (!view) return;
    const token = ++state.viewSeq;
    view.innerHTML =
      pageToolbarHtml({
        icon: 'gamepad',
        title: '我的实例',
        countId: 'instanceCount',
        countText: '加载中…',
        actions: instancesToolbarActions(),
      }) + `<div id="instanceGrid" class="instance-grid">${skeletonInstanceCards(3)}</div>`;
    try {
      await ensureInstances(true);
      if (token !== state.viewSeq || state.route !== 'instances') return;
      renderInstancesList();
    } catch (err) {
      if (token !== state.viewSeq || state.route !== 'instances') return;
      if (err && err.offline) setHealth(false);
      const grid = $('#instanceGrid');
      if (grid) {
        grid.className = '';
        grid.innerHTML = errorStateHtml(`加载实例失败：${friendlyError(err)}`, 'retry-instances', '重新加载');
      }
    }
  }

  async function getAppSettings() {
    if (state.settingsData && state.settingsData.settings) return state.settingsData.settings;
    try {
      const data = await apiGet('/api/settings');
      state.settingsData = data;
      return (data && data.settings) || {};
    } catch {
      return {};
    }
  }

  function setButtonBusy(btn, busy, busyLabel) {
    if (!btn) return;
    if (busy) {
      if (!btn.dataset.originalHtml) btn.dataset.originalHtml = btn.innerHTML;
      btn.disabled = true;
      btn.classList.add('btn-loading');
      if (busyLabel) btn.innerHTML = `${icon('refresh')}<span>${escapeHtml(busyLabel)}</span>`;
    } else {
      btn.disabled = false;
      btn.classList.remove('btn-loading');
      if (btn.dataset.originalHtml) {
        btn.innerHTML = btn.dataset.originalHtml;
        delete btn.dataset.originalHtml;
      }
    }
  }

  async function launchInstance(instance, btn) {
    if (!instance) return;
    if (instanceJobFor(instance.id)) {
      toast('该实例已有任务正在进行，请等待完成', 'warn');
      return;
    }
    const settings = await getAppSettings();
    setButtonBusy(btn, true, '启动中…');
    try {
      const data = await apiPost(`/api/instances/${encodeURIComponent(instance.id)}/launch`, {
        username: settings.username || 'Steve',
        memoryMB: Number(settings.memoryMB) || 4096,
      });
      if (!data || !data.jobId) throw new Error('服务端未返回任务 ID');
      toast(`正在启动「${instance.name}」…`, 'info', 2600);
      openLogDrawer(data.jobId, instance);
      jobPoller.refreshNow();
      updateInstanceJobIndicators();
    } catch (err) {
      toast(`启动失败：${friendlyError(err)}`, 'error', 6000);
    } finally {
      setButtonBusy(btn, false);
    }
  }

  async function openInstanceFolder(instance) {
    if (!instance) return;
    try {
      await apiPost(`/api/instances/${encodeURIComponent(instance.id)}/open-folder`);
      toast(`已在资源管理器中打开「${instance.name}」`, 'success', 2600);
    } catch (err) {
      toast(`打开文件夹失败：${friendlyError(err)}`, 'error', 5000);
    }
  }

  async function renameInstanceDialog(instance) {
    if (!instance) return;
    const name = await promptDialog({
      title: '重命名实例',
      label: '实例名称',
      value: instance.name,
      placeholder: '输入新的实例名称',
      confirmText: '保存',
      maxLength: 60,
    });
    if (name == null || name === instance.name) return;
    try {
      const data = await apiPatch(`/api/instances/${encodeURIComponent(instance.id)}`, { name });
      const updated = data && data.instance ? normalizeInstance(data.instance) : null;
      const index = state.instances.list.findIndex((i) => i.id === instance.id);
      if (index >= 0) state.instances.list[index] = updated || { ...instance, name };
      renderInstancesList();
      toast(`实例已重命名为「${name}」`, 'success');
    } catch (err) {
      toast(`重命名失败：${friendlyError(err)}`, 'error', 5000);
    }
  }

  async function deleteInstanceDialog(instance) {
    if (!instance) return;
    const ok = await confirmDialog({
      title: '删除实例',
      message: `确定要删除实例「${instance.name}」吗？`,
      note: '实例目录及其中所有文件都会被删除，此操作不可撤销。',
      confirmText: '删除实例',
      danger: true,
    });
    if (!ok) return;
    try {
      await apiDelete(`/api/instances/${encodeURIComponent(instance.id)}`);
      state.instances.list = state.instances.list.filter((i) => i.id !== instance.id);
      renderInstancesList();
      toast(`实例「${instance.name}」已删除`, 'success');
    } catch (err) {
      toast(`删除失败：${friendlyError(err)}`, 'error', 5000);
    }
  }

  const LOADER_ROW_META = [
    { key: 'fabric', label: 'Fabric' },
    { key: 'forge', label: 'Forge' },
    { key: 'neoforge', label: 'NeoForge' },
    { key: 'quilt', label: 'Quilt' },
  ];

  function loaderRowHtml(meta) {
    return (
      `<div class="loader-row" style="display:flex;align-items:center;gap:10px">` +
      `<label style="display:flex;align-items:center;gap:6px;min-width:96px;cursor:pointer"><input type="checkbox" data-loader-row="${meta.key}" /> ${meta.label}</label>` +
      `<select class="select" data-loader-version="${meta.key}" disabled style="flex:1;min-width:0"><option value="">自动（最新）</option></select>` +
      `</div>`
    );
  }

  async function createInstanceDialog(options = {}) {
    const versions = (state.tags && state.tags.gameVersions ? state.tags.gameVersions : [])
      .filter((v) => v.type === 'release')
      .slice(0, 100);
    let nameInput = null;
    let mcInput = null;
    let hint = null;
    let loadToken = 0;

    const readSelected = (modal) => {
      let type = '';
      let version = '';
      for (const meta of LOADER_ROW_META) {
        const box = $(`[data-loader-row="${meta.key}"]`, modal);
        const select = $(`[data-loader-version="${meta.key}"]`, modal);
        if (box && box.checked) {
          type = meta.key;
          version = select ? select.value : '';
          break;
        }
      }
      let optifine = null;
      const ofBox = $('[data-optifine-row]', modal);
      const ofSelect = $('[data-optifine-version]', modal);
      if (ofBox && ofBox.checked) {
        const raw = ofSelect ? ofSelect.value : '';
        if (raw) {
          const [ofType, ofPatch] = raw.split('|');
          optifine = { type: ofType, patch: ofPatch };
        } else {
          optifine = {};
        }
      }
      return { type, version, optifine };
    };

    const reloadVersions = async (modal) => {
      if (!mcInput || !mcInput.value.trim()) return;
      const mcVersion = mcInput.value.trim();
      const token = ++loadToken;
      if (hint) hint.textContent = '正在加载加载器版本...';
      for (const meta of LOADER_ROW_META) {
        const select = $(`[data-loader-version="${meta.key}"]`, modal);
        if (select) {
          select.innerHTML = '<option value="">自动（最新）</option>';
          select.disabled = true;
        }
      }
      const ofSelect = $('[data-optifine-version]', modal);
      if (ofSelect) {
        ofSelect.innerHTML = '<option value="">自动（最新稳定版）</option>';
        ofSelect.disabled = true;
      }
      const results = await Promise.all(
        LOADER_ROW_META.map((meta) =>
          apiGet(`/api/loaders/versions?type=${encodeURIComponent(meta.key)}&mcVersion=${encodeURIComponent(mcVersion)}`)
            .then((r) => ({ key: meta.key, versions: (r && r.versions) || [] }))
            .catch(() => ({ key: meta.key, versions: [], error: true }))
        )
      );
      let ofVersions = [];
      try {
        const r = await apiGet(`/api/optifine/versions?mcVersion=${encodeURIComponent(mcVersion)}`);
        ofVersions = (r && r.versions) || [];
      } catch {
        ofVersions = [];
      }
      if (token !== loadToken) return;
      for (const meta of LOADER_ROW_META) {
        const select = $(`[data-loader-version="${meta.key}"]`, modal);
        const box = $(`[data-loader-row="${meta.key}"]`, modal);
        if (!select) continue;
        const item = results.find((x) => x.key === meta.key);
        select.innerHTML =
          '<option value="">自动（最新）</option>' +
          (item && item.versions.length
            ? item.versions.map((v) => `<option value="${escapeAttr(v)}">${escapeHtml(v)}</option>`).join('')
            : '<option value="" disabled>（无可用版本）</option>');
        select.disabled = !(item && item.versions.length);
        if (box) box.disabled = !(item && item.versions.length);
      }
      if (ofSelect) {
        ofSelect.innerHTML =
          '<option value="">自动（最新稳定版）</option>' +
          (ofVersions.length
            ? ofVersions
                .map(
                  (v) =>
                    `<option value="${escapeAttr(`${v.type}|${v.patch}`)}">${escapeHtml(v.patch)}${v.preview ? '（预览）' : ''}${v.forge ? ` · ${escapeHtml(v.forge)}` : ''}</option>`
                )
                .join('')
            : '<option value="" disabled>（该版本没有 OptiFine）</option>');
        ofSelect.disabled = !ofVersions.length;
        const ofBox = $('[data-optifine-row]', modal);
        if (ofBox) ofBox.disabled = !ofVersions.length;
      }
      const missing = results.filter((x) => x.error).map((x) => x.key);
      if (hint) {
        hint.textContent = missing.length
          ? `部分加载器版本获取失败（${missing.join(', ')}），可留空自动选择或稍后重试。`
          : '基础加载器只能选一个；OptiFine 可与 Forge / Fabric / Quilt 同时安装（NeoForge 不兼容）。';
      }
    };

    await openModal({
      title: '新建实例',
      width: '620px',
      body:
        `<label class="field"><span class="field-label">实例名称</span><input id="newInstName" class="input" maxlength="60" placeholder="例如：我的 1.21 冒险整合包" data-autofocus /></label>` +
        `<label class="field"><span class="field-label">游戏版本</span><input id="newInstVersion" class="input" list="mcVersionList" value="${escapeAttr(options.mcVersion || (versions[0] ? versions[0].version : ''))}" placeholder="例如：1.21.1" /><datalist id="mcVersionList">${versions.map((v) => `<option value="${escapeAttr(v.version)}"></option>`).join('')}</datalist></label>` +
        `<div class="field"><span class="field-label">加载器（每个加载器一行：选择一个基础加载器，OptiFine 可同时勾选）</span>` +
        `<div style="display:flex;flex-direction:column;gap:10px;margin-top:10px">${LOADER_ROW_META.map(loaderRowHtml).join('')}` +
        `<div style="display:flex;align-items:center;gap:10px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.08)">` +
        `<label style="display:flex;align-items:center;gap:6px;min-width:96px;cursor:pointer"><input type="checkbox" data-optifine-row /> OptiFine</label>` +
        `<select class="select" data-optifine-version disabled style="flex:1;min-width:0"><option value="">自动（最新稳定版）</option></select>` +
        `</div></div>` +
        `<p class="field-hint" id="loaderHint">基础加载器只能选一个；OptiFine 可与 Forge / Fabric / Quilt 同时安装（NeoForge 不兼容）。</p></div>` +
        `<p class="field-hint">创建后会立即在后台下载全部游戏文件（Minecraft 本体、资源、加载器、OptiFine 等），实例卡片和下载页可查看进度。</p>`,
      actions: [
        { label: '取消', value: false, variant: 'btn-secondary' },
        { label: '创建实例', value: true, variant: 'btn-primary', primary: true },
      ],
      onMount: (modal) => {
        nameInput = $('#newInstName', modal);
        mcInput = $('#newInstVersion', modal);
        hint = $('#loaderHint', modal);

        for (const meta of LOADER_ROW_META) {
          const box = $(`[data-loader-row="${meta.key}"]`, modal);
          if (!box) continue;
          box.addEventListener('change', () => {
            if (!box.checked) return;
            for (const other of LOADER_ROW_META) {
              if (other.key === meta.key) continue;
              const ob = $(`[data-loader-row="${other.key}"]`, modal);
              if (ob) ob.checked = false;
            }
          });
        }
        const ofBox = $('[data-optifine-row]', modal);
        const ofSelect = $('[data-optifine-version]', modal);
        if (ofBox && ofSelect) {
          ofBox.addEventListener('change', () => {
            ofSelect.disabled = !ofBox.checked;
          });
        }
        if (mcInput) {
          let timer = null;
          const schedule = () => {
            clearTimeout(timer);
            timer = setTimeout(() => reloadVersions(modal), 350);
          };
          mcInput.addEventListener('change', schedule);
          mcInput.addEventListener('input', schedule);
        }
        reloadVersions(modal);
      },
      onAction: async (value, modal) => {
        if (value !== true) return true;
        const name = nameInput ? nameInput.value.trim() : '';
        if (!name) {
          showModalError(modal, '请输入实例名称');
          nameInput && nameInput.focus();
          return false;
        }
        const mcVersion = mcInput ? mcInput.value.trim() : '';
        if (!mcVersion) {
          showModalError(modal, '请输入游戏版本，例如 1.21.1');
          mcInput && mcInput.focus();
          return false;
        }
        const selected = readSelected(modal);
        if (selected.optifine && !selected.type) {
          showModalError(modal, 'OptiFine 需要同时选择一个基础加载器（Forge / Fabric / Quilt）');
          return false;
        }
        if (selected.optifine && selected.type === 'neoforge') {
          showModalError(modal, 'OptiFine 与 NeoForge 不兼容，请选择 Forge / Fabric / Quilt');
          return false;
        }
        try {
          const data = await apiPost('/api/instances', {
            name,
            mcVersion,
            loader: selected.type ? { type: selected.type, version: selected.version || null } : null,
          });
          const instance = data && data.instance;
          if (instance) {
            const payload = {};
            if (selected.optifine) payload.optifine = selected.optifine;
            await apiPost(`/api/instances/${encodeURIComponent(instance.id)}/prepare`, payload);
          }
          state.instances.loaded = false;
          await ensureInstances(true);
          if (state.route === 'instances') renderInstancesList();
          toast(`实例「${(instance && instance.name) || name}」已创建，正在后台下载全部游戏文件（进度见实例卡片 / 下载页）`, 'success', 5000);
          return true;
        } catch (err) {
          showModalError(modal, friendlyError(err));
          return false;
        }
      },
    });
  }

  /* ==========================================================================
   * 十七、下载页
   * ======================================================================== */
  function downloadsToolbarActions() {
    return (
      `<button type="button" class="btn btn-secondary btn-sm" data-action="refresh-jobs">${icon('refresh')}刷新</button>` +
      `<button type="button" class="btn btn-ghost btn-sm" data-action="clear-jobs">${icon('list')}清空已完成</button>`
    );
  }

  function renderDownloadsView() {
    const view = $('#view');
    if (!view) return;
    view.innerHTML =
      pageToolbarHtml({
        icon: 'download',
        title: '下载任务',
        countId: 'jobCount',
        countText: '加载中…',
        actions: downloadsToolbarActions(),
      }) + `<div id="jobList" class="job-list" aria-live="polite"></div>`;
    const list = $('#jobList');
    if (list) renderJobList(list);
    jobPoller.refreshNow();
  }

  function jobCardHtml(job) {
    const typeMeta = JOB_TYPE_META[job.type] || { label: job.type, icon: 'download' };
    const active = jobIsActive(job);
    const expanded = state.downloadsExpanded.has(job.id);
    const pct = job.status === 'done' ? 100 : clamp(job.progress, 0, 100);
    const fillClass =
      job.status === 'done' ? ' is-done' : job.status === 'error' ? ' is-error' : job.status === 'cancelled' ? ' is-cancelled' : '';
    const metrics = [`<span><b>${pct.toFixed(0)}%</b></span>`];
    if (job.status === 'running' && job.speedText) metrics.push(`<span class="speed">${escapeHtml(job.speedText)}</span>`);
    if (job.totalFiles > 0) metrics.push(`<span>文件 <b>${job.doneFiles}</b> / ${job.totalFiles}</span>`);
    if (job.totalBytes > 0) metrics.push(`<span>${escapeHtml(job.doneBytesText || fmtBytes(job.doneBytes))} / ${escapeHtml(job.totalBytesText || fmtBytes(job.totalBytes))}</span>`);
    const errorText = job.status === 'error' && job.error ? job.error : '';
    return (
      `<article class="job-card job-${escapeAttr(job.status)}" data-job-id="${escapeAttr(job.id)}">` +
      `<div class="job-head">` +
      `<div class="job-type-icon">${icon(typeMeta.icon)}</div>` +
      `<div class="job-title-wrap"><div class="job-title">${escapeHtml(job.title)}</div>` +
      `<div class="job-sub"><span>${escapeHtml(typeMeta.label)}任务</span><span>创建于 ${escapeHtml(fmtRelative(job.createdAt))}</span>` +
      (job.finishedAt ? `<span>结束于 ${escapeHtml(fmtRelative(job.finishedAt))}</span>` : '') +
      `</div></div>` +
      `<span class="badge badge-${escapeAttr(job.status)}">${escapeHtml(JOB_STATUS_LABELS[job.status] || job.status)}</span>` +
      `</div>` +
      `<div class="job-body">` +
      `<div class="progress${job.status === 'queued' ? ' progress-indeterminate' : ''}"><div class="progress-fill${fillClass}" style="width:${pct}%"></div></div>` +
      `<div class="job-metrics">${metrics.join('')}</div>` +
      (job.message || errorText
        ? `<div class="job-message${errorText ? ' is-error' : ''}">${escapeHtml(errorText || job.message)}</div>`
        : '') +
      `</div>` +
      `<div class="job-actions">` +
      (job.logs.length
        ? `<button type="button" class="btn btn-ghost btn-sm" data-action="toggle-job-logs" aria-expanded="${expanded}">${icon('terminal')}${expanded ? '收起日志' : '查看日志'}</button>`
        : '') +
      `<span class="spacer"></span>` +
      (active
        ? `<button type="button" class="btn btn-danger-ghost btn-sm" data-action="cancel-job">${icon('x')}取消任务</button>`
        : '') +
      `</div>` +
      (job.logs.length
        ? `<div class="job-logs"${expanded ? '' : ' hidden'}><pre>${escapeHtml(job.logs.slice(-300).join('\n'))}</pre></div>`
        : '') +
      `</article>`
    );
  }

  function renderJobList(container) {
    if (!container) return;
    const jobs = state.jobs.slice().sort((a, b) => {
      const rank = (s) => (s === 'running' ? 0 : s === 'queued' ? 1 : s === 'error' ? 2 : s === 'cancelled' ? 3 : 4);
      const diff = rank(a.status) - rank(b.status);
      if (diff !== 0) return diff;
      return String(b.createdAt).localeCompare(String(a.createdAt));
    });
    const count = $('#jobCount');
    if (count) count.textContent = jobs.length ? `${jobs.length} 个任务` : '暂无任务';
    container.className = 'job-list';
    if (!jobs.length) {
      container.className = '';
      container.innerHTML = emptyStateHtml({
        icon: 'download',
        title: '暂无下载任务',
        text: '在发现页安装模组、整合包或下载资源包后，任务与实时进度会显示在这里。',
        actions: `<a class="btn btn-primary" href="#/discover">${icon('compass')}去发现页</a>`,
      });
      return;
    }
    container.innerHTML = jobs.map(jobCardHtml).join('');
    $$('.job-logs pre', container).forEach((pre) => {
      pre.scrollTop = pre.scrollHeight;
    });
  }

  async function cancelJob(job) {
    if (!job) return;
    try {
      await apiPost(`/api/jobs/${encodeURIComponent(job.id)}/cancel`);
      toast(`已请求取消任务「${job.title}」`, 'info', 2600);
      jobPoller.refreshNow();
    } catch (err) {
      toast(`取消失败：${friendlyError(err)}`, 'error', 5000);
    }
  }

  async function clearFinishedJobs() {
    const ok = await confirmDialog({
      title: '清空已完成任务',
      message: '确定要清空所有已完成、失败或已取消的任务记录吗？',
      note: '只会清理任务历史记录，不会删除已经下载到本地的文件。正在运行的任务不会被清理。',
      confirmText: '清空记录',
    });
    if (!ok) return;
    try {
      await apiPost('/api/jobs/clear');
      await jobPoller.refreshNow();
      toast('已清空已完成的任务', 'success');
    } catch (err) {
      toast(`清空失败：${friendlyError(err)}`, 'error', 5000);
    }
  }

  /* ==========================================================================
   * 十八、设置页
   * ======================================================================== */
  function settingsSkeletonHtml() {
    return (
      pageToolbarHtml({ icon: 'settings', title: '设置', countText: '加载中…' }) +
      `<div class="settings-loading"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>`
    );
  }

  async function renderSettingsView(showReloadToast = false) {
    const view = $('#view');
    if (!view) return;
    const token = ++state.viewSeq;
    if (!state.settingsData) view.innerHTML = settingsSkeletonHtml();
    try {
      const data = await apiGet('/api/settings');
      if (token !== state.viewSeq || state.route !== 'settings') return;
      state.settingsData = data;
      buildSettingsDraft(data);
      renderSettingsForm();
      if (showReloadToast) toast('设置已重新加载', 'success', 2200);
    } catch (err) {
      if (token !== state.viewSeq || state.route !== 'settings') return;
      if (err && err.offline) setHealth(false);
      view.innerHTML =
        pageToolbarHtml({ icon: 'settings', title: '设置' }) +
        errorStateHtml(`加载设置失败：${friendlyError(err)}`, 'retry-settings', '重新加载');
    }
  }

  function buildSettingsDraft(data) {
    const settings = data && data.settings && typeof data.settings === 'object' ? data.settings : {};
    const mirrorsRaw = data && data.mirrors && typeof data.mirrors === 'object' ? data.mirrors : {};
    const groups =
      data && Array.isArray(data.groups) && data.groups.length ? data.groups.slice() : Object.keys(mirrorsRaw);
    const mirrors = {};
    groups.forEach((group) => {
      const list = Array.isArray(mirrorsRaw[group]) ? mirrorsRaw[group] : [];
      mirrors[group] = list.map((m) => ({
        name: String((m && m.name) || ''),
        base: String((m && m.base) || ''),
        enabled: !m || m.enabled !== false,
      }));
    });
    state.settingsGroups = groups;
    state.settingsJava = data && Array.isArray(data.java) ? data.java : [];
    state.settingsPaths = (data && data.paths) || {};
    state.settingsDraft = {
      memoryMB: clamp(Number(settings.memoryMB) || 4096, 512, 65536),
      maxConcurrent: clamp(Number(settings.maxConcurrent) || 4, 1, 16),
      downloadThreads: clamp(Number(settings.downloadThreads) || 4, 1, 16),
      javaPath: String(settings.javaPath || ''),
      username: String(settings.username || 'Steve'),
      authType: settings.authType === 'yggdrasil' ? 'yggdrasil' : 'offline',
      yggdrasilUrl: String(settings.yggdrasilUrl || ''),
      yggdrasilEmail: String(settings.yggdrasilEmail || ''),
      yggdrasilPassword: String(settings.yggdrasilPassword || ''),
      mirrorMode: ['auto', 'official', 'mirror'].includes(settings.mirrorMode) ? settings.mirrorMode : 'auto',
      mirrors,
    };
  }

  function mirrorRowHtml(group, mirror, index) {
    return (
      `<div class="mirror-row" data-mirror-group="${escapeAttr(group)}" data-mirror-index="${index}">` +
      `<label class="switch" title="启用该镜像"><input type="checkbox" data-mirror-field="enabled"${mirror.enabled !== false ? ' checked' : ''} aria-label="启用该镜像" /><span class="switch-track"></span></label>` +
      `<input class="input input-sm mirror-name" data-mirror-field="name" value="${escapeAttr(mirror.name)}" placeholder="镜像名称" aria-label="镜像名称" />` +
      `<input class="input input-sm mirror-base" data-mirror-field="base" value="${escapeAttr(mirror.base)}" placeholder="https://..." spellcheck="false" aria-label="镜像根地址" />` +
      `<span class="mirror-ms" data-mirror-ms title="点击「测速」查看延迟">—</span>` +
      `<button type="button" class="btn btn-ghost btn-icon btn-sm" data-action="remove-mirror" aria-label="删除该镜像">${icon('trash')}</button>` +
      `</div>`
    );
  }

  function mirrorGroupHtml(group) {
    const draft = state.settingsDraft;
    const meta = MIRROR_GROUP_META[group] || { label: group, description: '自定义镜像分组' };
    const list = (draft.mirrors[group] || [])
      .map((mirror, index) => mirrorRowHtml(group, mirror, index))
      .join('');
    return (
      `<div class="mirror-group" data-mirror-group-box="${escapeAttr(group)}">` +
      `<div class="mirror-group-head"><div class="grow"><h4>${escapeHtml(meta.label)}</h4><p>${escapeHtml(meta.description)}</p></div>` +
      `<button type="button" class="btn btn-ghost btn-sm" data-action="test-mirror" data-group="${escapeAttr(group)}">${icon('gauge')}测速</button></div>` +
      (list ? `<div class="mirror-list">${list}</div>` : `<p class="field-hint">暂无镜像条目，可点击下方按钮添加。</p>`) +
      `<button type="button" class="btn btn-ghost btn-sm add-mirror" data-action="add-mirror" data-group="${escapeAttr(group)}">${icon('plus')}添加镜像</button>` +
      `</div>`
    );
  }

  function renderSettingsForm() {
    const view = $('#view');
    if (!view) return;
    const d = state.settingsDraft;
    if (!d) return;
    const java = state.settingsJava || [];
    const paths = state.settingsPaths || {};
    const groups = state.settingsGroups || [];
    const matchedJava = java.some((j) => j && j.path === d.javaPath);
    const javaOptions = java
      .map((j) => {
        if (!j || !j.path) return '';
        const selected = j.path === d.javaPath ? ' selected' : '';
        const label = `Java ${j.major || '?'} · ${j.version || ''}${j.vendor ? `（${j.vendor}）` : ''}`;
        return `<option value="${escapeAttr(j.path)}"${selected}>${escapeHtml(label)}</option>`;
      })
      .join('');
    const manualSelected = matchedJava ? '' : ' selected';
    const memoryPct = clamp(((d.memoryMB - 1024) / (16384 - 1024)) * 100, 0, 100);
    const authExtraHidden = d.authType === 'yggdrasil' ? '' : ' hidden';
    view.innerHTML =
      `<form class="settings" data-form="settings" novalidate>` +
      `<div class="settings-head"><h2>${icon('settings')}启动器设置</h2><span class="count">修改后点击「保存设置」生效</span><div class="spacer"></div>` +
      `<span class="hint" id="saveHint" role="status"></span>` +
      `<button type="button" class="btn btn-ghost btn-sm" data-action="reset-mirrors">${icon('refresh')}重置镜像源</button>` +
      `<button type="submit" class="btn btn-primary" data-action="save-settings">${icon('save')}保存设置</button>` +
      `</div>` +
      `<section class="settings-group card" aria-labelledby="settingsPerf">` +
      `<header><div class="grow"><h3 id="settingsPerf">${icon('cpu')}性能</h3><p>分配的游戏内存与并发下载数，修改后需要重新启动游戏生效。</p></div></header>` +
      `<div class="settings-fields">` +
      `<div class="field span-2"><span class="field-label">游戏内存（MB）</span>` +
      `<div class="memory-field"><input type="range" id="memoryRange" min="1024" max="16384" step="512" value="${clamp(d.memoryMB, 1024, 16384)}" style="--range-pct:${memoryPct}%" data-setting="memoryMB" aria-label="游戏内存滑块" />` +
      `<div class="memory-number"><input type="number" id="memoryNumber" class="input" min="512" max="65536" step="256" value="${d.memoryMB}" data-setting="memoryMB" aria-label="游戏内存数值" /><span>MB</span></div></div>` +
      `<div class="memory-scale"><span>1 GB</span><span>4 GB</span><span>8 GB</span><span>16 GB</span></div>` +
      `<p class="field-hint">建议根据系统内存设置，通常 4–8 GB 足够；内存过大会让游戏启动变慢。</p></div>` +
      `<label class="field"><span class="field-label">并发下载数</span><input class="input" type="number" min="1" max="16" step="1" value="${d.maxConcurrent}" data-setting="maxConcurrent" /><span class="field-hint">同时下载的文件数量，网络较慢时建议降低到 2–4。</span></label>` +
      `<label class="field"><span class="field-label">单文件下载线程</span><input class="input" type="number" min="1" max="16" step="1" value="${d.downloadThreads}" data-setting="downloadThreads" /><span class="field-hint">大于 4MB 的文件按 Range 分片并行下载（多线程），默认 4，建议 2–8。</span></label>` +
      `</div></section>` +
      `<section class="settings-group card" aria-labelledby="settingsJava">` +
      `<header><div class="grow"><h3 id="settingsJava">${icon('memory')}Java 运行时</h3><p>用于启动游戏的 java.exe；未填写时由服务端按版本自动选择。</p></div></header>` +
      `<div class="java-path-row">` +
      `<select class="select" data-java-select aria-label="选择检测到的 Java">` +
      `<option value="__manual__"${manualSelected}>手动输入路径…</option>${javaOptions}</select>` +
      `<input class="input" data-setting="javaPath" value="${escapeAttr(d.javaPath)}" placeholder="例如：C:\\Program Files\\Java\\jdk-21\\bin\\java.exe" spellcheck="false" aria-label="Java 可执行文件路径" />` +
      `<div class="java-hint">${icon('info')}${java.length ? `已检测到 ${java.length} 个 Java 运行时，可从上方下拉选择，也可以手动填写完整路径。` : '未检测到 Java，请手动填写 java.exe 的完整路径，否则启动时可能提示缺少 Java。'}</div>` +
      `</div></section>` +
      `<section class="settings-group card" aria-labelledby="settingsAccount">` +
      `<header><div class="grow"><h3 id="settingsAccount">${icon('user')}账号</h3><p>离线登录可直接进入游戏；外置登录支持 LittleSkin 等 Yggdrasil 认证服务。</p></div></header>` +
      `<div class="switch-row"><label class="switch"><input type="checkbox" id="authTypeSwitch"${d.authType === 'yggdrasil' ? ' checked' : ''} aria-label="启用外置登录" /><span class="switch-track"></span></label>` +
      `<div class="switch-row-text"><span class="switch-row-label">启用外置登录（Yggdrasil / authlib-injector）</span><span class="switch-row-hint">关闭时使用离线登录，用户名只影响本地存档与玩家名</span></div></div>` +
      `<div class="settings-fields" style="margin-top:14px">` +
      `<label class="field"><span class="field-label">离线用户名</span><input class="input" data-setting="username" maxlength="32" value="${escapeAttr(d.username)}" placeholder="Steve" /></label>` +
      `</div>` +
      `<div class="auth-extra" id="authExtra"${authExtraHidden}>` +
      `<label class="field span-2"><span class="field-label">认证服务器地址</span><input class="input" data-setting="yggdrasilUrl" value="${escapeAttr(d.yggdrasilUrl)}" placeholder="https://littleskin.cn/api/yggdrasil" spellcheck="false" /></label>` +
      `<label class="field"><span class="field-label">邮箱 / 用户名</span><input class="input" data-setting="yggdrasilEmail" value="${escapeAttr(d.yggdrasilEmail)}" placeholder="账号" autocomplete="username" /></label>` +
      `<label class="field"><span class="field-label">密码</span><input class="input" type="password" data-setting="yggdrasilPassword" value="${escapeAttr(d.yggdrasilPassword)}" placeholder="密码" autocomplete="current-password" /></label>` +
      `</div></section>` +
      `<section class="settings-group card" aria-labelledby="settingsMirrorMode">` +
      `<header><div class="grow"><h3 id="settingsMirrorMode">${icon('globe')}下载镜像策略</h3><p>控制镜像源与官方源的使用顺序：默认镜像优先、官方兜底。</p></div></header>` +
      `<div class="radio-cards">${MIRROR_MODES.map(
        (m) =>
          `<label class="radio-card"><input type="radio" name="mirrorMode" value="${m.value}" data-setting="mirrorMode"${d.mirrorMode === m.value ? ' checked' : ''} /><b>${escapeHtml(m.label)}</b><span>${escapeHtml(m.hint)}</span></label>`
      ).join('')}</div></section>` +
      `<section class="settings-group card" aria-labelledby="settingsMirrors">` +
      `<header><div class="grow"><h3 id="settingsMirrors">${icon('server')}镜像源</h3><p>为不同资源分组配置加速镜像；关闭开关后该镜像不会被使用。保存后立即生效。</p></div>` +
      `<button type="button" class="btn btn-secondary btn-sm" data-action="test-all-mirrors">${icon('gauge')}全部测速</button></header>` +
      `<div id="mirrorGroups">${groups.map(mirrorGroupHtml).join('')}</div>` +
      `<div class="mirror-test-all"><span>提示：测速结果为与镜像服务器的连接延迟，越低越快；失败通常表示网络不可达。</span></div>` +
      `</section>` +
      `<section class="settings-group card" aria-labelledby="settingsPaths">` +
      `<header><div class="grow"><h3 id="settingsPaths">${icon('folderOpen')}数据目录</h3><p>实例、下载文件和缓存所在的位置，点击按钮可在资源管理器中打开。</p></div></header>` +
      `<dl class="path-list">` +
      `<dt>数据目录</dt><dd>${escapeHtml(paths.data || '—')}</dd>` +
      `<dt>实例目录</dt><dd>${escapeHtml(paths.instances || '—')}</dd>` +
      `<dt>下载目录</dt><dd>${escapeHtml(paths.downloads || '—')}</dd>` +
      `<dt>项目根目录</dt><dd>${escapeHtml(paths.root || '—')}</dd>` +
      `</dl>` +
      `<div class="field-row" style="margin-top:14px;flex-wrap:wrap">` +
      `<button type="button" class="btn btn-secondary btn-sm" data-action="open-data-dir" data-dir="data">${icon('folderOpen')}打开数据目录</button>` +
      `<button type="button" class="btn btn-ghost btn-sm" data-action="open-data-dir" data-dir="downloads">${icon('download')}打开下载目录</button>` +
      `</div></section>` +
      `</form>`;
    bindSettingsForm();
    syncAuthFields();
    if (state.settingsFocus) {
      const focus = state.settingsFocus;
      state.settingsFocus = null;
      const row = $(`.mirror-row[data-mirror-group="${focus.group}"][data-mirror-index="${focus.index}"]`);
      const input = row ? $('[data-mirror-field="base"]', row) : null;
      if (input) input.focus();
    }
  }

  function bindSettingsForm() {
    const form = $('form[data-form="settings"]');
    if (!form) return;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      saveSettings();
    });
    form.addEventListener('input', onSettingsControlChange);
    form.addEventListener('change', onSettingsControlChange);
  }

  function onSettingsControlChange(event) {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const draft = state.settingsDraft;
    if (!draft) return;

    if (target.id === 'authTypeSwitch' && target instanceof HTMLInputElement) {
      draft.authType = target.checked ? 'yggdrasil' : 'offline';
      syncAuthFields();
      return;
    }

    if (target.dataset.setting) {
      const key = target.dataset.setting;
      if (key === 'mirrorMode') {
        draft.mirrorMode = target.value;
        return;
      }
      let value;
      if (target instanceof HTMLInputElement && target.type === 'checkbox') value = target.checked;
      else if (target instanceof HTMLInputElement && (target.type === 'number' || target.type === 'range')) value = Number(target.value);
      else value = target.value;

      if (key === 'memoryMB') {
        const memory = clamp(Math.round(Number(value) || 4096), 512, 65536);
        draft.memoryMB = memory;
        const range = $('#memoryRange');
        const number = $('#memoryNumber');
        if (range) {
          range.value = String(clamp(memory, 1024, 16384));
          range.style.setProperty('--range-pct', `${clamp(((clamp(memory, 1024, 16384) - 1024) / (16384 - 1024)) * 100, 0, 100)}%`);
        }
        if (number && document.activeElement !== number) number.value = String(memory);
        return;
      }
      if (key === 'maxConcurrent') {
        const concurrency = clamp(Math.round(Number(value) || 4), 1, 16);
        draft.maxConcurrent = concurrency;
        if (target instanceof HTMLInputElement && document.activeElement !== target) target.value = String(concurrency);
        return;
      }
      if (key === 'downloadThreads') {
        const threads = clamp(Math.round(Number(value) || 4), 1, 16);
        draft.downloadThreads = threads;
        if (target instanceof HTMLInputElement && document.activeElement !== target) target.value = String(threads);
        return;
      }
      draft[key] = value;
      return;
    }

    if (target.dataset.javaSelect !== undefined || target.matches('[data-java-select]')) {
      const select = target;
      if (select instanceof HTMLSelectElement) {
        if (select.value === '__manual__') {
          const input = $('[data-setting="javaPath"]');
          if (input) input.focus();
          return;
        }
        draft.javaPath = select.value;
        const input = $('[data-setting="javaPath"]');
        if (input) input.value = select.value;
      }
      return;
    }

    if (target.dataset.mirrorField) {
      const row = target.closest('.mirror-row');
      if (!row) return;
      const group = row.dataset.mirrorGroup;
      const index = Number(row.dataset.mirrorIndex);
      const list = draft.mirrors[group];
      if (!list || !list[index]) return;
      const field = target.dataset.mirrorField;
      if (field === 'enabled' && target instanceof HTMLInputElement) list[index].enabled = target.checked;
      else if (target instanceof HTMLInputElement) list[index][field] = target.value;
      return;
    }
  }

  function syncAuthFields() {
    const draft = state.settingsDraft;
    if (!draft) return;
    const extra = $('#authExtra');
    if (extra) extra.hidden = draft.authType !== 'yggdrasil';
  }

  async function saveSettings() {
    if (state.settingsSaving) return;
    const draft = state.settingsDraft;
    if (!draft) return;
    state.settingsSaving = true;
    const buttons = $$('[data-action="save-settings"]');
    buttons.forEach((btn) => {
      btn.disabled = true;
      btn.classList.add('btn-loading');
    });
    const hint = $('#saveHint');
    if (hint) hint.textContent = '正在保存…';
    try {
      const payload = {
        memoryMB: clamp(Math.round(Number(draft.memoryMB) || 4096), 512, 65536),
        maxConcurrent: clamp(Math.round(Number(draft.maxConcurrent) || 4), 1, 16),
        downloadThreads: clamp(Math.round(Number(draft.downloadThreads) || 4), 1, 16),
        javaPath: String(draft.javaPath || '').trim(),
        username: String(draft.username || 'Steve').trim() || 'Steve',
        authType: draft.authType === 'yggdrasil' ? 'yggdrasil' : 'offline',
        yggdrasilUrl: String(draft.yggdrasilUrl || '').trim(),
        yggdrasilEmail: String(draft.yggdrasilEmail || '').trim(),
        yggdrasilPassword: String(draft.yggdrasilPassword || ''),
        mirrorMode: draft.mirrorMode,
      };
      const settingsResult = await apiPost('/api/settings', payload);
      if (settingsResult && settingsResult.settings) {
        state.settingsData = { ...(state.settingsData || {}), settings: settingsResult.settings };
      }
      const groups = state.settingsGroups || [];
      for (const group of groups) {
        const mirrors = (draft.mirrors[group] || []).map((m) => ({
          name: String(m.name || '').trim() || '自定义镜像',
          base: String(m.base || '').trim().replace(/\/+$/, ''),
          enabled: m.enabled !== false,
        }));
        await apiPost('/api/settings/mirrors', { group, mirrors });
      }
      if (hint) hint.textContent = '已保存';
      toast('设置已保存', 'success');
    } catch (err) {
      if (hint) hint.textContent = '保存失败';
      if (err && err.offline) setHealth(false);
      toast(`保存设置失败：${friendlyError(err)}`, 'error', 6000);
    } finally {
      state.settingsSaving = false;
      buttons.forEach((btn) => {
        btn.disabled = false;
        btn.classList.remove('btn-loading');
      });
      setTimeout(() => {
        if (hint) hint.textContent = '';
      }, 3000);
    }
  }

  function rerenderSettingsPreservingScroll(focus) {
    const scrollY = window.scrollY;
    state.settingsFocus = focus || null;
    renderSettingsForm();
    window.scrollTo({ top: scrollY, behavior: 'auto' });
  }

  function addMirror(group) {
    const draft = state.settingsDraft;
    if (!draft || !draft.mirrors[group]) return;
    draft.mirrors[group].push({ name: '自定义镜像', base: '', enabled: true });
    rerenderSettingsPreservingScroll({ group, index: draft.mirrors[group].length - 1 });
  }

  function removeMirror(btn) {
    const row = btn.closest('.mirror-row');
    const draft = state.settingsDraft;
    if (!row || !draft) return;
    const group = row.dataset.mirrorGroup;
    const index = Number(row.dataset.mirrorIndex);
    const list = draft.mirrors[group];
    if (!list || !list[index]) return;
    list.splice(index, 1);
    rerenderSettingsPreservingScroll(null);
  }

  async function resetMirrorsDialog() {
    const ok = await confirmDialog({
      title: '重置镜像源',
      message: '确定要将所有镜像源恢复为默认配置吗？',
      note: '你自定义的镜像条目与启用状态会被清除，此操作不可撤销。',
      confirmText: '恢复默认',
    });
    if (!ok) return;
    try {
      const data = await apiPost('/api/settings/mirrors/reset');
      if (state.settingsData) state.settingsData.mirrors = (data && data.mirrors) || state.settingsData.mirrors;
      buildSettingsDraft(state.settingsData || {});
      rerenderSettingsPreservingScroll(null);
      toast('镜像源已恢复默认配置', 'success');
    } catch (err) {
      toast(`重置镜像失败：${friendlyError(err)}`, 'error', 5000);
    }
  }

  function rowsForMirrorGroup(group) {
    return $$('.mirror-row').filter((row) => row.dataset.mirrorGroup === group);
  }

  function applyMirrorTestResults(results) {
    if (!results || typeof results !== 'object') return;
    for (const [group, list] of Object.entries(results)) {
      const rows = rowsForMirrorGroup(group);
      rows.forEach((row, index) => {
        const ms = $('[data-mirror-ms]', row);
        if (!ms) return;
        const baseInput = $('[data-mirror-field="base"]', row);
        const base = (baseInput ? baseInput.value : '').trim().replace(/\/+$/, '');
        const arr = Array.isArray(list) ? list : [];
        const result =
          arr.find((r) => String((r && r.base) || '').replace(/\/+$/, '') === base) || arr[index] || null;
        if (!result) {
          ms.textContent = '—';
          ms.className = 'mirror-ms';
          ms.title = '';
          return;
        }
        if (result.ok && result.ms != null) {
          ms.textContent = `${result.ms} ms`;
          ms.className = 'mirror-ms is-ok';
          ms.title = `${result.name || ''} ${result.base || ''}`.trim();
        } else {
          ms.textContent = '失败';
          ms.className = 'mirror-ms is-fail';
          ms.title = result.error || '无法连接该镜像';
        }
      });
    }
  }

  async function testMirrors(group, button) {
    const isAll = !group;
    const buttons = isAll ? $$('[data-action="test-all-mirrors"]') : button ? [button] : [];
    buttons.forEach((btn) => {
      btn.disabled = true;
      btn.classList.add('btn-loading');
    });
    const rows = isAll ? $$('.mirror-row') : rowsForMirrorGroup(group);
    rows.forEach((row) => {
      const ms = $('[data-mirror-ms]', row);
      if (ms) {
        ms.textContent = '测速中…';
        ms.className = 'mirror-ms is-testing';
        ms.title = '';
      }
    });
    try {
      const body = isAll ? {} : { group };
      const data = await apiPost('/api/mirrors/test', body);
      const results = (data && data.results) || {};
      applyMirrorTestResults(results);
      if (isAll) {
        const testedGroups = new Set(Object.keys(results));
        $$('.mirror-row').forEach((row) => {
          if (testedGroups.has(row.dataset.mirrorGroup)) return;
          const ms = $('[data-mirror-ms]', row);
          if (ms) {
            ms.textContent = '—';
            ms.className = 'mirror-ms';
            ms.title = '该分组未参与本次测速';
          }
        });
      }
      let ok = 0;
      let total = 0;
      for (const list of Object.values(results)) {
        (Array.isArray(list) ? list : []).forEach((r) => {
          total += 1;
          if (r && r.ok) ok += 1;
        });
      }
      toast(`测速完成：${ok} / ${total} 个镜像可用`, ok === total ? 'success' : 'info', 3600);
    } catch (err) {
      rows.forEach((row) => {
        const ms = $('[data-mirror-ms]', row);
        if (ms) {
          ms.textContent = '—';
          ms.className = 'mirror-ms';
        }
      });
      toast(`测速失败：${friendlyError(err)}`, 'error', 5000);
    } finally {
      buttons.forEach((btn) => {
        btn.disabled = false;
        btn.classList.remove('btn-loading');
      });
    }
  }

  async function openDataDirectory(kind) {
    const paths = state.settingsPaths || {};
    const dataPath = paths.data || '';
    const downloadsPath = paths.downloads || '';
    const tryOpen = async (path) => {
      const body = path ? { path } : {};
      return apiPost('/api/library/open', body);
    };
    try {
      if (kind === 'downloads') {
        await tryOpen(downloadsPath);
        toast('已在资源管理器中打开下载目录', 'success', 2800);
        return;
      }
      try {
        await tryOpen(dataPath);
        toast('已在资源管理器中打开数据目录', 'success', 2800);
      } catch (err) {
        // 服务端目前只允许打开下载目录；失败时回退到下载目录并提示
        if (downloadsPath) {
          await tryOpen(downloadsPath);
          toast('服务端仅允许打开下载目录，已改为打开下载目录', 'warn', 4000);
        } else {
          throw err;
        }
      }
    } catch (err) {
      toast(`打开目录失败：${friendlyError(err)}`, 'error', 5000);
    }
  }

  /* ==========================================================================
   * 十九、运行日志抽屉
   * ======================================================================== */
  function openLogDrawer(jobId, instance) {
    closeDetailDrawer();
    const log = state.log;
    log.open = true;
    log.jobId = jobId ? String(jobId) : '';
    log.instanceId = instance ? instance.id : '';
    log.instanceName = instance ? instance.name : '';
    log.title = instance ? `启动「${instance.name}」` : '运行日志';
    log.jobStatus = 'queued';
    log.jobError = null;
    log.pid = null;
    log.lines = [];
    log.done = false;
    log.token += 1;
    clearTimeout(log.timer);
    log.timer = null;

    const panel = $('#logDrawer');
    if (panel) {
      panel.classList.add('is-open');
      panel.classList.remove('is-done', 'is-error');
      panel.setAttribute('aria-hidden', 'false');
    }
    showDrawerBackdrop();
    renderLogShell();
    updateLogHeader();
    const token = log.token;
    pollLog(token);
    jobPoller.refreshNow();
  }

  function closeLogDrawer() {
    const log = state.log;
    const panel = $('#logDrawer');
    if (!log.open && !(panel && panel.classList.contains('is-open'))) return;
    log.open = false;
    log.token += 1;
    clearTimeout(log.timer);
    log.timer = null;
    if (panel) {
      panel.classList.remove('is-open');
      panel.setAttribute('aria-hidden', 'true');
    }
    hideDrawerBackdropIfIdle();
  }

  function renderLogShell() {
    const panel = $('#logDrawer');
    if (!panel) return;
    const log = state.log;
    panel.innerHTML =
      `<div class="log-head">` +
      `<div class="log-title"><span class="log-dot" aria-hidden="true"></span><h2>运行日志</h2>` +
      `<span class="badge badge-${escapeAttr(log.jobStatus)}" id="logBadge">${escapeHtml(JOB_STATUS_LABELS[log.jobStatus] || log.jobStatus)}</span></div>` +
      `<div class="log-sub" id="logSub">${escapeHtml(log.title)}</div>` +
      `<div class="log-head-actions"><span class="log-status" id="logStatus">正在连接…</span>` +
      `<button type="button" class="btn btn-secondary btn-sm" data-action="close-log">${icon('x')}关闭</button></div>` +
      `</div>` +
      `<div class="log-toolbar"><label class="autoscroll"><input type="checkbox" id="logAutoScroll"${log.autoScroll ? ' checked' : ''} />自动滚动</label>` +
      `<span>共 <b id="logLineCount">0</b> 行</span><span class="faint">提示：按 Esc 关闭日志</span></div>` +
      `<pre class="terminal" id="logTerminal" tabindex="0" role="log" aria-label="游戏运行日志"></pre>`;
    const autoScroll = $('#logAutoScroll');
    if (autoScroll) {
      autoScroll.addEventListener('change', () => {
        state.log.autoScroll = !!autoScroll.checked;
        if (state.log.autoScroll) scrollTerminalToBottom();
      });
    }
  }

  function updateLogHeader() {
    const log = state.log;
    const badge = $('#logBadge');
    if (badge) {
      badge.textContent = JOB_STATUS_LABELS[log.jobStatus] || log.jobStatus;
      badge.className = `badge badge-${log.jobStatus}`;
    }
    const panel = $('#logDrawer');
    if (panel) {
      panel.classList.toggle('is-done', log.jobStatus === 'done');
      panel.classList.toggle('is-error', log.jobStatus === 'error' || log.jobStatus === 'cancelled');
    }
    const status = $('#logStatus');
    if (status) {
      if (log.jobStatus === 'done') {
        status.textContent = log.pid ? `游戏已启动 · PID ${log.pid}` : '启动完成';
      } else if (log.jobStatus === 'error') {
        status.textContent = `启动失败${log.jobError ? '：' + log.jobError : ''}`;
      } else if (log.jobStatus === 'cancelled') {
        status.textContent = '已取消';
      } else {
        status.textContent = log.jobStatus === 'queued' ? '排队中…' : '正在启动…';
      }
    }
    const sub = $('#logSub');
    if (sub) sub.textContent = log.title;
  }

  function scrollTerminalToBottom() {
    const pre = $('#logTerminal');
    if (pre) pre.scrollTop = pre.scrollHeight;
  }

  function setLogLines(lines) {
    state.log.lines = (Array.isArray(lines) ? lines : []).slice(-MAX_TERMINAL_LINES);
    const pre = $('#logTerminal');
    if (!pre) return;
    const nearBottom = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 48;
    pre.textContent = state.log.lines.join('\n');
    const count = $('#logLineCount');
    if (count) count.textContent = String(state.log.lines.length);
    if (state.log.autoScroll || nearBottom) pre.scrollTop = pre.scrollHeight;
  }

  async function pollLog(token) {
    const log = state.log;
    if (!log.open || token !== log.token) return;
    try {
      if (log.jobId && !log.done) {
        const data = await apiGet(`/api/jobs/${encodeURIComponent(log.jobId)}`);
        if (!log.open || token !== log.token) return;
        const job = normalizeJob(data && data.job ? data.job : data);
        log.jobStatus = job.status;
        log.jobError = job.error;
        log.pid = job.meta && job.meta.pid ? job.meta.pid : null;
        if (job.status === 'done' || job.status === 'error' || job.status === 'cancelled') log.done = true;
        updateLogHeader();
        setLogLines(job.logs);
      }
      if (log.done && log.instanceId) {
        const data = await apiGet(
          `/api/instances/${encodeURIComponent(log.instanceId)}/logs?offset=0`
        ).catch(() => null);
        if (!log.open || token !== log.token) return;
        if (data && Array.isArray(data.logs) && data.logs.length) {
          const lines = data.logs.slice();
          if (log.jobStatus === 'error' && log.jobError) {
            lines.push(`[启动器] 启动失败：${log.jobError}`);
          }
          setLogLines(lines);
        }
      }
    } catch (err) {
      if (!log.open || token !== log.token) return;
      if (err && err.status === 404) {
        log.jobStatus = 'error';
        log.jobError = '任务不存在';
        log.done = true;
        updateLogHeader();
      } else {
        const status = $('#logStatus');
        if (status) status.textContent = friendlyError(err);
      }
    }
    if (!log.open || token !== log.token) return;
    clearTimeout(log.timer);
    log.timer = setTimeout(() => pollLog(token), log.done ? 1600 : 800);
  }

  /* ==========================================================================
   * 二十、全局事件与动作分发
   * ======================================================================== */
  function isTypingTarget(target) {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
  }

  async function handleAction(action, el) {
    switch (action) {
      /* ---------- 发现 / 详情 ---------- */
      case 'open-project': {
        const id = el.dataset.id;
        const projectId = el.dataset.projectId || '';
        const hit = state.discover.hits.find((h) => h.slug === id || (projectId && h.projectId === projectId)) || null;
        openProject(id, hit);
        break;
      }
      case 'close-drawer':
        closeDetailDrawer();
        break;
      case 'retry-project':
        openProject(state.drawer.id, null);
        break;
      case 'retry-versions':
        await retryDrawerVersions();
        break;
      case 'set-type':
        setDiscoverType(el.dataset.type || 'mod');
        break;
      case 'reset-filters': {
        const d = state.discover;
        d.gameVersion = '';
        d.loader = '';
        d.category = '';
        d.sort = 'relevance';
        d.offset = 0;
        refreshDiscoverFilters();
        loadSearch({ reset: true });
        break;
      }
      case 'retry-search':
        loadSearch({ reset: true });
        break;
      case 'load-more':
        loadSearch({ append: true });
        break;
      case 'toggle-changelog': {
        const row = el.closest('.version-row');
        if (!row) break;
        const panel = $('.changelog', row);
        const versionId = row.dataset.versionId || '';
        const expandedNow = el.getAttribute('aria-expanded') === 'true';
        if (panel) panel.hidden = expandedNow;
        el.setAttribute('aria-expanded', String(!expandedNow));
        if (expandedNow) state.drawer.expanded.delete(versionId);
        else state.drawer.expanded.add(versionId);
        break;
      }
      case 'more-versions':
        state.drawer.versionLimit = Math.min(state.drawer.versions.length, state.drawer.versionLimit + 20);
        renderDrawerVersions();
        break;
      case 'install-mod':
        await installModVersion(el);
        break;
      case 'download-library':
        await downloadVersionToLibrary(el);
        break;
      case 'install-modpack':
        await installModpackDialog(el);
        break;

      /* ---------- 实例 ---------- */
      case 'refresh-instances':
        try {
          await ensureInstances(true);
          renderInstancesList();
          toast('实例列表已刷新', 'info', 1800);
        } catch (err) {
          toast(`刷新失败：${friendlyError(err)}`, 'error', 5000);
        }
        break;
      case 'retry-instances':
        renderInstancesView();
        break;
      case 'create-instance':
        createInstanceDialog();
        break;
      case 'install-vanilla':
        createInstanceDialog({ mcVersion: el.dataset.id || '' });
        break;
      case 'refresh-news':
        loadNews(true);
        break;
      case 'refresh-vanilla':
      case 'retry-vanilla':
        loadVanilla({ force: true });
        break;
      case 'launch-instance':
        await launchInstance(findInstance(el.dataset.id), el);
        break;
      case 'open-instance-folder':
        await openInstanceFolder(findInstance(el.dataset.id));
        break;
      case 'rename-instance':
        await renameInstanceDialog(findInstance(el.dataset.id));
        break;
      case 'delete-instance':
        await deleteInstanceDialog(findInstance(el.dataset.id));
        break;

      /* ---------- 下载 ---------- */
      case 'refresh-jobs':
        await jobPoller.refreshNow();
        toast('任务列表已刷新', 'info', 1800);
        break;
      case 'cancel-job': {
        const card = el.closest('[data-job-id]');
        const job = state.jobs.find((j) => j.id === (card ? card.dataset.jobId : ''));
        await cancelJob(job);
        break;
      }
      case 'clear-jobs':
        await clearFinishedJobs();
        break;
      case 'toggle-job-logs': {
        const card = el.closest('[data-job-id]');
        if (!card) break;
        const id = card.dataset.jobId;
        if (state.downloadsExpanded.has(id)) state.downloadsExpanded.delete(id);
        else state.downloadsExpanded.add(id);
        const list = $('#jobList');
        if (list) renderJobList(list);
        break;
      }

      /* ---------- 日志 ---------- */
      case 'close-log':
        closeLogDrawer();
        break;

      /* ---------- 设置 ---------- */
      case 'retry-settings':
        renderSettingsView(true);
        break;
      case 'reset-mirrors':
        await resetMirrorsDialog();
        break;
      case 'add-mirror':
        addMirror(el.dataset.group || '');
        break;
      case 'remove-mirror':
        removeMirror(el);
        break;
      case 'test-mirror':
        await testMirrors(el.dataset.group || '', el);
        break;
      case 'test-all-mirrors':
        await testMirrors('', el);
        break;
      case 'open-data-dir':
        await openDataDirectory(el.dataset.dir || 'data');
        break;
      case 'save-settings':
        await saveSettings();
        break;

      default:
        break;
    }
  }

  async function installModVersion(btn) {
    const versionId = btn.dataset.versionId;
    const project = state.drawer.project;
    if (!versionId || !project) return;
    const container = btn.closest('.version-actions') || btn.closest('.drawer-primary');
    const select = container ? $('[data-role="instance-select"]', container) : null;
    const instanceId = state.drawer.selectedInstanceId || (select ? select.value : '');
    if (!instanceId) {
      toast('请先创建一个实例，再安装模组', 'warn');
      return;
    }
    const instance = findInstance(instanceId);
    const version = state.drawer.versions.find((v) => v.id === versionId);
    if (instance && version && !versionMatchesInstance(version, instance)) {
      toast('该版本与所选实例的游戏版本/加载器不兼容，请选择兼容版本', 'warn', 5000);
      return;
    }
    setButtonBusy(btn, true, '安装中…');
    try {
      const data = await apiPost(`/api/instances/${encodeURIComponent(instanceId)}/install-mod`, {
        versionId,
        projectId: project.id || (version ? version.projectId : undefined),
      });
      if (!data || !data.jobId) throw new Error('服务端未返回任务 ID');
      toast(`已加入安装队列：${project.title} ${version ? version.name : ''}`.trim(), 'success', 3600);
      jobPoller.refreshNow();
    } catch (err) {
      toast(`安装失败：${friendlyError(err)}`, 'error', 6000);
    } finally {
      setButtonBusy(btn, false);
    }
  }

  async function downloadVersionToLibrary(btn) {
    const versionId = btn.dataset.versionId;
    if (!versionId) return;
    const project = state.drawer.project;
    const version = state.drawer.versions.find((v) => v.id === versionId);
    setButtonBusy(btn, true, '下载中…');
    try {
      const data = await apiPost('/api/download/version', {
        versionId,
        projectId: (project && project.id) || (version ? version.projectId : undefined),
        target: 'library',
      });
      if (!data || !data.jobId) throw new Error('服务端未返回任务 ID');
      toast('已开始下载，可在下载页查看进度', 'success', 3200);
      jobPoller.refreshNow();
    } catch (err) {
      toast(`下载失败：${friendlyError(err)}`, 'error', 6000);
    } finally {
      setButtonBusy(btn, false);
    }
  }

  async function installModpackDialog(btn) {
    const versionId = btn.dataset.versionId;
    const project = state.drawer.project;
    if (!versionId || !project) return;
    const version = state.drawer.versions.find((v) => v.id === versionId);
    const defaultName = (project.title || '新整合包').slice(0, 60);
    let nameInput = null;
    let depsInput = null;
    await openModal({
      title: '一键安装整合包',
      width: '500px',
      body:
        `<div class="modal-note">${icon('info')}<span>将新建一个实例并安装「${escapeHtml(project.title)}」${version ? `（${escapeHtml(version.name)}）` : ''}。安装完成后可在实例页启动。</span></div>` +
        `<label class="field"><span class="field-label">新实例名称</span><input id="mpName" class="input" maxlength="60" value="${escapeAttr(defaultName)}" data-autofocus /></label>` +
        `<label class="switch-row" style="padding:0"><span class="switch"><input type="checkbox" id="mpDeps" checked /><span class="switch-track"></span></span>` +
        `<span class="switch-row-text"><span class="switch-row-label">同时安装必需的依赖模组</span><span class="switch-row-hint">建议保持开启，否则整合包可能无法正常运行</span></span></label>`,
      actions: [
        { label: '取消', value: false, variant: 'btn-secondary' },
        { label: '开始安装', value: true, variant: 'btn-primary', primary: true },
      ],
      onMount: (modal) => {
        nameInput = $('#mpName', modal);
        depsInput = $('#mpDeps', modal);
      },
      onAction: async (value, modal) => {
        if (value !== true) return true;
        const name = nameInput ? nameInput.value.trim() : '';
        if (!name) {
          showModalError(modal, '请输入新实例名称');
          if (nameInput) nameInput.focus();
          return false;
        }
        try {
          const data = await apiPost('/api/modpacks/install', {
            versionId,
            projectId: project.id || (version ? version.projectId : undefined),
            name,
            installDeps: depsInput ? !!depsInput.checked : true,
          });
          if (!data || !data.jobId) throw new Error('服务端未返回任务 ID');
          toast(`已开始安装整合包「${name}」，可在实例页查看进度`, 'success', 5000);
          jobPoller.refreshNow();
          return true;
        } catch (err) {
          showModalError(modal, friendlyError(err));
          return false;
        }
      },
    });
  }

  function setDiscoverType(type) {
    const d = state.discover;
    if (!DISCOVER_LABELS[type] || d.type === type) return;
    const wasVanilla = d.type === 'vanilla';
    d.type = type;
    d.loader = '';
    d.category = '';
    d.offset = 0;
    if (type === 'vanilla' || wasVanilla) {
      // 原版与 Modrinth 内容结构不同，整页重渲染（保留新闻缓存）
      renderDiscoverView();
      return;
    }
    $$('.tabs .tab').forEach((tab) => {
      const active = tab.dataset.type === type;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    const accent = $('.hero-copy h2 .accent');
    if (accent) accent.textContent = DISCOVER_LABELS[type] || '模组';
    refreshDiscoverFilters();
    loadSearch({ reset: true });
  }

  function handleDocumentClick(event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (!target.closest('.sselect')) closeAllSselect();
    const el = target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;
    if (!action) return;
    event.preventDefault();
    Promise.resolve(handleAction(action, el)).catch((err) => {
      console.error('[MCLink] 操作失败', action, err);
      toast(friendlyError(err), 'error', 5000);
    });
  }

  function handleDocumentKeydown(event) {
    if (event.key === 'Escape') {
      if (modalContext) return;
      if ($('.sselect.is-open')) {
        closeAllSselect();
        return;
      }
      if (state.log.open) {
        closeLogDrawer();
        return;
      }
      if (state.drawer.open) {
        closeDetailDrawer();
        return;
      }
    }
    if ((event.key === 'Enter' || event.key === ' ') && !isTypingTarget(event.target)) {
      const target = event.target instanceof Element ? event.target.closest('[data-action][role="button"]') : null;
      if (target) {
        event.preventDefault();
        target.click();
        return;
      }
    }
    if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !isTypingTarget(event.target)) {
      if (state.route === 'discover') {
        const input = $('#searchInput');
        if (input) {
          event.preventDefault();
          input.focus();
          input.select();
        }
      }
    }
  }

  function bindGlobalEvents() {
    document.addEventListener('click', handleDocumentClick);
    document.addEventListener('keydown', handleDocumentKeydown);

    document.addEventListener(
      'error',
      (event) => {
        const target = event.target;
        if (!(target instanceof HTMLImageElement) || target.dataset.fallbackApplied === '1') return;
        if (target.dataset.fallbackRetried !== '1' && !String(target.src).startsWith('data:')) {
          // 首次失败后稍等重试一次，避免镜像瞬时抖动导致图片直接变占位
          target.dataset.fallbackRetried = '1';
          const src = target.src;
          setTimeout(() => {
            if (target.isConnected) target.src = src;
          }, 1600);
          return;
        }
        target.dataset.fallbackApplied = '1';
        target.src = PLACEHOLDER_IMG;
        target.classList.add('img-placeholder');
      },
      true
    );

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) jobPoller.stop();
      else jobPoller.schedule(0);
    });

    const refreshBtn = $('#topRefresh');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => {
        refreshCurrentView(true);
      });
    }

    const dlbar = $('#dlbar');
    if (dlbar) {
      dlbar.addEventListener('click', () => {
        if (location.hash === '#/downloads') {
          const list = $('#jobList');
          if (list) list.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
          location.hash = '#/downloads';
        }
      });
    }

    const backdrop = $('#drawerBackdrop');
    if (backdrop) {
      backdrop.addEventListener('click', () => {
        if (state.log.open) closeLogDrawer();
        if (state.drawer.open) closeDetailDrawer();
      });
    }

    window.addEventListener('hashchange', onRouteChange);

    window.addEventListener('online', () => loadHealth());
    window.addEventListener('offline', () => setHealth(false));
  }

  /* ==========================================================================
   * 二十一、启动
   * ======================================================================== */
  function boot() {
    bindGlobalEvents();
    loadHealth();
    ensureTags().catch(() => {});
    jobPoller.schedule(200);
    if (!/^#\/(discover|instances|downloads|settings)$/.test(String(location.hash || ''))) {
      try {
        history.replaceState(null, '', '#/discover');
      } catch {
        location.hash = '#/discover';
      }
    }
    onRouteChange();
  }

  boot();
})();
