/* 密钥管家 · 移动端 API-Key 管理（纯本地 H5，无框架、无 CDN）
   数据仅保存在本机 localStorage，使用 WebCrypto AES-GCM 加密（不支持时降级为本地混淆）。
   示例密钥不会发起真实网络请求；用户自建密钥会按要求直连所填 API URL。 */
(function () {
  'use strict';

  var KEYS_STORE = 'apikeymgr_keys_v1';
  var LOGS_STORE = 'apikeymgr_logs_v1';
  var CRYPTO_STORE = 'apikeymgr_crypto_v1';
  var CC_STORE = 'apikeymgr_cc_v1';
  var SEED_FLAG = 'apikeymgr_seeded_v1';
  var MAX_LOGS = 300;
  var TABS = ['keys', 'mcp', 'prompt', 'logs'];
  var PAGES = 4;

  /* CC-Switch 融合：四种目标工具 + 四种接口格式 */
  var TOOLS = [
    { id: 'claude',   name: 'Claude',   full: 'Claude Code', color: '#d97757', badge: 'C' },
    { id: 'codex',    name: 'Codex',    full: 'Codex',       color: '#10a37f', badge: 'X' },
    { id: 'gemini',   name: 'Gemini',   full: 'Gemini CLI',  color: '#4285f4', badge: 'G' },
    { id: 'opencode', name: 'OpenCode', full: 'OpenCode',    color: '#6366f1', badge: 'O' }
  ];
  var API_FORMATS = [
    { id: 'anthropic',        name: 'Anthropic Messages' },
    { id: 'openai_chat',      name: 'OpenAI Chat Completions' },
    { id: 'openai_responses', name: 'OpenAI Responses' },
    { id: 'gemini_native',    name: 'Gemini Native' }
  ];
  var TOOL_MAP = {};
  TOOLS.forEach(function (t) { TOOL_MAP[t.id] = t; });
  var FORMAT_NAME = {};
  API_FORMATS.forEach(function (f) { FORMAT_NAME[f.id] = f.name; });

  /* 国内主流模型平台优先，URL 与鉴权按 2026 年各平台 OpenAI 兼容模式核对 */
  var PROVIDERS = {
    zhipu:      { name: '智谱 GLM',      group: '国内', url: 'https://open.bigmodel.cn/api/paas/v4',               color: '#3c5bff', badge: 'GLM',  model: 'glm-5.3',                     testPath: '/models' },
    sensenova:  { name: '商汤日日新',    group: '国内', url: 'https://token.sensenova.cn/v1',                     color: '#e8453c', badge: '日新', model: 'sensenova-6.9-flash',         testPath: '/models' },
    qwen:       { name: '通义千问 Qwen', group: '国内', url: 'https://dashscope.aliyuncs.com/compatible-mode/v1', color: '#615ced', badge: '千问', model: 'qwen-max',                    testPath: '/models' },
    deepseek:   { name: 'DeepSeek',      group: '国内', url: 'https://api.deepseek.com/v1',                      color: '#4d6bff', badge: 'DS',   model: 'deepseek-chat',               testPath: '/models' },
    doubao:     { name: '豆包·火山方舟', group: '国内', url: 'https://ark.cn-beijing.volces.com/api/v3',          color: '#3370ff', badge: '豆包', model: 'doubao-seed-2-1-pro-260915',  testPath: '/models' },
    hunyuan:    { name: '腾讯混元',      group: '国内', url: 'https://api.hunyuan.cloud.tencent.com/v1',         color: '#07c160', badge: '混元', model: 'hunyuan-turbo',               testPath: '/models' },
    qianfan:    { name: '百度千帆',      group: '国内', url: 'https://qianfan.baidubce.com/v2',                  color: '#2932e1', badge: '千帆', model: 'ernie-4.5-turbo-128k',        testPath: '/models' },
    moonshot:   { name: 'Kimi 月之暗面', group: '国内', url: 'https://api.moonshot.cn/v1',                       color: '#1b1b1f', badge: 'Kimi', model: 'moonshot-v1-8k',               testPath: '/models' },
    minimax:    { name: 'MiniMax',       group: '国内', url: 'https://api.minimax.cn/v1',                        color: '#f43f5e', badge: 'MM',   model: 'MiniMax-M2',                  testPath: '/models' },
    siliconflow:{ name: '硅基流动',      group: '国内', url: 'https://api.siliconflow.cn/v1',                    color: '#6d5ef6', badge: '硅基', model: 'Qwen/Qwen3-8B',                testPath: '/models' },
    spark:      { name: '讯飞星火',      group: '国内', url: 'https://spark-api-open.xf-yun.com/v1',             color: '#0ea5a5', badge: '星火', model: 'generalv3.5',                 testPath: '/models' },
    openai:     { name: 'OpenAI',        group: '海外', url: 'https://api.openai.com/v1',                        color: '#10a37f', badge: 'AI',   model: 'gpt-4o-mini',                 testPath: '/models' },
    anthropic:  { name: 'Anthropic',     group: '海外', url: 'https://api.anthropic.com/v1',                     color: '#d97757', badge: 'C',    model: 'claude-sonnet-4-5',            testPath: '/models', protocol: 'anthropic' },
    openrouter: { name: 'OpenRouter',    group: '海外', url: 'https://openrouter.ai/api/v1',                     color: '#6467f2', badge: 'OR',   model: 'openai/gpt-4o-mini',           testPath: '/models' },
    console:    { name: 'Console',       group: '其他', url: 'https://api.upstash.com/v1',                       color: '#4b5563', badge: 'CS',   model: '',                            testPath: '/models' },
    custom:     { name: '自定义',        group: '其他', url: '',                                                 color: '#6d9bff', badge: 'API',  model: '',                            testPath: '/models' }
  };

  var state = {
    keys: [], logs: [], tab: 0, detailId: null, revealed: {},
    filter: '全部', query: '', logFilter: '全部', logKeyId: null, encMode: 'aes',
    busy: false, toastTimer: null, sheetOpen: false, editId: null, tipDismissed: false,
    tool: 'all', cfgTool: 'claude', promptFilter: '全部', dashOpen: false,
    cc: { activeProviders: {}, mcpServers: [], prompts: [] }
  };

  var $ = function (s) { return document.querySelector(s); };
  var main, pager, detail, dashView, pill, tabsEl, head, titleEl, subEl, topAction, mask, sheet, toastEl, errEl;
  var pageW = 0, tabW = 0, drag = { on: false, axis: '', sx: 0, sy: 0, dx: 0, startTab: 0 };
  var encKeyPromise = null;
  var lastScrollTop = 0;

  /* 原生（ArkTS）注入的安全区高度（单位 vp，等于网页 CSS px）：
     沉浸式全屏下给顶栏和底部悬浮 Tab 留出避让空间，背景渐变仍然铺满到屏幕边缘 */
  window.__setSafeArea = function (top, bottom) {
    var root = document.documentElement;
    if (!root) return;
    var t = Number(top), b = Number(bottom);
    if (!isFinite(t) || t < 0) t = 0;
    if (!isFinite(b) || b < 0) b = 0;
    root.style.setProperty('--safe-top', t + 'px');
    root.style.setProperty('--safe-bottom', b + 'px');
    positionBackupTip();
  };

  /* ---------------- 基础工具 ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function uid() { return 'k_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7); }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function fmtDate(ts, withTime) {
    if (!ts) return '—';
    var d = new Date(ts);
    var s = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    return withTime ? s + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) : s;
  }
  function fmtShort(ts) {
    if (!ts) return '未测试';
    var d = new Date(ts), now = new Date();
    var t = pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    return d.getFullYear() === now.getFullYear() ? t : fmtDate(ts);
  }
  function maskKey(k) {
    var s = String(k || '');
    if (s.length <= 10) return s.slice(0, 2) + '••••••' + s.slice(-2);
    var head = s.length > 16 ? 6 : 4;
    return s.slice(0, head) + '••••••••••••' + s.slice(-4);
  }
  function prov(p) { return PROVIDERS[p] || PROVIDERS.custom; }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function bytesToB64(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  function b64ToBytes(b64) {
    var s = atob(b64), a = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return a;
  }
  function strToBytes(s) { return new TextEncoder().encode(s); }
  function bytesToStr(b) { return new TextDecoder().decode(b); }
  function xorBytes(bytes) {
    var mask = [0x5a, 0x3c, 0x7e, 0x19, 0xa4, 0x2b, 0x8f, 0x61];
    var out = new Uint8Array(bytes.length);
    for (var i = 0; i < bytes.length; i++) out[i] = bytes[i] ^ mask[i % mask.length];
    return out;
  }
  function getCryptoKey() {
    if (!(window.crypto && window.crypto.subtle)) return Promise.resolve(null);
    if (encKeyPromise) return encKeyPromise;
    encKeyPromise = new Promise(function (resolve) {
      try {
        var raw = lsGet(CRYPTO_STORE), bytes;
        if (raw) bytes = b64ToBytes(raw);
        else {
          bytes = new Uint8Array(32);
          window.crypto.getRandomValues(bytes);
          lsSet(CRYPTO_STORE, bytesToB64(bytes));
        }
        window.crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt'])
          .then(resolve, function () { resolve(null); });
      } catch (e) { resolve(null); }
    });
    return encKeyPromise;
  }
  function encryptJSON(obj) {
    var txt = JSON.stringify(obj);
    return getCryptoKey().then(function (k) {
      if (!k) return { v: 'xor', ct: bytesToB64(xorBytes(strToBytes(txt))) };
      var iv = new Uint8Array(12);
      window.crypto.getRandomValues(iv);
      return window.crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, k, strToBytes(txt))
        .then(function (buf) { return { v: 'aes', iv: bytesToB64(iv), ct: bytesToB64(new Uint8Array(buf)) }; },
          function () { return { v: 'xor', ct: bytesToB64(xorBytes(strToBytes(txt))) }; });
    });
  }
  function decryptJSON(obj) {
    if (!obj) return Promise.resolve(null);
    if (obj.v === 'xor') {
      try { return Promise.resolve(JSON.parse(bytesToStr(xorBytes(b64ToBytes(obj.ct))))); }
      catch (e) { return Promise.resolve(null); }
    }
    return getCryptoKey().then(function (k) {
      if (!k) return null;
      return window.crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(obj.iv) }, k, b64ToBytes(obj.ct))
        .then(function (buf) { return JSON.parse(bytesToStr(new Uint8Array(buf))); }, function () { return null; });
    });
  }
  function persistKeys() {
    return encryptJSON(state.keys).then(function (enc) {
      if (!lsSet(KEYS_STORE, JSON.stringify(enc))) toast('保存失败：本机存储空间不足', true);
      state.encMode = enc.v;
    });
  }
  function persistLogs() {
    try { lsSet(LOGS_STORE, JSON.stringify(state.logs.slice(0, MAX_LOGS))); } catch (e) { }
  }
  function persistCc() {
    return encryptJSON(state.cc).then(function (enc) {
      if (!lsSet(CC_STORE, JSON.stringify(enc))) toast('保存失败：本机存储空间不足', true);
    });
  }
  function loadCc() {
    var raw = lsGet(CC_STORE);
    if (!raw) return Promise.resolve();
    return decryptJSON(JSON.parse(raw)).then(function (cc) {
      if (cc && typeof cc === 'object') {
        state.cc.activeProviders = (cc.activeProviders && typeof cc.activeProviders === 'object') ? cc.activeProviders : {};
        state.cc.mcpServers = Array.isArray(cc.mcpServers) ? cc.mcpServers : [];
        state.cc.prompts = Array.isArray(cc.prompts) ? cc.prompts : [];
      }
    }, function () { });
  }
  /* CC-Switch 字段懒迁移：旧用户已存在的密钥缺少 apps / apiFormat 时按提供商类型补默认值，不覆盖任何已存内容 */
  function inferApps(k) {
    var p = k && k.provider;
    if (p === 'anthropic') return ['claude'];
    if (p === 'openai' || p === 'openrouter') return ['codex', 'opencode'];
    if (p === 'console' || p === 'custom') return ['opencode'];
    if (p === 'gemini') return ['gemini', 'opencode'];
    return ['claude', 'opencode'];
  }
  function inferApiFormat(k) {
    var p = prov(k && k.provider);
    if ((k && k.provider === 'anthropic') || p.protocol === 'anthropic' || /anthropic/i.test((k && k.url) || '')) return 'anthropic';
    if (k && k.provider === 'gemini') return 'gemini_native';
    if (k && (k.provider === 'openai' || k.provider === 'openrouter')) return 'openai_responses';
    return 'openai_chat';
  }
  function normalizeKey(k) {
    if (!k || typeof k !== 'object') return false;
    var changed = false;
    if (!Array.isArray(k.apps) || !k.apps.length) {
      k.apps = inferApps(k); changed = true;
    } else {
      var filtered = k.apps.filter(function (a) { return !!TOOL_MAP[a]; });
      if (filtered.length !== k.apps.length) { k.apps = filtered; changed = true; }
      if (!k.apps.length) { k.apps = inferApps(k); changed = true; }
    }
    if (!k.apiFormat || !FORMAT_NAME[k.apiFormat]) {
      k.apiFormat = inferApiFormat(k); changed = true;
    }
    if (k.note == null) k.note = '';
    return changed;
  }
  function normalizeAllKeys() {
    var changed = false;
    state.keys.forEach(function (k) { if (normalizeKey(k)) changed = true; });
    return changed;
  }
  function pruneActive() {
    var ap = state.cc.activeProviders;
    TOOLS.forEach(function (t) { if (ap[t.id] && !getKey(ap[t.id])) delete ap[t.id]; });
  }
  function toast(msg, isErr) {
    toastEl.textContent = msg;
    toastEl.className = 'show' + (isErr ? ' err' : '');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { toastEl.className = ''; }, 2300);
  }
  function errbar(msg) {
    errEl.textContent = msg;
    errEl.className = 'show';
    setTimeout(function () { errEl.className = ''; }, 4200);
  }
  function copyText(txt, label) {
    if (!txt) return;
    var done = function () { toast('已复制' + (label ? '：' + label : '')); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done, fallback);
    } else fallback();
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        document.execCommand('copy'); document.body.removeChild(ta); done();
      } catch (e) { toast('复制失败，请长按手动选择', true); }
    }
  }
  function ico(name, cls) {
    var paths = {
      eye: '<path d="M2.5 12s3.6-6 9.5-6 9.5 6 9.5 6-3.6 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.8"/>',
      eyeoff: '<path d="M3 3l18 18M10.6 6.2A10.8 10.8 0 0 1 12 6c5.9 0 9.5 6 9.5 6a17 17 0 0 1-3.2 3.7M6.3 8.3A17 17 0 0 0 2.5 12s3.6 6 9.5 6c1.4 0 2.7-.3 3.8-.8"/>',
      copy: '<rect x="9" y="9" width="11" height="11" rx="2.4"/><path d="M5 15H4.5A2.5 2.5 0 0 1 2 12.5v-8A2.5 2.5 0 0 1 4.5 2h8A2.5 2.5 0 0 1 15 4.5V5"/>',
      edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
      trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/>',
      bolt: '<path d="M13 2L4.5 13.5H11L10 22l9.5-11.5H13z"/>',
      refresh: '<path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7"/>',
      back: '<path d="M15 5l-7 7 7 7"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/>',
      close: '<path d="M6 6l12 12M18 6L6 18"/>',
      shield: '<path d="M12 2.5l8 3.2v5.8c0 5-3.4 8.8-8 10-4.6-1.2-8-5-8-10V5.7z"/><path d="M9 12l2 2 4-4"/>',
      more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
      link: '<path d="M10 13a5 5 0 0 0 7.5.5l2-2A5 5 0 0 0 12.5 4l-1.2 1.2"/><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2A5 5 0 0 0 11.5 20l1.2-1.2"/>',
      send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>',
      check: '<path d="M4 12.5l5 5L20 6.5"/>',
      gear: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2 2-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21h-2.8v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1-2-2 .1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3v-2.8h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1 2-2 .1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3h2.8v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1 2 2-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21v2.8h-.1a1.7 1.7 0 0 0-1.5 1z"/>'
    };
    return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || '') + '</svg>';
  }
  function statusChip(s) {
    if (s === 'ok') return '<span class="chip good"><i class="dot"></i>连接正常</span>';
    if (s === 'auth') return '<span class="chip warn"><i class="dot"></i>鉴权失败</span>';
    if (s === 'fail') return '<span class="chip bad"><i class="dot"></i>无法连接</span>';
    return '<span class="chip plain"><i class="dot"></i>未测试</span>';
  }
  function badge(k) {
    var p = prov(k.provider);
    return '<span class="modico' + (k.enabled === false ? ' plain' : '') + '" style="background:' + (k.enabled === false ? '' : p.color) + '">' + esc(p.badge) + '</span>';
  }

  /* ---------------- CC-Switch 融合：工具 / 配置生成 / 深链 ---------------- */
  function toolOf(id) { return TOOL_MAP[id] || TOOLS[0]; }
  function isUniversal(k) { return (k.apps || []).length >= 3; }
  function isActiveFor(k, toolId) { return state.cc.activeProviders[toolId] === k.id; }
  function activeToolsOf(k) {
    return TOOLS.filter(function (t) { return state.cc.activeProviders[t.id] === k.id; }).map(function (t) { return t.id; });
  }
  function appBadges(apps) {
    return (apps || []).map(function (a) {
      var t = toolOf(a);
      return '<span class="tbadge" style="background:' + t.color + '" title="' + esc(t.full) + '">' + esc(t.badge) + '</span>';
    }).join('');
  }
  function stripSlash(u) { return String(u || '').trim().replace(/\/+$/, ''); }
  function slugify(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'provider';
  }
  function encParams(pairs) {
    if (typeof URLSearchParams !== 'undefined') {
      var sp = new URLSearchParams();
      pairs.forEach(function (p) {
        if (p[1] !== undefined && p[1] !== null && String(p[1]) !== '') sp.append(p[0], String(p[1]));
      });
      return sp.toString();
    }
    return pairs.filter(function (p) { return p[1] !== undefined && p[1] !== null && String(p[1]) !== ''; })
      .map(function (p) { return encodeURIComponent(p[0]) + '=' + encodeURIComponent(String(p[1])); }).join('&');
  }
  function claudeBaseUrl(k) {
    var u = stripSlash(k.url);
    if ((k.apiFormat || 'anthropic') === 'anthropic') u = u.replace(/\/v1$/i, '');
    return u;
  }
  function genClaudeConfig(k) {
    var env = { ANTHROPIC_API_KEY: k.key, ANTHROPIC_BASE_URL: claudeBaseUrl(k) };
    if (k.model) env.ANTHROPIC_MODEL = k.model;
    if (k.haikuModel) env.ANTHROPIC_DEFAULT_HAIKU_MODEL = k.haikuModel;
    if (k.sonnetModel) env.ANTHROPIC_DEFAULT_SONNET_MODEL = k.sonnetModel;
    if (k.opusModel) env.ANTHROPIC_DEFAULT_OPUS_MODEL = k.opusModel;
    return { file: '~/.claude/settings.json', text: JSON.stringify({ env: env }, null, 2) };
  }
  function genCodexConfig(k) {
    var auth = { OPENAI_API_KEY: k.key };
    var model = k.model || 'gpt-5-codex';
    var wire = (k.apiFormat === 'openai_chat') ? 'chat' : 'responses';
    var toml = [
      'model_provider = "custom"',
      'model = "' + model + '"',
      '',
      '[model_providers.custom]',
      'name = "' + String(k.name || 'Custom').replace(/"/g, '\\"') + '"',
      'base_url = "' + stripSlash(k.url) + '"',
      'wire_api = "' + wire + '"',
      'requires_openai_auth = true'
    ].join('\n');
    return { file: '~/.codex/auth.json + ~/.codex/config.toml', text: '# auth.json\n' + JSON.stringify(auth, null, 2) + '\n\n# config.toml\n' + toml + '\n' };
  }
  function genGeminiConfig(k) {
    var lines = ['GEMINI_API_KEY=' + k.key, 'GOOGLE_GEMINI_BASE_URL=' + stripSlash(k.url)];
    if (k.model) lines.push('GEMINI_MODEL=' + k.model);
    return { file: '~/.gemini/.env', text: lines.join('\n') + '\n' };
  }
  function genOpencodeConfig(k) {
    var npm = k.apiFormat === 'anthropic' ? '@ai-sdk/anthropic'
      : (k.apiFormat === 'gemini_native' ? '@ai-sdk/google'
      : (k.apiFormat === 'openai_responses' ? '@ai-sdk/openai' : '@ai-sdk/openai-compatible'));
    var slug = slugify(k.name);
    var entry = { npm: npm, name: k.name, options: { baseURL: stripSlash(k.url), apiKey: k.key } };
    if (k.model) { var models = {}; models[k.model] = { name: k.model }; entry.models = models; }
    var obj = { '$schema': 'https://opencode.ai/config.json', provider: {} };
    obj.provider[slug] = entry;
    return { file: '~/.config/opencode/opencode.json', text: JSON.stringify(obj, null, 2) };
  }
  function genConfig(k, toolId) {
    if (toolId === 'codex') return genCodexConfig(k);
    if (toolId === 'gemini') return genGeminiConfig(k);
    if (toolId === 'opencode') return genOpencodeConfig(k);
    return genClaudeConfig(k);
  }
  function ccProviderLink(k, toolId) {
    var fmt = k.apiFormat || 'anthropic';
    if (toolId === 'gemini') fmt = 'gemini_native';
    var pairs = [
      ['resource', 'provider'], ['app', toolId], ['name', k.name],
      ['endpoint', stripSlash(k.url)], ['apiKey', k.key], ['apiFormat', fmt],
      ['model', k.model], ['homepage', k.homepage], ['notes', k.note]
    ];
    if (toolId === 'claude') {
      pairs.push(['haikuModel', k.haikuModel]);
      pairs.push(['sonnetModel', k.sonnetModel]);
      pairs.push(['opusModel', k.opusModel]);
    }
    return 'ccswitch://v1/import?' + encParams(pairs);
  }
  function mcpObj(s) {
    var o = {};
    if (s.type === 'stdio') {
      o.command = s.command || '';
      if (s.args && s.args.length) o.args = s.args.slice();
      if (s.env && Object.keys(s.env).length) o.env = s.env;
    } else {
      o.type = s.type;
      o.url = s.url || '';
      if (s.headers && Object.keys(s.headers).length) o.headers = s.headers;
    }
    return o;
  }
  function mcpServerJson(s) {
    var m = {}; m[s.serverId] = mcpObj(s);
    return JSON.stringify({ mcpServers: m }, null, 2);
  }
  function mcpDeepLink(s) {
    var m = {}; m[s.serverId] = mcpObj(s);
    var b64 = bytesToB64(strToBytes(JSON.stringify({ mcpServers: m })));
    return 'ccswitch://v1/import?' + encParams([
      ['resource', 'mcp'], ['apps', (s.apps || ['claude']).join(',')], ['config', b64]
    ]);
  }
  function promptDeepLink(p) {
    return 'ccswitch://v1/import?' + encParams([
      ['resource', 'prompt'], ['app', p.app], ['name', p.name],
      ['content', bytesToB64(strToBytes(p.content || ''))],
      ['description', p.notes], ['enabled', p.enabled ? 'true' : '']
    ]);
  }

  /* ---------------- 示例数据 ---------------- */
  function seedData() {
    var now = Date.now(), day = 86400000;
    var demo = [
      { id: 'demo_ds', name: 'DeepSeek', provider: 'deepseek', key: 'sk-2-DEMO000000000000000000000000b632', url: PROVIDERS.deepseek.url,
        model: 'deepseek-chat', note: '主力推理模型', enabled: true, createdAt: now - 280 * day, lastTestAt: now - 38 * 60000,
        lastStatus: 'ok', lastLatency: 331, lastMsg: 'HTTP 200 · 连接正常', demo: true },
      { id: 'demo_zhipu', name: '智谱 GLM', provider: 'zhipu', key: 'DEMO00000000000000000000000000.glm', url: PROVIDERS.zhipu.url,
        model: 'glm-5.3', note: 'BigModel 开放平台', enabled: true, createdAt: now - 180 * day, lastTestAt: now - 52 * 60000,
        lastStatus: 'ok', lastLatency: 468, lastMsg: 'HTTP 200 · 连接正常', demo: true },
      { id: 'demo_gpt', name: 'ChatGPT', provider: 'openai', key: 'sk-DEMO0000000000000000000000000X5AA', url: PROVIDERS.openai.url,
        model: 'gpt-4o-mini', note: '备用额度', enabled: true, createdAt: now - 280 * day, lastTestAt: now - 95 * 60000,
        lastStatus: 'ok', lastLatency: 1872, lastMsg: 'HTTP 200 · 连接正常', demo: true },
      { id: 'demo_sensenova', name: '商汤日日新', provider: 'sensenova', key: 'sk-DEMO00000000000000000000000SNova', url: PROVIDERS.sensenova.url,
        model: 'sensenova-6.9-flash', note: 'SenseNova Token 平台', enabled: true, createdAt: now - 120 * day, lastTestAt: now - 2 * 3600000,
        lastStatus: 'auth', lastLatency: 312, lastMsg: 'HTTP 401 · 密钥无效或已过期', demo: true },
      { id: 'demo_qwen', name: '通义千问 Qwen', provider: 'qwen', key: 'sk-DEMO0000000000000000000000Qwen', url: PROVIDERS.qwen.url,
        model: 'qwen-max', note: '阿里云百炼兼容模式', enabled: true, createdAt: now - 150 * day, lastTestAt: now - 3 * 3600000,
        lastStatus: 'auth', lastLatency: 290, lastMsg: 'HTTP 401 · 鉴权失败', demo: true },
      { id: 'demo_claude', name: 'Claude', provider: 'anthropic', key: 'sk-ant-DEMO00000000000000000000000xAAA', url: PROVIDERS.anthropic.url,
        model: 'claude-sonnet-4-5', note: '待更新余额', enabled: true, createdAt: now - 280 * day, lastTestAt: now - 140 * 60000,
        lastStatus: 'fail', lastLatency: 0, lastMsg: '无法连接到服务器', demo: true },
      { id: 'demo_console', name: 'Console', provider: 'console', key: 'up_EDEMO00000000000000000000000bzTN', url: PROVIDERS.console.url,
        model: '', note: '控制台令牌', enabled: true, createdAt: now - 280 * day, lastTestAt: now - 260 * 60000,
        lastStatus: 'auth', lastLatency: 418, lastMsg: 'HTTP 401 · 密钥无效或已过期', demo: true },
      { id: 'demo_doubao', name: '豆包·火山方舟', provider: 'doubao', key: 'DEMO000000000000000000000000DouB', url: PROVIDERS.doubao.url,
        model: 'doubao-seed-2-1-pro-260915', note: '推理接入点', enabled: true, createdAt: now - 75 * day, lastTestAt: now - 8 * 3600000,
        lastStatus: 'fail', lastLatency: 0, lastMsg: '请求超时', demo: true },
      { id: 'demo_hunyuan', name: '腾讯混元', provider: 'hunyuan', key: 'sk-DEMO00000000000000000000000HunY', url: PROVIDERS.hunyuan.url,
        model: 'hunyuan-turbo', note: '腾讯云大模型', enabled: true, createdAt: now - 60 * day, lastTestAt: now - 12 * 3600000,
        lastStatus: 'fail', lastLatency: 0, lastMsg: '请求超时', demo: true }
    ];
    state.keys = demo;
    var logs = [];
    var samples = [
      ['demo_ds', 'call', true, 200, 412, '/chat/completions', '请求成功', '{"id":"chatcmpl-demo","model":"deepseek-chat","choices":[{"message":{"role":"assistant","content":"ok"}}]}'],
      ['demo_zhipu', 'call', true, 200, 468, '/chat/completions', '请求成功', '{"id":"chatcmpl-demo","model":"glm-5.3","choices":[{"message":{"role":"assistant","content":"你好"}}]}'],
      ['demo_gpt', 'call', true, 200, 1640, '/chat/completions', '请求成功', '{"id":"chatcmpl-demo","object":"chat.completion"}'],
      ['demo_sensenova', 'test', false, 401, 312, '/models', 'HTTP 401 · 鉴权失败（示例模拟）', '{"error":{"message":"invalid api key"}}'],
      ['demo_qwen', 'call', false, 401, 290, '/chat/completions', 'HTTP 401 · 鉴权失败（示例模拟）', '{"error":{"message":"Invalid API-key provided"}}'],
      ['demo_ds', 'test', true, 200, 331, '/models', '连接正常（示例模拟）', '{"object":"list","data":[{"id":"deepseek-chat"}]}'],
      ['demo_console', 'test', false, 401, 418, '/models', 'HTTP 401 · 密钥无效或已过期（示例模拟）', '{"error":{"message":"invalid api key"}}'],
      ['demo_claude', 'call', false, 0, 8000, '/v1/messages', '无法连接到服务器（示例模拟）', ''],
      ['demo_doubao', 'test', false, 0, 8000, '/models', '请求超时（示例模拟）', ''],
      ['demo_ds', 'call', true, 200, 298, '/chat/completions', '请求成功', '{"id":"chatcmpl-demo","usage":{"total_tokens":128}}'],
      ['demo_gpt', 'test', true, 200, 1872, '/models', '连接正常（示例模拟）', '{"object":"list","data":[{"id":"gpt-4o-mini"}]}'],
      ['demo_zhipu', 'test', true, 200, 445, '/models', '连接正常（示例模拟）', '{"object":"list","data":[{"id":"glm-5.3"}]}']
    ];
    var map = {};
    demo.forEach(function (k) { map[k.id] = k; });
    for (var i = 0; i < 24; i++) {
      var s = samples[i % samples.length], k = map[s[0]];
      var ts = now - (i * 3.1 + 0.4) * 3600000 - (i % 4) * 600000;
      logs.push({
        id: 'lseed_' + i, ts: ts, keyId: k.id, keyName: k.name, provider: k.provider,
        type: s[1], ok: s[2], status: s[3], latency: s[4], path: s[5], msg: s[6], resp: s[7], demo: true
      });
    }
    logs.sort(function (a, b) { return b.ts - a.ts; });
    state.logs = logs;
    lsSet(SEED_FLAG, '1');
    return persistKeys().then(function () { persistLogs(); });
  }
  function loadAll() {
    var raw = lsGet(KEYS_STORE);
    var p = raw ? decryptJSON(JSON.parse(raw)) : Promise.resolve(null);
    return p.then(function (keys) {
      if (keys && keys.length) {
        state.keys = keys;
        state.encMode = JSON.parse(raw).v === 'xor' ? 'xor' : 'aes';
      }
      try { state.logs = JSON.parse(lsGet(LOGS_STORE) || '[]') || []; } catch (e) { state.logs = []; }
      if (!state.keys.length && !lsGet(SEED_FLAG)) return seedData();
    }).then(function () {
      if (normalizeAllKeys()) persistKeys();
      return loadCc();
    }).then(function () { pruneActive(); });
  }
  function addLog(entry) {
    entry.id = 'l_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    entry.ts = Date.now();
    state.logs.unshift(entry);
    if (state.logs.length > MAX_LOGS) state.logs.length = MAX_LOGS;
    persistLogs();
  }

  /* ---------------- 网络请求：连接测试 / 发起调用 ---------------- */
  // 页面在 https://apikeymgr.local/ 虚拟域下，直接 fetch 外部 API 会被 CORS 预检拦下，
  // 导致有效的 key 也测不通。优先走原生 HTTP 桥，浏览器环境自动降级为 fetch。
  var httpSeq = 0, httpPending = {};
  window.__nativeHttp = function (id, resultJson) {
    var p = httpPending[id];
    if (!p) return;
    delete httpPending[id];
    clearTimeout(p.timer);
    var r;
    try { r = JSON.parse(resultJson); }
    catch (e) { r = { ok: false, status: 0, msg: '原生请求返回异常', resp: '' }; }
    p.resolve(r);
  };
  function nativeHttp(req) {
    return new Promise(function (resolve) {
      var id = ++httpSeq;
      var timer = setTimeout(function () {
        delete httpPending[id];
        resolve({ ok: false, status: 0, msg: '请求超时（原生桥无响应）', resp: '' });
      }, 30000);
      httpPending[id] = { resolve: resolve, timer: timer };
      try {
        window.Native.http(JSON.stringify({ id: id, url: req.url, method: req.method, headers: req.headers, body: req.body || '' }));
      } catch (e) {
        delete httpPending[id]; clearTimeout(timer);
        resolve({ ok: false, status: 0, msg: '无法发起原生请求', resp: '' });
      }
    });
  }
  function httpStatusMsg(status) {
    if (status >= 200 && status < 300) return 'HTTP ' + status + ' · 连接正常';
    if (status === 401 || status === 403) return 'HTTP ' + status + ' · 鉴权失败，请检查密钥';
    if (status === 429) return 'HTTP 429 · 密钥有效（触发限流或额度不足）';
    if (status === 404) return 'HTTP 404 · 接口不存在';
    return 'HTTP ' + status + ' · 请求未通过';
  }
  function fetchRequest(req) {
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 9000);
    var init = { method: req.method, headers: req.headers, signal: ctrl ? ctrl.signal : undefined };
    if (req.body) init.body = req.body;
    return fetch(req.url, init).then(function (r) {
      clearTimeout(timer);
      return r.text().then(function (txt) {
        return { ok: r.status >= 200 && r.status < 300, status: r.status, msg: httpStatusMsg(r.status), resp: String(txt || '') };
      });
    }, function (e) {
      clearTimeout(timer);
      var name = String(e && e.name || '');
      return { ok: false, status: 0, msg: name === 'AbortError' ? '请求超时（>9s）' : '无法连接到服务器（网络不可达或浏览器跨域限制）', resp: '' };
    });
  }
  function normalizedBase(url) {
    var s = String(url || '').trim();
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    s = s.replace(/\/+$/, '');
    // 用户可能填了完整端点，去掉末段才能正确拼接 /models、/chat/completions
    return s.replace(/\/(chat\/completions|completions|messages|models)$/i, '');
  }
  function makeRequest(k, path, method, body) {
    var base = normalizedBase(k.url);
    var p = String(path || '').trim();
    // 自定义路径已包含 base 的末段版本目录时（base 以 /v1 结尾、path 写 /v1/echo），避免拼成 /v1/v1/echo
    var last = base.match(/\/([^/]+)$/);
    if (last && /^https?:\/\//i.test(base) && base.indexOf('/', 8) > 0 &&
        (p === '/' + last[1] || p.indexOf('/' + last[1] + '/') === 0)) {
      base = base.slice(0, -last[0].length);
    }
    var finalUrl = !p ? base : (/^https?:\/\//i.test(p) ? p : base + (p.charAt(0) === '/' ? p : '/' + p));
    var headers = { 'Accept': 'application/json' };
    if (prov(k.provider).protocol === 'anthropic' || /anthropic\.com/i.test(base)) {
      headers['x-api-key'] = k.key;
      headers['anthropic-version'] = '2023-06-01';
    } else {
      headers['Authorization'] = 'Bearer ' + k.key;
    }
    if (body) headers['Content-Type'] = 'application/json';
    return { url: finalUrl, headers: headers, method: method || 'GET', body: body || '' };
  }
  function sendOnce(k, path, method, body) {
    var req = makeRequest(k, path, method, body);
    var p = (window.Native && window.Native.http) ? nativeHttp(req) : fetchRequest(req);
    return p.then(function (r) {
      r.msg = r.msg || httpStatusMsg(r.status);
      r.url = req.url; r.path = req.method + ' ' + path; r.method = req.method;
      return r;
    });
  }
  // 各厂商端点不一致：依次尝试 /models、/v1/models、最小 chat 调用，任一通过即视为连接正常
  function probeCandidates(k) {
    var p = prov(k.provider);
    var base = normalizedBase(k.url);
    var anth = p.protocol === 'anthropic' || /anthropic\.com/i.test(base);
    var model = String(k.model || p.model || '').trim();
    var list = [{ path: p.testPath || '/models', method: 'GET', body: '' }];
    if (!/(^|\/)(v\d+[a-z.]*|api\/v\d+)$/i.test(base)) list.push({ path: '/v1/models', method: 'GET', body: '' });
    var minimal = anth
      ? { model: model || 'claude-3-5-haiku-latest', max_tokens: 1, messages: [{ role: 'user', content: 'hi' }] }
      : { model: model || 'gpt-4o-mini', messages: [{ role: 'user', content: 'hi' }], max_tokens: 1, stream: false };
    list.push({ path: anth ? '/messages' : '/chat/completions', method: 'POST', body: JSON.stringify(minimal) });
    return list;
  }
  function probeConnection(k) {
    var cands = probeCandidates(k), fallback = null;
    function step(i) {
      if (i >= cands.length) return Promise.resolve(fallback || { ok: false, status: 0, msg: '连接失败', resp: '' });
      var c = cands[i];
      return sendOnce(k, c.path, c.method, c.body).then(function (r) {
        if (r.status === 429) { r.ok = true; r.msg = httpStatusMsg(429); }
        if (r.ok || r.status === 401 || r.status === 403) return r;
        if (!fallback || (fallback.status === 0 && r.status > 0)) fallback = r;
        // 网络层问题换端点也不会好，直接结束
        if (r.status === 0 && /域名无法解析|TLS|证书|明文|跨域/.test(r.msg)) return fallback;
        return step(i + 1);
      });
    }
    return step(0);
  }
  function parseModels(txt) {
    var ids = [];
    try {
      var obj = JSON.parse(String(txt || '').replace(/^\uFEFF/, ''));
      var arr = null;
      if (Array.isArray(obj)) arr = obj;
      else if (obj && typeof obj === 'object') {
        arr = obj.data || obj.models || obj.model_list || obj.result || obj.items;
        if (arr && !Array.isArray(arr) && typeof arr === 'object') arr = arr.data || arr.models || arr.list;
        if (!Array.isArray(arr) && obj.model) arr = [{ id: obj.model }];
      }
      if (Array.isArray(arr)) {
        for (var i = 0; i < arr.length; i++) {
          var it = arr[i];
          var id = typeof it === 'string' ? it : (it && (it.id || it.name || it.model || it.model_id || it.modelId));
          if (id) ids.push(String(id));
        }
      }
    } catch (e) { }
    var seen = {}, uniq = [];
    ids.forEach(function (id) { if (!seen[id]) { seen[id] = 1; uniq.push(id); } });
    return uniq.slice(0, 60);
  }
  function runRequest(k, opt) {
    opt = opt || {};
    var path = opt.path != null ? opt.path : (prov(k.provider).testPath || '/models');
    var method = opt.method || 'GET';
    var body = opt.body || '';
    var type = opt.type || 'test';
    var req = makeRequest(k, path, method, body);
    var started = Date.now();
    return new Promise(function (resolve) {
      var finish = function (res) {
        var latency = Math.max(1, Date.now() - started);
        res.latency = latency;
        res.keyId = k.id; res.keyName = k.name; res.provider = k.provider;
        res.type = type;
        res.path = res.path || (req.method + ' ' + path);
        res.url = res.url || req.url;
        // 日志只存响应摘要，完整响应仍交给调用方解析模型列表
        addLog({ ok: res.ok, status: res.status, msg: res.msg, resp: String(res.resp || '').slice(0, 1500),
          latency: latency, keyId: k.id, keyName: k.name, provider: k.provider, type: type,
          path: res.path, url: res.url });
        k.lastTestAt = Date.now();
        k.lastLatency = latency;
        k.lastStatus = res.ok ? 'ok' : (res.status === 401 || res.status === 403 ? 'auth' : 'fail');
        k.lastMsg = res.msg;
        persistKeys().then(function () {
          renderAll();
          resolve(res);
        });
      };
      if (k.demo) {
        setTimeout(function () {
          var ok = k.lastStatus === 'ok' || !k.lastStatus;
          var latency = ok ? Math.max(120, Math.min(1900, (k.lastLatency || 350) + Math.floor(Math.random() * 120 - 60))) : (k.lastLatency || 800);
          var status = ok ? 200 : (k.lastStatus === 'auth' ? 401 : 0);
          var msg = ok ? 'HTTP 200 · 连接正常（示例模拟）'
            : (status === 401 ? 'HTTP 401 · 鉴权失败（示例模拟）' : '无法连接到服务器（示例模拟）');
          var resp = ok ? '{"object":"list","data":[{"id":"' + esc(k.name.toLowerCase().replace(/\s+/g, '-')) + '-demo"}]}'
            : (status === 401 ? '{"error":{"message":"invalid api key (demo)"}}' : '');
          finish({ ok: ok, status: status, msg: msg, resp: resp, demo: true });
        }, 260 + Math.random() * 240);
        return;
      }
      (opt.probe ? probeConnection(k) : sendOnce(k, path, method, body)).then(finish);
    });
  }
  function testKey(k, quiet) {
    if (state.busy) return;
    state.busy = true;
    if (!quiet) toast('正在检测 ' + k.name + ' …');
    return runRequest(k, { type: 'test', probe: true }).then(function (res) {
      state.busy = false;
      if (!quiet) toast((res.ok ? '✓ ' : '✕ ') + k.name + ' · ' + res.msg, !res.ok);
      return res;
    });
  }
  function getModelList(k) {
    return runRequest(k, { type: 'call', probe: true }).then(function (res) {
      var ids = parseModels(res.resp);
      if (!ids.length && k.demo) {
        var m = k.model || prov(k.provider).model;
        if (m) ids = [m, m + '-flash'];
      }
      var msg = res.msg;
      if (res.ok && !ids.length) msg = '该服务未提供模型列表接口，可手动填写模型 ID';
      return { ok: res.ok, msg: msg, models: ids };
    });
  }
  function testAll() {
    if (state.busy || !state.keys.length) return;
    state.busy = true;
    toast('正在检测全部密钥…');
    var list = state.keys.filter(function (k) { return k.enabled !== false; });
    var i = 0;
    function next() {
      if (i >= list.length) {
        state.busy = false; renderAll(); toast('检测完成：共 ' + list.length + ' 个');
        return;
      }
      var k = list[i++];
      runRequest(k, { type: 'test', probe: true }).then(function () {
        renderAll(); next();
      });
    }
    next();
  }

  /* ---------------- 渲染：顶栏 ---------------- */
  function activeKeys() { return state.keys.filter(function (k) { return k.enabled !== false; }); }
  function okKeys() { return activeKeys().filter(function (k) { return k.lastStatus === 'ok'; }); }
  function availableRate() {
    var a = activeKeys();
    return a.length ? Math.round(okKeys().length / a.length * 100) : 0;
  }
  function todayCalls() {
    var t = new Date(); t.setHours(0, 0, 0, 0);
    return state.logs.filter(function (l) { return l.ts >= t.getTime() && (l.type === 'call' || l.type === 'test'); }).length;
  }
  function renderHead() {
    var names = ['API 密钥', 'MCP 服务', '提示词预设', '调用日志'];
    var enabledTools = TOOLS.filter(function (t) { return !!getKey(state.cc.activeProviders[t.id]); }).length;
    var subs = [
      '本地加密 · ' + activeKeys().length + ' 个活跃密钥 · ' + enabledTools + '/' + TOOLS.length + ' 工具已启用',
      state.cc.mcpServers.length + ' 个 MCP 服务 · ' + state.cc.mcpServers.filter(function (s) { return s.enabled !== false; }).length + ' 个已启用',
      state.cc.prompts.length + ' 个提示词预设 · ' + state.cc.prompts.filter(function (p) { return p.enabled; }).length + ' 个当前生效',
      '共 ' + state.logs.length + ' 条记录 · 仅保存在本机'
    ];
    titleEl.textContent = names[state.tab];
    subEl.textContent = subs[state.tab];
    if (state.tab === 0) {
      topAction.hidden = false; topAction.className = 'topact'; topAction.innerHTML = ico('plus', 'sm') + ' 添加';
      topAction.dataset.act = 'new-key';
    } else if (state.tab === 1) {
      topAction.hidden = false; topAction.className = 'topact'; topAction.innerHTML = ico('plus', 'sm') + ' 添加';
      topAction.dataset.act = 'new-mcp';
    } else if (state.tab === 2) {
      topAction.hidden = false; topAction.className = 'topact'; topAction.innerHTML = ico('plus', 'sm') + ' 新建';
      topAction.dataset.act = 'new-prompt';
    } else {
      topAction.hidden = false; topAction.className = 'topact ghost'; topAction.innerHTML = '清空';
      topAction.dataset.act = 'clear-logs';
    }
  }
  function renderTabs() {
    var t = tabsEl.querySelectorAll('.tab');
    for (var i = 0; i < t.length; i++) t[i].setAttribute('aria-selected', i === state.tab ? 'true' : 'false');
    pill.style.setProperty('--i', state.tab);
    pager.style.transform = 'translate3d(' + (-state.tab * 100 / PAGES) + '%,0,0)';
  }
  function setTab(i, animate) {
    if (i < 0) i = 0; if (i > PAGES - 1) i = PAGES - 1;
    state.tab = i;
    closeDetail(); closeDash();
    renderTabs(); renderHead();
    if (animate !== false) {
      tabsEl.classList.remove('squish');
      void tabsEl.offsetWidth;
      tabsEl.classList.add('squish');
    }
    var pages = document.querySelectorAll('.page');
    if (pages[i]) pages[i].scrollTop = 0;
    head.classList.remove('slim'); tabsEl.classList.remove('shrink');
    resetNavState();
    positionBackupTip();
  }

  /* ---------------- 渲染：密钥页 ---------------- */
  function matchTool(k, tool) {
    if (tool === 'all') return true;
    if (tool === 'universal') return isUniversal(k);
    return (k.apps || []).indexOf(tool) >= 0;
  }
  function filterKeys() {
    var q = state.query.trim().toLowerCase();
    var list = state.keys.filter(function (k) {
      if (!matchTool(k, state.tool)) return false;
      if (state.filter !== '全部' && prov(k.provider).name !== state.filter && k.provider !== state.filter) return false;
      if (!q) return true;
      return (k.name + ' ' + prov(k.provider).name + ' ' + k.key + ' ' + k.url + ' ' + (k.note || '') + ' ' + (k.model || '') + ' ' + (k.homepage || '')).toLowerCase().indexOf(q) >= 0;
    });
    if (state.tool !== 'all' && state.tool !== 'universal') {
      var actId = state.cc.activeProviders[state.tool];
      list.sort(function (a, b) { return (b.id === actId ? 1 : 0) - (a.id === actId ? 1 : 0); });
    }
    return list;
  }
  function toolPillsHTML(active) {
    var items = [{ id: 'all', name: '全部', color: '' }]
      .concat(TOOLS.map(function (t) { return { id: t.id, name: t.name, color: t.color }; }))
      .concat([{ id: 'universal', name: '通用', color: 'linear-gradient(135deg,#4d80ff,#7f6bff)' }]);
    return '<div class="chips toolpills">' + items.map(function (it) {
      return '<button class="tchip' + (active === it.id ? ' on' : '') + '" data-act="tool-filter" data-tool="' + it.id + '">' +
        (it.color ? '<i class="dotc" style="background:' + it.color + '"></i>' : '') + esc(it.name) + '</button>';
    }).join('') + '</div>';
  }
  function keyCardHTML(k) {
    var shown = state.revealed[k.id] ? k.key : maskKey(k.key);
    var p = prov(k.provider);
    var tool = state.tool;
    var specific = (tool !== 'all' && tool !== 'universal');
    var activeHere = specific && isActiveFor(k, tool);
    var actTools = activeToolsOf(k);
    var apps = k.apps || [];
    var fmtName = FORMAT_NAME[k.apiFormat] || k.apiFormat || '';
    var pillHTML = '';
    if (specific) {
      pillHTML = activeHere
        ? '<span class="actpill on">' + ico('check', 'sm') + ' 当前使用中</span>'
        : '<button class="actpill" data-act="set-active" data-id="' + esc(k.id) + '" data-tool="' + tool + '">启用</button>';
    }
    var applyRow = '';
    if (!specific) {
      applyRow = '<div class="applyrow">' +
        '<div class="row" style="gap:4px;flex-wrap:wrap;flex:1;min-width:0">' +
          (actTools.length ? actTools.map(function (aid) {
            var at = toolOf(aid);
            return '<span class="chip accent" style="gap:3px"><i class="tbadge xs" style="background:' + at.color + '">' + esc(at.badge) + '</i>' + esc(at.name) + ' 使用中</span>';
          }).join('') : '<span class="mini dim">尚未应用到任何工具</span>') +
        '</div>' +
        '<button class="btn sm btn-ghost" data-act="apply-provider" data-id="' + esc(k.id) + '">应用到…</button>' +
      '</div>';
    }
    return '<div class="card kcard' + (activeHere ? ' active' : '') + '" data-id="' + esc(k.id) + '">' +
      '<div class="row between">' +
        '<button class="row khead grow" data-act="open-key" data-id="' + esc(k.id) + '">' +
          badge(k) +
          '<span class="col grow"><span class="kname ellip">' + esc(k.name) + (k.demo ? ' <span class="chip plain" style="padding:2px 6px;font-size:9px">示例</span>' : '') + '</span>' +
          '<span class="kprov ellip">' + esc(p.name) + ' · ' + esc(fmtName) + (k.enabled === false ? ' · 已停用' : '') + '</span></span>' +
        '</button>' +
        (specific ? pillHTML : statusChip(k.lastStatus)) +
      '</div>' +
      '<div class="krow">' +
        '<div class="secret"><span>' + esc(shown) + '</span></div>' +
        '<button class="iconbtn" data-act="reveal" data-id="' + esc(k.id) + '" aria-label="显示或隐藏密钥">' + ico(state.revealed[k.id] ? 'eyeoff' : 'eye', 'sm') + '</button>' +
        '<button class="iconbtn" data-act="copy-key" data-id="' + esc(k.id) + '" aria-label="复制密钥">' + ico('copy', 'sm') + '</button>' +
      '</div>' +
      '<div class="urlrow">' + ico('link', 'sm') + '<span class="u">' + esc(k.url) + '</span>' +
        '<button class="iconbtn" style="width:26px;height:26px" data-act="copy-url" data-id="' + esc(k.id) + '" aria-label="复制请求地址">' + ico('copy', 'sm') + '</button>' +
      '</div>' +
      '<div class="kmeta">' +
        (specific ? statusChip(k.lastStatus) + '<span class="sep">·</span>' : '') +
        '<span>创建 ' + fmtDate(k.createdAt) + '</span><span class="sep">·</span>' +
        '<span>' + (k.lastLatency ? '延迟 ' + k.lastLatency + 'ms' : '未测延迟') + '</span><span class="sep">·</span>' +
        '<span class="row" style="gap:3px">' + appBadges(apps) + '</span>' +
      '</div>' +
      applyRow +
      '<div class="kacts">' +
        '<button class="actbtn pri" data-act="test-key" data-id="' + esc(k.id) + '">' + ico('bolt', 'sm') + ' 测试</button>' +
        '<button class="actbtn" data-act="call-key" data-id="' + esc(k.id) + '">' + ico('send', 'sm') + ' 调用</button>' +
        '<button class="actbtn" data-act="edit-key" data-id="' + esc(k.id) + '">' + ico('edit', 'sm') + ' 编辑</button>' +
        '<button class="actbtn del" data-act="delete-key" data-id="' + esc(k.id) + '">' + ico('trash', 'sm') + ' 删除</button>' +
      '</div>' +
    '</div>';
  }
  function renderKeys() {
    var list = filterKeys();
    var counts = {};
    state.keys.forEach(function (k) { var n = prov(k.provider).name; counts[n] = (counts[n] || 0) + 1; });
    var filters = ['全部'].concat(Object.keys(counts));
    if (state.filter !== '全部' && filters.indexOf(state.filter) < 0) state.filter = '全部';
    var enabledTools = TOOLS.filter(function (t) { return !!getKey(state.cc.activeProviders[t.id]); }).length;
    var html =
      '<div class="hero">' +
        '<div class="hero-top">' +
          '<div class="grow"><div class="k">活跃 API 密钥</div><div class="v">' + activeKeys().length + '<small>个</small></div></div>' +
          '<div class="row" style="gap:6px">' +
            '<button class="hero-btn" data-act="open-dash">' + ico('gear', 'sm') + ' 仪表盘</button>' +
            '<button class="hero-btn" data-act="settings">' + ico('shield', 'sm') + ' 本地加密</button>' +
          '</div>' +
        '</div>' +
        '<div class="split">' +
          '<div><span>API 可用率</span><b>' + availableRate() + '%</b></div>' +
          '<div><span>工具已启用</span><b>' + enabledTools + ' / ' + TOOLS.length + '</b></div>' +
        '</div>' +
      '</div>' +
      toolPillsHTML(state.tool) +
      '<div class="search">' + ico('search') +
        '<input id="keyQuery" type="search" placeholder="搜索名称 / 提供商 / 模型 / 密钥" value="' + esc(state.query) + '">' +
        '<button class="clr' + (state.query ? ' show' : '') + '" data-act="clear-query">' + ico('close', 'sm') + '</button>' +
      '</div>' +
      '<div class="sec"><h2>密钥列表 · ' + list.length + '</h2>' +
        '<div class="row" style="gap:6px">' +
          '<select class="mini-sel" id="provFilter" aria-label="按渠道筛选">' + filters.map(function (f) {
            return '<option value="' + esc(f) + '"' + (state.filter === f ? ' selected' : '') + '>' + (f === '全部' ? '全部渠道' : esc(f)) + '</option>';
          }).join('') + '</select>' +
          '<button class="more" data-act="new-key">' + ico('plus', 'sm') + ' 添加</button>' +
        '</div></div>';
    html += list.length ? list.map(keyCardHTML).join('') :
      '<div class="empty"><b>暂无匹配的密钥</b>点击右上角「添加」创建一个新的 API-Key，或切换上方工具标签</div>';
    $('#pgKeys').innerHTML = html;
  }

  /* ---------------- 渲染：仪表盘（独立子视图） ---------------- */
  function openDash() {
    state.dashOpen = true;
    closeDetail();
    dashView.hidden = false;
    document.body.classList.add('detail-open');
    renderDash();
    dashView.scrollTop = 0;
    resetNavState();
    closeSheet();
    positionBackupTip();
  }
  function closeDash() {
    if (!state.dashOpen) return;
    state.dashOpen = false;
    dashView.hidden = true;
    if (!state.detailId) document.body.classList.remove('detail-open');
    resetNavState();
    positionBackupTip();
  }
  function renderDash() {
    var active = activeKeys(), ok = okKeys(), rate = availableRate();
    var okCalls = state.logs.filter(function (l) { return l.ok && (l.type === 'call' || l.type === 'test'); }).length;
    var allCalls = state.logs.filter(function (l) { return l.type === 'call' || l.type === 'test'; }).length;
    var days = [], now = new Date();
    for (var i = 6; i >= 0; i--) {
      var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      var start = d.getTime(), end = start + 86400000;
      var dayLogs = state.logs.filter(function (l) { return l.ts >= start && l.ts < end && (l.type === 'call' || l.type === 'test'); });
      days.push({ label: (d.getMonth() + 1) + '/' + d.getDate(), total: dayLogs.length,
        ok: dayLogs.filter(function (l) { return l.ok; }).length,
        fail: dayLogs.filter(function (l) { return !l.ok; }).length });
    }
    var maxDay = Math.max.apply(null, days.map(function (d) { return d.total; }).concat([1]));
    var bars = days.map(function (d) {
      var hOk = Math.round(d.ok / maxDay * 54), hFail = Math.round(d.fail / maxDay * 54);
      return '<div class="mb"><div class="track"><i style="height:' + Math.max(0, hOk) + 'px"></i>' +
        '<i class="fail" style="height:' + Math.max(0, hFail) + 'px"></i></div><span class="lb">' + d.label + '</span></div>';
    }).join('');

    var conn = active.map(function (k) {
      var p = prov(k.provider);
      return '<div class="connrow">' +
        '<span class="modico sm" style="background:' + p.color + '">' + esc(p.badge) + '</span>' +
        '<div class="col grow"><div class="cname ellip">' + esc(k.name) + ' <span class="dim mini">(' + esc(p.name) + ')</span></div>' +
          '<div class="csub">' + (k.lastStatus === 'ok' ? '<span class="pos">连接正常</span> · 延迟 ' + (k.lastLatency || 0) + 'ms'
            : (k.lastStatus === 'none' ? '未测试' : '<span class="neg">' + esc(k.lastMsg || '连接异常') + '</span>')) +
          ' · 最后测试 ' + fmtShort(k.lastTestAt) + '</div></div>' +
        '<div class="right"><div class="btns">' +
          '<button class="btn sm btn-ghost" data-act="test-key" data-id="' + esc(k.id) + '">' + ico('bolt', 'sm') + ' 测试</button>' +
          '<button class="btn sm btn-ghost" data-act="key-logs" data-id="' + esc(k.id) + '">日志</button>' +
        '</div></div>' +
      '</div>';
    }).join('');

    var activeRows = TOOLS.map(function (t) {
      var ak = getKey(state.cc.activeProviders[t.id]);
      return '<button class="actrow" data-act="dash-tool" data-tool="' + t.id + '">' +
        '<span class="tbadge lg" style="background:' + t.color + '">' + esc(t.badge) + '</span>' +
        '<span class="col grow"><b>' + esc(t.full) + '</b><small>' + (ak ? esc(ak.name) + ' · ' + esc(prov(ak.provider).name) : '未设置当前 Provider') + '</small></span>' +
        (ak ? '<span class="chip good">使用中</span>' : '<span class="chip plain">去设置 ›</span>') + '</button>';
    }).join('');
    $('#dashView').innerHTML =
      '<button class="back" data-act="close-dash">' + ico('back', 'sm') + ' 返回密钥列表</button>' +
      '<div class="nc-grid">' +
        '<div class="nc"><div class="k">活跃密钥</div><div class="v">' + active.length + '</div><div class="s">共 ' + state.keys.length + ' 个</div></div>' +
        '<div class="nc"><div class="k">已加密密钥</div><div class="v">100%</div><div class="s">' + (state.encMode === 'aes' ? 'AES-GCM 本地加密' : '本地混淆') + '</div></div>' +
        '<div class="nc"><div class="k">API 可用率</div><div class="v">' + rate + '%</div><div class="bar"><i style="width:' + rate + '%"></i></div></div>' +
        '<div class="nc"><div class="k">MCP 服务</div><div class="v">' + state.cc.mcpServers.length + '</div><div class="s">' + state.cc.mcpServers.filter(function (s) { return s.enabled !== false; }).length + ' 个已启用</div></div>' +
        '<div class="nc"><div class="k">提示词预设</div><div class="v">' + state.cc.prompts.length + '</div><div class="s">' + state.cc.prompts.filter(function (p) { return p.enabled; }).length + ' 个生效中</div></div>' +
        '<div class="nc"><div class="k">今日调用/检测</div><div class="v">' + todayCalls() + '</div><div class="s">次</div></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="row between"><b style="font-size:14px">当前工具启用</b><span class="mini dim">CC-Switch 切换</span></div>' +
        '<div class="actlist">' + activeRows + '</div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="row between"><div><div style="font-size:15px;font-weight:800">API 连接状态</div>' +
          '<div class="mini dim" style="margin-top:3px">API 连接检测</div></div>' +
          '<button class="btn sm btn-ghost" data-act="test-all">' + ico('refresh', 'sm') + ' 刷新状态</button></div>' +
        '<p class="small dim" style="margin:8px 0 6px;line-height:1.5">系统将直接使用您提供的 API URL 进行连接测试，请确保 URL 格式正确且包含完整路径。示例密钥仅本地模拟。</p>' +
        (conn || '<div class="empty"><b>暂无活跃密钥</b>先添加一个 API-Key 吧</div>') +
      '</div>' +
      '<div class="card">' +
        '<div class="row between"><b style="font-size:14px">近 7 日调用趋势</b><span class="mini dim">成功 ' + okCalls + ' / 共 ' + allCalls + '</span></div>' +
        '<div class="mini-bars">' + bars + '</div>' +
        '<div class="row" style="gap:14px;margin-top:9px;font-size:10.5px;color:var(--dim)">' +
          '<span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#2f6bff;margin-right:4px"></i>成功</span>' +
          '<span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#ef5a5a;margin-right:4px"></i>失败</span>' +
        '</div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="row between"><b style="font-size:14px">安全与备份</b>' + ico('shield') + '</div>' +
        '<p class="small dim" style="margin:7px 0 10px">密钥、MCP 服务与提示词仅在设备本地加密保存，不经过任何服务器。建议定期导出备份。</p>' +
        '<div class="btnrow"><button class="btn btn-ghost" data-act="export">导出备份</button>' +
        '<button class="btn btn-ghost" data-act="import">导入备份</button></div>' +
      '</div>';
  }

  /* ---------------- 渲染：日志页 ---------------- */
  function renderLogs() {
    var filters = ['全部', '成功', '失败', '调用', '测试'];
    var keyScope = state.logKeyId ? getKey(state.logKeyId) : null;
    if (state.logKeyId && !keyScope) state.logKeyId = null;
    var list = state.logs.filter(function (l) {
      if (state.logKeyId && l.keyId !== state.logKeyId) return false;
      if (state.logFilter === '成功' && !l.ok) return false;
      if (state.logFilter === '失败' && l.ok) return false;
      if (state.logFilter === '调用' && l.type !== 'call') return false;
      if (state.logFilter === '测试' && l.type !== 'test') return false;
      return true;
    });
    var reqLogs = state.logs.filter(function (l) { return l.type === 'call' || l.type === 'test'; });
    var succ = reqLogs.filter(function (l) { return l.ok; }).length;
    var rate = reqLogs.length ? Math.round(succ / reqLogs.length * 100) : 0;

    var cards = list.slice(0, 80).map(function (l) {
      var typeTag = l.source === 'mcp' ? '<span class="chip accent">MCP 探测</span>'
        : (l.type === 'call' ? '<span class="chip accent">调用</span>'
        : (l.type === 'test' ? '<span class="chip plain">检测</span>' : '<span class="chip">管理</span>'));
      return '<div class="card logcard" data-lid="' + esc(l.id) + '">' +
        '<div class="ltop">' + (l.ok ? '<span class="chip good">成功 ' + (l.status ? l.status : '') + '</span>'
          : '<span class="chip bad">' + (l.status ? 'HTTP ' + l.status : '失败') + '</span>') +
          typeTag + '<span class="grow ellip small" style="font-weight:700">' + esc(l.keyName || '—') + '</span>' +
          '<span class="ltime">' + fmtShort(l.ts) + '</span></div>' +
        (l.path ? '<div class="lpath">' + esc(l.path) + '</div>' : '') +
        '<div class="lmsg">' + esc(l.msg || '') + '</div>' +
        '<div class="row between" style="margin-top:7px">' +
          '<span class="mini dim">' + (l.latency ? l.latency + 'ms' : '—') + (l.demo ? ' · 示例' : '') + '</span>' +
          '<div class="row" style="gap:6px">' +
            '<button class="btn sm btn-ghost" data-act="log-detail" data-lid="' + esc(l.id) + '">详情</button>' +
            (l.type !== 'system' && l.source !== 'mcp' ? '<button class="btn sm btn-ghost" data-act="copy-curl" data-lid="' + esc(l.id) + '">cURL</button>' : '') +
          '</div>' +
        '</div>' +
        '<div class="logdetail" id="ld_' + esc(l.id) + '">' +
          '<div><b>时间</b>：' + fmtDate(l.ts, true) + '</div>' +
          (l.url ? '<div><b>地址</b>：' + esc(l.url) + '</div>' : '') +
          (l.resp ? '<div><b>响应预览</b>：<pre>' + esc(l.resp) + '</pre></div>' : '') +
        '</div>' +
      '</div>';
    }).join('');

    $('#pgLogs').innerHTML =
      '<div class="nc-grid" style="grid-template-columns:repeat(3,1fr)">' +
        '<div class="nc"><div class="k">请求总数</div><div class="v">' + reqLogs.length + '</div></div>' +
        '<div class="nc"><div class="k">成功率</div><div class="v">' + rate + '%</div></div>' +
        '<div class="nc"><div class="k">平均延迟</div><div class="v">' +
          (reqLogs.length ? Math.round(reqLogs.reduce(function (s, l) { return s + (l.latency || 0); }, 0) / reqLogs.length) : 0) +
          '<small style="font-size:10px;font-weight:600">ms</small></div></div>' +
      '</div>' +
      '<div class="chips">' + filters.map(function (f) {
        return '<button class="fchip' + (state.logFilter === f ? ' on' : '') + '" data-act="log-filter" data-val="' + f + '">' + f + '</button>';
      }).join('') + '</div>' +
      (keyScope ? '<div class="card" style="padding:9px 12px;margin-bottom:10px;display:flex;align-items:center;justify-content:space-between">' +
        '<span class="small">仅看密钥：<b>' + esc(keyScope.name) + '</b></span>' +
        '<button class="btn sm btn-ghost" data-act="clear-log-key">显示全部 ' + ico('close', 'sm') + '</button></div>' : '') +
      '<div class="sec"><h2>调用记录 · ' + list.length + '</h2>' +
        '<button class="more" data-act="clear-logs">清空日志</button></div>' +
      (cards || '<div class="empty"><b>暂无日志记录</b>点击密钥卡片上的「测试」或「调用」即可生成日志</div>');
  }
  /* ---------------- 渲染：MCP 服务页 ---------------- */
  function mcpTypeShort(t) { return t === 'stdio' ? 'STD' : (t === 'sse' ? 'SSE' : 'HTTP'); }
  function mcpTypeColor(t) { return t === 'stdio' ? '#4b5563' : (t === 'sse' ? '#7c3aed' : '#0ea5e9'); }
  function getMcp(id) {
    for (var i = 0; i < state.cc.mcpServers.length; i++) if (state.cc.mcpServers[i].id === id) return state.cc.mcpServers[i];
    return null;
  }
  function mcpCardHTML(s) {
    var apps = s.apps || [];
    var alive = s.enabled !== false;
    var probe = '';
    if (s.type !== 'stdio') {
      if (s.lastProbeAt) {
        var cls = s.lastProbeStatus === 'ok' ? 'good' : (s.lastProbeStatus === 'auth' ? 'warn' : 'bad');
        probe = '<span class="chip ' + cls + '">' + (s.lastProbeStatus === 'ok' ? '可达 ' + (s.lastProbeLatency || 0) + 'ms' : esc(s.lastProbeMsg || '不可达')) + '</span>';
      } else probe = '<span class="chip plain">未探测</span>';
    }
    var line = s.type === 'stdio'
      ? esc([s.command || ''].concat(s.args || []).join(' '))
      : esc(s.url || '');
    return '<div class="card kcard mcard' + (alive ? '' : ' off') + '" data-id="' + esc(s.id) + '">' +
      '<div class="row between">' +
        '<button class="row khead grow" data-act="open-mcp" data-id="' + esc(s.id) + '">' +
          '<span class="modico sm txt" style="background:' + mcpTypeColor(s.type) + '">' + esc(mcpTypeShort(s.type)) + '</span>' +
          '<span class="col grow"><span class="kname ellip">' + esc(s.name) + '</span>' +
          '<span class="kprov ellip">' + esc(s.serverId) + ' · ' + esc((s.type || 'http').toUpperCase()) + (alive ? '' : ' · 已停用') + '</span></span>' +
        '</button>' +
        '<button class="switch' + (alive ? ' on' : '') + '" data-act="toggle-mcp" data-id="' + esc(s.id) + '" aria-label="启用或停用"></button>' +
      '</div>' +
      '<div class="mline mono">' + line + '</div>' +
      '<div class="row between" style="margin-top:8px">' +
        '<span class="row" style="gap:3px">' + (appBadges(apps) || '<span class="mini dim">未指定工具</span>') + '</span>' + probe +
      '</div>' +
      (s.notes ? '<div class="kmeta"><span>' + esc(s.notes) + '</span></div>' : '') +
      '<div class="kacts' + (s.type !== 'stdio' ? ' five' : '') + '">' +
        (s.type !== 'stdio' ? '<button class="actbtn pri" data-act="probe-mcp" data-id="' + esc(s.id) + '">' + ico('bolt', 'sm') + ' 探测</button>' : '') +
        '<button class="actbtn" data-act="mcp-json" data-id="' + esc(s.id) + '">' + ico('copy', 'sm') + ' JSON</button>' +
        '<button class="actbtn" data-act="mcp-link" data-id="' + esc(s.id) + '">' + ico('link', 'sm') + ' 深链</button>' +
        '<button class="actbtn" data-act="edit-mcp" data-id="' + esc(s.id) + '">' + ico('edit', 'sm') + ' 编辑</button>' +
        '<button class="actbtn del" data-act="delete-mcp" data-id="' + esc(s.id) + '">' + ico('trash', 'sm') + ' 删除</button>' +
      '</div>' +
    '</div>';
  }
  function renderMcp() {
    var list = state.cc.mcpServers || [];
    var on = list.filter(function (s) { return s.enabled !== false; }).length;
    var remote = list.filter(function (s) { return s.type !== 'stdio'; }).length;
    $('#pgMcp').innerHTML =
      '<div class="hero">' +
        '<div class="hero-top">' +
          '<div class="grow"><div class="k">MCP 服务</div><div class="v">' + list.length + '<small>个</small></div></div>' +
          '<button class="hero-btn" data-act="new-mcp">' + ico('plus', 'sm') + ' 添加服务</button>' +
        '</div>' +
        '<div class="split">' +
          '<div><span>已启用</span><b>' + on + ' 个</b></div>' +
          '<div><span>HTTP / SSE</span><b>' + remote + ' 个</b></div>' +
        '</div>' +
      '</div>' +
      '<div class="sec"><h2>服务列表 · ' + list.length + '</h2>' +
        '<button class="more" data-act="new-mcp">' + ico('plus', 'sm') + ' 添加 MCP</button></div>' +
      (list.length ? list.map(mcpCardHTML).join('') :
        '<div class="empty"><b>暂无 MCP 服务</b>点击「添加 MCP」录入 stdio / HTTP / SSE 服务，可一键生成 JSON、ccswitch:// 深链并做连通性探测</div>');
  }

  /* ---------------- 渲染：提示词预设页 ---------------- */
  function promptFileName(app) { return app === 'claude' ? 'CLAUDE.md' : (app === 'gemini' ? 'GEMINI.md' : 'AGENTS.md'); }
  function getPrompt(id) {
    for (var i = 0; i < state.cc.prompts.length; i++) if (state.cc.prompts[i].id === id) return state.cc.prompts[i];
    return null;
  }
  function promptCardHTML(p) {
    var t = toolOf(p.app);
    var raw = String(p.content || '');
    var prev = raw.replace(/\s+/g, ' ').slice(0, 150);
    return '<div class="card kcard pcard' + (p.enabled ? ' active' : '') + '" data-id="' + esc(p.id) + '">' +
      '<div class="row between">' +
        '<button class="row khead grow" data-act="open-prompt" data-id="' + esc(p.id) + '">' +
          '<span class="modico sm" style="background:' + t.color + '">' + esc(t.badge) + '</span>' +
          '<span class="col grow"><span class="kname ellip">' + esc(p.name) + '</span>' +
          '<span class="kprov ellip">' + esc(t.full) + ' · ' + esc(promptFileName(p.app)) + ' · 更新 ' + fmtShort(p.updatedAt) + '</span></span>' +
        '</button>' +
        (p.enabled ? '<span class="actpill on">' + ico('check', 'sm') + ' 当前生效</span>'
          : '<button class="actpill" data-act="toggle-prompt" data-id="' + esc(p.id) + '">启用</button>') +
      '</div>' +
      '<div class="pprev">' + (prev ? esc(prev) + (raw.length > 150 ? '…' : '') : '<span class="dim">（空白内容）</span>') + '</div>' +
      '<div class="kmeta"><span>' + raw.length + ' 字符</span>' + (p.notes ? '<span class="sep">·</span><span>' + esc(p.notes) + '</span>' : '') + '</div>' +
      '<div class="kacts">' +
        '<button class="actbtn" data-act="copy-prompt" data-id="' + esc(p.id) + '">' + ico('copy', 'sm') + ' 复制</button>' +
        '<button class="actbtn" data-act="prompt-link" data-id="' + esc(p.id) + '">' + ico('link', 'sm') + ' 深链</button>' +
        '<button class="actbtn" data-act="edit-prompt" data-id="' + esc(p.id) + '">' + ico('edit', 'sm') + ' 编辑</button>' +
        '<button class="actbtn del" data-act="delete-prompt" data-id="' + esc(p.id) + '">' + ico('trash', 'sm') + ' 删除</button>' +
      '</div>' +
    '</div>';
  }
  function renderPrompt() {
    var list = state.cc.prompts || [];
    var filter = state.promptFilter;
    var shown = list.filter(function (p) { return filter === '全部' || p.app === filter; });
    var activeCount = list.filter(function (p) { return p.enabled; }).length;
    var fchips = [{ id: '全部', name: '全部', color: '' }]
      .concat(TOOLS.map(function (t) { return { id: t.id, name: t.name, color: t.color }; }));
    $('#pgPrompt').innerHTML =
      '<div class="hero">' +
        '<div class="hero-top">' +
          '<div class="grow"><div class="k">提示词预设</div><div class="v">' + list.length + '<small>个</small></div></div>' +
          '<button class="hero-btn" data-act="new-prompt">' + ico('plus', 'sm') + ' 新建预设</button>' +
        '</div>' +
        '<div class="split">' +
          '<div><span>当前生效</span><b>' + activeCount + ' 个</b></div>' +
          '<div><span>适用工具</span><b>' + TOOLS.length + ' 种</b></div>' +
        '</div>' +
      '</div>' +
      '<div class="chips toolpills">' + fchips.map(function (it) {
        return '<button class="tchip' + (filter === it.id ? ' on' : '') + '" data-act="prompt-filter" data-app="' + it.id + '">' +
          (it.color ? '<i class="dotc" style="background:' + it.color + '"></i>' : '') + esc(it.name) + '</button>';
      }).join('') + '</div>' +
      '<div class="sec"><h2>预设列表 · ' + shown.length + '</h2>' +
        '<button class="more" data-act="new-prompt">' + ico('plus', 'sm') + ' 新建预设</button></div>' +
      (shown.length ? shown.map(promptCardHTML).join('') :
        '<div class="empty"><b>暂无提示词预设</b>为 Claude Code 的 CLAUDE.md、Codex 的 AGENTS.md、Gemini CLI 的 GEMINI.md 保存常用系统提示词，一键启用或复制 ccswitch:// 深链</div>');
  }

  /* ---------------- 首页「本地加密」悬浮备份提示 ---------------- */
  /* 底部工具栏：列表上滑（scrollTop 增大）时平滑隐藏，下拉（scrollTop 减小）或回到顶部时弹出 */
  function resetNavState() {
    lastScrollTop = 0;
    if (tabsEl) tabsEl.classList.remove('nav-hidden');
  }
  function handleScrollableScroll(el, withTip) {
    var st = el.scrollTop;
    var dy = st - lastScrollTop;
    lastScrollTop = st;
    var slim = st > 28;
    head.classList.toggle('slim', slim);
    tabsEl.classList.toggle('shrink', slim);
    if (st <= 24 || dy < -6) {
      tabsEl.classList.remove('nav-hidden');
    } else if (dy > 6 && st > 40) {
      tabsEl.classList.add('nav-hidden');
    }
    if (withTip) positionBackupTip();
  }
  function positionBackupTip() {
    var tip = $('#backupTip');
    if (!tip) return;
    var btn = (state.tab === 0 && !state.detailId && !state.sheetOpen)
      ? $('#pgKeys .hero-btn[data-act="settings"]') : null;
    if (state.tipDismissed || !btn) { tip.hidden = true; return; }
    var r = btn.getBoundingClientRect();
    var top = r.bottom + 12;
    if (!r.width || top < 60 || top > window.innerHeight - 90) { tip.hidden = true; return; }
    tip.hidden = false;
    var w = tip.offsetWidth;
    tip.style.top = top + 'px';
    tip.style.left = Math.max(12, Math.min(window.innerWidth - 12 - w, r.right - w)) + 'px';
  }

  function renderAll() {
    renderHead(); renderKeys(); renderMcp(); renderPrompt(); renderDash(); renderLogs();
    if (state.detailId) renderDetail();
    positionBackupTip();
  }

  /* ---------------- 详情页 ---------------- */
  function getKey(id) {
    for (var i = 0; i < state.keys.length; i++) if (state.keys[i].id === id) return state.keys[i];
    return null;
  }
  function cfgPreviewHTML(k) {
    var toolId = state.cfgTool || (k.apps && k.apps[0]) || 'claude';
    var cfg = genConfig(k, toolId);
    var isAct = isActiveFor(k, toolId);
    var label = toolOf(toolId).full;
    return '<div class="card">' +
      '<div class="sec" style="margin:0 0 8px"><h2>CC-Switch 实时配置</h2>' +
        '<span class="chip accent">' + esc(FORMAT_NAME[k.apiFormat] || k.apiFormat || '') + '</span></div>' +
      '<div class="chips cfgchips">' + TOOLS.map(function (t) {
        return '<button class="fchip' + (toolId === t.id ? ' on' : '') + '" data-act="cfg-tool" data-id="' + esc(k.id) + '" data-tool="' + t.id + '">' + esc(t.name) + '</button>';
      }).join('') + '</div>' +
      '<div class="cfgfile">' + ico('gear', 'sm') + '<span>' + esc(cfg.file) + '</span></div>' +
      '<pre class="cfgpre">' + esc(cfg.text) + '</pre>' +
      '<div class="btnrow" style="margin-top:10px">' +
        '<button class="btn btn-primary" data-act="copy-cfg" data-id="' + esc(k.id) + '">' + ico('copy', 'sm') + ' 复制配置</button>' +
        '<button class="btn btn-ghost" data-act="copy-ccswitch" data-id="' + esc(k.id) + '">' + ico('link', 'sm') + ' ccswitch:// 深链</button>' +
      '</div>' +
      '<button class="btn btn-ghost btn-block" data-act="set-active" data-id="' + esc(k.id) + '" data-tool="' + toolId + '"' + (isAct ? ' disabled' : '') + '>' +
        ico('check', 'sm') + ' ' + (isAct ? esc(label) + ' 当前正使用此 Provider' : '设为 ' + esc(label) + ' 当前使用中') + '</button>' +
    '</div>';
  }
  function openDetail(id) {
    var k = getKey(id);
    if (!k) return;
    if (k.apps && k.apps.length) state.cfgTool = k.apps[0];
    state.detailId = id;
    document.body.classList.add('detail-open');
    detail.hidden = false;
    renderDetail();
    detail.scrollTop = 0;
    resetNavState();
    closeSheet();
    positionBackupTip();
  }
  function closeDetail() {
    state.detailId = null;
    document.body.classList.remove('detail-open');
    detail.hidden = true;
    resetNavState();
    positionBackupTip();
  }
  function renderDetail() {
    var k = getKey(state.detailId);
    if (!k) { closeDetail(); return; }
    var p = prov(k.provider);
    var shown = state.revealed[k.id] ? k.key : maskKey(k.key);
    var logs = state.logs.filter(function (l) { return l.keyId === k.id; }).slice(0, 6);
    var logHTML = logs.map(function (l) {
      return '<div class="logline"><span class="tm">' + fmtShort(l.ts) + '</span>' +
        '<span class="m"><b class="' + (l.ok ? 'pos' : 'neg') + '">' + (l.ok ? '成功' : '失败') + '</b> · ' +
        esc(l.msg) + (l.latency ? ' · ' + l.latency + 'ms' : '') + '</span></div>';
    }).join('');
    detail.innerHTML =
      '<button class="back" data-act="back">' + ico('back', 'sm') + ' 返回' + (['密钥列表', 'MCP 服务', '提示词预设', '日志'][state.tab] || '列表') + '</button>' +
      '<div class="hero" style="padding:16px">' +
        '<div class="hero-top">' + '<span class="modico sm" style="background:' + p.color + '">' + esc(p.badge) + '</span>' +
          '<div class="grow"><div class="k">' + esc(p.name) + '</div><div style="font-size:20px;font-weight:800">' + esc(k.name) + '</div></div>' +
          statusChip(k.lastStatus) + '</div>' +
        '<div class="split"><div><span>最近延迟</span><b>' + (k.lastLatency ? k.lastLatency + 'ms' : '—') + '</b></div>' +
          '<div><span>最后测试</span><b style="font-size:13px">' + fmtShort(k.lastTestAt) + '</b></div></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="sec" style="margin:0 0 8px"><h2>凭据信息</h2>' +
          '<button class="more" data-act="toggle-enabled" data-id="' + esc(k.id) + '">' + (k.enabled === false ? '启用密钥' : '停用密钥') + '</button></div>' +
        '<div class="small dim">API Key</div>' +
        '<div class="krow"><div class="secret"><span>' + esc(shown) + '</span></div>' +
          '<button class="iconbtn" data-act="reveal" data-id="' + esc(k.id) + '">' + ico(state.revealed[k.id] ? 'eyeoff' : 'eye', 'sm') + '</button>' +
          '<button class="iconbtn" data-act="copy-key" data-id="' + esc(k.id) + '">' + ico('copy', 'sm') + '</button></div>' +
        '<div class="small dim" style="margin-top:10px">API 请求 URL</div>' +
        '<div class="urlrow" style="margin-top:4px">' + ico('link', 'sm') + '<span class="u">' + esc(k.url) + '</span>' +
          '<button class="iconbtn" style="width:26px;height:26px" data-act="copy-url" data-id="' + esc(k.id) + '">' + ico('copy', 'sm') + '</button></div>' +
        '<div class="kmeta"><span>创建于 ' + fmtDate(k.createdAt) + '</span>' +
          (k.note ? '<span class="sep">·</span><span>' + esc(k.note) + '</span>' : '') + '</div>' +
        '<div class="btnrow" style="margin-top:12px">' +
          '<button class="btn btn-primary" data-act="test-key" data-id="' + esc(k.id) + '">' + ico('bolt', 'sm') + ' 连接测试</button>' +
          '<button class="btn btn-ghost" data-act="call-key" data-id="' + esc(k.id) + '">' + ico('send', 'sm') + ' 发起调用</button>' +
        '</div>' +
        '<div class="btnrow" style="margin-top:8px">' +
          '<button class="btn btn-ghost" data-act="edit-key" data-id="' + esc(k.id) + '">' + ico('edit', 'sm') + ' 编辑</button>' +
          '<button class="btn btn-danger" data-act="delete-key" data-id="' + esc(k.id) + '">' + ico('trash', 'sm') + ' 删除</button>' +
        '</div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="sec" style="margin:0 0 8px"><h2>API 接入配置</h2>' +
          '<span class="chip accent">' + (prov(k.provider).protocol === 'anthropic' ? 'Anthropic 协议' : 'OpenAI 兼容') + '</span></div>' +
        '<div class="stat-line"><span class="k">Base URL</span><span class="n ellip" style="max-width:210px">' + esc(k.url) + '</span></div>' +
        '<div class="stat-line"><span class="k">默认模型</span><span class="n ellip" style="max-width:210px">' + esc(k.model || prov(k.provider).model || '未设置') + '</span></div>' +
        '<div class="stat-line"><span class="k">鉴权方式</span><span class="n">' + (prov(k.provider).protocol === 'anthropic' ? 'x-api-key' : 'Authorization: Bearer') + '</span></div>' +
        '<div class="stat-line"><span class="k">请求格式</span><span class="n ellip" style="max-width:210px">' + esc(FORMAT_NAME[k.apiFormat] || k.apiFormat || '—') + '</span></div>' +
        '<div class="stat-line"><span class="k">适用工具</span><span class="row" style="gap:3px">' + appBadges(k.apps) + '</span></div>' +
        '<div class="btnrow" style="margin-top:11px">' +
          '<button class="btn btn-ghost" data-act="read-models" data-id="' + esc(k.id) + '">' + ico('refresh', 'sm') + ' 读取模型</button>' +
          '<button class="btn btn-ghost" data-act="copy-sdk" data-id="' + esc(k.id) + '">复制 SDK 配置</button>' +
        '</div>' +
        '<button class="btn btn-ghost btn-block" data-act="copy-curl-tpl" data-id="' + esc(k.id) + '">复制 cURL 调用示例</button>' +
      '</div>' +
      cfgPreviewHTML(k) +
      '<div class="card"><div class="sec" style="margin:0 0 6px"><h2>最近记录</h2>' +
        '<button class="more" data-act="key-logs" data-id="' + esc(k.id) + '">全部 ›</button></div>' +
        (logHTML || '<div class="small dim" style="padding:8px 0">暂无调用记录</div>') +
      '</div>' +
      '<p class="mini dim" style="text-align:center;margin:6px 0 0">' +
        (k.demo ? '示例密钥：所有测试与调用均在本地模拟，不产生真实请求' : '请求由应用原生发往所填 API URL，不受浏览器跨域限制，请留意流量') + '</p>';
  }

  /* ---------------- 弹出表 ---------------- */
  function openSheet(html) {
    sheet.innerHTML = '<div class="grab"></div>' + html;
    mask.classList.add('show');
    state.sheetOpen = true;
    positionBackupTip();
  }
  function closeSheet() {
    mask.classList.remove('show');
    state.sheetOpen = false;
    setTimeout(function () { if (!state.sheetOpen) sheet.innerHTML = ''; }, 260);
    setTimeout(positionBackupTip, 270);
  }
  function providerGrid(selected) {
    var groups = ['国内', '海外', '其他'];
    var html = '<input type="hidden" name="provider" id="fProviderVal" value="' + esc(selected || 'zhipu') + '">';
    groups.forEach(function (g) {
      var items = Object.keys(PROVIDERS).filter(function (pid) { return PROVIDERS[pid].group === g; });
      if (!items.length) return;
      html += '<div class="pgroup-title">' + esc(g === '国内' ? '国内常用模型平台' : (g === '海外' ? '海外平台' : '其他 / 自定义')) + '</div>' +
        '<div class="pgrid">' + items.map(function (pid) {
          var p = PROVIDERS[pid];
          return '<button type="button" class="pchip' + (selected === pid ? ' on' : '') + '" data-act="pick-provider" data-pid="' + pid + '">' +
            '<i style="background:' + p.color + '">' + esc(p.badge.slice(0, 3)) + '</i>' +
            '<span>' + esc(p.name) + '</span></button>';
        }).join('') + '</div>';
    });
    return html;
  }
  function showKeyForm(id) {
    var k = id ? getKey(id) : null;
    state.editId = id || null;
    var sel = k ? k.provider : 'zhipu';
    var apps = k ? (k.apps || []) : inferApps({ provider: sel });
    if (!apps.length) apps = ['claude'];
    var fmt = k ? (k.apiFormat || inferApiFormat(k)) : inferApiFormat({ provider: sel });
    openSheet(
      '<h3>' + (k ? '编辑 API 密钥' : '添加 API 密钥') + '</h3>' +
      '<p class="sub">选择平台自动填入接入地址与默认模型，保存后本地加密</p>' +
      '<form id="keyForm" novalidate>' +
        '<div class="field"><label>选择平台</label>' +
          '<div class="pgrid-wrap">' + providerGrid(sel) + '</div></div>' +
        '<div class="field"><label>名称 <span class="req">*</span></label>' +
          '<input class="inp" name="name" placeholder="例如 智谱 GLM" value="' + esc(k ? k.name : '') + '" maxlength="40"></div>' +
        '<div class="field"><label>API Key <span class="req">*</span></label>' +
          '<div class="inp-wrap"><input class="inp" name="key" id="fKey" type="password" autocomplete="off" spellcheck="false" placeholder="粘贴平台控制台创建的 API Key" value="' + esc(k ? k.key : '') + '">' +
          '<button type="button" class="eye" data-act="form-eye">' + ico('eye', 'sm') + '</button></div>' +
          '<div class="ferr" id="errKey">请填写 API Key</div></div>' +
        '<div class="field"><label>API 请求 URL <span class="req">*</span></label>' +
          '<input class="inp" name="url" id="fUrl" type="url" autocomplete="off" spellcheck="false" placeholder="https://api.example.com/v1" value="' + esc(k ? k.url : PROVIDERS[sel].url) + '">' +
          '<div class="ferr" id="errUrl">请填写以 http:// 或 https:// 开头的地址</div></div>' +
        '<div class="field"><label>默认模型 ID（可选）</label>' +
          '<input class="inp" name="model" id="fModel" autocomplete="off" spellcheck="false" placeholder="例如 glm-5.3 / deepseek-chat / claude-sonnet-4-5" value="' + esc(k ? (k.model || '') : PROVIDERS[sel].model) + '"></div>' +
        '<div class="field"><label>请求格式（apiFormat）</label>' +
          '<select class="inp" name="apiFormat" id="fApiFormat">' + API_FORMATS.map(function (f) {
            return '<option value="' + f.id + '"' + (f.id === fmt ? ' selected' : '') + '>' + esc(f.name) + '</option>';
          }).join('') + '</select></div>' +
        '<div class="field"><label>适用工具（CC-Switch app）</label><div class="pgrid" id="fApps">' +
          TOOLS.map(function (t) {
            return '<button type="button" class="pchip' + (apps.indexOf(t.id) >= 0 ? ' on' : '') + '" data-act="pick-app" data-tool="' + t.id + '">' +
              '<i style="background:' + t.color + '">' + esc(t.badge) + '</i><span>' + esc(t.full) + '</span></button>';
          }).join('') + '</div>' +
          '<div class="mini dim" style="margin-top:5px">选 3 项及以上会归入「通用」Provider，可一键应用到多个工具</div></div>' +
        '<details class="adv"><summary>高级配置 · 模型映射 / 官网</summary>' +
          '<div class="field" style="margin-top:9px"><label>Claude Haiku 模型映射（可选）</label>' +
            '<input class="inp" name="haikuModel" autocomplete="off" spellcheck="false" placeholder="ANTHROPIC_DEFAULT_HAIKU_MODEL" value="' + esc(k ? (k.haikuModel || '') : '') + '"></div>' +
          '<div class="field"><label>Claude Sonnet 模型映射（可选）</label>' +
            '<input class="inp" name="sonnetModel" autocomplete="off" spellcheck="false" placeholder="ANTHROPIC_DEFAULT_SONNET_MODEL" value="' + esc(k ? (k.sonnetModel || '') : '') + '"></div>' +
          '<div class="field"><label>Claude Opus 模型映射（可选）</label>' +
            '<input class="inp" name="opusModel" autocomplete="off" spellcheck="false" placeholder="ANTHROPIC_DEFAULT_OPUS_MODEL" value="' + esc(k ? (k.opusModel || '') : '') + '"></div>' +
          '<div class="field"><label>官网地址 homepage（可选）</label>' +
            '<input class="inp" name="homepage" type="url" autocomplete="off" spellcheck="false" placeholder="https://platform.deepseek.com" value="' + esc(k ? (k.homepage || '') : '') + '"></div>' +
        '</details>' +
        '<div class="field"><label>备注（可选）</label><input class="inp" name="note" placeholder="用途 / 额度提醒" value="' + esc(k ? (k.note || '') : '') + '" maxlength="60"></div>' +
        '<div class="switch-row"><span class="small" style="font-weight:700">启用此密钥</span>' +
          '<button type="button" class="switch' + (!k || k.enabled !== false ? ' on' : '') + '" id="fEnabled" data-act="toggle-switch"></button></div>' +
        '<div class="btnrow"><button type="button" class="btn btn-ghost" data-act="close-sheet">取消</button>' +
          '<button type="submit" class="btn btn-primary">' + (k ? '保存修改' : '创建密钥') + '</button></div>' +
        (k ? '<button type="button" class="btn btn-danger btn-block" data-act="delete-key" data-id="' + esc(k.id) + '">删除此密钥</button>' : '') +
      '</form>'
    );
  }
  function saveKeyForm(form) {
    var fd = new FormData(form);
    var name = String(fd.get('name') || '').trim();
    var key = String(fd.get('key') || '').trim();
    var url = String(fd.get('url') || '').trim();
    var provider = String(fd.get('provider') || 'custom');
    var model = String(fd.get('model') || '').trim();
    var note = String(fd.get('note') || '').trim();
    var apiFormat = String(fd.get('apiFormat') || '').trim() || inferApiFormat({ provider: provider, url: url });
    if (!FORMAT_NAME[apiFormat]) apiFormat = 'openai_chat';
    var haikuModel = String(fd.get('haikuModel') || '').trim();
    var sonnetModel = String(fd.get('sonnetModel') || '').trim();
    var opusModel = String(fd.get('opusModel') || '').trim();
    var homepage = String(fd.get('homepage') || '').trim();
    var apps = [];
    var appBtns = document.querySelectorAll('#fApps .pchip.on');
    for (var ai = 0; ai < appBtns.length; ai++) apps.push(appBtns[ai].dataset.tool);
    if (!apps.length) apps = inferApps({ provider: provider });
    var enabled = $('#fEnabled').classList.contains('on');
    var bad = false;
    if (!key) { $('#errKey').classList.add('show'); bad = true; } else $('#errKey').classList.remove('show');
    if (!/^https?:\/\/\S+/i.test(url)) { $('#errUrl').classList.add('show'); bad = true; } else $('#errUrl').classList.remove('show');
    if (bad) return;
    if (!name) name = prov(provider).name + ' 密钥';
    if (!model) model = prov(provider).model || '';
    url = url.replace(/\/+$/, '');
    if (state.editId) {
      var k = getKey(state.editId);
      if (k) {
        k.name = name; k.key = key; k.url = url; k.provider = provider; k.model = model; k.note = note;
        k.apiFormat = apiFormat; k.apps = apps; k.haikuModel = haikuModel; k.sonnetModel = sonnetModel;
        k.opusModel = opusModel; k.homepage = homepage;
        k.enabled = enabled; k.updatedAt = Date.now(); k.demo = false;
        addLog({ keyId: k.id, keyName: k.name, provider: provider, type: 'system', ok: true, status: 0,
          latency: 0, path: '', msg: '编辑了密钥「' + name + '」', resp: '' });
      }
      toast('已保存修改');
    } else {
      var nk = { id: uid(), name: name, key: key, url: url, provider: provider, model: model, note: note,
        apiFormat: apiFormat, apps: apps, haikuModel: haikuModel, sonnetModel: sonnetModel, opusModel: opusModel, homepage: homepage,
        enabled: enabled, createdAt: Date.now(), updatedAt: Date.now(),
        lastTestAt: 0, lastStatus: 'none', lastLatency: 0, lastMsg: '' };
      state.keys.unshift(nk);
      addLog({ keyId: nk.id, keyName: nk.name, provider: provider, type: 'system', ok: true, status: 0,
        latency: 0, path: '', msg: '创建了密钥「' + name + '」', resp: '' });
      toast('已创建密钥');
    }
    persistKeys().then(function () { closeSheet(); renderAll(); });
  }
  function showConfirm(title, desc, actLabel, actName, dataId) {
    openSheet(
      '<h3>' + esc(title) + '</h3><p class="sub" style="margin-top:8px;font-size:13px;color:var(--ink-2)">' + esc(desc) + '</p>' +
      '<div class="btnrow" style="margin-top:14px"><button class="btn btn-ghost" data-act="close-sheet">取消</button>' +
      '<button class="btn btn-danger" data-act="' + actName + '"' + (dataId ? ' data-id="' + esc(dataId) + '"' : '') + '>' + esc(actLabel) + '</button></div>'
    );
  }
  function showCallSheet(id) {
    var k = getKey(id); if (!k) return;
    var model = k.model || prov(k.provider).model || '';
    var bodyTpl = JSON.stringify({ model: model || 'YOUR_MODEL', messages: [{ role: 'user', content: 'hi' }] });
    openSheet(
      '<h3>发起调用 · ' + esc(k.name) + '</h3>' +
      '<p class="sub">请求地址 = API 请求 URL + 下方路径，密钥仅放在本次请求头中</p>' +
      '<div class="field"><label>方法</label><select class="inp" id="cMethod">' +
        '<option value="GET">GET</option><option value="POST">POST</option></select></div>' +
      '<div class="field"><label>请求路径</label><div class="row" style="gap:6px">' +
        '<input class="inp grow" id="cPath" value="' + esc(prov(k.provider).testPath || '/models') + '" spellcheck="false">' +
        '<button type="button" class="btn sm btn-ghost" data-act="read-models" data-id="' + esc(k.id) + '">读取模型</button></div></div>' +
      '<div class="field"><label>模型 ID</label><input class="inp" id="cModel" value="' + esc(model) + '" spellcheck="false" placeholder="例如 glm-5.3"></div>' +
      '<div class="field" id="cBodyWrap" style="display:none"><label>JSON Body</label>' +
        '<textarea class="inp" id="cBody" rows="4" style="resize:vertical">' + esc(bodyTpl) + '</textarea></div>' +
      '<div id="cModels" class="model-picks"></div>' +
      '<div class="btnrow"><button class="btn btn-ghost" data-act="close-sheet">取消</button>' +
        '<button class="btn btn-primary" data-act="do-call" data-id="' + esc(k.id) + '">' + ico('send', 'sm') + ' 发送请求</button></div>' +
      '<div id="cResult" class="small" style="margin-top:10px"></div>'
    );
  }
  function showKeyMenu(id) {
    var k = getKey(id); if (!k) return;
    openSheet(
      '<h3>' + esc(k.name) + '</h3><p class="sub">' + esc(prov(k.provider).name) + ' · ' + esc(maskKey(k.key)) + '</p>' +
      '<div class="opt-list">' +
        '<button class="opt" data-act="copy-key" data-id="' + esc(k.id) + '">' + ico('copy') + ' 复制 API Key</button>' +
        '<button class="opt" data-act="copy-url" data-id="' + esc(k.id) + '">' + ico('link') + ' 复制请求 URL</button>' +
        '<button class="opt" data-act="copy-sdk" data-id="' + esc(k.id) + '">' + ico('copy') + ' 复制 OpenAI SDK 接入代码</button>' +
        '<button class="opt" data-act="read-models" data-id="' + esc(k.id) + '">' + ico('refresh') + ' 读取可用模型</button>' +
        '<button class="opt" data-act="test-key" data-id="' + esc(k.id) + '">' + ico('bolt') + ' 连接测试</button>' +
        '<button class="opt" data-act="key-logs" data-id="' + esc(k.id) + '">' + ico('search') + ' 查看该密钥日志</button>' +
        '<button class="opt danger" data-act="delete-key" data-id="' + esc(k.id) + '">' + ico('trash') + ' 删除密钥</button>' +
      '</div>'
    );
  }
  function showSettings() {
    openSheet(
      '<h3>安全与数据管理</h3><p class="sub">所有密钥仅保存在本机，采用 ' +
        (state.encMode === 'aes' ? 'AES-GCM 本地加密' : '本地混淆（当前环境不支持 WebCrypto）') + '，不会上传</p>' +
      '<div class="opt-list">' +
        '<button class="opt" data-act="export">' + ico('copy') + ' 导出 JSON 备份（密钥 + MCP + 提示词）</button>' +
        '<button class="opt" data-act="import">' + ico('refresh') + ' 从 JSON 备份导入（兼容旧版备份）</button>' +
        '<button class="opt" data-act="reseed">' + ico('gear') + ' 恢复示例数据</button>' +
        '<button class="opt danger" data-act="clear-all">' + ico('trash') + ' 清空全部数据（密钥 / MCP / 提示词 / 日志）</button>' +
      '</div>' +
      '<p class="mini dim" style="margin-top:10px">提示：连接测试由应用原生发起，不受浏览器跨域(CORS)限制；密钥仅发往你所填的 API 地址。导出的备份含明文密钥，请妥善保管。</p>'
    );
  }

  /* ---------------- CC-Switch：应用 Provider / MCP / Prompt 操作与表单 ---------------- */
  function setActive(toolId, keyId) {
    var k = getKey(keyId);
    if (!k) return;
    if (state.cc.activeProviders[toolId] === keyId) { toast(toolOf(toolId).full + ' 已在用「' + k.name + '」'); return; }
    state.cc.activeProviders[toolId] = keyId;
    persistCc().then(function () {
      addLog({ keyId: k.id, keyName: k.name, provider: k.provider, type: 'system', ok: true, status: 0,
        latency: 0, path: '', msg: '将「' + toolOf(toolId).full + '」切换为「' + k.name + '」', resp: '' });
      toast('已启用：' + toolOf(toolId).full + ' → ' + k.name);
      renderAll();
    });
  }
  function showApplySheet(id) {
    var k = getKey(id); if (!k) return;
    var on = {};
    TOOLS.forEach(function (t) { on[t.id] = state.cc.activeProviders[t.id] === k.id; });
    openSheet(
      '<h3>一键应用到所选工具</h3><p class="sub">将「' + esc(k.name) + '」设为下列工具的当前使用 Provider（可多选）</p>' +
      '<div class="pgrid" id="applyTools">' + TOOLS.map(function (t) {
        return '<button type="button" class="pchip' + (on[t.id] ? ' on' : '') + '" data-act="apply-pick" data-tool="' + t.id + '">' +
          '<i style="background:' + t.color + '">' + esc(t.badge) + '</i><span>' + esc(t.full) + '</span></button>';
      }).join('') + '</div>' +
      '<div class="btnrow" style="margin-top:12px">' +
        '<button type="button" class="btn btn-ghost" data-act="close-sheet">取消</button>' +
        '<button type="button" class="btn btn-ghost" data-act="apply-all">全部工具</button>' +
        '<button type="button" class="btn btn-primary" data-act="apply-save" data-id="' + esc(k.id) + '">' + ico('check', 'sm') + ' 应用</button>' +
      '</div>'
    );
  }
  function appPickerHTML(domId, apps) {
    return '<div class="pgrid" id="' + domId + '">' + TOOLS.map(function (t) {
      return '<button type="button" class="pchip' + ((apps || []).indexOf(t.id) >= 0 ? ' on' : '') + '" data-act="pick-app" data-tool="' + t.id + '">' +
        '<i style="background:' + t.color + '">' + esc(t.badge) + '</i><span>' + esc(t.full) + '</span></button>';
    }).join('') + '</div>';
  }
  function kvToLines(obj) {
    return Object.keys(obj || {}).map(function (k) { return k + '=' + obj[k]; }).join('\n');
  }
  function headersToLines(obj) {
    return Object.keys(obj || {}).map(function (k) { return k + ': ' + obj[k]; }).join('\n');
  }
  function parseEnvLines(txt) {
    var out = {};
    String(txt || '').split(/\n/).forEach(function (line) {
      var s = line.trim(); if (!s || s.charAt(0) === '#') return;
      var i = s.indexOf('=');
      if (i <= 0) return;
      var k = s.slice(0, i).trim(), v = s.slice(i + 1).trim();
      if (k) out[k] = v;
    });
    return out;
  }
  function parseHeaderLines(txt) {
    var out = {};
    String(txt || '').split(/\n/).forEach(function (line) {
      var s = line.trim(); if (!s) return;
      var i = s.indexOf(':');
      if (i <= 0) return;
      var k = s.slice(0, i).trim(), v = s.slice(i + 1).trim();
      if (k) out[k] = v;
    });
    return out;
  }
  function showMcpForm(id) {
    var s = id ? getMcp(id) : null;
    state.editId = id || null;
    var type = s ? (s.type || 'stdio') : 'stdio';
    openSheet(
      '<h3>' + (s ? '编辑 MCP 服务' : '添加 MCP 服务') + '</h3>' +
      '<p class="sub">字段与 Claude Code / Codex 等客户端的 mcpServers 配置一一对应</p>' +
      '<form id="mcpForm" novalidate>' +
        '<div class="field"><label>显示名称 <span class="req">*</span></label>' +
          '<input class="inp" name="name" id="mName" placeholder="例如 filesystem" value="' + esc(s ? s.name : '') + '" maxlength="50"></div>' +
        '<div class="field"><label>Server ID（mcpServers 下的键名） <span class="req">*</span></label>' +
          '<input class="inp" name="serverId" id="mServerId" autocomplete="off" spellcheck="false" placeholder="留空则按名称生成，例如 filesystem" value="' + esc(s ? s.serverId : '') + '" maxlength="50">' +
          '<div class="ferr" id="errMid">Server ID 仅支持字母 / 数字 / - _ .</div></div>' +
        '<div class="field"><label>传输类型</label><select class="inp" id="mType" name="type">' +
          ['stdio', 'http', 'sse'].map(function (t) { return '<option value="' + t + '"' + (type === t ? ' selected' : '') + '>' + t.toUpperCase() + '</option>'; }).join('') +
        '</select></div>' +
        '<div id="mStdio" style="display:' + (type === 'stdio' ? '' : 'none') + '">' +
          '<div class="field"><label>命令 command <span class="req">*</span></label>' +
            '<input class="inp" name="command" id="mCommand" autocomplete="off" spellcheck="false" placeholder="例如 npx / uvx / node" value="' + esc(s ? (s.command || '') : '') + '"></div>' +
          '<div class="field"><label>参数 args（每行一个）</label>' +
            '<textarea class="inp mono" name="args" id="mArgs" rows="3" spellcheck="false" placeholder="-y&#10;@modelcontextprotocol/server-filesystem&#10;/sdcard/Documents">' + esc(s ? (s.args || []).join('\n') : '') + '</textarea></div>' +
          '<div class="field"><label>环境变量 env（KEY=value，每行一个）</label>' +
            '<textarea class="inp mono" name="env" id="mEnv" rows="3" spellcheck="false" placeholder="API_TOKEN=xxx">' + esc(kvToLines(s ? s.env : null)) + '</textarea></div>' +
        '</div>' +
        '<div id="mRemote" style="display:' + (type !== 'stdio' ? '' : 'none') + '">' +
          '<div class="field"><label>服务地址 url <span class="req">*</span></label>' +
            '<input class="inp" name="url" id="mUrl" type="url" autocomplete="off" spellcheck="false" placeholder="https://example.com/mcp" value="' + esc(s ? (s.url || '') : '') + '">' +
            '<div class="ferr" id="errMUrl">请填写以 http:// 或 https:// 开头的地址</div></div>' +
          '<div class="field"><label>请求头 headers（Name: value，每行一个）</label>' +
            '<textarea class="inp mono" name="headers" id="mHeaders" rows="3" spellcheck="false" placeholder="Authorization: Bearer xxx">' + esc(headersToLines(s ? s.headers : null)) + '</textarea></div>' +
        '</div>' +
        '<div class="field"><label>适用工具 apps</label>' + appPickerHTML('fMcpApps', s ? s.apps : ['claude']) + '</div>' +
        '<div class="field"><label>备注（可选）</label><input class="inp" name="notes" placeholder="用途说明" value="' + esc(s ? (s.notes || '') : '') + '" maxlength="80"></div>' +
        '<div class="switch-row"><span class="small" style="font-weight:700">启用此 MCP 服务</span>' +
          '<button type="button" class="switch' + (!s || s.enabled !== false ? ' on' : '') + '" id="mEnabled" data-act="toggle-switch"></button></div>' +
        '<div class="btnrow"><button type="button" class="btn btn-ghost" data-act="close-sheet">取消</button>' +
          '<button type="submit" class="btn btn-primary">' + (s ? '保存修改' : '创建服务') + '</button></div>' +
        (s ? '<button type="button" class="btn btn-danger btn-block" data-act="delete-mcp" data-id="' + esc(s.id) + '">删除此服务</button>' : '') +
      '</form>'
    );
  }
  function saveMcpForm(form) {
    var fd = new FormData(form);
    var name = String(fd.get('name') || '').trim();
    var serverId = String(fd.get('serverId') || '').trim();
    if (!serverId) serverId = slugify(name);
    var type = String(fd.get('type') || 'stdio');
    var command = String(fd.get('command') || '').trim();
    var argsRaw = String(fd.get('args') || '').trim();
    var env = parseEnvLines(fd.get('env'));
    var url = String(fd.get('url') || '').trim();
    var headers = parseHeaderLines(fd.get('headers'));
    var notes = String(fd.get('notes') || '').trim();
    var enabled = $('#mEnabled').classList.contains('on');
    var apps = [];
    var appBtns = document.querySelectorAll('#fMcpApps .pchip.on');
    for (var ai = 0; ai < appBtns.length; ai++) apps.push(appBtns[ai].dataset.tool);
    if (!apps.length) apps = ['claude'];
    var bad = false;
    if (!name) { $('#mName').classList.add('err'); bad = true; } else $('#mName').classList.remove('err');
    if (!/^[A-Za-z0-9_.\-]+$/.test(serverId)) { $('#errMid').classList.add('show'); bad = true; } else $('#errMid').classList.remove('show');
    if (type === 'stdio' && !command) { $('#mCommand').classList.add('err'); bad = true; } else { var mc = $('#mCommand'); if (mc) mc.classList.remove('err'); }
    if (type !== 'stdio' && !/^https?:\/\/\S+/i.test(url)) { var eu = $('#errMUrl'); if (eu) eu.classList.add('show'); bad = true; } else { var eu2 = $('#errMUrl'); if (eu2) eu2.classList.remove('show'); }
    var dup = state.cc.mcpServers.some(function (x) { return x.serverId === serverId && x.id !== state.editId; });
    if (dup) { var em = $('#errMid'); if (em) { em.textContent = 'Server ID 已存在，请换一个'; em.classList.add('show'); } bad = true; }
    if (bad) return;
    var args = argsRaw ? argsRaw.split(/\n/).map(function (x) { return x.trim(); }).filter(function (x) { return x; }) : [];
    var obj = {
      name: name, serverId: serverId, type: type,
      command: type === 'stdio' ? command : '',
      args: type === 'stdio' ? args : [],
      env: type === 'stdio' ? env : {},
      url: type === 'stdio' ? '' : url.replace(/\/+$/, ''),
      headers: type === 'stdio' ? {} : headers,
      apps: apps, enabled: enabled, notes: notes, updatedAt: Date.now()
    };
    if (state.editId) {
      var s = getMcp(state.editId);
      if (s) {
        var changedEnd = s.url !== obj.url || s.type !== obj.type;
        for (var kk in obj) s[kk] = obj[kk];
        if (changedEnd) { s.lastProbeAt = 0; s.lastProbeStatus = ''; s.lastProbeMsg = ''; s.lastProbeLatency = 0; }
        addLog({ keyId: 'mcp_' + s.id, keyName: s.name, provider: 'mcp', type: 'system', source: 'mcp', ok: true, status: 0, latency: 0, path: '', msg: '编辑了 MCP 服务「' + name + '」', resp: '' });
      }
      toast('已保存 MCP 服务');
    } else {
      var ns = { id: 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6), createdAt: Date.now(),
        lastProbeAt: 0, lastProbeStatus: '', lastProbeMsg: '', lastProbeLatency: 0 };
      for (var kk2 in obj) ns[kk2] = obj[kk2];
      state.cc.mcpServers.unshift(ns);
      addLog({ keyId: 'mcp_' + ns.id, keyName: ns.name, provider: 'mcp', type: 'system', source: 'mcp', ok: true, status: 0, latency: 0, path: '', msg: '创建了 MCP 服务「' + name + '」', resp: '' });
      toast('已创建 MCP 服务');
    }
    persistCc().then(function () { closeSheet(); renderAll(); });
  }
  function probeMcp(s) {
    if (!s || s.type === 'stdio') return;
    if (!/^https?:\/\//i.test(s.url || '')) { toast('请先填写 http(s) 服务地址', true); return; }
    if (state.busy) { toast('正在请求中，请稍候'); return; }
    state.busy = true;
    toast('正在探测 ' + s.name + ' …');
    var headers = { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream' };
    Object.keys(s.headers || {}).forEach(function (k) { headers[k] = s.headers[k]; });
    var body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize',
      params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'apikeymgr', version: '2.0.0' } } });
    var req = { url: s.url, method: 'POST', headers: headers, body: body };
    var started = Date.now();
    var p = (window.Native && window.Native.http) ? nativeHttp(req) : fetchRequest(req);
    p.then(function (r) {
      state.busy = false;
      var latency = Math.max(1, Date.now() - started);
      var status = r.status || 0;
      var okp = status >= 200 && status < 300;
      var st = okp ? 'ok' : ((status === 401 || status === 403) ? 'auth' : 'fail');
      var msg = okp ? ('HTTP ' + status + ' · 可达')
        : (status ? ('HTTP ' + status + ' · ' + (status === 401 || status === 403 ? '鉴权失败' : (status === 404 ? '端点不存在' : '未通过'))) : (r.msg || '无法连接'));
      s.lastProbeAt = Date.now(); s.lastProbeStatus = st; s.lastProbeMsg = msg; s.lastProbeLatency = latency;
      addLog({ keyId: 'mcp_' + s.id, keyName: s.name, provider: 'mcp', type: 'test', source: 'mcp', ok: okp, status: status,
        latency: latency, path: 'POST ' + s.url, url: s.url, msg: msg, resp: String(r.resp || '').slice(0, 1500) });
      persistCc().then(function () { renderAll(); toast((okp ? '✓ ' : '✕ ') + s.name + ' · ' + msg, !okp); });
    });
  }
  function showMcpJson(id) {
    var s = getMcp(id); if (!s) return;
    var json = mcpServerJson(s);
    openSheet(
      '<h3>' + esc(s.name) + ' · MCP 配置</h3>' +
      '<p class="sub">可粘贴到 Claude Code / Codex / Gemini CLI / OpenCode 的 mcpServers 配置</p>' +
      '<pre class="cfgpre">' + esc(json) + '</pre>' +
      '<div class="btnrow" style="margin-top:10px">' +
        '<button class="btn btn-primary" data-act="copy-mcp-json" data-id="' + esc(s.id) + '">' + ico('copy', 'sm') + ' 复制 JSON</button>' +
        '<button class="btn btn-ghost" data-act="copy-mcp-link" data-id="' + esc(s.id) + '">' + ico('link', 'sm') + ' 复制深链</button>' +
      '</div>' +
      '<div class="btnrow" style="margin-top:8px">' +
        '<button class="btn btn-ghost" data-act="edit-mcp" data-id="' + esc(s.id) + '">' + ico('edit', 'sm') + ' 编辑</button>' +
        '<button class="btn btn-danger" data-act="delete-mcp" data-id="' + esc(s.id) + '">' + ico('trash', 'sm') + ' 删除</button>' +
      '</div>' +
      '<button class="btn btn-ghost btn-block" data-act="close-sheet">关闭</button>'
    );
  }
  function showPromptForm(id) {
    var p = id ? getPrompt(id) : null;
    state.editId = id || null;
    var app = p ? p.app : 'claude';
    openSheet(
      '<h3>' + (p ? '编辑提示词预设' : '新建提示词预设') + '</h3>' +
      '<p class="sub">保存为 CLAUDE.md / AGENTS.md / GEMINI.md 风格的系统提示词</p>' +
      '<form id="promptForm" novalidate>' +
        '<div class="field"><label>名称 <span class="req">*</span></label>' +
          '<input class="inp" name="name" id="pName" placeholder="例如 代码审查专家" value="' + esc(p ? p.name : '') + '" maxlength="60"></div>' +
        '<div class="field"><label>适用工具</label><select class="inp" name="app" id="pApp">' +
          TOOLS.map(function (t) { return '<option value="' + t.id + '"' + (app === t.id ? ' selected' : '') + '>' + esc(t.full) + ' · ' + promptFileName(t.id) + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="field"><label>提示词内容 <span class="req">*</span></label>' +
          '<textarea class="inp mono" name="content" id="pContent" rows="8" spellcheck="false" placeholder="# 角色&#10;你是一个专业的代码审查专家…">' + esc(p ? (p.content || '') : '') + '</textarea>' +
          '<div class="mini dim" style="text-align:right;margin-top:4px"><span id="pCharCount">' + String(p ? (p.content || '') : '').length + '</span> 字符</div>' +
          '<div class="ferr" id="errPContent">请填写提示词内容</div></div>' +
        '<div class="field"><label>备注（可选）</label><input class="inp" name="notes" placeholder="用途说明" value="' + esc(p ? (p.notes || '') : '') + '" maxlength="80"></div>' +
        '<div class="switch-row"><span class="small" style="font-weight:700">设为当前生效（同工具仅保留一个）</span>' +
          '<button type="button" class="switch' + (p && p.enabled ? ' on' : '') + '" id="pEnabled" data-act="toggle-switch"></button></div>' +
        '<div class="btnrow"><button type="button" class="btn btn-ghost" data-act="close-sheet">取消</button>' +
          '<button type="submit" class="btn btn-primary">' + (p ? '保存修改' : '创建预设') + '</button></div>' +
        (p ? '<button type="button" class="btn btn-danger btn-block" data-act="delete-prompt" data-id="' + esc(p.id) + '">删除此预设</button>' : '') +
      '</form>'
    );
  }
  function savePromptForm(form) {
    var fd = new FormData(form);
    var name = String(fd.get('name') || '').trim();
    var app = String(fd.get('app') || 'claude');
    if (!TOOL_MAP[app]) app = 'claude';
    var content = String(fd.get('content') || '');
    var notes = String(fd.get('notes') || '').trim();
    var enabled = $('#pEnabled').classList.contains('on');
    var bad = false;
    if (!name) { $('#pName').classList.add('err'); bad = true; } else $('#pName').classList.remove('err');
    if (!content.trim()) { $('#errPContent').classList.add('show'); bad = true; } else $('#errPContent').classList.remove('show');
    if (bad) return;
    if (enabled) {
      state.cc.prompts.forEach(function (x) { if (x.app === app && x.id !== state.editId) x.enabled = false; });
    }
    if (state.editId) {
      var p = getPrompt(state.editId);
      if (p) { p.name = name; p.app = app; p.content = content; p.notes = notes; p.enabled = enabled; p.updatedAt = Date.now(); }
      toast('已保存预设');
    } else {
      state.cc.prompts.unshift({ id: 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        name: name, app: app, content: content, notes: notes, enabled: enabled, createdAt: Date.now(), updatedAt: Date.now() });
      toast('已创建预设');
    }
    persistCc().then(function () { closeSheet(); renderAll(); });
  }
  function showPromptDetail(id) {
    var p = getPrompt(id); if (!p) return;
    var t = toolOf(p.app);
    openSheet(
      '<h3>' + esc(p.name) + '</h3>' +
      '<p class="sub">' + esc(t.full) + ' · ' + esc(promptFileName(p.app)) + ' · ' + String(p.content || '').length + ' 字符' +
        (p.notes ? ' · ' + esc(p.notes) : '') + '</p>' +
      '<pre class="cfgpre pcontent">' + esc(p.content || '') + '</pre>' +
      '<div class="btnrow" style="margin-top:10px">' +
        '<button class="btn btn-primary" data-act="copy-prompt" data-id="' + esc(p.id) + '">' + ico('copy', 'sm') + ' 复制内容</button>' +
        '<button class="btn btn-ghost" data-act="prompt-link" data-id="' + esc(p.id) + '">' + ico('link', 'sm') + ' 复制深链</button>' +
      '</div>' +
      '<div class="btnrow" style="margin-top:8px">' +
        (p.enabled
          ? '<button class="btn btn-ghost" data-act="toggle-prompt" data-id="' + esc(p.id) + '">取消生效</button>'
          : '<button class="btn btn-primary" data-act="toggle-prompt" data-id="' + esc(p.id) + '">' + ico('check', 'sm') + ' 设为当前生效</button>') +
        '<button class="btn btn-ghost" data-act="edit-prompt" data-id="' + esc(p.id) + '">' + ico('edit', 'sm') + ' 编辑</button>' +
        '<button class="btn btn-danger" data-act="delete-prompt" data-id="' + esc(p.id) + '">' + ico('trash', 'sm') + ' 删除</button>' +
      '</div>' +
      '<button class="btn btn-ghost btn-block" data-act="close-sheet">关闭</button>'
    );
  }
  function togglePrompt(id) {
    var p = getPrompt(id); if (!p) return;
    if (p.enabled) { p.enabled = false; }
    else {
      state.cc.prompts.forEach(function (x) { if (x.app === p.app) x.enabled = false; });
      p.enabled = true;
    }
    persistCc().then(function () { closeSheet(); renderAll(); toast(p.enabled ? '已启用「' + p.name + '」' : '已取消生效'); });
  }

  /* ---------------- 导入导出 ---------------- */
  function exportData() {
    // 导出 state.keys 全量（含停用、过滤、搜索中的全部密钥），不受当前筛选影响
    var allKeys = state.keys.slice();
    var payload = {
      app: 'apikeymgr', version: 2, exportedAt: new Date().toISOString(),
      keyCount: allKeys.length,
      providers: allKeys, keys: allKeys,
      activeProviders: state.cc.activeProviders,
      mcpServers: state.cc.mcpServers,
      prompts: state.cc.prompts,
      logCount: state.logs.length,
      logs: state.logs.slice(0, 100)
    };
    var txt = JSON.stringify(payload, null, 2);
    var fileName = 'apikeys-backup-' + fmtDate(Date.now()) + '.json';
    var summary = allKeys.length + ' 个密钥 · ' + state.cc.mcpServers.length + ' 个 MCP · ' + state.cc.prompts.length + ' 个提示词';
    // 原生导出桥：Android 同步返回 JSON 字符串；HarmonyOS 文件选择器异步返回 Promise（兼容两者）
    if (window.Native && window.Native.exportJson) {
      var finishExport = function (res) {
        if (res && res.ok) {
          toast('已导出 ' + summary + '：' + (res.path || fileName));
          closeSheet();
          return;
        }
        toast('文件写入失败，已复制全部备份 JSON', true);
        copyText(txt, '备份 JSON');
        closeSheet();
      };
      try {
        var ret = window.Native.exportJson(fileName, txt);
        if (ret && typeof ret.then === 'function') {
          ret.then(function (r) {
            var parsed = null;
            try { parsed = typeof r === 'string' ? JSON.parse(r) : r; } catch (e2) { }
            finishExport(parsed);
          }, function () { finishExport(null); });
          return;
        }
        finishExport(JSON.parse(String(ret || '{}')));
      } catch (e) { finishExport(null); }
      return;
    }
    try {
      var blob = new Blob([txt], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = fileName;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
      toast('已导出 ' + summary);
    } catch (e) { copyText(txt, '备份 JSON'); }
    closeSheet();
  }
  // 原生文件选择桥的回调：直接拿到 JSON 文本（兼容 content:// 与各类文件管理器）
  window.__nativeImportJson = function (txt) { applyImportText(txt); };
  window.__nativeImportErr = function (msg) { toast('导入未完成：' + msg, true); };
  function handleImport(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () { applyImportText(String(reader.result)); };
    reader.onerror = function () { toast('导入失败：无法读取所选文件', true); };
    reader.readAsText(file);
    $('#importFile').value = '';
  }
  function applyImportText(txt) {
    try {
      var data = JSON.parse(String(txt).replace(/^\uFEFF/, ''));
      var keys = Array.isArray(data) ? data : (Array.isArray(data.keys) ? data.keys : (Array.isArray(data.providers) ? data.providers : []));
      var ccIn = (data && typeof data === 'object' && !Array.isArray(data)) ? (data.ccSwitch && typeof data.ccSwitch === 'object' ? data.ccSwitch : data) : {};
      var mcpIn = Array.isArray(ccIn.mcpServers) ? ccIn.mcpServers : [];
      var promptsIn = Array.isArray(ccIn.prompts) ? ccIn.prompts : [];
      var activeIn = (ccIn.activeProviders && typeof ccIn.activeProviders === 'object') ? ccIn.activeProviders : null;
      if (!keys.length && !mcpIn.length && !promptsIn.length) { toast('导入失败：备份中没有可用数据', true); return; }
      var added = 0, skipped = 0, idMap = {};
      keys.forEach(function (k) {
        if (!k || !k.key) { skipped++; return; }
        var exist = state.keys.filter(function (x) { return x.url === k.url && x.key === k.key; })[0];
        if (exist) { skipped++; if (k.id) idMap[k.id] = exist.id; return; }
        var nk = {
          id: uid(), name: String(k.name || '导入密钥'),
          provider: PROVIDERS[k.provider] ? k.provider : 'custom',
          key: String(k.key), url: String(k.url || ''), note: String(k.note || ''),
          model: String(k.model || ''),
          apiFormat: k.apiFormat || '', apps: Array.isArray(k.apps) ? k.apps.slice() : [],
          haikuModel: k.haikuModel || '', sonnetModel: k.sonnetModel || '', opusModel: k.opusModel || '',
          homepage: k.homepage || '',
          enabled: k.enabled !== false, createdAt: k.createdAt || Date.now(), updatedAt: Date.now(),
          lastTestAt: 0, lastStatus: 'none', lastLatency: 0, lastMsg: ''
        };
        normalizeKey(nk);
        state.keys.unshift(nk);
        if (k.id) idMap[k.id] = nk.id;
        added++;
      });
      if (activeIn) {
        TOOLS.forEach(function (t) {
          var old = activeIn[t.id];
          if (!old) return;
          var mapped = idMap[old] || (getKey(old) ? old : null);
          if (mapped) state.cc.activeProviders[t.id] = mapped;
        });
      }
      var mAdded = 0, mSkip = 0;
      mcpIn.forEach(function (s) {
        if (!s || !s.name) { mSkip++; return; }
        var sid = String(s.serverId || slugify(s.name));
        if (state.cc.mcpServers.some(function (x) { return x.serverId === sid; })) { mSkip++; return; }
        state.cc.mcpServers.unshift({
          id: 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
          name: String(s.name), serverId: sid, type: (s.type === 'http' || s.type === 'sse') ? s.type : 'stdio',
          command: String(s.command || ''), args: Array.isArray(s.args) ? s.args.slice() : [],
          env: (s.env && typeof s.env === 'object') ? s.env : {},
          url: String(s.url || ''), headers: (s.headers && typeof s.headers === 'object') ? s.headers : {},
          apps: Array.isArray(s.apps) && s.apps.length ? s.apps.filter(function (a) { return !!TOOL_MAP[a]; }) : ['claude'],
          enabled: s.enabled !== false, notes: String(s.notes || ''), createdAt: Date.now(), updatedAt: Date.now(),
          lastProbeAt: 0, lastProbeStatus: '', lastProbeMsg: '', lastProbeLatency: 0
        });
        mAdded++;
      });
      var pAdded = 0, pSkip = 0;
      promptsIn.forEach(function (p) {
        if (!p || !p.name) { pSkip++; return; }
        var app = TOOL_MAP[p.app] ? p.app : 'claude';
        if (state.cc.prompts.some(function (x) { return x.app === app && x.name === p.name; })) { pSkip++; return; }
        state.cc.prompts.unshift({
          id: 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
          name: String(p.name), app: app, content: String(p.content || ''), notes: String(p.notes || ''),
          enabled: !!p.enabled, createdAt: Date.now(), updatedAt: p.updatedAt || Date.now()
        });
        pAdded++;
      });
      persistKeys();
      persistCc().then(function () {
        renderAll();
        var parts = [];
        if (keys.length) parts.push('密钥 +' + added + (skipped ? '（跳过 ' + skipped + '）' : ''));
        if (mcpIn.length) parts.push('MCP +' + mAdded + (mSkip ? '（跳过 ' + mSkip + '）' : ''));
        if (promptsIn.length) parts.push('提示词 +' + pAdded + (pSkip ? '（跳过 ' + pSkip + '）' : ''));
        var total = added + mAdded + pAdded;
        toast(total ? ('导入完成：' + parts.join(' · ')) : '没有新增数据（全部已存在或无效）', !total);
      });
    } catch (e) { toast('导入失败：文件格式不正确', true); }
  }
  function importData() {
    closeSheet();
    // Android WebView 里优先走原生桥，避免 <input type=file> 无文件选择器时静默失败
    if (window.Native && window.Native.pickJson) {
      try { window.Native.pickJson(); return; } catch (e) { }
      toast('无法打开文件选择器', true);
      return;
    }
    $('#importFile').click();
  }

  /* ---------------- 事件 ---------------- */
  function handleClick(e) {
    var el = e.target.closest('[data-act]');
    if (!el) {
      if (e.target.id === 'sheetMask') closeSheet();
      return;
    }
    var act = el.dataset.act, id = el.dataset.id;
    if (act === 'close-sheet') { closeSheet(); return; }
    if (act === 'back') { closeDetail(); return; }
    if (act === 'new-key') { showKeyForm(null); return; }
    if (act === 'edit-key') { showKeyForm(id); return; }
    if (act === 'open-key') { openDetail(id); return; }
    if (act === 'settings') { showSettings(); return; }
    if (act === 'open-dash') { openDash(); return; }
    if (act === 'close-dash') { closeDash(); return; }
    if (act === 'dash-tool') {
      state.tool = el.dataset.tool || 'all';
      closeDash(); setTab(0, false); renderAll(); return;
    }
    if (act === 'tool-filter') { state.tool = el.dataset.tool || 'all'; renderKeys(); return; }
    if (act === 'prompt-filter') { state.promptFilter = el.dataset.app || '全部'; renderPrompt(); return; }
    if (act === 'set-active') { setActive(el.dataset.tool, id); return; }
    if (act === 'apply-provider') { showApplySheet(id); return; }
    if (act === 'apply-pick') { el.classList.toggle('on'); return; }
    if (act === 'apply-all') {
      var allChips = sheet.querySelectorAll('#applyTools .pchip');
      for (var acI = 0; acI < allChips.length; acI++) allChips[acI].classList.add('on');
      return;
    }
    if (act === 'apply-save') {
      var apk = getKey(id); if (!apk) return;
      var picked = sheet.querySelectorAll('#applyTools .pchip.on');
      if (!picked.length) { toast('请至少选择一个工具', true); return; }
      for (var pk = 0; pk < picked.length; pk++) state.cc.activeProviders[picked[pk].dataset.tool] = apk.id;
      persistCc().then(function () {
        addLog({ keyId: apk.id, keyName: apk.name, provider: apk.provider, type: 'system', ok: true, status: 0,
          latency: 0, path: '', msg: '一键应用「' + apk.name + '」到 ' + picked.length + ' 个工具', resp: '' });
        closeSheet(); renderAll(); toast('已应用到 ' + picked.length + ' 个工具');
      });
      return;
    }
    if (act === 'cfg-tool') { state.cfgTool = el.dataset.tool || 'claude'; renderDetail(); return; }
    if (act === 'copy-cfg') {
      var kcfg = getKey(id); if (!kcfg) return;
      var cfgObj = genConfig(kcfg, state.cfgTool || 'claude');
      copyText(cfgObj.text, toolOf(state.cfgTool).full + ' 配置');
      return;
    }
    if (act === 'copy-ccswitch') {
      var klk = getKey(id); if (!klk) return;
      copyText(ccProviderLink(klk, state.cfgTool || 'claude'), 'ccswitch:// 深链');
      return;
    }
    if (act === 'new-mcp') { showMcpForm(null); return; }
    if (act === 'edit-mcp') { showMcpForm(id); return; }
    if (act === 'open-mcp' || act === 'mcp-json') { showMcpJson(id); return; }
    if (act === 'mcp-link') { var msl = getMcp(id); if (msl) copyText(mcpDeepLink(msl), 'ccswitch:// 深链'); return; }
    if (act === 'copy-mcp-json') { var msj = getMcp(id); if (msj) copyText(mcpServerJson(msj), 'MCP JSON'); return; }
    if (act === 'copy-mcp-link') { var msl2 = getMcp(id); if (msl2) copyText(mcpDeepLink(msl2), 'ccswitch:// 深链'); return; }
    if (act === 'probe-mcp') { var msp = getMcp(id); if (msp) probeMcp(msp); return; }
    if (act === 'toggle-mcp') {
      var mst = getMcp(id); if (!mst) return;
      mst.enabled = mst.enabled === false;
      persistCc().then(function () { renderAll(); toast(mst.enabled ? '已启用「' + mst.name + '」' : '已停用「' + mst.name + '」'); });
      return;
    }
    if (act === 'delete-mcp') {
      var msd = getMcp(id);
      if (msd) showConfirm('删除 MCP 服务', '确定删除「' + msd.name + '」？删除后无法恢复。', '删除', 'do-delete-mcp', id);
      return;
    }
    if (act === 'do-delete-mcp') {
      var mdel = getMcp(id);
      state.cc.mcpServers = state.cc.mcpServers.filter(function (x) { return x.id !== id; });
      if (mdel) addLog({ keyId: 'mcp_' + id, keyName: mdel.name, provider: 'mcp', type: 'system', source: 'mcp', ok: true, status: 0, latency: 0, path: '', msg: '删除了 MCP 服务「' + mdel.name + '」', resp: '' });
      persistCc().then(function () { closeSheet(); renderAll(); toast('已删除 MCP 服务'); });
      return;
    }
    if (act === 'new-prompt') { showPromptForm(null); return; }
    if (act === 'edit-prompt') { showPromptForm(id); return; }
    if (act === 'open-prompt') { showPromptDetail(id); return; }
    if (act === 'toggle-prompt') { togglePrompt(id); return; }
    if (act === 'copy-prompt') { var pcp = getPrompt(id); if (pcp) copyText(pcp.content, pcp.name); return; }
    if (act === 'prompt-link') { var psl = getPrompt(id); if (psl) copyText(promptDeepLink(psl), 'ccswitch:// 深链'); return; }
    if (act === 'delete-prompt') {
      var psd = getPrompt(id);
      if (psd) showConfirm('删除提示词预设', '确定删除「' + psd.name + '」？删除后无法恢复。', '删除', 'do-delete-prompt', id);
      return;
    }
    if (act === 'do-delete-prompt') {
      state.cc.prompts = state.cc.prompts.filter(function (x) { return x.id !== id; });
      persistCc().then(function () { closeSheet(); renderAll(); toast('已删除提示词预设'); });
      return;
    }
    if (act === 'test-all') { testAll(); return; }
    if (act === 'export') { exportData(); return; }
    if (act === 'import') { importData(); return; }
    if (act === 'dismiss-tip') {
      state.tipDismissed = true; lsSet('apikeymgr_backup_tip_v1', '1');
      positionBackupTip(); return;
    }
    if (act === 'reseed') {
      showConfirm('恢复示例数据', '将用示例密钥覆盖当前列表与日志，建议先导出备份。', '确认恢复', 'do-reseed');
      return;
    }
    if (act === 'do-reseed') { closeSheet(); seedData().then(function () { renderAll(); toast('已恢复示例数据'); }); return; }
    if (act === 'clear-all') {
      showConfirm('清空全部数据', '将永久删除本机的全部 API Key、MCP 服务、提示词预设与调用日志，且不可恢复。', '确认清空', 'do-clear-all');
      return;
    }
    if (act === 'do-clear-all') {
      state.keys = []; state.logs = [];
      state.cc = { activeProviders: {}, mcpServers: [], prompts: [] };
      lsSet(SEED_FLAG, '1');
      persistKeys(); persistLogs(); persistCc(); closeSheet(); closeDetail(); closeDash();
      setTab(0, false); renderAll(); toast('已清空全部数据');
      return;
    }
    if (act === 'clear-logs') {
      if (!state.logs.length) { toast('暂无日志'); return; }
      showConfirm('清空调用日志', '将删除全部 ' + state.logs.length + ' 条日志（密钥不受影响）。', '确认清空', 'do-clear-logs');
      return;
    }
    if (act === 'do-clear-logs') {
      state.logs = []; persistLogs(); closeSheet(); renderAll(); toast('日志已清空');
      return;
    }
    if (act === 'clear-query') { state.query = ''; renderKeys(); return; }
    if (act === 'filter') { state.filter = el.dataset.val; renderKeys(); return; }
    if (act === 'log-filter') { state.logFilter = el.dataset.val; renderLogs(); return; }
    if (act === 'clear-log-key') { state.logKeyId = null; renderLogs(); return; }
    if (act === 'reveal') { state.revealed[id] = !state.revealed[id]; renderAll(); return; }
    if (act === 'form-eye') {
      var f = $('#fKey'); if (f) f.type = f.type === 'password' ? 'text' : 'password';
      return;
    }
    if (act === 'toggle-switch') { el.classList.toggle('on'); return; }
    if (act === 'pick-provider') {
      var pid = el.dataset.pid, p = prov(pid), hv = $('#fProviderVal');
      if (hv) hv.value = pid;
      var cards = sheet.querySelectorAll('.pgrid-wrap .pchip');
      for (var ci = 0; ci < cards.length; ci++) cards[ci].classList.toggle('on', cards[ci].dataset.pid === pid);
      var nameInp = $('#keyForm [name="name"]');
      if (nameInp && !nameInp.value.trim()) nameInp.value = p.name;
      var urlInp = $('#fUrl'), modelInp = $('#fModel');
      if (urlInp) urlInp.value = p.url;
      if (modelInp) modelInp.value = p.model || '';
      if (!state.editId) {
        var defApps = inferApps({ provider: pid });
        var appChips = document.querySelectorAll('#fApps .pchip');
        for (var aci = 0; aci < appChips.length; aci++) appChips[aci].classList.toggle('on', defApps.indexOf(appChips[aci].dataset.tool) >= 0);
        var fmtSel = $('#fApiFormat');
        if (fmtSel) fmtSel.value = inferApiFormat({ provider: pid, url: p.url });
      }
      return;
    }
    if (act === 'pick-app') { el.classList.toggle('on'); return; }
    if (act === 'copy-key') { var kk = getKey(id); if (kk) copyText(kk.key, 'API Key'); return; }
    if (act === 'copy-url') { var ku = getKey(id); if (ku) copyText(ku.url, '请求 URL'); return; }
    if (act === 'copy-sdk') {
      var ks = getKey(id); if (!ks) return;
      var modelS = ks.model || prov(ks.provider).model || 'YOUR_MODEL';
      var snippet = ks.provider === 'anthropic'
        ? 'from anthropic import Anthropic\n\nclient = Anthropic(\n    api_key="' + ks.key + '",\n    base_url="' + ks.url + '"\n)\nresp = client.messages.create(\n    model="' + modelS + '",\n    max_tokens=1024,\n    messages=[{"role": "user", "content": "你好"}]\n)'
        : 'from openai import OpenAI\n\nclient = OpenAI(\n    api_key="' + ks.key + '",\n    base_url="' + ks.url + '"\n)\nresp = client.chat.completions.create(\n    model="' + modelS + '",\n    messages=[{"role": "user", "content": "你好"}]\n)';
      copyText(snippet, ks.name + ' SDK 接入代码');
      return;
    }
    if (act === 'copy-curl-tpl') {
      var kct = getKey(id); if (!kct) return;
      var modelC = kct.model || prov(kct.provider).model || 'YOUR_MODEL';
      var authC = prov(kct.provider).protocol === 'anthropic'
        ? " -H 'x-api-key: " + kct.key + "' -H 'anthropic-version: 2023-06-01'"
        : " -H 'Authorization: Bearer " + kct.key + "'";
      var bodyC = prov(kct.provider).protocol === 'anthropic'
        ? '{"model":"' + modelC + '","max_tokens":1024,"messages":[{"role":"user","content":"你好"}]}'
        : '{"model":"' + modelC + '","messages":[{"role":"user","content":"你好"}]}';
      var pathC = prov(kct.provider).protocol === 'anthropic' ? '/v1/messages' : '/chat/completions';
      copyText("curl '" + kct.url + pathC + "'" + authC + " -H 'Content-Type: application/json' -d '" + bodyC + "'", 'cURL 示例');
      return;
    }
    if (act === 'read-models') {
      var km = getKey(id); if (!km) return;
      if (state.busy) { toast('正在请求中，请稍候'); return; }
      var box = $('#cModels') || $('#cResult');
      if (box) box.innerHTML = '<span class="chip warn">正在读取模型列表…</span>';
      state.busy = true;
      getModelList(km).then(function (r) {
        state.busy = false;
        var target = $('#cModels');
        if (!r.ok || !r.models.length) {
          var msg = r.msg || '未获取到模型列表，可手动填写模型 ID';
          if (target) target.innerHTML = '<div class="mini neg" style="margin:6px 0">' + esc(msg) + '</div>';
          else toast(msg, true);
          return;
        }
        var listHTML = '<div class="mini dim" style="margin:6px 0 4px">点击模型填入（共 ' + r.models.length + ' 个）</div><div class="model-picks">' +
          r.models.map(function (m) { return '<button type="button" class="mpick" data-act="pick-model" data-id="' + esc(km.id) + '" data-val="' + esc(m) + '">' + esc(m) + '</button>'; }).join('') + '</div>';
        if (target) target.innerHTML = listHTML;
        else openSheet('<h3>' + esc(km.name) + ' · 可用模型</h3><p class="sub">点选后设为该密钥的默认模型</p>' + listHTML +
          '<div class="btnrow" style="margin-top:12px"><button class="btn btn-ghost" data-act="close-sheet">关闭</button></div>');
      });
      return;
    }
    if (act === 'pick-model') {
      var mv = el.dataset.val, cm = $('#cModel'), cb = $('#cBody');
      if (cm) cm.value = mv;
      if (cb) { try { var jo = JSON.parse(cb.value); jo.model = mv; cb.value = JSON.stringify(jo, null, 2); } catch (e) { } }
      var km2 = getKey(el.dataset.id || state.detailId);
      if (km2 && state.detailId) { km2.model = mv; persistKeys(); renderDetail(); }
      if (state.sheetOpen && !cm) closeSheet();
      toast('已选择模型：' + mv);
      return;
    }
    if (act === 'test-key') { var kt = getKey(id); if (kt) { closeSheet(); testKey(kt); } return; }
    if (act === 'call-key') { showCallSheet(id); return; }
    if (act === 'do-call') {
      var kc = getKey(id); if (!kc) return;
      if (state.busy) { toast('正在请求中，请稍候'); return; }
      var method = $('#cMethod').value, path = $('#cPath').value.trim() || '/models';
      var body = method === 'POST' ? ($('#cBody').value.trim() || '{}') : '';
      var box = $('#cResult');
      box.innerHTML = '<span class="chip warn">请求中…</span>';
      state.busy = true;
      runRequest(kc, { path: path, method: method, body: body, type: 'call' }).then(function (res) {
        state.busy = false;
        box.innerHTML = '<span class="chip ' + (res.ok ? 'good' : 'bad') + '">' + esc(res.msg) + '</span>' +
          '<div class="mini dim" style="margin-top:6px">耗时 ' + res.latency + 'ms' + (res.resp ? ' · 响应：' + esc(res.resp.slice(0, 180)) : '') + '</div>';
        renderAll();
      });
      return;
    }
    if (act === 'delete-key') {
      var kd = getKey(id);
      if (kd) showConfirm('删除密钥', '确定删除「' + kd.name + '」？删除后无法恢复。', '删除', 'do-delete-key', id);
      return;
    }
    if (act === 'do-delete-key') {
      var kdel = getKey(id);
      state.keys = state.keys.filter(function (x) { return x.id !== id; });
      pruneActive();
      if (kdel) addLog({ keyId: id, keyName: kdel.name, provider: kdel.provider, type: 'system', ok: true,
        status: 0, latency: 0, path: '', msg: '删除了密钥「' + kdel.name + '」', resp: '' });
      persistKeys(); persistCc(); closeSheet(); closeDetail(); renderAll(); toast('已删除密钥');
      return;
    }
    if (act === 'toggle-enabled') {
      var ke = getKey(id); if (!ke) return;
      ke.enabled = ke.enabled === false;
      persistKeys().then(function () { renderAll(); toast(ke.enabled ? '已启用' : '已停用'); });
      return;
    }
    if (act === 'key-logs') {
      var kl = getKey(id);
      state.logFilter = '全部';
      state.logKeyId = id;
      closeSheet(); closeDetail(); setTab(2, false);
      renderAll();
      if (kl) toast('已筛选「' + kl.name + '」的日志');
      return;
    }
    if (act === 'log-detail') {
      var ld = document.getElementById('ld_' + id);
      if (ld) ld.classList.toggle('show');
      return;
    }
    if (act === 'copy-curl') {
      var entry = null;
      for (var i = 0; i < state.logs.length; i++) if (state.logs[i].id === id) { entry = state.logs[i]; break; }
      if (!entry) return;
      var keyObj = getKey(entry.keyId);
      var auth = keyObj && prov(keyObj.provider).protocol === 'anthropic'
        ? " -H 'x-api-key: " + (keyObj.key || '') + "' -H 'anthropic-version: 2023-06-01'"
        : " -H 'Authorization: Bearer " + (keyObj ? keyObj.key : '<YOUR_API_KEY>') + "'";
      copyText("curl '" + (entry.url || (keyObj ? keyObj.url : '')) + "'" + auth, 'cURL');
      return;
    }
  }
  function bind() {
    document.addEventListener('click', handleClick);
    mask.addEventListener('click', function (e) { if (e.target === mask) closeSheet(); });
    document.addEventListener('submit', function (e) {
      if (!e.target) return;
      if (e.target.id === 'keyForm') { e.preventDefault(); saveKeyForm(e.target); }
      else if (e.target.id === 'mcpForm') { e.preventDefault(); saveMcpForm(e.target); }
      else if (e.target.id === 'promptForm') { e.preventDefault(); savePromptForm(e.target); }
    });
    document.addEventListener('change', function (e) {
      var tg = e.target;
      if (tg && tg.id === 'cModel') {
        var cb = $('#cBody');
        if (cb) { try { var jo = JSON.parse(cb.value); jo.model = tg.value; cb.value = JSON.stringify(jo, null, 2); } catch (x) { } }
      }
      if (tg && tg.id === 'mType') {
        var isStdio = tg.value === 'stdio';
        var st = $('#mStdio'), rm = $('#mRemote');
        if (st) st.style.display = isStdio ? '' : 'none';
        if (rm) rm.style.display = isStdio ? 'none' : '';
      }
      if (tg && tg.id === 'provFilter') {
        state.filter = tg.value || '全部';
        renderKeys();
      }
    });
    document.addEventListener('input', function (e) {
      if (e.target && e.target.id === 'pContent') {
        var cc = $('#pCharCount'); if (cc) cc.textContent = String(e.target.value.length);
      }
      if (e.target && e.target.id === 'keyQuery') {
        state.query = e.target.value;
        var pos = e.target.selectionStart;
        renderKeys();
        var inp = $('#keyQuery');
        if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (x) { } }
        var clr = $('#pgKeys .clr');
        if (clr && state.query) clr.classList.add('show');
      }
      if (e.target && e.target.id === 'cMethod') {
        var w = $('#cBodyWrap'); if (w) w.style.display = e.target.value === 'POST' ? '' : 'none';
      }
      if (e.target && e.target.id === 'cModel') {
        var cb = $('#cBody'), mv = e.target.value;
        if (cb) { try { var jo = JSON.parse(cb.value); jo.model = mv; cb.value = JSON.stringify(jo, null, 2); } catch (x) { } }
      }
    });
    $('#importFile').addEventListener('change', function () { handleImport(this.files[0]); });
    tabsEl.addEventListener('click', function (e) {
      var b = e.target.closest('.tab'); if (!b) return;
      setTab(TABS.indexOf(b.dataset.tab));
    });
    tabsEl.addEventListener('pointermove', function (e) {
      var r = tabsEl.getBoundingClientRect();
      tabsEl.style.setProperty('--hx', (e.clientX - r.left) + 'px');
      tabsEl.style.setProperty('--hy', (e.clientY - r.top) + 'px');
      tabsEl.classList.add('hover');
    });
    tabsEl.addEventListener('pointerleave', function () { tabsEl.classList.remove('hover'); });

    var pages = document.querySelectorAll('.page');
    for (var i = 0; i < pages.length; i++) {
      (function (pg) {
        pg.addEventListener('scroll', function () {
          handleScrollableScroll(pg, true);
        }, { passive: true });
      })(pages[i]);
    }
    window.addEventListener('resize', positionBackupTip);
    detail.addEventListener('scroll', function () {
      handleScrollableScroll(detail, false);
    }, { passive: true });
    if (dashView) dashView.addEventListener('scroll', function () {
      handleScrollableScroll(dashView, false);
    }, { passive: true });

    /* 横向跟手拖拽切页 */
    pager.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1 || state.detailId || state.dashOpen) return;
      drag.on = true; drag.axis = ''; drag.sx = e.touches[0].clientX; drag.sy = e.touches[0].clientY;
      drag.dx = 0; drag.startTab = state.tab;
      pageW = document.querySelector('.page').getBoundingClientRect().width;
      tabW = tabsEl.getBoundingClientRect().width / PAGES;
    }, { passive: true });
    pager.addEventListener('touchmove', function (e) {
      if (!drag.on) return;
      var dx = e.touches[0].clientX - drag.sx, dy = e.touches[0].clientY - drag.sy;
      if (!drag.axis) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        drag.axis = Math.abs(dx) > Math.abs(dy) * 1.25 ? 'x' : 'y';
        if (drag.axis === 'x') document.body.classList.add('dragging');
      }
      if (drag.axis !== 'x') return;
      drag.dx = dx;
      var shift = -drag.startTab * 100 + (dx / pageW) * 100;
      pager.style.transform = 'translate3d(' + shift + '%,0,0)';
      pill.style.transform = 'translateX(calc(' + (drag.startTab + dx / tabW) + ' * 100%))';
    }, { passive: true });
    function endDrag() {
      if (!drag.on) return;
      drag.on = false;
      document.body.classList.remove('dragging');
      if (drag.axis === 'x') {
        var delta = drag.dx / pageW;
        var target = drag.startTab;
        if (delta < -0.22 && target < PAGES - 1) target++;
        else if (delta > 0.22 && target > 0) target--;
        setTab(target);
      }
      drag.axis = '';
    }
    pager.addEventListener('touchend', endDrag, { passive: true });
    pager.addEventListener('touchcancel', endDrag, { passive: true });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { if (state.sheetOpen) closeSheet(); else if (state.detailId) closeDetail(); else if (state.dashOpen) closeDash(); }
    });
  }

  /* ---------------- 启动 ---------------- */
  function init() {
    main = $('#main'); pager = $('#pager'); detail = $('#detail'); dashView = $('#dashView');
    pill = $('#pill'); tabsEl = $('#tabs'); head = $('#head');
    titleEl = $('#title'); subEl = $('#subtitle'); topAction = $('#topAction');
    mask = $('#sheetMask'); sheet = $('#sheet'); toastEl = $('#toast'); errEl = $('#errbar');
    document.documentElement.style.setProperty('--tabs', String(PAGES));
    state.tipDismissed = lsGet('apikeymgr_backup_tip_v1') === '1';
    bind();
    loadAll().then(function () {
      renderAll(); renderTabs();
    }, function () {
      errbar('本地数据读取异常');
      renderAll(); renderTabs();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
