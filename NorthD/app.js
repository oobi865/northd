/* NorthD browser shell. Pages are fetched server-side and rendered in a sandboxed
   iframe so a web app can display them without being blocked by X-Frame-Options. */
(function () {
  'use strict';

  const P = window.Pixel;
  const $ = P.$;
  const $$ = P.$$;
  const esc = P.esc;

  const PROFILE_KEY = 'northd.profiles.v1';
  const dataKey = (id) => `northd.data.${id}`;
  const UI_KEY = 'northd.ui.v1';
  const HOUR = 3600000;

  const TIERS = {
    free: {
      name: 'Free', desc: 'Essential browsing and basic AI help, with the free Pollinations model.', requests: 20,
      models: ['pollinations-free'],
      features: { veyora: false, split: false, wallpaper: false, voice: true, favorites: false, schedules: true, integrations: true },
    },
    plus: {
      name: 'Plus', desc: 'More capable models, voice and better organization.', requests: 60,
      models: ['openai-gpt-4-1-mini', 'anthropic-sonnet-4-5', 'google-gemini-2-5-pro'],
      features: { veyora: true, split: true, wallpaper: false, voice: true, favorites: false },
    },
    elite: {
      name: 'Elite', desc: 'Advanced models, research, coding help and automation.', requests: 150,
      models: ['openai-gpt-4-1-mini', 'openai-gpt-4-1', 'anthropic-sonnet-4-5', 'google-gemini-2-5-pro'],
      features: { veyora: true, split: true, wallpaper: true, voice: true, favorites: false },
    },
    pro: {
      name: 'Pro', desc: 'Professional workspace with approval-based Veyora actions.', requests: 400,
      models: ['openai-gpt-4-1-mini', 'openai-gpt-4-1', 'anthropic-sonnet-4-5', 'google-gemini-2-5-pro'],
      features: { veyora: true, split: true, wallpaper: true, voice: true, favorites: true, schedules: true, integrations: true },
    },
    ultra: {
      name: 'Ultra', desc: 'The complete NorthD experience, all in one workspace.', requests: 1000,
      models: ['openai-gpt-4-1-mini', 'openai-gpt-4-1', 'anthropic-sonnet-4-5', 'google-gemini-2-5-pro'],
      features: { veyora: true, split: true, wallpaper: true, voice: true, favorites: true, schedules: true, integrations: true, automation: true, everything: true },
    },
  };

  const LAYOUTS = {
    free: { id: 'essentials', name: 'Essentials' },
    plus: { id: 'dashboard', name: 'Dashboard' },
    elite: { id: 'workspace', name: 'Workspace' },
    pro: { id: 'studio', name: 'Studio' },
    ultra: { id: 'nexus', name: 'Nexus' },
  };

  function layoutForTier(tierId) {
    return LAYOUTS[tierId] || LAYOUTS.free;
  }

  const FEATURE_LABELS = { veyora: 'Veyora agent', split: 'Split screen', wallpaper: 'Custom wallpapers', voice: 'Voice', favorites: 'Favorites', schedules: 'Schedules', integrations: 'Integrations', automation: 'Automation', everything: 'Everything' };
  function featureList(t) { return Object.keys(FEATURE_LABELS).filter((k) => t.features[k]); }

  const THEMES = {
    liquid: {
      name: 'Liquid Glass Blue', bg: '#060b14', panel: '#0b1220', panel2: '#101a2c',
      text: '#e8eefc', muted: '#9aa8c0', faint: '#71809c',
      accent: '#4f8cff', accent2: '#22d3ee', accentSoft: 'rgba(79,140,255,.16)',
      border: 'rgba(148,163,184,.18)', borderStrong: 'rgba(148,163,184,.34)',
      glass: 'rgba(255,255,255,.06)', glassStrong: 'rgba(255,255,255,.11)',
      nt: 'radial-gradient(1100px 760px at 18% 8%, rgba(79,140,255,.3), transparent 60%), radial-gradient(900px 620px at 92% 92%, rgba(34,211,238,.18), transparent 60%), #060b14',
      scrim: 'linear-gradient(rgba(4,8,18,.5), rgba(4,8,18,.2))',
      swatch: 'linear-gradient(135deg,#4f8cff,#22d3ee)',
    },
    midnight: {
      name: 'Midnight Black', bg: '#050505', panel: '#0c0c0e', panel2: '#131316',
      text: '#e9e9ef', muted: '#a0a0ad', faint: '#7b7b87',
      accent: '#8b5cf6', accent2: '#22d3ee', accentSoft: 'rgba(139,92,246,.16)',
      border: 'rgba(160,160,173,.16)', borderStrong: 'rgba(160,160,173,.3)',
      glass: 'rgba(255,255,255,.05)', glassStrong: 'rgba(255,255,255,.09)',
      nt: 'radial-gradient(900px 620px at 82% 12%, rgba(139,92,246,.24), transparent 60%), #050505',
      scrim: 'linear-gradient(rgba(0,0,0,.6), rgba(0,0,0,.25))',
      swatch: 'linear-gradient(135deg,#8b5cf6,#22d3ee)',
    },
    galaxy: {
      name: 'Galaxy Purple', bg: '#0b0716', panel: '#120b22', panel2: '#1b1030',
      text: '#efe9ff', muted: '#b3a6cc', faint: '#8b7ca8',
      accent: '#a78bfa', accent2: '#f472b6', accentSoft: 'rgba(167,139,250,.16)',
      border: 'rgba(167,139,250,.18)', borderStrong: 'rgba(167,139,250,.34)',
      glass: 'rgba(255,255,255,.055)', glassStrong: 'rgba(255,255,255,.1)',
      nt: 'radial-gradient(1000px 720px at 18% 18%, rgba(167,139,250,.28), transparent 60%), radial-gradient(820px 600px at 92% 84%, rgba(244,114,182,.18), transparent 60%), #0b0716',
      scrim: 'linear-gradient(rgba(10,6,18,.6), rgba(10,6,18,.25))',
      swatch: 'linear-gradient(135deg,#a78bfa,#f472b6)',
    },
    aqua: {
      name: 'Aqua Frutiger Aero', bg: '#eef7fd', panel: '#ffffff', panel2: '#f4f9fd',
      text: '#0b1a2b', muted: '#4b6178', faint: '#6f8299',
      accent: '#0ea5e9', accent2: '#34d399', accentSoft: 'rgba(14,165,233,.14)',
      border: 'rgba(11,26,43,.12)', borderStrong: 'rgba(11,26,43,.22)',
      glass: 'rgba(255,255,255,.78)', glassStrong: 'rgba(255,255,255,.96)',
      nt: 'radial-gradient(1000px 720px at 18% 8%, rgba(52,211,153,.28), transparent 60%), radial-gradient(900px 620px at 92% 92%, rgba(14,165,233,.22), transparent 60%), #eaf7ff',
      scrim: 'linear-gradient(rgba(255,255,255,.62), rgba(255,255,255,.28))',
      swatch: 'linear-gradient(135deg,#0ea5e9,#34d399)',
    },
    gold: {
      name: 'Luxury Gold', bg: '#0d0a04', panel: '#16110a', panel2: '#1f1810',
      text: '#f6ecd8', muted: '#c9b894', faint: '#9a8868',
      accent: '#d4af37', accent2: '#f5d78e', accentSoft: 'rgba(212,175,55,.16)',
      border: 'rgba(212,175,55,.18)', borderStrong: 'rgba(212,175,55,.36)',
      glass: 'rgba(255,255,255,.05)', glassStrong: 'rgba(255,255,255,.09)',
      nt: 'radial-gradient(900px 620px at 50% 0%, rgba(212,175,55,.22), transparent 62%), #0d0a04',
      scrim: 'linear-gradient(rgba(10,8,4,.58), rgba(10,8,4,.25))',
      swatch: 'linear-gradient(135deg,#d4af37,#f5d78e)',
    },
    cyber: {
      name: 'Cyber Neon', bg: '#05070d', panel: '#0a1020', panel2: '#0f1830',
      text: '#e6fbff', muted: '#93b6c4', faint: '#6d8b99',
      accent: '#22d3ee', accent2: '#a855f7', accentSoft: 'rgba(34,211,238,.15)',
      border: 'rgba(34,211,238,.16)', borderStrong: 'rgba(34,211,238,.34)',
      glass: 'rgba(255,255,255,.05)', glassStrong: 'rgba(255,255,255,.09)',
      nt: 'radial-gradient(900px 620px at 82% 18%, rgba(168,85,247,.24), transparent 60%), radial-gradient(700px 500px at 8% 92%, rgba(34,211,238,.18), transparent 60%), #05070d',
      scrim: 'linear-gradient(rgba(3,6,12,.62), rgba(3,6,12,.25))',
      swatch: 'linear-gradient(135deg,#22d3ee,#a855f7)',
    },
    impressionist: {
      name: 'Impressionist', bg: '#141019', panel: '#1e1826', panel2: '#2a2133',
      text: '#f6efe4', muted: '#c3b3a2', faint: '#95857a',
      accent: '#e08a5c', accent2: '#7fb7d6', accentSoft: 'rgba(224,138,92,.16)',
      border: 'rgba(224,138,92,.18)', borderStrong: 'rgba(224,138,92,.34)',
      glass: 'rgba(255,244,230,.07)', glassStrong: 'rgba(255,244,230,.13)',
      nt: 'radial-gradient(1000px 720px at 22% 18%, rgba(224,138,92,.3), transparent 62%), radial-gradient(820px 600px at 88% 84%, rgba(127,183,214,.24), transparent 62%), #141019',
      scrim: 'linear-gradient(rgba(12,9,14,.6), rgba(12,9,14,.24))',
      swatch: 'linear-gradient(135deg,#e08a5c,#7fb7d6)',
    },
    artnouveau: {
      name: 'Art Nouveau', bg: '#120f1a', panel: '#1b1626', panel2: '#26203a',
      text: '#f3ead8', muted: '#c2b39b', faint: '#94876f',
      accent: '#d9a441', accent2: '#8fae6b', accentSoft: 'rgba(217,164,65,.16)',
      border: 'rgba(217,164,65,.18)', borderStrong: 'rgba(217,164,65,.34)',
      glass: 'rgba(240,228,200,.06)', glassStrong: 'rgba(240,228,200,.12)',
      nt: 'radial-gradient(900px 620px at 78% 14%, rgba(217,164,65,.24), transparent 62%), radial-gradient(760px 560px at 12% 90%, rgba(143,174,107,.2), transparent 62%), #120f1a',
      scrim: 'linear-gradient(rgba(12,10,14,.62), rgba(12,10,14,.24))',
      swatch: 'linear-gradient(135deg,#d9a441,#8fae6b)',
    },
    bauhaus: {
      name: 'Bauhaus', bg: '#101014', panel: '#18181e', panel2: '#22222b',
      text: '#f2f2f2', muted: '#b6b6c0', faint: '#8b8b96',
      accent: '#e04f39', accent2: '#2f6be0', accentSoft: 'rgba(224,79,57,.15)',
      border: 'rgba(224,79,57,.18)', borderStrong: 'rgba(224,79,57,.34)',
      glass: 'rgba(255,255,255,.06)', glassStrong: 'rgba(255,255,255,.12)',
      nt: 'radial-gradient(820px 620px at 24% 78%, rgba(224,79,57,.28), transparent 62%), radial-gradient(760px 600px at 82% 18%, rgba(47,107,224,.26), transparent 62%), #101014',
      scrim: 'linear-gradient(rgba(8,8,12,.62), rgba(8,8,12,.24))',
      swatch: 'linear-gradient(135deg,#e04f39,#2f6be0)',
    },
    ukiyo: {
      name: 'Ukiyo', bg: '#0b1020', panel: '#121a33', panel2: '#1b2748',
      text: '#e8eefc', muted: '#a9b6d6', faint: '#7c89ad',
      accent: '#4f7cff', accent2: '#e85d75', accentSoft: 'rgba(79,124,255,.16)',
      border: 'rgba(79,124,255,.18)', borderStrong: 'rgba(79,124,255,.34)',
      glass: 'rgba(255,255,255,.06)', glassStrong: 'rgba(255,255,255,.12)',
      nt: 'radial-gradient(900px 620px at 18% 80%, rgba(79,124,255,.28), transparent 62%), radial-gradient(760px 560px at 84% 16%, rgba(232,93,117,.22), transparent 62%), #0b1020',
      scrim: 'linear-gradient(rgba(6,10,20,.64), rgba(6,10,20,.24))',
      swatch: 'linear-gradient(135deg,#4f7cff,#e85d75)',
    },
    forest: {
      name: 'Forest', bg: '#08100c', panel: '#0e1812', panel2: '#16241b',
      text: '#e9f2ea', muted: '#a9bfb0', faint: '#7d9184',
      accent: '#6fbf73', accent2: '#3fa796', accentSoft: 'rgba(111,191,115,.16)',
      border: 'rgba(111,191,115,.18)', borderStrong: 'rgba(111,191,115,.34)',
      glass: 'rgba(235,255,240,.055)', glassStrong: 'rgba(235,255,240,.11)',
      nt: 'radial-gradient(900px 620px at 22% 22%, rgba(111,191,115,.24), transparent 62%), radial-gradient(780px 580px at 86% 86%, rgba(63,167,150,.2), transparent 62%), #08100c',
      scrim: 'linear-gradient(rgba(5,10,8,.62), rgba(5,10,8,.24))',
      swatch: 'linear-gradient(135deg,#6fbf73,#3fa796)',
    },
    rose: {
      name: 'Rose Quartz', bg: '#160e14', panel: '#211520', panel2: '#2d1e2c',
      text: '#f7e9ee', muted: '#cbb0bd', faint: '#9c8492',
      accent: '#e58aa8', accent2: '#b98ad6', accentSoft: 'rgba(229,138,168,.16)',
      border: 'rgba(229,138,168,.18)', borderStrong: 'rgba(229,138,168,.34)',
      glass: 'rgba(255,235,242,.06)', glassStrong: 'rgba(255,235,242,.12)',
      nt: 'radial-gradient(920px 640px at 26% 16%, rgba(229,138,168,.26), transparent 62%), radial-gradient(780px 580px at 84% 88%, rgba(185,138,214,.22), transparent 62%), #160e14',
      scrim: 'linear-gradient(rgba(16,10,14,.62), rgba(16,10,14,.24))',
      swatch: 'linear-gradient(135deg,#e58aa8,#b98ad6)',
    },
    mono: {
      name: 'Monochrome', bg: '#0a0a0b', panel: '#131315', panel2: '#1c1c1f',
      text: '#ececee', muted: '#a8a8b0', faint: '#82828c',
      accent: '#d8d8e0', accent2: '#8e8ea0', accentSoft: 'rgba(216,216,224,.14)',
      border: 'rgba(216,216,224,.18)', borderStrong: 'rgba(216,216,224,.34)',
      glass: 'rgba(255,255,255,.05)', glassStrong: 'rgba(255,255,255,.1)',
      nt: 'radial-gradient(900px 640px at 50% 0%, rgba(216,216,224,.14), transparent 62%), #0a0a0b',
      scrim: 'linear-gradient(rgba(6,6,8,.64), rgba(6,6,8,.26))',
      swatch: 'linear-gradient(135deg,#d8d8e0,#8e8ea0)',
    },
  
    solar: { name: 'Solar Dusk', bg: '#160d08', panel: '#241510', panel2: '#33201a',
      text: '#fff1e6', muted: '#d8b79f', faint: '#a5896f', accent: '#ffb45e', accent2: '#ff6b6b',
      accentSoft: 'rgba(255,180,94,.16)', border: 'rgba(255,180,94,.18)', borderStrong: 'rgba(255,180,94,.34)',
      glass: 'rgba(255,240,225,.06)', glassStrong: 'rgba(255,240,225,.12)',
      nt: 'radial-gradient(900px 620px at 50% 0%, rgba(255,107,107,.20), transparent 62%), #160d08',
      scrim: 'linear-gradient(rgba(12,6,4,.6), rgba(12,6,4,.25))',
      swatch: 'linear-gradient(135deg,#ffb45e,#ff6b6b)' },
    mint: { name: 'Mint Aero', bg: '#061410', panel: '#0d2119', panel2: '#133026',
      text: '#eafff4', muted: '#a9d8bf', faint: '#78a391', accent: '#3ddc97', accent2: '#22d3ee',
      accentSoft: 'rgba(61,220,151,.16)', border: 'rgba(61,220,151,.18)', borderStrong: 'rgba(61,220,151,.34)',
      glass: 'rgba(230,255,245,.06)', glassStrong: 'rgba(230,255,245,.12)',
      nt: 'radial-gradient(900px 620px at 18% 18%, rgba(61,220,151,.20), transparent 60%), radial-gradient(700px 500px at 82% 88%, rgba(34,211,238,.16), transparent 60%), #061410',
      scrim: 'linear-gradient(rgba(4,12,9,.6), rgba(4,12,9,.25))',
      swatch: 'linear-gradient(135deg,#3ddc97,#22d3ee)' },
    indigo: { name: 'Indigo Night', bg: '#0a0a1f', panel: '#12123a', panel2: '#1a1a4d',
      text: '#eef0ff', muted: '#b3b8e6', faint: '#8b90c4', accent: '#7c8cff', accent2: '#c06bff',
      accentSoft: 'rgba(124,140,255,.16)', border: 'rgba(124,140,255,.18)', borderStrong: 'rgba(124,140,255,.34)',
      glass: 'rgba(235,238,255,.06)', glassStrong: 'rgba(235,238,255,.12)',
      nt: 'radial-gradient(900px 620px at 50% 0%, rgba(192,107,255,.20), transparent 62%), #0a0a1f',
      scrim: 'linear-gradient(rgba(6,6,16,.62), rgba(6,6,16,.25))',
      swatch: 'linear-gradient(135deg,#7c8cff,#c06bff)' },

    crimson: {
      name: 'Crimson Nocturne', bg: '#140a0d', panel: '#221016', panel2: '#331a22',
      text: '#fdeef0', muted: '#d3a9b4', faint: '#9c7c86',
      accent: '#ff5d73', accent2: '#ff8a5b', accentSoft: 'rgba(255,93,115,.16)',
      border: 'rgba(255,93,115,.18)', borderStrong: 'rgba(255,93,115,.34)',
      glass: 'rgba(255,235,240,.06)', glassStrong: 'rgba(255,235,240,.12)',
      nt: 'radial-gradient(900px 620px at 20% 18%, rgba(255,93,115,.26), transparent 62%), radial-gradient(780px 600px at 84% 84%, rgba(255,138,91,.20), transparent 62%), #140a0d',
      scrim: 'linear-gradient(rgba(12,6,9,.62), rgba(12,6,9,.24))',
      swatch: 'linear-gradient(135deg,#ff5d73,#ff8a5b)',
    },
    lime: {
      name: 'Lime Signal', bg: '#0a1208', panel: '#12200f', panel2: '#1b2e18',
      text: '#f0ffea', muted: '#b6d3a9', faint: '#86a37c',
      accent: '#a3e635', accent2: '#34d399', accentSoft: 'rgba(163,230,53,.16)',
      border: 'rgba(163,230,53,.18)', borderStrong: 'rgba(163,230,53,.34)',
      glass: 'rgba(240,255,235,.06)', glassStrong: 'rgba(240,255,235,.12)',
      nt: 'radial-gradient(900px 620px at 18% 20%, rgba(163,230,53,.24), transparent 62%), radial-gradient(760px 580px at 84% 82%, rgba(52,211,153,.20), transparent 62%), #0a1208',
      scrim: 'linear-gradient(rgba(6,12,6,.62), rgba(6,12,6,.24))',
      swatch: 'linear-gradient(135deg,#a3e635,#34d399)',
    },
    amber: {
      name: 'Amber Slate', bg: '#14100a', panel: '#221b10', panel2: '#33281a',
      text: '#fff4e0', muted: '#dcc39a', faint: '#a08a68',
      accent: '#ffb02e', accent2: '#ff8c42', accentSoft: 'rgba(255,176,46,.16)',
      border: 'rgba(255,176,46,.18)', borderStrong: 'rgba(255,176,46,.34)',
      glass: 'rgba(255,244,225,.06)', glassStrong: 'rgba(255,244,225,.12)',
      nt: 'radial-gradient(900px 620px at 50% 0%, rgba(255,176,46,.22), transparent 62%), radial-gradient(760px 580px at 82% 88%, rgba(255,140,66,.18), transparent 62%), #14100a',
      scrim: 'linear-gradient(rgba(12,8,4,.62), rgba(12,8,4,.24))',
      swatch: 'linear-gradient(135deg,#ffb02e,#ff8c42)',
    },
    glacier: {
      name: 'Glacier', bg: '#081018', panel: '#0e1a26', panel2: '#16283a',
      text: '#eaf6ff', muted: '#a9c6da', faint: '#7d9db0',
      accent: '#7dd3fc', accent2: '#93c5fd', accentSoft: 'rgba(125,211,252,.16)',
      border: 'rgba(125,211,252,.18)', borderStrong: 'rgba(125,211,252,.34)',
      glass: 'rgba(235,246,255,.06)', glassStrong: 'rgba(235,246,255,.12)',
      nt: 'radial-gradient(900px 620px at 22% 16%, rgba(125,211,252,.24), transparent 62%), radial-gradient(780px 600px at 84% 86%, rgba(147,197,253,.20), transparent 62%), #081018',
      scrim: 'linear-gradient(rgba(6,10,14,.62), rgba(6,10,14,.24))',
      swatch: 'linear-gradient(135deg,#7dd3fc,#93c5fd)',
    }
};

  const DEFAULT_UI = () => ({
    sidebarOpen: true,
    sidebarTab: 'veyora',
    split: false,
    custom: null,
    theme: 'liquid',
    accent: '',
    font: 'system',
    animations: true,
    autocycle: false,
    wallpaper: '',
    logo: 'assets/user-logo.png',
    hero: 'mona',
    sideLeft: false,
    clickModel: '',
    extensions: { adblock: false, reader: false, notes: false, night: true },
    customExtensions: [],
    zoom: 1,
    zoomSites: {},
    notes: {},
  });

  let profiles = loadProfiles();
  let activeProfileId = profiles[0].id;
  let data = loadData(activeProfileId);
  let tabs = [makeTab()];
  let activeTabId = tabs[0].id;
  let ui = loadUi();
  let splitTab = null;
  let frameUrl = null;
  let splitFrameUrl = null;
  let veyoraController = null;

  function makeTab(partial = {}) {
    return Object.assign({
      id: P.uid(),
      url: null,
      title: 'New Tab',
      newtab: true,
      history: [],
      forward: [],
      private: false,
    }, partial);
  }

  function loadProfiles() {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) return parsed;
      }
    } catch { /* fall through */ }
    return [{ id: P.uid(), name: 'Ahmad', tier: 'free', createdAt: Date.now() }];
  }

  function emptyData() {
    return {
      bookmarks: [],
      history: [],
      downloads: [],
      usage: { count: 0, start: 0 },
      clickChat: [],
      pages: [],
      buddyWeek: null,
      schedules: [],
      integrations: [],
    };
  }

  function loadData(id) {
    try {
      const raw = localStorage.getItem(dataKey(id));
      return raw ? { ...emptyData(), ...JSON.parse(raw) } : emptyData();
    } catch {
      return emptyData();
    }
  }

  function saveData() {
    try { localStorage.setItem(dataKey(activeProfileId), JSON.stringify(data)); } catch { /* ignore */ }
  }

  function saveProfiles() {
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profiles)); } catch { /* ignore */ }
  }

  function loadUi() {
    try {
      const raw = localStorage.getItem(UI_KEY);
      if (!raw) return DEFAULT_UI();
      const parsed = JSON.parse(raw) || {};
      const base = DEFAULT_UI();
      return {
        ...base,
        ...parsed,
        extensions: { ...base.extensions, ...(parsed.extensions || {}) },
        customExtensions: Array.isArray(parsed.customExtensions) ? parsed.customExtensions : [],
        zoomSites: { ...(parsed.zoomSites || {}) },
        notes: { ...(parsed.notes || {}) },
      };
    } catch {
      return DEFAULT_UI();
    }
  }

  function saveUi() {
    try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch { /* ignore */ }
  }

  function activeProfile() {
    return profiles.find((p) => p.id === activeProfileId) || profiles[0];
  }

  function tier() {
    return TIERS[activeProfile().tier] || TIERS.free;
  }

  function can(feature) {
    return Boolean(tier().features[feature]);
  }

  function activeTab() {
    return tabs.find((t) => t.id === activeTabId) || tabs[0];
  }

  function applyTheme() {
    const t = ui.custom ? { ...THEMES.liquid, ...ui.custom } : (THEMES[ui.theme] || THEMES.liquid);
    const root = document.documentElement;
    const set = (k, v) => root.style.setProperty(k, v);
    const accent = ui.accent || t.accent;

    set('--pa-bg', t.bg);
    set('--pa-panel', t.panel);
    set('--pa-panel-2', t.panel2);
    set('--text', t.text);
    set('--muted', t.muted);
    set('--faint', t.faint);
    set('--border', t.border);
    set('--border-strong', t.borderStrong);
    set('--accent', accent);
    set('--accent-2', ui.accent ? ui.accent : t.accent2);
    set('--accent-soft', t.accentSoft);
    set('--glass', t.glass);
    set('--glass-strong', t.glassStrong);
    set('--nt-bg', t.nt);
    set('--nt-scrim', t.scrim);
    set('--nt-wallpaper', ui.wallpaper ? `url("${ui.wallpaper}")` : 'none');
    set('--pa-font', ui.font === 'serif'
      ? 'Georgia, "Times New Roman", serif'
      : ui.font === 'mono'
        ? 'ui-monospace, "SF Mono", Menlo, monospace'
        : '"Inter", "SF Pro Display", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif');

    document.body.classList.toggle('side-left', ui.sideLeft);
    document.body.classList.toggle('reduce-motion', !ui.animations);
    document.body.dataset.layout = layoutForTier(activeProfile().tier).id;
    document.body.dataset.tier = activeProfile().tier;
    document.getElementById('app').classList.toggle('sidebar-closed', !ui.sidebarOpen);

    $$('.theme-chip').forEach((btn) => btn.classList.toggle('active', btn.dataset.theme === ui.theme));
    $$('.theme-swatch').forEach((btn) => btn.classList.toggle('active', btn.dataset.theme === ui.theme && !ui.custom));

    $('#tierBtn').textContent = tier().name;
    $('#ntTierName').textContent = tier().name;
    $('#ntTierDesc').textContent = tier().desc;
    $('#ntLayoutName').textContent = `${layoutForTier(activeProfile().tier).name} layout`;
    $('#sidebarBtn').textContent = ui.sidebarOpen ? '◧' : '☰';
    renderVeyoraLock();
    updateStatus();
  }

  function renderVeyoraLock() {
    const run = $('#veyoraRun');
    if (!run) return;
    if (can('veyora')) {
      run.disabled = false;
      run.textContent = 'Run Veyora';
      run.title = 'Run Veyora with the current permissions';
    } else {
      run.disabled = true;
      run.textContent = 'Not on this plan';
      run.title = 'Veyora is not included in this plan. Switch plans in Settings.';
    }
    if (typeof syncCallButton === 'function') syncCallButton();
  }

  function updateStatus() {
    const used = data.usage?.count || 0;
    $('#statusRight').textContent = `${tier().name} · ${used}/${tier().requests} requests this hour`;
    $('#ntQuota').textContent = `${used}/${tier().requests} requests this hour`;
    $('#tierBtn').textContent = tier().name;
    const tab = activeTab();
    $('#statusLeft').textContent = tab?.newtab ? 'New Tab' : (tab?.title || tab?.url || 'New Tab');
  }

  function useRequest() {
    const now = Date.now();
    if (!data.usage || now - data.usage.start > HOUR) data.usage = { count: 0, start: now };
    if (data.usage.count >= tier().requests) {
      P.toast(`Hourly limit reached for ${tier().name} (${tier().requests}/hr). Upgrade or wait for the window to reset.`, 'error');
      return false;
    }
    data.usage.count += 1;
    saveData();
    updateStatus();
    return true;
  }

  function errorText(err) {
    const code = err && err.code;
    if (code === 'internal_not_deployed') {
      return 'AGPT is Pixel Arts’ own model family and is not deployed in this build. It will not run a substitute. Choose a connected external model, or deploy AGPT first.';
    }
    if (code === 'no_provider_key') {
      return 'No model key is configured on the Pixel Arts server. Set the matching API key in the server environment and restart it. The browser never stores the key.';
    }
    if (err && err.status === 429) return 'Too many requests. Wait a minute and try again.';
    return (err && err.message) || 'Something went wrong. No answer was produced.';
  }

  /* ---------- tabs / viewport ---------- */

  function renderTabs() {
    $('#tabs').innerHTML = tabs.map((tab) => `
      <div class="nd-tab ${tab.id === activeTabId ? 'active' : ''}" data-tab="${tab.id}">
        <span class="tab-title" title="${esc(tab.title)}">${tab.private ? '◪ ' : ''}${esc(tab.title)}</span>
        <button class="tab-close" data-close="${tab.id}" aria-label="Close tab">✕</button>
      </div>`).join('');
  }

  function makeNewTab() {
    const tab = makeTab();
    tabs.push(tab);
    activateTab(tab.id);
    return tab;
  }

  function activateTab(id) {
    if (!tabs.some((t) => t.id === id)) return;
    activeTabId = id;
    renderTabs();
    renderMain();
    updateAddress();
    updatePagePanel();
    updateStatus();
  }

  function closeTab(id) {
    const index = tabs.findIndex((t) => t.id === id);
    if (index < 0) return;
    tabs.splice(index, 1);
    if (notesTabId === id) { notesUrl = null; notesTabId = null; const overlay = $('#notesOverlay'); if (overlay) overlay.hidden = true; }
    for (const key of privateNotes.keys()) if (key.startsWith(id + '\n')) privateNotes.delete(key);
    if (!tabs.length) {
      tabs = [makeTab()];
      activeTabId = tabs[0].id;
    } else if (activeTabId === id) {
      const next = tabs[Math.min(index, tabs.length - 1)];
      activeTabId = next.id;
    }
    renderTabs();
    renderMain();
    updateAddress();
    updatePagePanel();
    updateStatus();
  }

  function renderMain() {
    const tab = activeTab();
    const frame = $('#mainFrame');
    if (!tab) return;

    if (tab.newtab) {
      frame.src = 'about:blank';
      frameUrl = null;
      $('#newtab').hidden = false;
      $('#overlayNote').hidden = true;
      startHero();
      ensureBuddy();
      renderAiApps();
      renderBackgrounds();
      renderLogo();
      if (ui.wallpaper) {
        // a user-provided wallpaper image overrides the painted hero
        const cv = document.getElementById('ntHeroCanvas');
        if (cv) cv.style.display = 'none';
        document.querySelector('.nt-stage').style.background = `url("${ui.wallpaper}") center/cover no-repeat`;
      } else {
        const cv = document.getElementById('ntHeroCanvas');
        if (cv) cv.style.display = '';
        document.querySelector('.nt-stage').style.background = 'none';
        setHeroWallpaper(ui.hero || 'mona');
      }
    } else {
      $('#newtab').hidden = true;
      const src = '/api/view?url=' + encodeURIComponent(tab.url);
      if (frameUrl !== src) {
        frameUrl = src;
        frame.src = src;
      }
    }

    const split = $('#splitPane');
    if (ui.split && splitTab) {
      split.hidden = false;
      const src = splitTab.newtab ? 'about:blank' : '/api/view?url=' + encodeURIComponent(splitTab.url);
      if (splitFrameUrl !== src) {
        splitFrameUrl = src;
        const sframe = $('#splitFrame');
        sframe.src = src;
      }
    } else {
      split.hidden = true;
    }
    applyPageEffects();
  }

  function loadUrl(tab, url, record = true) {
    if (!tab || !url) return;
    if (record) {
      if (tab.url && tab.history[tab.history.length - 1] !== tab.url) tab.history.push(tab.url);
      tab.forward = [];
    }
    try { tab.title = new URL(url).host; } catch { /* keep */ }
    tab.url = url;
    tab.newtab = false;
    if (isExtensionOn('adblock') && isTrackerHost(hostOf(url))) {
      P.toast(`Tracker warning: ${hostOf(url)} is a known ad/tracker host. It still loads in the sandbox.`, 'warn');
    }
    if (tab === activeTab()) {
      renderTabs();
      renderMain();
      updateAddress();
      updatePagePanel();
      updateStatus();
      if (record) addHistory(url, tab.title);
      refreshTitle(tab, url);
    }
  }

  async function refreshTitle(tab, url) {
    try {
      const res = await fetch('/api/title?url=' + encodeURIComponent(url));
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.title && tab.url === url) {
        tab.title = data.title.slice(0, 160);
        if (tab === activeTab()) {
          renderTabs();
          updateAddress();
          updatePagePanel();
          updateStatus();
        }
      }
    } catch { /* title is optional */ }
  }

  function normalizeInput(value) {
    const raw = String(value || '').trim();
    if (!raw) return null;
    if (/^https?:\/\//i.test(raw)) return raw;
    if (/^[^\s/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(raw) && !raw.includes(' ')) return `https://${raw}`;
    return `https://duckduckgo.com/?q=${encodeURIComponent(raw)}`;
  }

  function navigate(value) {
    const url = normalizeInput(value);
    if (!url) return;
    loadUrl(activeTab(), url);
  }

  function goBack() {
    const tab = activeTab();
    if (!tab || !tab.history.length) return P.toast('No back history.', '');
    const previous = tab.history.pop();
    tab.forward.unshift(tab.url);
    loadUrl(tab, previous, false);
  }

  function goForward() {
    const tab = activeTab();
    if (!tab || !tab.forward.length) return P.toast('No forward history.', '');
    const next = tab.forward.pop();
    tab.history.push(tab.url);
    loadUrl(tab, next, false);
  }

  function addHistory(url, title) {
    if (activeTab()?.private) return;
    data.history.unshift({ url, title: title || url, time: Date.now() });
    data.history = data.history.slice(0, 300);
    saveData();
  }

  function updateAddress() {
    const tab = activeTab();
    $('#address').value = tab?.newtab ? 'about:newtab' : (tab?.url || '');
    updateNavSecurity();
  }

  function updatePagePanel() {
    const tab = activeTab();
    const mode = $('#pageMode');
    const info = $('#pageInfo');
    if (!tab || tab.newtab || !tab.url) {
      mode.textContent = 'New Tab';
      mode.className = 'badge muted';
      info.innerHTML = '<strong>New Tab</strong><span class="tiny faint">Open a page to inspect it, summarize it, or download its text.</span>';
      return;
    }
    mode.textContent = 'Page';
    mode.className = 'badge';
    let host = '';
    try { host = new URL(tab.url).host; } catch { /* ignore */ }
    info.innerHTML = `<strong>${esc(tab.title || tab.url)}</strong><span class="tiny faint">${esc(host)}</span><br><span class="tiny">${esc(tab.url)}</span>`;
  }

  function updateBookmarkBtn() {
    const tab = activeTab();
    const bookmarked = tab?.url && data.bookmarks.some((b) => b.url === tab.url);
    const btn = $('#bookmarkBtn');
    btn.classList.toggle('active', Boolean(bookmarked));
    btn.textContent = bookmarked ? '★' : '☆';
    btn.title = bookmarked ? 'Remove bookmark' : 'Bookmark this page';
  }

  /* ---------- ClickGPT sidebar ---------- */

  function renderClickChat() {
    const box = $('#clickMessages');
    box.innerHTML = (data.clickChat.length ? data.clickChat : [{
      role: 'assistant',
      content: 'ClickGPT is ready. Ask about the current page or anything else. Summarize page fetches the page text through the Pixel Arts server, then answers with the selected model.',
    }]).map((m) => `
      <div class="nd-msg ${m.role} ${m.error ? 'error' : ''}">${m.role === 'user' ? esc(m.content).replace(/\n/g, '<br>') : P.md(m.content)}
        <span class="nd-time">${P.formatTime(m.ts)}</span>
      </div>`).join('');
    box.scrollTop = box.scrollHeight;
  }

  function appendClick(msg) {
    data.clickChat.push({ ...msg, ts: Date.now() });
    if (data.clickChat.length > 200) data.clickChat = data.clickChat.slice(-200);
    saveData();
    renderClickChat();
  }

  function clickModel() {
    return P.modelById($('#clickModel').value) || P.modelById('openai-gpt-4-1-mini');
  }

  function renderModelSelects() {
    const internal = P.MODELS.filter((m) => m.kind === 'internal');
    const external = P.MODELS.filter((m) => m.kind === 'external');
    const allowed = new Set(tier().models);
    const options = `
      <optgroup label="AGPT — Pixel Arts internal (not deployed)">
        ${internal.map((m) => `<option value="${m.id}" disabled>${esc(m.name)} — not deployed</option>`).join('')}
      </optgroup>
      <optgroup label="External — ${esc(tier().name)} access">
        ${external.map((m) => allowed.has(m.id)
          ? `<option value="${m.id}">${esc(m.name)} · ${esc(m.provider)}</option>`
          : `<option value="${m.id}" disabled>${esc(m.name)} · ${esc(tier().name)} limit</option>`).join('')}
      </optgroup>`;
    $('#clickModel').innerHTML = options;
    const allowedId = external.find((m) => allowed.has(m.id))?.id || '';
    const current = allowedId && ui.clickModel && [...$('#clickModel').options].some((o) => o.value === ui.clickModel && !o.disabled)
      ? ui.clickModel
      : allowedId;
    ui.clickModel = current;
    $('#clickModel').value = current;
  }

  /* ---------- ClickGPT commands: / ? ! ---------- */

  function formatVmList() {
    if (!cloudState.vms.length) return 'No VMs yet. Try !vm mac or !vm linux.';
    return cloudState.vms.map((v) => `• ${v.name} — ${v.type || v.shell} \`${v.id}\``).join('\n');
  }

  function formatTypeList() {
    return (cloudState.types || []).map((t) =>
      `• ${t.label} (${t.shell}) — ${t.available ? 'available' : 'unavailable on host'}`
    ).join('\n') || 'No types reported.';
  }

  async function postCloudRun(command, confirm) {
    const res = await fetch('/api/cloud/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command, confirm: !!confirm }),
    });
    return { res, data: await res.json().catch(() => ({})) };
  }

  async function runHostExecuted(command) {
    let { res, data } = await postCloudRun(command, false);
    if (data && data.dangerous) {
      const ok = window.confirm('This command looks destructive:\n\n' + command + '\n\nRun it anyway? (host — not sandboxed)');
      if (!ok) return { blocked: true, data: { dangerous: true, message: 'Cancelled — destructive command not run.' } };
      ({ res, data } = await postCloudRun(command, true));
    }
    return { res, data: { ...data, hostFallback: true } };
  }

  async function runCloudExecuted(command) {
    // Sandbox-first: try the isolated container; fall back to the host with a labeled notice.
    const sb = await postSandboxRun(command).catch(() => ({ res: { ok: false }, data: {} }));
    if (sb.data && sb.data.sandbox === true) return { res: sb.res, data: { ...sb.data, hostFallback: false } };
    return await runHostExecuted(command);
  }

  async function postSandboxRun(command) {
    const res = await fetch('/api/cloud/sandbox/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command }),
    });
    return { res, data: await res.json().catch(() => ({})) };
  }

  async function runSandboxExecuted(command) {
    const { res, data } = await postSandboxRun(command);
    if (!res.ok) return { res, data: { error: (data && data.error) || ('Sandbox failed: ' + res.status) } };
    return { res, data };
  }

  function appendLive(text) {
    const out = document.getElementById('veyoraOutput');
    if (!out) return;
    if (!out.dataset.live) { out.innerHTML = '<pre class="live-out"></pre>'; out.dataset.live = '1'; }
    out.querySelector('pre').textContent += text;
  }

  async function runSandboxStream(command) {
    try {
      const res = await fetch('/api/cloud/sandbox/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({ command }),
      });
      if (!res.ok || !res.body) return null;
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '', output = '', exitCode = 0, done = false;
      while (true) {
        const { value, done: streamDone } = await reader.read();
        if (streamDone) break;
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n\n')) !== -1) {
          const raw = buf.slice(0, idx); buf = buf.slice(idx + 2);
          const line = raw.split('\n').find((l) => l.startsWith('data: '));
          if (!line) continue;
          let obj; try { obj = JSON.parse(line.slice(6)); } catch { continue; }
          if (obj.chunk != null) { output += obj.chunk; appendLive(obj.chunk); }
          if (obj.done) { exitCode = obj.exitCode == null ? 0 : obj.exitCode; done = true; break; }
          if (obj.error) { appendLive('\n[stream error: ' + obj.error + ']'); done = true; break; }
        }
        if (done) break;
      }
      try { reader.cancel(); } catch {}
      return { output, exitCode };
    } catch (e) { return null; }
  }

  function sandboxMode() {
    const el = document.getElementById('veyoraSandbox');
    return el ? el.checked : true;
  }

  function renderCloudText(data) {
    let text = data.output || '(no output)';
    if (data.timedOut) text += '\n[timed out]';
    if (data.truncated) text += '\n[output truncated]';
    if (data.error) text += `\n[error: ${data.error}]`;
    return text;
  }

  async function runCloudAndGet(command) {
    try {
      const { res, data } = await runCloudExecuted(command);
      if (!res.ok) return `Error: ${data.error || res.status}`;
      if (data && data.dangerous) return data.message || 'Destructive command cancelled.';
      let text = renderCloudText(data);
      if (data && data.hostFallback) text += '\n\n[host fallback: sandbox unavailable — ran on the host, not isolated]';
      return text;
    } catch (err) {
      return `Could not run command: ${err.message}`;
    }
  }


  async function createVmByType(type) {
    try {
      const res = await fetch('/api/cloud/vms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await cloudRefreshVms();
      cloudAttachVm(data.id);
      return `Started ${data.name} (${type}). Attached to the interactive VM pane.`;
    } catch (err) {
      return `Could not start VM: ${err.message}`;
    }
  }

  const BANG_HELP =
    '!run <command>   run a command on the cloud computer\n' +
    '!vms             list virtual machines\n' +
    '!types           list machine types and availability\n' +
    '!vm <type>       start a VM (linux | mac | windows)\n' +
    '!mac             start a macOS VM (zsh)\n' +
    '!kill <id|name>  kill a VM\n' +
    '!status          VM count plus machine types\n' +
    '!mail            open Veyora Mail (own-domain email)\n' +
    '!agents          list Veyora agents (built-in and yours)\n' +
    '!agent create <name> | <persona>   create a Veyora agent\n' +
    '!number          buy a real Veyora phone number (Twilio)\n' +
    '!whatsapp <number> <message>   open WhatsApp with the message ready\n' +
    '!help            this list\n' +
    '!buddy           hatch or view this week\'s buddy';

  const SLASH_HELP =
    '/cloud or /computer   open the Cloud computer tab\n' +
    '/mail                 open Veyora Mail (email on our own domain)\n' +
    '/agents               list Veyora agents (built-in and yours)\n' +
    '/agent create <name> | <persona>   create a Veyora agent and select it\n' +
    '/number               buy a real Veyora phone number (Twilio)\n' +
    '/whatsapp <number> <message>   open WhatsApp with the message ready\n' +
    '/summary              summarize the current page\n' +
    '/clear                clear this chat\n' +
    '/model                show the current model\n' +
    '/tier                 show tier and request limit\n' +
    '/terminal             open the Terminal tab\n' +
    '/page  <desc>         build a small HTML page and save it\n' +
    '/pages               list saved pages\n' +
    '/selsummary         summarize the current selection\n' +
    '/settings             open settings\n' +
    '/buddy                hatch or view this week\'s buddy\n' +
    '/help                 this list\n' +
    '/buddy                hatch or view this week\'s buddy';

  /**
   * Handle a ClickGPT command prefixed with ! (execute), / (action), or ?
   * (quick question). Returns true if the input was a command (and fully
   * handled locally, without spending a model request).
   */
  async function handleChatCommand(text) {
    const m = text.match(/^(!|\?|\/)\s*([\s\S]*)$/);
    if (!m) return false;
    const prefix = m[1];
    const rest = m[2].trim();
    const args = rest.split(/\s+/).filter(Boolean);
    const name = (args[0] || '').toLowerCase();
    const arg = args.slice(1).join(' ');
    const reply = (c) => appendClick({ role: 'assistant', content: c });

    if (prefix !== '?' && (name === 'agent' || name === 'agents' || name === 'newagent')) {
      await clickAgentCommand(name, arg, reply);
      return true;
    }
    if (prefix !== '?' && (name === 'number' || name === 'numbers')) {
      clickNumbersCommand(reply);
      return true;
    }
    if (prefix !== '?' && (name === 'whatsapp' || name === 'wa')) {
      await clickWhatsAppCommand(arg, reply);
      return true;
    }

    if (prefix === '!') {
      switch (name) {
        case 'help': case 'commands': case 'all':
          reply('Commands:\n' + BANG_HELP + '\n\n/' + SLASH_HELP.replace(/^\//, ''));
          return true;
        case 'computer': case 'computeruse': case 'auto':
          if (!arg) { reply('Usage: !computer <task> — run an autonomous command loop on the cloud computer.'); return true; }
          (async () => {
            reply('Veyora Computer Hands started. This may take several steps…');
            const chat = async (o) => P.chat({ model: clickModel(), messages: [
              { role: 'system', content: o.system || '' }, { role: 'user', content: o.user || '' },
            ]});
            clickController = new AbortController();
            const clickLive = document.getElementById('clickLive');
            const runCommand = async (command) => runCloudStreamed(command, clickLive);
            try {
              const result = await ComputerUseCore.runComputerUseLoop({
                chat, runCommand, task: arg, maxSteps: 6, systemPrompt: COMPUTER_USE_SYSTEM,
                shouldStop: () => !!(clickController && clickController.signal.aborted),
                getSteer: clickGetSteer, consumeSteer: clickConsumeSteer, waitIfPaused: clickWaitIfPaused,
                onStep: (s) => { if (s.phase === 'run') reply('Step ' + s.step + ': $' + s.command.split('\n')[0].slice(0, 120)); },
              });
              if (result.limit) reply('Reached the step limit without a final answer. Last steps:\n' + result.steps.map((h) => '$' + h.command + '\n' + String(h.output).slice(0, 500)).join('\n\n'));
              else reply(result.answer || '(no answer)');
            } catch (e) { reply('Veyora Computer Hands error: ' + errorText(e)); }
          })();
          return true;
        case 'run': case 'exec': case 'cmd':
          if (!arg) { reply('Usage: !run <command>'); return true; }
          reply('$' + arg + '\n\n' + (await runCloudAndGet(arg)));
          return true;
        case 'vms': case 'list':
          await cloudRefreshVms();
          reply('VMs:\n' + formatVmList());
          return true;
        case 'types': case 'machines':
          await cloudRefreshTypes();
          reply('Machine types:\n' + formatTypeList());
          return true;
        case 'vm': case 'new': {
          const map = { linux: 'linux', mac: 'mac', macos: 'mac', macosx: 'mac', windows: 'windows', win: 'windows' };
          const type = map[arg.toLowerCase()] || 'linux';
          reply(await createVmByType(type));
          return true;
        }
        case 'mac':
          reply(await createVmByType('mac'));
          return true;
        case 'linux':
          reply(await createVmByType('linux'));
          return true;
        case 'windows': case 'win':
          reply(await createVmByType('windows'));
          return true;
        case 'kill': case 'stop':
          if (!arg) { reply('Usage: !kill <vmId|name>'); return true; }
          await cloudRefreshVms();
          const target = cloudState.vms.find((v) => v.id === arg || v.name === arg);
          if (!target) { reply(`No VM matches "${arg}".`); return true; }
          await cloudKillVm(target.id);
          reply(`Killed ${target.name}.`);
          return true;
        case 'status':
          await cloudRefreshVms();
          await cloudRefreshTypes();
          reply(`Cloud computer: ${cloudState.vms.length} VM(s).\n\nMachine types:\n${formatTypeList()}`);
          return true;
        case 'buddy':
          renderBuddy();
          reply(data.buddyWeek === weekKey()
            ? `This week's buddy (${buddyForWeek(weekKey()).name}) has hatched. Next egg: ${weekKey(new Date(Date.now() + 7 * 86400000))}.`
            : 'There is an egg on the new tab this week. Hatch it, or run !buddy.');
          return true;
        default:
          reply(`Unknown ! command: !${name} — try !help`);
          return true;
      }
    }

    if (prefix === '/') {
      switch (name) {
        case 'help': case 'commands':
          reply('/ commands:\n' + SLASH_HELP + '\n\n! commands:\n' + BANG_HELP);
          return true;
        case 'cloud': case 'computer':
          switchSidebarTab('computer');
          reply('Opened the Cloud computer tab.');
          return true;
        case 'mail': case 'email':
          switchSidebarTab('veyora');
          reply('Veyora Mail is in the Veyora tab — it sends from our own domain, never gmail.com or hotmail.com. Or type /mail name@example.com <subject> | <message> in the Veyora task box.');
          return true;
        case 'summary': case 'summarize': case 'summarise':
          summarizeCurrentPage();
          return true;
        case 'clear':
          data.clickChat = [];
          saveData();
          renderClickChat();
          reply('Chat cleared.');
          return true;
        case 'model':
          reply('Model: ' + (P.modelById(clickModel())?.name || clickModel()));
          return true;
        case 'tier':
          reply('Tier: ' + tier().name + ' — ' + tier().requests + ' requests/hour');
          return true;
        case 'terminal': case 'term':
          switchSidebarTab('terminal');
          reply('Opened the Terminal tab.');
          return true;
        case 'settings':
          openSettings();
          return true;
        case 'buddy':
          renderBuddy();
          reply(data.buddyWeek === weekKey()
            ? 'This week\'s buddy has hatched. Next egg: ' + weekKey(new Date(Date.now() + 7 * 86400000)) + '.'
            : "There's an egg on the new tab this week. Hatch it, or run /buddy again.");
          return true;
        case 'page': case 'new': case 'build':
          if (!arg) { reply('Usage: /page <what to build>'); return true; }
          if (!useRequest()) { reply('No request budget this hour.'); return true; }
          reply('Building a page…');
          (async () => {
            try {
              const tab = activeTab();
              let context = '';
              let sourceUrl = null, sourceHash = null;
              if (tab && tab.url && !tab.newtab) {
                try { const pg = await P.fetchPage(tab.url); context = `Current page: ${pg.title || pg.url}\n${pg.text.slice(0, 20000)}\n\n`; sourceUrl = pg.url; sourceHash = ComputerUseCore.hashText(pg.text); } catch { /* no context */ }
              }
              const raw = await P.chat({
                model: clickModel(),
                messages: [
                  { role: 'system', content: 'You build small, self-contained HTML pages. Reply with ONLY one complete HTML document (<!doctype html> ... </html>), no markdown fences and no explanation. Make it clean, responsive, and useful for: ' + arg },
                  { role: 'user', content: context + 'Build: ' + arg },
                ],
              });
              const html = String(raw || '').replace(/^```html/i, '').replace(/^```/i, '').replace(/```$/i, '').trim();
              const page = savePage({ title: arg.slice(0, 140), url: 'built:' + Date.now(), html: html || '<p>(empty page)</p>', description: arg, sourceUrl: sourceUrl, sourceHash: sourceHash, autoUpdate: true });
              reply('Page built and saved: ' + page.title + ' — open it with /pages.');
              pagePreviewModal(page);
            } catch (e) { reply('Page build failed: ' + errorText(e)); }
          })();
          return true;
        case 'pages': case 'page-list':
          renderPagesModal();
          reply('Opened Pages.');
          return true;
        case 'selsummary': case 'selsum':
          (function () {
            const selected = ($('#selectionText').value || window.getSelection()?.toString() || '').trim();
            if (!selected) { reply('Select text on the page or paste it into the box first.'); return true; }
            $('#selectionText').value = '';
            const tab = activeTab();
            const page = tab?.url && !tab.newtab ? { title: tab.title, url: tab.url } : null;
            const { system, user } = ComputerUseCore.buildSelectionPrompt(selected, page, 'summarize');
            $('#clickInput').value = user;
            sendClick(system);
            return true;
          })();
        default:
          reply(`Unknown / command: /${name} — try /help`);
          return true;
      }
    }

    if (prefix === '?') {
      if (!arg || /^(summary|summarize|summarise)$/i.test(arg)) {
        summarizeCurrentPage();
        return true;
      }
      const tab = activeTab();
      if (!tab?.url || tab.newtab) {
        reply('Open a page first, then ask with ? <question>.');
        return true;
      }
      try {
        const page = await P.fetchPage(tab.url);
        const answer = await P.chat({
          model: clickModel(),
          messages: [
            { role: 'system', content: 'Answer the user\'s question using only the page text. Be concise and say plainly if the page does not contain the answer.' },
            { role: 'user', content: `Question: ${arg}\n\nPage: ${page.title || page.url}\nURL: ${page.url}\n\n${page.text.slice(0, 40000)}` },
          ],
        });
        reply(`**${esc(tab.title || tab.url)}**\n\n${answer}`);
      } catch (err) {
        reply('Could not answer: ' + errorText(err));
      }
      return true;
    }

    return false;
  }

  // /number opens the real-number section in the Veyora tab.
  function clickNumbersCommand(reply) {
    switchSidebarTab('veyora');
    try { if (typeof document !== 'undefined') { const d = document.getElementById('veyoraNumbers'); if (d) { d.open = true; d.scrollIntoView({ block: 'nearest' }); } } } catch (e) {}
    reply('Veyora numbers live in the Veyora tab under “Your Veyora number”. Search a country, buy a real Twilio number, and it becomes Veyora’s caller ID for calls. If Twilio needs setup or has a billing problem, the panel says exactly what to fix.');
  }
  // /whatsapp +966… <message> opens WhatsApp with the message ready to send.
  async function clickWhatsAppCommand(arg, reply) {
    const pm = String(arg || '').trim().match(/^(\+?\d[\d\s().\-]{6,}\d)\s*([\s\S]*)$/);
    const to = pm ? normalizeCallPhone(pm[1]) : '';
    const message = pm ? pm[2].trim() : '';
    if (!to) { reply('Usage: /whatsapp +966501234567 <message>. Opens WhatsApp with the message ready to send.'); return; }
    try {
      const r = await fetch('/api/whatsapp/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to, message }) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.ok) { reply('Could not prepare the WhatsApp message: ' + (data.error || r.status)); return; }
      try { if (typeof window !== 'undefined' && window.open) window.open(data.link, '_blank', 'noopener'); } catch (e) {}
      reply(`Opened WhatsApp for ${data.to || to}${message ? ' with your message ready' : ''} — tap send there. Link: ${data.link}`);
    } catch (e) { reply('Could not prepare the WhatsApp message: ' + errorText(e)); }
  }

  // /agents (list) and /agent create <name> | <persona> (create + select).
  // Works from ClickGPT for everyone; no model request is spent.
  async function clickAgentCommand(name, arg, reply) {
    const rest = String(arg || '').trim();
    const verb = (rest.split(/\s+/)[0] || '').toLowerCase();
    if (name === 'agents' || name === 'agent' && (!rest || /^(list|ls|show|all)$/i.test(rest))) {
      try {
        const r = await fetch('/api/veyora/agents');
        const list = r.ok ? await r.json() : [];
        if (!Array.isArray(list) || !list.length) { reply('No Veyora agents yet — create one with /agent create Tutor | Patient math tutor.'); return; }
        reply('Veyora agents:\n' + list.map((a) => `• ${a.name} (${a.id}) — ${a.builtin || a.id === 'veyora' ? 'built-in' : a.creator === 'veyora' ? 'created by Veyora' : 'yours'}${a.description ? ': ' + a.description : ''}`).join('\n') + '\n\nCreate one with /agent create <name> | <persona>.');
      } catch (e) { reply('Could not load agents: ' + errorText(e)); }
      return;
    }
    if (name === 'newagent' || /^(create|new|make|add|spawn)$/i.test(verb)) {
      const tail = name === 'newagent' ? rest : rest.replace(/^\S+\s*/, '').trim();
      const parsed = parseAgentSpec(tail);
      if (!parsed || !parsed.name) { reply('Usage: /agent create <name> | <persona>. Example: /agent create Tutor | Patient math tutor who asks one question at a time.'); return; }
      try {
        const r = await fetch('/api/veyora/agents', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: parsed.name, description: parsed.description, persona: parsed.persona, creator: 'user' }) });
        const data = await r.json().catch(() => ({}));
        if (!r.ok || !data.ok) {
          reply(data.error === 'exists' ? `An agent with the id “${data.id || parsed.id}” already exists. Pick another name or edit that one.` : ('Could not create the agent: ' + (data.error || r.status)));
          return;
        }
        const a = data.agent || {};
        if (typeof refreshVeyoraAgents === 'function') await refreshVeyoraAgents(data.id);
        reply(`Created Veyora agent “${a.name || parsed.name}” (id: ${data.id}). It's selected in the Veyora tab — run a task with it, or open Edit to tune its identity, soul and memory.`);
      } catch (e) { reply('Could not create the agent: ' + errorText(e)); }
      return;
    }
    reply('Agent commands:\n/agents — list Veyora agents\n/agent create <name> | <persona> — create one and select it\n\nInside the Veyora task box you can also write: create an agent named Tutor that helps with algebra.');
  }
  // "Tutor | Patient math tutor" → {name, description, persona}
  function parseAgentSpec(text) {
    const raw = String(text || '').trim();
    if (!raw) return null;
    const parts = raw.split('|');
    const name = parts[0].replace(/^["“”']+|["“”']+$/g, '').trim().slice(0, 60);
    const persona = parts.slice(1).join('|').trim();
    if (!name) return null;
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/g, '') || 'agent';
    const description = (persona.split(/\n/)[0] || '').slice(0, 160);
    return { name, id, persona, description };
  }

  async function sendClick(systemOverride) {
    const text = $('#clickInput').value.trim();
    if (!text) return;
    $('#clickInput').value = '';
    appendClick({ role: 'user', content: text });

    // / ? ! commands are handled locally and do not spend a model request.
    if (await handleChatCommand(text)) return;

    if (!useRequest()) return;

    let message = text;
    const tab = activeTab();
    if (tab?.url && /page|this page|the article|it\b/i.test(text) && !/https?:\/\//i.test(text)) {
      try {
        const page = await P.fetchPage(tab.url);
        message = `Current page: ${page.title || tab.url}\nURL: ${page.url}\n\n${page.text.slice(0, 25000)}\n\nUser: ${text}`;
      } catch { /* fall back to the question alone */ }
    }

    const model = clickModel();
    try {
      const system = systemOverride ? { role: 'system', content: systemOverride } : null;
      const answer = await P.chat({
        model,
        messages: [system, ...data.clickChat.slice(-40).map((m) => ({ role: m.role, content: m.content })), { role: 'user', content: message }].filter(Boolean),
      });
      appendClick({ role: 'assistant', content: answer });
    } catch (err) {
      appendClick({ role: 'assistant', content: errorText(err), error: true });
    }
  }

  async function summarizeCurrentPage() {
    const tab = activeTab();
    if (!tab?.url || tab.newtab) return P.toast('Open a page first.', 'warn');
    if (!useRequest()) return;
    $('#summarizePage').disabled = true;
    try {
      const page = await P.fetchPage(tab.url);
      if (ComputerUseCore.looksUnreadable(page.text)) {
        appendClick({ role: 'assistant', content: `**Summary — ${page.title || tab.url}\n\nThis page looks unreadable (too little usable text, or mostly links/captcha). Try a readable article, or paste the text into the selection box and use “Summarize selection”.`, error: true });
        return;
      }
      const { system, user, truncated } = ComputerUseCore.buildSummaryPrompt(page);
      const answer = await P.chat({ model: clickModel(), messages: [{ role: 'system', content: system }, { role: 'user', content: user }] });
      appendClick({ role: 'assistant', content: `**Summary — ${page.title || tab.url}${truncated ? ' (long page: head + tail used)' : ''}\n\n${answer}` });
    } catch (err) {
      appendClick({ role: 'assistant', content: errorText(err), error: true });
    } finally {
      $('#summarizePage').disabled = false;
    }
  }

  function askAboutSelection() {
    const selected = ($('#selectionText').value || window.getSelection()?.toString() || '').trim();
    if (!selected) return P.toast('Select text on the page or paste it into the box first.', 'warn');
    $('#selectionText').value = '';
    const tab = activeTab();
    const page = tab?.url && !tab.newtab ? { title: tab.title, url: tab.url } : null;
    const { system, user } = ComputerUseCore.buildSelectionPrompt(selected, page, 'explain');
    $('#clickInput').value = user;
    sendClick(system);
  }

  function summarizeSelection() {
    const selected = ($('#selectionText').value || window.getSelection()?.toString() || '').trim();
    if (!selected) return P.toast('Select text on the page or paste it into the box first.', 'warn');
    $('#selectionText').value = '';
    const tab = activeTab();
    const page = tab?.url && !tab.newtab ? { title: tab.title, url: tab.url } : null;
    const { system, user } = ComputerUseCore.buildSelectionPrompt(selected, page, 'summarize');
    $('#clickInput').value = user;
    sendClick(system);
  }
  document.getElementById('summarizeSelection')?.addEventListener('click', summarizeSelection);

  /* ---------- Pages (build / save / continue) ---------- */
  function newPageId() { return 'pg_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8); }
  function savePage(page) {
    const p = Object.assign({ id: newPageId(), createdAt: Date.now() }, page || {});
    data.pages.push(p);
    if (data.pages.length > 200) data.pages = data.pages.slice(-200);
    saveData();
    return p;
  }
  function deletePage(id) {
    data.pages = data.pages.filter((p) => p.id !== id);
    saveData();
  }
  function getPage(id) { return data.pages.find((p) => p.id === id) || null; }
  function updatePage(id, patch) {
    const p = getPage(id);
    if (!p) return null;
    Object.assign(p, patch);
    saveData();
    return p;
  }
  function pagesListHTML(pages) {
    if (!pages.length) return '<p class="small muted">No pages yet. Use /page &lt;description&gt; to build one.</p>';
    return pages.slice().reverse().map((p) =>
      '<div class="row between" style="gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:10px">' +
        '<div class="grow"><strong style="font-size:13px">' + esc(p.title || 'Untitled') + '</strong>' +
        '<div class="tiny faint">' + esc(p.url || 'built page') + ' · ' + new Date(p.createdAt || Date.now()).toLocaleString() + '</div></div>' +
        '<button class="btn btn-sm" data-preview="' + esc(p.id) + '">Preview</button>' +
        ((p.dataUrl || p.data || p.sourceUrl || p.description) ? '<button class="btn btn-sm" data-refresh="' + esc(p.id) + '">Refresh</button>' : '') +
        ((p.dataUrl || p.data) ? '<span class="tiny" style="color:var(--accent)">data</span>' : '<button class="btn btn-sm" data-bind="' + esc(p.id) + '">Data</button>') +
        ((p.dataUrl || p.data) ? '<label class="tiny faint" style="display:flex;align-items:center;gap:6px">poll <select data-poll="' + esc(p.id) + '"><option value="0"' + (!p.pollMinutes ? ' selected' : '') + '>off</option><option value="5"' + (p.pollMinutes == 5 ? ' selected' : '') + '>5m</option><option value="15"' + (p.pollMinutes == 15 ? ' selected' : '') + '>15m</option><option value="30"' + (p.pollMinutes == 30 ? ' selected' : '') + '>30m</option><option value="60"' + (p.pollMinutes == 60 ? ' selected' : '') + '>60m</option></select></label>' : '') +
        ((p.dataUrl) ? '<label class="tiny faint" style="display:flex;align-items:center;gap:6px">srv <select data-serverpoll="' + esc(p.id) + '"><option value="0"' + (!p.serverJobId ? ' selected' : '') + '>off</option><option value="5"' + (p.serverMinutes == 5 ? ' selected' : '') + '>5m</option><option value="15"' + (p.serverMinutes == 15 ? ' selected' : '') + '>15m</option><option value="30"' + (p.serverMinutes == 30 ? ' selected' : '') + '>30m</option><option value="60"' + (p.serverMinutes == 60 ? ' selected' : '') + '>60m</option></select></label>' : '') +
        ((p.dataUrl && p.serverJobId) ? '<button class="btn btn-sm" data-serversync="' + esc(p.id) + '">Sync</button>' : '') +
        '<label class="tiny faint" style="display:flex;align-items:center;gap:6px"><input type="checkbox" data-auto="' + esc(p.id) + '"' + (p.autoUpdate === false ? '' : ' checked') + '> auto</label>' +
        '<button class="btn btn-sm btn-danger" data-del="' + esc(p.id) + '">Delete</button>' +
      '</div>').join('');
  }
  function pagePreviewModal(page) {
    let dataPreview = '';
    if (page.data || page.dataUrl) {
      if (page.data) {
        const parsed = ComputerUseCore.parseData(page.data, page.dataFormat || 'json');
        dataPreview = parsed.error
          ? '<p class="tiny faint" style="margin:10px 0 0">Data parse error: ' + esc(parsed.error) + '</p>'
          : '<p class="tiny faint" style="margin:10px 0 0">Data preview (' + parsed.rows.length + ' rows):' + ComputerUseCore.rowsToTableHtml(parsed.rows) + '</p>';
      } else {
        dataPreview = '<p class="tiny faint" style="margin:10px 0 0">Data bound to a URL. Open Refresh to fetch and render it.</p>';
      }
    }
    const canRefresh = !!(page.sourceUrl || page.description || page.dataUrl || page.data);
    const backdrop = P.showModal({
      title: page.title || 'Page',
      body: '<iframe title="page preview" style="width:100%;height:56vh;border:1px solid var(--border);border-radius:10px;background:#fff" sandbox="allow-scripts allow-forms allow-popups allow-downloads"></iframe>' +
            '<p class="tiny faint" style="margin:10px 0 0">Sandboxed preview. ' + (canRefresh ? 'Refresh pulls the latest source/data (skips the model if unchanged).' : 'No source or data to refresh.') + '</p>' + dataPreview,
      foot: '<button class="btn"' + (canRefresh ? ' data-refresh-preview>Refresh</button>' : '') + (page.serverJobId ? ' data-serversync-preview>Sync server</button>' : '') + '<button class="btn" data-close>Close</button>',
    });
    const frame = backdrop.querySelector('iframe');
    if (frame) frame.srcdoc = page.html || '<p>(empty page)</p>';
    const doRefresh = async () => {
      const updated = await refreshPage(page);
      if (updated && frame) frame.srcdoc = updated.html || frame.srcdoc;
    };
    const rb = backdrop.querySelector('[data-refresh-preview]');
    if (rb) rb.addEventListener('click', doRefresh);
    if (page.autoUpdate !== false && canRefresh) setTimeout(doRefresh, 0);
    const sp = backdrop.querySelector('[data-serversync-preview]');
    if (sp) sp.addEventListener('click', async () => { const u = await syncPageFromServer(page); if (u && frame) frame.srcdoc = u.html || frame.srcdoc; });
    if (page.serverJobId) setTimeout(() => syncPageFromServer(page).then((u) => { if (u && frame) frame.srcdoc = u.html || frame.srcdoc; }), 0);
  }
  async function refreshPage(page) {
    if (!page) return null;
    if (!page.sourceUrl && !page.description && !page.data && !page.dataUrl) { P.toast('No source, data, or description to refresh from.', 'warn'); return null; }
    if (!useRequest()) { P.toast('No request budget this hour.', 'warn'); return null; }
    P.toast('Refreshing page…');
    try {
      if (page.dataUrl || page.data) {
        let dataRaw = page.data || '';
        if (page.dataUrl) {
          const pres = await fetch('/api/proxy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: page.dataUrl, method: 'GET' }) });
          const pj = await pres.json();
          if (!pj.ok) { P.toast('Could not fetch data: ' + (pj.error || pres.status), 'warn'); return null; }
          dataRaw = typeof pj.body === 'string' ? pj.body : JSON.stringify(pj.body);
        }
        if (!ComputerUseCore.needsUpdate(page, dataRaw)) { P.toast('Up to date — no data changes.'); return null; }
        const parsed = ComputerUseCore.parseData(dataRaw, page.dataFormat || 'json');
        if (parsed.error) { P.toast('Data parse error: ' + parsed.error, 'warn'); return null; }
        const dp = ComputerUseCore.buildDataPrompt(page, JSON.stringify(parsed.rows));
        const answer = await P.chat({ model: clickModel(), messages: [{ role: 'system', content: dp.system }, { role: 'user', content: dp.user }] });
        const html = String(answer || '').replace(/^```html/i, '').replace(/^```/i, '').replace(/```$/i, '').trim();
        const updated = updatePage(page.id, { html: html || page.html, dataHash: ComputerUseCore.hashText(dataRaw), updatedAt: Date.now(), lastPolledAt: Date.now() });
        P.toast('Page updated from data.');
        return updated;
      }
      let newText = '';
      if (page.sourceUrl) {
        const src = await P.fetchPage(page.sourceUrl);
        if (ComputerUseCore.looksUnreadable(src.text)) { P.toast('Source looks unreadable; keeping the current page.', 'warn'); return null; }
        newText = src.text;
      } else {
        const tab = activeTab();
        let ctx = '';
        if (tab && tab.url && !tab.newtab) { try { const pg = await P.fetchPage(tab.url); ctx = pg.text.slice(0, 20000); } catch { /* no context */ } }
        const raw = await P.chat({ model: clickModel(), messages: [
          { role: 'system', content: 'You rebuild a small self-contained HTML page. Reply with ONLY one complete HTML document, no fences/explanation.' },
          { role: 'user', content: `Rebuild this page, updated: ${page.description}\\n\\nCurrent context:\\n${ctx}` },
        ]});
        const html = String(raw || '').replace(/^```html/i, '').replace(/^```/i, '').replace(/```$/i, '').trim();
        const updated = updatePage(page.id, { html: html || page.html, updatedAt: Date.now() });
        P.toast('Page rebuilt from description.');
        return updated;
      }
      if (!ComputerUseCore.needsUpdate(page, newText)) { P.toast('Up to date — no changes in the source.'); return null; }
      const { system, user } = ComputerUseCore.buildRefreshPrompt(page, newText);
      const raw = await P.chat({ model: clickModel(), messages: [{ role: 'system', content: system }, { role: 'user', content: user }] });
      const html = String(raw || '').replace(/^```html/i, '').replace(/^```/i, '').replace(/```$/i, '').trim();
      const updated = updatePage(page.id, { html: html || page.html, sourceHash: ComputerUseCore.hashText(newText), updatedAt: Date.now() });
      P.toast('Page updated from source.');
      return updated;
    } catch (e) {
      P.toast('Refresh failed: ' + errorText(e), 'warn');
      return null;
    }
  }

  function bindData(page) {
    if (!page) return;
    const input = window.prompt('Bind this page to data: paste JSON/CSV, or give a public JSON/CSV URL.', page.dataUrl || '');
    if (input === null) return;
    const raw = input.trim();
    if (!raw) return;
    const isUrl = /^https?:\/\//i.test(raw);
    const format = isUrl ? 'json' : (/^\s*[\[{]/.test(raw) ? 'json' : 'csv');
    let dataUrl = null, data = null, dataHash = null;
    if (isUrl) { dataUrl = raw; }
    else {
      const parsed = ComputerUseCore.parseData(raw, format);
      if (parsed.error) { P.toast('Could not parse data: ' + parsed.error, 'warn'); return; }
      data = raw; dataHash = ComputerUseCore.hashText(raw);
    }
    updatePage(page.id, { dataUrl: dataUrl, data: data, dataFormat: format, dataHash: dataHash, autoUpdate: true, pollMinutes: 0 });
    P.toast(isUrl ? 'Page bound to a data URL (fetches on refresh).' : 'Page bound to pasted data.');
    renderPagesModal();
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-bind]');
    if (b) bindData(getPage(b.dataset.bind));
  });

  var pollingInFlight = new Set();
  async function pollDuePages() {
    if (document.hidden) return;
    const now = Date.now();
    for (const p of data.pages.slice()) {
      if (!(p.dataUrl || p.data)) continue;
      if (!(Number(p.pollMinutes || 0) > 0)) continue;
      if (!ComputerUseCore.shouldPollNow(p, now)) continue;
      if (pollingInFlight.has(p.id)) continue;
      pollingInFlight.add(p.id);
      try {
        updatePage(p.id, { lastPolledAt: Date.now() });
        await refreshPage(p);
      } catch (e) { /* ignore poll errors */ }
      finally { pollingInFlight.delete(p.id); }
    }
  }
  function startPagePoller() {
    if (window.__northdPoller) return;
    window.__northdPoller = true;
    setInterval(pollDuePages, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pollDuePages(); });
    setTimeout(pollDuePages, 15000);
  }
  startPagePoller();

  function ensurePollToken() {
    if (!data.pollToken) {
      data.pollToken = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : ('t' + Date.now() + Math.random().toString(16).slice(2));
      saveData();
    }
    return data.pollToken;
  }
  async function pollAdd(url, format, minutes) {
    const token = ensurePollToken();
    const res = await fetch('/api/poll/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, url, format: format || 'json', intervalMinutes: minutes }) });
    const j = await res.json().catch(() => null);
    if (!j || !j.id) { P.toast('Could not start server poll: ' + (j && j.error || res.status), 'warn'); return null; }
    return j;
  }
  async function pollSync(id) {
    const token = ensurePollToken();
    const res = await fetch('/api/poll/poll', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, id }) });
    return await res.json().catch(() => null);
  }
  async function syncPageFromServer(page) {
    if (!page || !page.serverJobId) { P.toast('No server job for this page.', 'warn'); return null; }
    P.toast('Syncing from server…');
    const r = await pollSync(page.serverJobId);
    if (!r) { P.toast('Sync failed.', 'warn'); return null; }
    if (!r.changed) { P.toast('Up to date — no data changes.'); return null; }
    if (!r.sample) { P.toast('No sample stored.', 'warn'); return null; }
    const parsed = ComputerUseCore.parseData(r.sample, page.dataFormat || 'json');
    if (parsed.error) { P.toast('Data parse error: ' + parsed.error, 'warn'); return null; }
    const dp = ComputerUseCore.buildDataPrompt(page, JSON.stringify(parsed.rows));
    const answer = await P.chat({ model: clickModel(), messages: [{ role: 'system', content: dp.system }, { role: 'user', content: dp.user }] });
    const html = String(answer || '').replace(/^```html/i, '').replace(/^```/i, '').replace(/```$/i, '').trim();
    updatePage(page.id, { html: html || page.html, dataHash: ComputerUseCore.hashText(r.sample), updatedAt: Date.now() });
    P.toast('Page updated from server data.');
    return getPage(page.id);
  }
  document.addEventListener('change', (e) => {
    const sel = e.target.closest('[data-serverpoll]');
    if (!sel) return;
    (async () => {
      const p = getPage(sel.dataset.serverpoll);
      if (!p) return;
      if (sel.value === '0') { updatePage(p.id, { serverJobId: null, serverMinutes: 0 }); P.toast('Server poll off.'); renderPagesModal(); return; }
      const job = await pollAdd(p.dataUrl, p.dataFormat || 'json', Number(sel.value));
      if (job) { updatePage(p.id, { serverJobId: job.id, serverMinutes: Number(sel.value) }); P.toast('Server poll every ' + sel.value + 'm (backend cron).'); renderPagesModal(); }
    })();
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-serversync], [data-serversync-preview]');
    if (!b) return;
    const id = b.dataset.serversync || b.dataset.serversyncPreview;
    const p = getPage(id);
    if (p) syncPageFromServer(p).then((u) => { if (u) renderPagesModal(); });
  });

  function renderPagesModal() {
    const backdrop = P.showModal({
      title: 'Pages',
      body: '<div class="stack gap-sm">' + pagesListHTML(data.pages) + '</div>',
      foot: '<button class="btn" data-close>Close</button>',
    });
    backdrop.querySelectorAll('[data-preview]').forEach((b) => b.addEventListener('click', () => {
      const p = data.pages.find((x) => x.id === b.dataset.preview);
      if (p) pagePreviewModal(p);
    }));
    backdrop.querySelectorAll('[data-refresh]').forEach((b) => b.addEventListener('click', async () => {
      const p = getPage(b.dataset.refresh);
      const updated = await refreshPage(p);
      if (updated) { renderPagesModal(); P.toast('Refreshed.'); }
    }));
    backdrop.querySelectorAll('[data-auto]').forEach((b) => b.addEventListener('change', () => {
      updatePage(b.dataset.auto, { autoUpdate: b.checked });
      P.toast('Auto-update ' + (b.checked ? 'on' : 'off') + '.');
    }));
    backdrop.querySelectorAll('[data-poll]').forEach((sel) => sel.addEventListener('change', () => {
      updatePage(sel.dataset.poll, { pollMinutes: Number(sel.value) });
      P.toast('Polling every ' + (sel.value === '0' ? 'off' : sel.value + 'm') + '.');
    }));
  }
  document.getElementById('openPages')?.addEventListener('click', () => renderPagesModal());

  /* ---------- Veyora ---------- */

  function addActivity(title, detail, state = 'run') {
    const box = $('#veyoraActivity');
    const el = document.createElement('div');
    el.className = 'activity-item';
    el.innerHTML = `<div class="a-top"><span class="a-title">${esc(title)}</span><span class="a-dot ${state}"></span></div><div>${esc(detail)}</div>`;
    box.appendChild(el);
    box.scrollTop = box.scrollHeight;
  }

  const COMPUTER_USE_SYSTEM = [
    'You are Veyora, NorthD\u2019s browser agent with Veyora Computer Hands.',
    'You can run shell commands on the NorthD cloud computer (Linux/macOS/Windows VM).',
    'Work step by step: each reply must be exactly one line, either',
    '  CMD:<shell command to run next>',
    '  DONE:<final answer to the user>',
    'Prefer read-only discovery (ls, pwd, cat, git status, node -v) before changes.',
    'Do not run destructive commands (rm -rf, dd, mkfs, sudo, format) unless the user explicitly asked and you are sure; the app will ask for confirmation.',
    'When you have the answer, reply DONE:<answer>. Keep commands simple and one at a time.',
  ].join('\n');

  let veyoraSteer = '';
  let veyoraPaused = false;
  let veyoraPauseResolve = null;
  function veyoraGetSteer() { return veyoraSteer; }
  function veyoraConsumeSteer() { veyoraSteer = ''; }
  function veyoraWaitIfPaused() {
    if (!veyoraPaused) return Promise.resolve();
    return new Promise((res) => { veyoraPauseResolve = res; });
  }
  function toggleVeyoraPause(btn) {
    veyoraPaused = !veyoraPaused;
    if (!veyoraPaused && veyoraPauseResolve) { const r = veyoraPauseResolve; veyoraPauseResolve = null; r(); }
    if (btn) btn.textContent = veyoraPaused ? '\u25b6 Resume' : '\u275a\u275a Pause';
  }
  (function wireVeyoraControls() {
    const setSteer = document.getElementById('veyoraSetSteer');
    if (setSteer) setSteer.addEventListener('click', () => {
      const v = ((document.getElementById('veyoraSteer') || {}).value || '').trim();
      if (v) { veyoraSteer = v; const inp = document.getElementById('veyoraSteer'); if (inp) inp.value = ''; P.toast('Steer set — applies to the next step.', 'done'); }
    });
    const pause = document.getElementById('veyoraPause');
    if (pause) pause.addEventListener('click', () => toggleVeyoraPause(pause));
    const mic = document.getElementById('veyoraMic');
    if (mic) {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { mic.addEventListener('click', () => P.toast('Speech recognition not supported in this browser.', 'warn')); return; }
      mic.addEventListener('click', () => {
        const rec = new SR(); rec.lang = 'en-US'; let said = '';
        rec.onresult = (e) => { said = Array.from(e.results).map((r) => r[0].transcript).join(''); };
        rec.onerror = (e) => P.toast('Mic error: ' + (e.error || 'unknown'), 'warn');
        rec.onend = () => { const ta = document.getElementById('veyoraTask'); if (ta && said) { ta.value = said; ta.dispatchEvent(new Event('input', { bubbles: true })); } };
        try { rec.start(); } catch (err) { P.toast('Mic unavailable: ' + err.message, 'warn'); }
      });
    }
  })();

  let clickSteer = '';
  let clickPaused = false;
  let clickPauseResolve = null;
  let clickController = null;
  function clickGetSteer() { return clickSteer; }
  function clickConsumeSteer() { clickSteer = ''; }
  function clickWaitIfPaused() {
    if (!clickPaused) return Promise.resolve();
    return new Promise((res) => { clickPauseResolve = res; });
  }
  function toggleClickPause(btn) {
    clickPaused = !clickPaused;
    if (!clickPaused && clickPauseResolve) { const r = clickPauseResolve; clickPauseResolve = null; r(); }
    if (btn) btn.textContent = clickPaused ? '\u25b6 Resume' : '\u275a\u275a Pause';
  }
  function appendLiveTo(text, outEl) {
    if (!outEl) return;
    if (!outEl.dataset.live) { outEl.innerHTML = '<pre class="live-out"></pre>'; outEl.dataset.live = '1'; }
    outEl.querySelector('pre').textContent += text;
  }
  // Stream a cloud command live (sandbox when on), falling back to the sandbox-first runner.
  async function runCloudStreamed(command, outEl) {
    if (sandboxMode()) {
      try {
        const res = await fetch('/api/cloud/sandbox/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
          body: JSON.stringify({ command }),
        });
        if (res.ok && res.body) {
          const reader = res.body.getReader(); const dec = new TextDecoder();
          let buf = '', output = '', exitCode = 0, done = false;
          while (true) {
            const { value, done: sd } = await reader.read(); if (sd) break;
            buf += dec.decode(value, { stream: true });
            let idx;
            while ((idx = buf.indexOf('\n\n')) !== -1) {
              const raw = buf.slice(0, idx); buf = buf.slice(idx + 2);
              const line = raw.split('\n').find((l) => l.startsWith('data: '));
              if (!line) continue;
              let obj; try { obj = JSON.parse(line.slice(6)); } catch { continue; }
              if (obj.chunk != null) { output += obj.chunk; appendLiveTo(obj.chunk, outEl); }
              if (obj.done) { exitCode = obj.exitCode == null ? 0 : obj.exitCode; done = true; break; }
              if (obj.error) { appendLiveTo('\n[stream error: ' + obj.error + ']', outEl); done = true; break; }
            }
            if (done) break;
          }
          try { reader.cancel(); } catch {}
          return { output, exitCode };
        }
      } catch (e) { /* fall through */ }
    }
    const { res, data, blocked } = await runCloudExecuted(command);
    if (blocked) return { output: data.message || 'Cancelled.', exitCode: 1 };
    if (res.status === 428 && data && data.code === 'approval_required') { noteApprovalQueued(data); return { output: (data.error || 'Waiting for your approval.') + ' Approve it under Veyora → Approvals and it runs once.', exitCode: 1 }; }
    if (!res.ok) return { output: 'Command failed: ' + (data.error || res.status), exitCode: 1 };
    return { output: data.output || '', exitCode: 0 };
  }
  (function wireClickControls() {
    const setSteer = document.getElementById('clickSetSteer');
    if (setSteer) setSteer.addEventListener('click', () => {
      const v = ((document.getElementById('clickSteer') || {}).value || '').trim();
      if (v) { clickSteer = v; const inp = document.getElementById('clickSteer'); if (inp) inp.value = ''; P.toast('Steer set — applies to the next step.', 'done'); }
    });
    const pause = document.getElementById('clickPause');
    if (pause) pause.addEventListener('click', () => toggleClickPause(pause));
    const stop = document.getElementById('clickStop');
    if (stop) stop.addEventListener('click', () => { if (clickController) clickController.abort(); P.toast('Stop requested.', 'stopped'); });
    const mic = document.getElementById('clickMic');
    if (mic) {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { mic.addEventListener('click', () => P.toast('Speech recognition not supported in this browser.', 'warn')); return; }
      mic.addEventListener('click', () => {
        const rec = new SR(); rec.lang = 'en-US'; let said = '';
        rec.onresult = (e) => { said = Array.from(e.results).map((r) => r[0].transcript).join(''); };
        rec.onerror = (e) => P.toast('Mic error: ' + (e.error || 'unknown'), 'warn');
        rec.onend = () => { const ta = document.getElementById('clickInput'); if (ta && said) { ta.value = said; ta.dispatchEvent(new Event('input', { bubbles: true })); } };
        try { rec.start(); } catch (err) { P.toast('Mic unavailable: ' + err.message, 'warn'); }
      });
    }
  })();

  async function runVeyoraComputerUse(task) {
    if (!can('veyora')) return openTiers();
    veyoraController = new AbortController();
    $('#veyoraActivity').innerHTML = '';
    $('#veyoraOutput').innerHTML = ''; delete $('#veyoraOutput').dataset.live;
    $('#veyoraStop').hidden = false;
    if ($('#veyoraPause')) $('#veyoraPause').hidden = false;
    veyoraPaused = false; veyoraPauseResolve = null;
    const sandbox = sandboxMode();
    const modeNote = sandbox
      ? '\n\nExecution: isolated Docker container (separate hostname, no host files, no network by default; opt-in networking available).'
      : '\n\nExecution: host shell (not isolated).';
    addActivity('Veyora Computer Hands', 'Task received. Planning an autonomous command loop.', 'run');
    const plan = ComputerUseCore.computerUsePlan(task) + modeNote;
    addActivity('Plan', plan, 'run');
    if (!await window.veyoraConfirm(plan + '\n\nStart?')) { addActivity('Cancelled', 'Stopped before starting.', 'stopped'); veyoraController = null; $('#veyoraStop').hidden = true; return; }
    const chat = async (o) => P.chat({ model: clickModel(), signal: veyoraController.signal, messages: [
      { role: 'system', content: o.system || '' },
      { role: 'user', content: o.user || '' },
    ]});
    const runCommand = async (command) => {
      if (sandboxMode()) {
        const streamed = await runSandboxStream(command);
        if (streamed) return { output: streamed.output || '', exitCode: streamed.exitCode || 0 };
        const { res, data } = await runSandboxExecuted(command);
        if (!res.ok) return { output: 'Sandbox unavailable: ' + (data.error || res.status), exitCode: 1 };
        return { output: data.output || '', exitCode: 0 };
      }
      const { res, data, blocked } = await runHostExecuted(command);
      if (blocked) return { output: data.message || 'Cancelled.', exitCode: 1 };
      if (!res.ok) return { output: 'Command failed: ' + (data.error || res.status), exitCode: 1 };
      return { output: data.output || '', exitCode: 0 };
    };
    try {
      const result = await ComputerUseCore.runComputerUseLoop({
        chat, runCommand, task,
        maxSteps: 6,
        systemPrompt: COMPUTER_USE_SYSTEM,
        shouldStop: () => !!(veyoraController && veyoraController.signal.aborted),
        getSteer: veyoraGetSteer, consumeSteer: veyoraConsumeSteer, waitIfPaused: veyoraWaitIfPaused,
        onStep: (s) => {
          if (s.phase === 'run') addActivity('Step ' + s.step, 'Running: ' + s.command.split('\n')[0].slice(0, 120));
          else addActivity('Step ' + s.step, (s.output || '').split('\n').slice(0, 6).join('\n'), (s.exitCode === 0 ? 'done' : 'error'));
        },
      });
      if (result.stopped) { addActivity('Stopped', 'Stopped by the user.', 'stopped'); return; }
      if (result.limit) {
        addActivity('Limit', 'Step limit reached.', 'error');
        $('#veyoraOutput').innerHTML = '<div class="answer">' + esc('Reached the step limit without a final answer.\n\n' +
          result.steps.map((h) => 'Step ' + h.step + ':\n$' + h.command + '\n' + String(h.output).slice(0, 800)).join('\n\n')) + '</div>';
        return;
      }
      addActivity('Done', 'Finished.', 'done');
      $('#veyoraOutput').innerHTML = '<div class="answer">' + P.md(result.answer) + '</div>';
      try {
        const agent = await loadVeyoraAgent(currentAgent);
        const entry = '\n\n## ' + new Date().toISOString().slice(0, 10) + ' — veyora computer hands\nTask: ' + task + '\nOutcome: ' + String(result.answer).replace(/\s+/g, ' ').slice(0, 400);
        const newMemory = (agent.memory || '') + entry;
        if (await saveVeyoraAgent('memory', newMemory)) veyoraAgent.memory = newMemory;
      } catch (e) { /* memory optional */ }
    } catch (err) {
      const stopped = err && err.name === 'AbortError';
      addActivity(stopped ? 'Stopped' : 'Error', stopped ? 'Stopped by the user.' : errorText(err), stopped ? 'stopped' : 'error');
      if (!stopped) $('#veyoraOutput').innerHTML = '<div class="answer">' + esc(errorText(err)) + '</div>';
    } finally {
      veyoraController = null;
      $('#veyoraStop').hidden = true;
      if ($('#veyoraPause')) { $('#veyoraPause').hidden = true; $('#veyoraPause').textContent = '\u275a\u275a Pause'; }
      veyoraPaused = false; veyoraPauseResolve = null;
    }
  }

  async function runVeyora() {
    if (!can('veyora')) return openTiers();
    const task = $('#veyoraTask').value.trim();
    if (!task) return P.toast('Describe what Veyora should do.', 'warn');
    const callCmd = parseCallCommand(task);
    if (callCmd) {
      if (callCmd.malformed) return P.toast(callCmd.error || 'Use /call +966501234567 <message>.', 'warn');
      if (!callCmd.to) return P.toast('Enter a phone number in international format, e.g. +966501234567.', 'warn');
      if (!callCmd.message) return P.toast('Add what Veyora should say on the call.', 'warn');
      const result = await placeVeyoraCall({ to: callCmd.to, message: callCmd.message });
      if (result && result.ok) $('#veyoraTask').value = '';
      return;
    }
    const mailCmd = parseMailCommand(task);
    if (mailCmd) {
      if (mailCmd.malformed) return P.toast(mailCmd.error || 'Use /mail name@example.com <subject> | <message>.', 'warn');
      const result = await sendVeyoraMail({ to: mailCmd.to, subject: mailCmd.subject, body: mailCmd.body });
      if (result && result.ok) $('#veyoraTask').value = '';
      return;
    }
    const agentCmd = parseAgentCommand(task);
    if (agentCmd) {
      if (agentCmd.malformed) return P.toast(agentCmd.error || 'Use /agent create Name | persona.', 'warn');
      const result = await createAgentFromTask(agentCmd);
      if (result && result.ok) $('#veyoraTask').value = '';
      return;
    }
    const waCmd = parseWhatsAppCommand(task);
    if (waCmd) {
      if (waCmd.malformed) return P.toast(waCmd.error || 'Use /whatsapp +966501234567 <message>.', 'warn');
      const result = await sendVeyoraWhatsApp({ to: waCmd.to, message: waCmd.message });
      if (result && result.ok) $('#veyoraTask').value = '';
      return;
    }
    if (!useRequest()) return;
    if ($('#veyoraComputerUse') && $('#veyoraComputerUse').checked) { await runVeyoraComputerUse(task); return; }

    stopVeyoraSpeech();
    $('#veyoraActivity').innerHTML = '';
    $('#veyoraOutput').innerHTML = '';
    $('#veyoraStop').hidden = false;
    veyoraController = new AbortController();

    addActivity('Plan', 'Task received. Checking permissions and building a fetch/analyze plan.');
    try {
      if (!$('#veyoraBrowse').checked) throw new Error('Enable the Browse web permission first.');
      if (!$('#veyoraAI').checked) throw new Error('Enable the Use AI model permission first.');

      const steer = veyoraGetSteer(); if (steer) veyoraConsumeSteer();
      const effectiveTask = steer ? task + '\n\nSTEER: ' + steer : task;
      const cloudCmd = $('#veyoraComputer').checked ? extractCloudCommand(effectiveTask) : null;
      let cloudOutput = '';
      if (cloudCmd) {
        addActivity('Computer', `Running a command in the cloud computer: ${cloudCmd.split('\n')[0].slice(0, 80)}`);
        try {
          const streamed = await runCloudStreamed(cloudCmd, $('#veyoraOutput'));
          cloudOutput = streamed.output || '';
          addActivity('Computer', 'Command finished.' + (streamed.exitCode === 0 ? '' : ' (exit ' + streamed.exitCode + ')'), streamed.exitCode === 0 ? 'done' : 'error');
        } catch (err) {
          cloudOutput = `Could not run the command: ${err.message}`;
          addActivity('Computer', cloudOutput, 'error');
        }
      }

      const explicitUrl = task.match(/https?:\/\/[^\s]+/)?.[0];
      let page;
      if (explicitUrl) {
        addActivity('Fetch', 'Downloading page text…');
        page = await P.fetchPage(explicitUrl, veyoraController.signal);
      } else {
        addActivity('Search', 'No URL in the task — searching for it…');
        page = await P.fetchPage(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(task)}`, veyoraController.signal);
        if (!page.text || page.text.length < 300) throw new Error('Search results were empty or unreadable. Include a full URL in the task.');
      }

      addActivity('Fetch', `${page.title || 'Page'} · ${page.text.length.toLocaleString()} characters`, 'done');

      await loadAgents();
      refreshAgentSelect();
      const agent = await loadVeyoraAgent(currentAgent);
      const veyoraSkillsText = await veyoraSkillsPrompt(currentAgent);
      const veyoraSystemPrompt = [
        'You are Veyora, NorthD’s browser agent.',
        (agent.identity || '').trim(),
        (agent.soul || '').trim(),
        'Persistent memory (carry across jobs):',
        trimMemory(agent.memory, 8000) || '(empty)',
        veyoraSkillsText,
        'Answer the task using only the page text. Be concise, cite the URL when useful, and say plainly when the page does not contain the answer.',
      ].filter((s) => s && s.trim()).join('\n\n');
      const answer = await P.chat({
        model: clickModel(),
        signal: veyoraController.signal,
        messages: [
          { role: 'system', content: veyoraSystemPrompt },
          { role: 'user', content: `Task: ${effectiveTask}\n\nPage: ${page.title || page.url}\nURL: ${page.url}\n\n${page.text.slice(0, 40000)}${cloudOutput ? `\n\nCloud computer output:\n${cloudOutput.slice(0, 20000)}` : ''}` },
        ],
      });
      addActivity('Analyze', 'Answer ready.', 'done');
      const entry = `\n\n## ${new Date().toISOString().slice(0, 10)} — job\nTask: ${task}\nOutcome: ${answer.replace(/\s+/g, ' ').slice(0, 400)}`;
      const newMemory = (agent.memory || '') + entry;
      if (await saveVeyoraAgent('memory', newMemory)) { veyoraAgent.memory = newMemory; addActivity('Memory', 'Saved this job to memory.md.', 'done'); }
      let html = `<div class="answer">${P.md(answer)}</div>`;
      if ($('#veyoraPlan').checked) {
        const steps = parsePlan(answer);
        if (steps.length) html = renderPlanChecklist(steps) + html;
      }
      $('#veyoraOutput').innerHTML = html;
    } catch (err) {
      const stopped = err?.name === 'AbortError';
      addActivity(stopped ? 'Stopped' : 'Error', stopped ? 'Stopped by the user.' : errorText(err), stopped ? 'stopped' : 'error');
      if (!stopped) $('#veyoraOutput').innerHTML = `<div class="answer">${esc(errorText(err))}</div>`;
    } finally {
      veyoraController = null;
      $('#veyoraStop').hidden = true;
    }
  }

  function stopVeyora() {
    veyoraController?.abort();
    addActivity('Stop', 'Stop requested.', 'stopped');
  }

  /* ---------- Veyora outgoing calls ---------- */
  let callStatus = { configured: false, from: '', missing: [], checked: false, health: null, problem: null, healthy: false };
  let callVoices = [];
  let callLanguages = [];
  let callHistory = [];
  let callBusy = false;
  let callPollTimer = null;
  let callPollCount = 0;
  const CALL_LIVE = ['queued', 'initiated', 'ringing', 'in-progress'];

  function normalizeCallPhone(value) {
    let s = String(value || '').trim().replace(/[\s().\-\u00a0]+/g, '');
    if (s.startsWith('00')) s = '+' + s.slice(2);
    if (!s.startsWith('+')) return '';
    return /^\+[1-9]\d{7,14}$/.test(s) ? s : '';
  }

  // "/call +966… <message>" or "call +966… say <message>" → {to, message}.
  function parseCallCommand(task) {
    const text = String(task || '').trim();
    let m = text.match(/^\/call(?:\s+([\s\S]*))?$/i);
    if (m) {
      const rest = (m[1] || '').trim();
      const pm = rest.match(/^(\+?\d[\d\s().\-]{6,}\d)\s*([\s\S]*)$/);
      if (!pm) return { malformed: true, error: 'Use /call +966501234567 <what Veyora should say>.' };
      return { to: normalizeCallPhone(pm[1]), rawTo: pm[1], message: pm[2].trim() };
    }
    m = text.match(/^(?:make\s+a\s+|place\s+a\s+|phone\s+)?call\s+(\+?\d[\d\s().\-]{6,}\d)\s*(?:and\s+)?(?:say|saying|tell\s+them|about|to\s+say|:|-|—)?\s*([\s\S]*)$/i);
    if (m && m[2].trim()) {
      return { to: normalizeCallPhone(m[1]), rawTo: m[1], message: m[2].trim() };
    }
    return null;
  }

  // "/whatsapp +966… <message>" or "whatsapp +966… <message>" → {to, message}
  function parseWhatsAppCommand(task) {
    const text = String(task || '').trim();
    let m = text.match(/^\/(?:whatsapp|wa)(?:\s+([\s\S]*))?$/i);
    if (m) {
      const rest = (m[1] || '').trim();
      const pm = rest.match(/^(\+?\d[\d\s().\-]{6,}\d)\s*([\s\S]*)$/);
      if (!pm) return { malformed: true, error: 'Use /whatsapp +966501234567 <message>.' };
      return { to: normalizeCallPhone(pm[1]), rawTo: pm[1], message: pm[2].trim() };
    }
    m = text.match(/^(?:send\s+(?:a\s+)?)?whatsapp(?:\s+message)?\s+(?:to\s+)?(\+?\d[\d\s().\-]{6,}\d)\s*(?:saying|say|about|:|-|—)?\s*([\s\S]*)$/i);
    if (m && m[2].trim()) return { to: normalizeCallPhone(m[1]), rawTo: m[1], message: m[2].trim() };
    return null;
  }
  // Inside the Veyora task box, "create an agent named Tutor that …" or
  // "/agent create Tutor | persona" makes Veyora create a new agent (no model spend).
  function parseAgentCommand(task) {
    const text = String(task || '').trim();
    let m = text.match(/^\/(?:agent|newagent)\s+(?:create|new|make|add)?\s*([\s\S]+)$/i);
    if (m) {
      const spec = parseAgentSpec(m[1]);
      if (!spec || !spec.name) return { malformed: true, error: 'Use /agent create <name> | <persona>.' };
      return spec;
    }
    m = text.match(/^(?:please\s+)?(?:create|make|build|spawn|add|start)\s+(?:me\s+)?(?:(?:a|an|the)\s+)?(?:new\s+)?(?:veyora\s+)?agent\s+(?:(?:called|named)\s+|(?:to\s+be)\s+)?["“']?([^"”'.,:;\n]{1,60}?)(?:["”']?)(?:(?:\s+(?:that|who|which|whose)\b|\s+(?:to\s+be|for|to)\b|\s*[,:—–-]\s*)\s*([\s\S]*))?$/i);
    if (m && m[1] && m[1].trim()) {
      const name = m[1].trim();
      if (/^(?:that|who|which|whose|to|for|it|me|you|us|them|him|her|them)\b/i.test(name)) return null;
      const persona = (m[2] || '').trim();
      const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/g, '') || 'agent';
      return { name, id, persona, description: persona.slice(0, 160) };
    }
    return null;
  }
  // Plain-language Twilio billing / account problem → { title, fix, link, kind, warning }.
  function twilioIssueOf(data) {
    const b = data && (data.billing || (data.health && data.health.issue) || data.problem || data.issue);
    if (!b || typeof b !== 'object') return null;
    return { title: b.title || 'Twilio problem', fix: b.fix || '', link: b.link || '', kind: b.kind || 'billing', warning: b.warning === true };
  }
  function twilioIssueText(issue) {
    if (!issue) return '';
    return `${issue.title}${issue.fix ? ' — ' + issue.fix : ''}`;
  }
  function twilioIssueHtml(issue) {
    if (!issue) return '';
    const link = /^https:\/\//.test(issue.link || '') ? ` <a href="${esc(issue.link)}" target="_blank" rel="noopener">Open Twilio Console</a>` : '';
    return `<strong>${esc(issue.title)}</strong>${issue.fix ? ' — ' + esc(issue.fix) : ''}${link}`;
  }
  function callErrorText(err) {
    const issue = twilioIssueOf(err?.payload || err);
    if (issue) return twilioIssueText(issue);
    if (err?.code === 'calls_not_configured') {
      const miss = Array.isArray(err.payload?.missing) && err.payload.missing.length ? ` Missing: ${err.payload.missing.join(', ')}.` : '';
      return 'Outbound calling is not configured on the server. Add Twilio credentials (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER) to .env and restart.' + miss;
    }
    if (err?.code === 'confirmation_required') return 'Confirm the call before it is placed.';
    if (err?.code === 'approval_required') return err.message || 'Waiting for your approval.';
    if (err?.code === 'invalid_phone') return err.message || 'Enter a phone number in international format, e.g. +966501234567.';
    if (err?.code === 'invalid_message') return err.message || 'What should Veyora say on the call?';
    if (err?.status === 429) return 'Too many calls in a short time. Wait a minute and try again.';
    return err?.message || 'The call could not be placed.';
  }

  function syncCallButton() {
    const btn = $('#veyoraCallBtn');
    if (!btn) return;
    btn.disabled = callBusy || !callStatus.configured || !can('veyora');
    btn.textContent = callBusy ? 'Calling…' : 'Call';
  }

  function renderCallStatus() {
    const stateEl = $('#veyoraCallState'), noteEl = $('#veyoraCallNote'), probEl = $('#veyoraCallProblem');
    const health = callStatus.health || null;
    const issue = callStatus.problem || (health && health.issue) || null;
    const healthy = callStatus.configured && (!issue || issue.warning === true);
    const blocked = Boolean(issue && issue.warning !== true);
    if (stateEl) {
      stateEl.className = 'vx-calls-state' + (healthy ? ' ok' : ' warn');
      stateEl.textContent = !callStatus.checked ? 'Checking…'
        : !callStatus.configured ? 'Twilio needed'
        : blocked ? issue.title
        : (callStatus.from ? `Ready · from ${callStatus.from}` : 'Ready');
    }
    if (noteEl) {
      noteEl.textContent = !callStatus.checked ? ''
        : !callStatus.configured ? `Twilio needed: add ${(callStatus.missing || []).join(', ') || 'TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN'} to the server's .env and restart.`
        : blocked ? (issue.fix || 'Twilio refused this account.')
        : 'Veyora will ask before dialing. Keep the message short and clear.';
    }
    if (probEl) {
      const show = Boolean(issue && callStatus.checked && (callStatus.configured || issue.kind === 'missing'));
      probEl.hidden = !show;
      probEl.className = 'vx-calls-problem' + (issue && issue.warning ? ' is-warning' : '');
      probEl.innerHTML = show ? twilioIssueHtml(issue) : '';
    }
    renderCallVoices();
    syncCallButton();
  }

  // ---- Call sounds: tiny WebAudio cues, no audio files needed ----
  let callAudioCtx = null;
  let callRingTimer = null;
  let callSoundMuted = false;
  try { callSoundMuted = localStorage.getItem('northd.callSound') === 'off'; } catch (e) {}
  function callCtx() {
    if (callSoundMuted) return null;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    try {
      if (!callAudioCtx) callAudioCtx = new Ctor();
      if (callAudioCtx.state === 'suspended') callAudioCtx.resume().catch(() => {});
      return callAudioCtx;
    } catch (e) { return null; }
  }
  function callBeep(freq, startMs, durMs, gainVal, type) {
    const ctx = callCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + (startMs || 0) / 1000;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(gainVal || 0.08, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + (durMs || 180) / 1000);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + (durMs || 180) / 1000 + 0.03);
    } catch (e) { /* sound is optional */ }
  }
  function stopCallRing() {
    if (callRingTimer) { clearInterval(callRingTimer); callRingTimer = null; }
  }
  // kinds: dial (one soft tone), ring (North-American style double ring, repeats), ok, err, end, answer
  function playCallSound(kind) {
    if (callSoundMuted) return;
    if (kind === 'dial') { callBeep(440, 0, 140, 0.06, 'sine'); callBeep(480, 150, 140, 0.06, 'sine'); }
    else if (kind === 'ring') {
      stopCallRing();
      const ringOnce = () => {
        callBeep(440, 0, 380, 0.07, 'sine'); callBeep(480, 0, 380, 0.07, 'sine');
        callBeep(440, 520, 380, 0.07, 'sine'); callBeep(480, 520, 380, 0.07, 'sine');
      };
      ringOnce();
      callRingTimer = setInterval(ringOnce, 3200);
    }
    else if (kind === 'answer') { stopCallRing(); callBeep(660, 0, 120, 0.07, 'sine'); callBeep(880, 130, 160, 0.07, 'sine'); }
    else if (kind === 'ok') { stopCallRing(); callBeep(784, 0, 110, 0.07, 'sine'); callBeep(1046, 120, 180, 0.07, 'sine'); }
    else if (kind === 'err') { stopCallRing(); callBeep(220, 0, 180, 0.08, 'square'); callBeep(180, 200, 240, 0.08, 'square'); }
    else if (kind === 'end') { stopCallRing(); callBeep(480, 0, 140, 0.06, 'sine'); callBeep(330, 150, 220, 0.06, 'sine'); }
  }
  function syncCallSoundButton() {
    const btn = $('#veyoraCallSound');
    if (!btn) return;
    btn.textContent = callSoundMuted ? 'Sounds off' : 'Sounds on';
    btn.setAttribute('aria-pressed', callSoundMuted ? 'false' : 'true');
  }
  // Voices available when the language is "Auto": every catalogue voice, grouped by language.
  function allCallVoices() {
    const out = [];
    for (const l of callLanguages) {
      for (const v of (Array.isArray(l.voices) ? l.voices : [])) out.push({ voice: v, lang: l.code, label: l.native || l.label || l.code });
    }
    return out;
  }
  function callVoiceLabel(v) { return String(v || '').replace(/^Polly\./, '').replace(/^Google\./, 'Google '); }
  function renderCallVoices() {
    const langSel = $('#veyoraCallLang');
    if (langSel && callLanguages.length) {
      const currentLang = langSel.value || 'auto';
      langSel.innerHTML = '<option value="auto">Language · Auto</option>' + callLanguages
        .map((l) => `<option value="${esc(l.code)}">${esc(l.native || l.label || l.code)}</option>`).join('');
      langSel.value = callLanguages.some((l) => l.code === currentLang) ? currentLang : 'auto';
    }
    const sel = $('#veyoraCallVoice');
    if (!sel) return;
    const lang = langSel ? langSel.value : 'auto';
    const entry = lang !== 'auto' ? callLanguages.find((l) => l.code === lang) : null;
    const current = sel.value || 'auto';
    if (entry && Array.isArray(entry.voices) && entry.voices.length) {
      sel.disabled = false;
      sel.innerHTML = `<option value="auto">Voice · Auto (${esc(entry.voice)})</option>` +
        entry.voices.map((v) => `<option value="${esc(v)}">${esc(callVoiceLabel(v))}</option>`).join('');
      sel.value = entry.voices.includes(current) ? current : 'auto';
    } else {
      // Auto language: the voice picker stays usable — picking a voice also picks its language.
      const groups = callLanguages.map((l) => ({ code: l.code, label: l.native || l.label || l.code, voices: Array.isArray(l.voices) ? l.voices : [] })).filter((g) => g.voices.length);
      if (groups.length) {
        sel.disabled = false;
        sel.innerHTML = '<option value="auto">Voice · Auto (match the message)</option>' + groups
          .map((g) => `<optgroup label="${esc(g.label)}">` + g.voices.map((v) => `<option value="${esc(v)}">${esc(callVoiceLabel(v))}</option>`).join('') + '</optgroup>').join('');
        const known = allCallVoices().some((x) => x.voice === current);
        sel.value = known ? current : 'auto';
      } else {
        sel.disabled = true;
        sel.innerHTML = '<option value="auto">Voice · Auto (match the message)</option>';
        sel.value = 'auto';
      }
    }
  }
  // The saved call voice/language of an agent (from /api/veyora/agents).
  function agentCallPrefs(agentId) {
    const meta = agentMeta(agentId || currentAgent || 'veyora');
    return { voice: meta && meta.voice ? meta.voice : '', language: meta && meta.language ? meta.language : '' };
  }
  // Apply the current agent's saved call voice/language to the pickers (used on
  // load and when switching agents). Manual picks afterwards are kept until the
  // agent changes again.
  function applyAgentCallPrefs() {
    const prefs = agentCallPrefs(currentAgent);
    const langSel = $('#veyoraCallLang');
    const voiceSel = $('#veyoraCallVoice');
    if (langSel) {
      const known = prefs.language && callLanguages.some((l) => l.code === prefs.language);
      langSel.value = known ? prefs.language : 'auto';
    }
    renderCallVoices();
    if (voiceSel) {
      const known = prefs.voice && allCallVoices().some((x) => x.voice === prefs.voice);
      if (known) voiceSel.value = prefs.voice;
    }
  }

  function selectedCallVoice() {
    const langSel = $('#veyoraCallLang');
    const lang = langSel ? langSel.value : 'auto';
    const sel = $('#veyoraCallVoice');
    const out = {};
    if (lang && lang !== 'auto') out.language = lang;
    const voice = sel ? sel.value : 'auto';
    if (voice && voice !== 'auto') out.voice = voice;
    return out;
  }

  async function draftCallMessage() {
    if (!can('veyora')) { openTiers(); return; }
    const msgEl = $('#veyoraCallMessage'), noteEl = $('#veyoraCallNote');
    const seed = ((msgEl && msgEl.value) || '').trim() || (($('#veyoraTask') || {}).value || '').trim();
    if (!seed) {
      P.toast('Type what the call is about first, then Draft.', 'warn');
      return;
    }
    const btn = $('#veyoraCallDraft');
    if (btn) { btn.disabled = true; btn.textContent = 'Drafting…'; }
    try {
      const chosen = selectedCallVoice();
      const langEntry = chosen.language ? callLanguages.find((l) => l.code === chosen.language) : null;
      const langRule = langEntry
        ? ` Write the message in ${langEntry.native || langEntry.label || chosen.language}.`
        : ' Match the language of the request.';
      const text = await P.chat({ model: clickModel(), messages: [
        { role: 'system', content: 'You write short spoken messages for an outgoing phone call made by Veyora, an AI assistant. Reply with only the words to say: one to three natural sentences, no stage directions, no quotes, no markdown.' + langRule },
        { role: 'user', content: seed },
      ] });
      const clean = String(text || '').replace(/^["'\s]+|["'\s]+$/g, '').slice(0, 1500);
      if (!clean) throw new Error('Empty draft');
      if (msgEl) { msgEl.value = clean; msgEl.dispatchEvent(new Event('input', { bubbles: true })); }
      if (noteEl) noteEl.textContent = 'Draft ready. Review it, then press Call.';
    } catch (err) {
      P.toast('Could not draft a message: ' + errorText(err), 'warn');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Draft with Veyora'; }
    }
  }

  async function refreshCallStatus(force = false) {
    if (callStatus.checked && !force) { renderCallStatus(); return callStatus; }
    try {
      const res = force ? await fetch('/api/calls/status?refresh=1') : await fetch('/api/calls/status');
      const data = await res.json();
      callStatus = {
        configured: !!data.configured,
        from: data.from || '',
        missing: Array.isArray(data.missing) ? data.missing : [],
        checked: true,
        health: data.health || null,
        problem: data.problem || null,
        healthy: data.healthy !== false,
      };
      callVoices = Array.isArray(data.features?.voices) ? data.features.voices : [];
      callLanguages = Array.isArray(data.features?.languages) ? data.features.languages : [];
    } catch {
      callStatus = { configured: false, from: '', missing: [], checked: true, health: null, problem: null, healthy: false };
    }
    renderCallStatus();
    return callStatus;
  }

  const callStatusSeen = {};
  function noteCallSounds(list) {
    for (const c of (Array.isArray(list) ? list : [])) {
      if (!c || !c.id) continue;
      const prev = callStatusSeen[c.id];
      const now = c.status || '';
      if (prev !== undefined && prev !== now) {
        if (now === 'in-progress' && prev !== 'in-progress') playCallSound('answer');
        else if (['completed', 'busy', 'no-answer', 'failed', 'canceled'].includes(now)) playCallSound(now === 'completed' ? 'end' : 'err');
      }
      callStatusSeen[c.id] = now;
    }
  }
  function renderCallHistory() {
    const box = $('#veyoraCallLog');
    if (!box) return;
    noteCallSounds(callHistory);
    box.innerHTML = callHistory.slice(0, 8).map((c) => {
      const live = c.sid && CALL_LIVE.includes(c.status);
      const stClass = ['completed'].includes(c.status) ? 'ok' : ['failed', 'busy', 'no-answer', 'canceled'].includes(c.status) ? 'err' : '';
      const dur = Number.isFinite(c.duration) && c.duration !== null ? ` · ${c.duration}s` : '';
      return `<div class="vx-call-item">
        <span>${esc(c.toMasked || 'call')} · ${esc(c.messagePreview || '')}${dur}</span>
        <span class="st ${stClass}">${esc(c.status || 'queued')}</span>
        ${live ? `<button type="button" data-call-end="${esc(c.sid)}">End</button>` : ''}
      </div>`;
    }).join('');
    scheduleCallPoll();
  }

  function scheduleCallPoll() {
    const anyLive = callHistory.some((c) => c.sid && CALL_LIVE.includes(c.status));
    if (!anyLive || callPollCount >= 24) { if (callPollTimer) { clearTimeout(callPollTimer); callPollTimer = null; } return; }
    if (callPollTimer) return;
    callPollTimer = setTimeout(async () => {
      callPollTimer = null;
      callPollCount += 1;
      await syncLiveCalls();
    }, 5000);
  }

  async function syncLiveCalls() {
    const live = callHistory.filter((c) => c.sid && CALL_LIVE.includes(c.status)).slice(0, 3);
    for (const c of live) {
      try {
        const res = await fetch('/api/calls/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sid: c.sid }) });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.call) {
          const idx = callHistory.findIndex((x) => x.id === data.call.id);
          if (idx >= 0) callHistory[idx] = data.call;
        }
      } catch { /* keep the last known status */ }
    }
    renderCallHistory();
  }

  async function refreshCallHistory() {
    try {
      const res = await fetch('/api/calls');
      if (res.ok) { const data = await res.json(); callHistory = Array.isArray(data.calls) ? data.calls : []; }
    } catch { /* history is optional */ }
    renderCallHistory();
  }

  async function clearCallHistory() {
    try {
      const res = await fetch('/api/calls/clear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (!res.ok) throw new Error('Could not clear history.');
      callHistory = [];
      callPollCount = 0;
      renderCallHistory();
      if ($('#veyoraCallNote')) $('#veyoraCallNote').textContent = 'Call history cleared.';
      P.toast('Call history cleared.', 'ok');
    } catch (err) { P.toast(err.message || 'Could not clear history.', 'error'); }
  }

  async function placeVeyoraCall({ to, message, agent, voice, language } = {}) {
    if (!can('veyora')) { openTiers(); return { ok: false }; }
    const phone = normalizeCallPhone(to);
    const text = String(message || '').trim();
    if (!phone) {
      const err = 'Enter a phone number in international format, e.g. +966501234567.';
      if ($('#veyoraCallNote')) $('#veyoraCallNote').textContent = err;
      P.toast(err, 'warn');
      return { ok: false, error: err };
    }
    if (!text) {
      const err = 'What should Veyora say on the call?';
      if ($('#veyoraCallNote')) $('#veyoraCallNote').textContent = err;
      P.toast(err, 'warn');
      return { ok: false, error: err };
    }
    if (text.length > 1500) {
      const err = 'Keep the spoken message under 1500 characters.';
      P.toast(err, 'warn');
      return { ok: false, error: err };
    }
    await refreshCallStatus();
    if (!callStatus.configured) {
      const err = callErrorText({ code: 'calls_not_configured', payload: { missing: callStatus.missing } });
      if ($('#veyoraCallNote')) $('#veyoraCallNote').textContent = err;
      P.toast('Outbound calling is not configured on the server.', 'warn');
      return { ok: false, error: err };
    }
    const voiceOpts = selectedCallVoice();
    const payload = {
      to: phone, message: text, agent: agent || currentAgent || 'veyora',
      voice: voice || voiceOpts.voice, language: language || voiceOpts.language,
    };
    let preview;
    try {
      const res = await fetch('/api/calls', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, preview: true }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(data.error || 'Call preview failed.'), { code: data.code, status: res.status, payload: data });
      preview = data.plan || {};
    } catch (err) {
      const msg = callErrorText(err);
      if ($('#veyoraCallNote')) $('#veyoraCallNote').textContent = msg;
      P.toast(msg, 'error');
      return { ok: false, error: msg };
    }
    const summary = [
      'Place an outgoing phone call?',
      '',
      `To: ${phone}`,
      `From: ${preview.fromMasked || callStatus.from || 'Twilio number'}`,
      `Voice: ${preview.voice || 'Polly.Joanna'} (${preview.language || 'en-US'}${preview.languageLabel ? ' · ' + preview.languageLabel : ''})`,
      `Veyora will say: "${text}"`,
      '',
      'This dials a real phone number.',
    ].join('\n');
    const confirmed = typeof window.veyoraConfirm === 'function'
      ? await window.veyoraConfirm(summary)
      : window.confirm(summary);
    if (!confirmed) return { ok: false, cancelled: true };
    callBusy = true; syncCallButton();
    playCallSound('dial');
    try {
      const res = await fetch('/api/calls', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, confirm: true }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(data.error || 'Call failed.'), { code: data.code, status: res.status, payload: data });
      const call = data.call || {};
      callPollCount = 0;
      if (call.status && ['queued', 'initiated', 'ringing'].includes(call.status)) playCallSound('ring');
      else playCallSound('ok');
      addActivity('Call', `Placed a call to ${call.toMasked || phone} · ${call.status || 'queued'}`, 'done');
      P.toast('Call placed.', 'ok');
      if ($('#veyoraCallNote')) $('#veyoraCallNote').textContent = `Call ${call.status || 'queued'} · ${call.toMasked || phone}`;
      await refreshCallHistory();
      return { ok: true, call };
    } catch (err) {
      if (err && err.code === 'approval_required') {
        const queued = noteApprovalQueued(err.payload || { code: 'approval_required', error: err.message, approval: err.payload && err.payload.approval });
        if ($('#veyoraCallNote')) $('#veyoraCallNote').textContent = queued.error;
        return queued;
      }
      const msg = callErrorText(err);
      playCallSound('err');
      addActivity('Call', msg, 'error');
      if ($('#veyoraCallNote')) $('#veyoraCallNote').textContent = msg;
      P.toast(msg, 'error');
      return { ok: false, error: msg };
    } finally {
      callBusy = false; syncCallButton();
    }
  }

  async function endVeyoraCall(sid) {
    if (!sid) return;
    try {
      const res = await fetch('/api/calls/end', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sid }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not end the call.');
      playCallSound('end');
      P.toast('Call ended.', 'ok');
    } catch (err) { P.toast(err.message || 'Could not end the call.', 'error'); }
    await refreshCallHistory();
  }

  function initVeyoraCalls() {
    const btn = $('#veyoraCallBtn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const to = ($('#veyoraCallTo') || {}).value || '';
      const message = ($('#veyoraCallMessage') || {}).value || '';
      placeVeyoraCall({ to, message }).then((r) => {
        if (r && r.ok) { if ($('#veyoraCallTo')) $('#veyoraCallTo').value = ''; if ($('#veyoraCallMessage')) $('#veyoraCallMessage').value = ''; }
      });
    });
    const toEl = $('#veyoraCallTo');
    if (toEl) toEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); btn.click(); } });
    const msgEl = $('#veyoraCallMessage');
    if (msgEl) msgEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); btn.click(); } });
    const logEl = $('#veyoraCallLog');
    if (logEl) logEl.addEventListener('click', (e) => {
      const end = e.target.closest('[data-call-end]');
      if (end) endVeyoraCall(end.dataset.callEnd);
    });
    const draftBtn = $('#veyoraCallDraft');
    if (draftBtn) draftBtn.addEventListener('click', draftCallMessage);
    const langEl = $('#veyoraCallLang');
    if (langEl) langEl.addEventListener('change', renderCallVoices);
    const refreshBtn = $('#veyoraCallRefresh');
    if (refreshBtn) refreshBtn.addEventListener('click', async () => { await syncLiveCalls(); await refreshCallHistory(); });
    const clearBtn = $('#veyoraCallClear');
    if (clearBtn) clearBtn.addEventListener('click', clearCallHistory);
    const soundBtn = $('#veyoraCallSound');
    if (soundBtn) { syncCallSoundButton(); soundBtn.addEventListener('click', () => {
      callSoundMuted = !callSoundMuted;
      try { localStorage.setItem('northd.callSound', callSoundMuted ? 'off' : 'on'); } catch (e) {}
      if (callSoundMuted) stopCallRing(); else playCallSound('ok');
      syncCallSoundButton();
    }); }
    refreshCallStatus().then(() => applyAgentCallPrefs());
    refreshCallHistory();
  }

  /* ---------- Real phone numbers + WhatsApp ---------- */
  let numbersState = { configured: false, missing: [], owned: [], checked: false, whatsapp: { configured: false }, health: null };
  async function refreshNumbersStatus(force = false) {
    if (numbersState.checked && !force) { renderNumbers(); return numbersState; }
    try {
      const res = force ? await fetch('/api/calls/numbers?refresh=1') : await fetch('/api/calls/numbers');
      const data = await res.json().catch(() => ({}));
      numbersState = { configured: !!data.configured, missing: Array.isArray(data.missing) ? data.missing : [], owned: Array.isArray(data.owned) ? data.owned : [], checked: true, whatsapp: data.whatsapp || { configured: false }, health: data.health || null };
    } catch { numbersState = { configured: false, missing: [], owned: [], checked: true, whatsapp: { configured: false }, health: null }; }
    renderNumbers();
    return numbersState;
  }
  function renderNumbers() {
    const stateEl = $('#veyoraNumState'), noteEl = $('#veyoraNumNote'), ownedEl = $('#veyoraNumOwned'), searchBtn = $('#veyoraNumSearch'), healthEl = $('#veyoraNumHealth');
    const health = numbersState.health || null;
    const issue = (health && health.issue) || (numbersState.checked && !numbersState.configured ? { kind: 'missing', title: 'Twilio needed', fix: `Add ${(numbersState.missing || []).join(', ') || 'TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN'} to the server's .env and restart.` } : null);
    const blocked = Boolean(issue && issue.warning !== true);
    const usable = numbersState.configured && !blocked;
    if (stateEl) {
      stateEl.className = 'vx-num-state' + (numbersState.owned.length && usable ? ' ok' : numbersState.checked ? ' warn' : '');
      stateEl.textContent = !numbersState.checked ? 'Checking…'
        : blocked ? issue.title
        : numbersState.owned.length ? numbersState.owned[0].number
        : numbersState.configured ? 'None yet' : 'Twilio needed';
    }
    if (noteEl) {
      noteEl.textContent = !numbersState.checked ? 'Checking your Twilio account…'
        : blocked ? (issue.fix || 'Twilio refused this account.')
        : numbersState.owned.length ? 'Your number is Veyora’s caller ID for calls.'
        : 'Search below and buy a real number for Veyora to call from.';
    }
    if (healthEl) {
      const show = Boolean(issue && numbersState.checked);
      healthEl.hidden = !show;
      healthEl.className = 'vx-num-health' + (issue && issue.warning ? ' is-warning' : '');
      healthEl.innerHTML = show ? twilioIssueHtml(issue) : '';
    }
    if (searchBtn) searchBtn.disabled = !usable;
    if (ownedEl) ownedEl.innerHTML = numbersState.owned.map((n) => `<div class="vx-num-item"><span>${esc(n.number)}</span><span class="loc">${esc([n.locality, n.region, n.country].filter(Boolean).join(', '))}</span><button type="button" class="btn btn-sm" data-num-release="${esc(n.sid)}">Release</button></div>`).join('');
  }
  async function searchVeyoraNumbers() {
    const listEl = $('#veyoraNumList'); if (!listEl) return;
    await refreshNumbersStatus();
    if (!numbersState.configured) { const iss = numbersState.health && numbersState.health.issue; P.toast(iss ? twilioIssueText(iss) : 'Twilio needed: add TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN on the server to buy a real number.', 'warn'); return; }
    const blockedIssue = numbersState.health && numbersState.health.issue && numbersState.health.issue.warning !== true ? numbersState.health.issue : null;
    if (blockedIssue) { P.toast(twilioIssueText(blockedIssue), 'warn'); return; }
    const country = ($('#veyoraNumCountry') || {}).value || 'US';
    const areaCode = (($('#veyoraNumArea') || {}).value || '').trim();
    listEl.innerHTML = '<div class="vx-num-empty">Searching…</div>';
    try {
      const res = await fetch('/api/calls/numbers/search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ country, areaCode }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        const iss = twilioIssueOf(data);
        listEl.innerHTML = `<div class="vx-num-empty">${esc(iss ? twilioIssueText(iss) : (data.error || 'Search failed.'))}${iss && iss.link ? ` <a href="${esc(iss.link)}" target="_blank" rel="noopener">Open Twilio Console</a>` : ''}</div>`;
        if (iss) { P.toast(twilioIssueText(iss), 'warn'); refreshNumbersStatus(true); }
        return;
      }
      if (!data.numbers || !data.numbers.length) { listEl.innerHTML = '<div class="vx-num-empty">No numbers available there. Try another country or clear the area code.</div>'; return; }
      listEl.innerHTML = data.numbers.map((n) => `<div class="vx-num-item"><span>${esc(n.number)}</span><span class="loc">${esc([n.locality, n.region].filter(Boolean).join(', '))}</span><button type="button" class="btn btn-sm btn-primary" data-num-buy="${esc(n.number)}">Buy</button></div>`).join('');
    } catch (err) { listEl.innerHTML = `<div class="vx-num-empty">${esc(err.message || 'Search failed.')}</div>`; }
  }
  async function buyVeyoraNumber(number) {
    if (!number) return;
    const summary = `Buy ${number} for Veyora?\n\nTwilio bills your account a monthly fee for this number, plus usage. It becomes Veyora's caller ID for calls.`;
    const ok = typeof window.veyoraConfirm === 'function' ? await window.veyoraConfirm(summary, 'Buy number') : window.confirm(summary);
    if (!ok) return;
    try {
      const res = await fetch('/api/calls/numbers/buy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ number, confirm: true }) });
      const data = await res.json().catch(() => ({}));
      if (data.code === 'approval_required') { noteApprovalQueued(data); return; }
      if (!res.ok || !data.ok) {
        const iss = twilioIssueOf(data);
        P.toast(iss ? twilioIssueText(iss) : (data.error || 'Could not buy the number.'), 'error');
        if (iss) { const listEl = $('#veyoraNumList'); if (listEl) listEl.innerHTML = `<div class="vx-num-empty">${esc(twilioIssueText(iss))}</div>`; await refreshNumbersStatus(true); await refreshCallStatus(true); }
        return;
      }
      P.toast(`Bought ${data.number.number} — Veyora can call from it now.`, 'ok');
      const listEl = $('#veyoraNumList'); if (listEl) listEl.innerHTML = '';
      await refreshNumbersStatus(true); await refreshCallStatus(true);
    } catch (err) { P.toast(err.message || 'Could not buy the number.', 'error'); }
  }
  async function releaseVeyoraNumber(sid) {
    if (!sid) return;
    const summary = `Release this number?\n\nIt stops billing immediately and can't be recovered from here.`;
    const ok = typeof window.veyoraConfirm === 'function' ? await window.veyoraConfirm(summary, 'Release number') : window.confirm(summary);
    if (!ok) return;
    try {
      const res = await fetch('/api/calls/numbers/release', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sid, confirm: true }) });
      const data = await res.json().catch(() => ({}));
      if (data.code === 'approval_required') { noteApprovalQueued(data); return; }
      if (!res.ok || !data.ok) { const iss = twilioIssueOf(data); P.toast(iss ? twilioIssueText(iss) : (data.error || 'Could not release the number.'), 'error'); return; }
      P.toast('Number released.', 'ok');
      await refreshNumbersStatus(true); await refreshCallStatus(true);
    } catch (err) { P.toast(err.message || 'Could not release the number.', 'error'); }
  }
  // WhatsApp: wa.me link (no API needed) or Cloud API send when configured. Always confirms first.
  async function sendVeyoraWhatsApp({ to, message } = {}) {
    if (!can('veyora')) { openTiers(); return { ok: false }; }
    const phone = normalizeCallPhone(to);
    const text = String(message || '').trim();
    const note = $('#veyoraWhatsAppNote');
    if (!phone) { const err = 'Enter a phone number in international format, e.g. +966501234567.'; P.toast(err, 'warn'); return { ok: false, error: err }; }
    if (!text) { const err = 'Write the WhatsApp message first.'; P.toast(err, 'warn'); return { ok: false, error: err }; }
    if (text.length > 1500) { const err = 'Keep the WhatsApp message under 1500 characters.'; P.toast(err, 'warn'); return { ok: false, error: err }; }
    let preview;
    try {
      const res = await fetch('/api/whatsapp/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: phone, message: text }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not prepare the WhatsApp message.');
      preview = data;
    } catch (err) { const msg = err.message || 'Could not prepare the WhatsApp message.'; if (note) note.textContent = msg; P.toast(msg, 'error'); return { ok: false, error: msg }; }
    const summary = [
      'Send a WhatsApp message?',
      '',
      `To: ${preview.to || phone}`,
      `Message: "${text}"`,
      '',
      preview.apiConfigured ? 'Veyora sends it through the WhatsApp Cloud API.' : 'WhatsApp opens with the message ready — tap send there.',
    ].join('\n');
    const confirmed = typeof window.veyoraConfirm === 'function' ? await window.veyoraConfirm(summary, preview.apiConfigured ? 'Send on WhatsApp' : 'Open WhatsApp') : window.confirm(summary);
    if (!confirmed) return { ok: false, cancelled: true };
    if (preview.apiConfigured) {
      try {
        const res = await fetch('/api/whatsapp/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: phone, message: text, confirm: true }) });
        const data = await res.json().catch(() => ({}));
        if (res.status === 428 && data.code === 'approval_required') {
          if (note) note.textContent = data.error || 'Waiting for your approval.';
          return noteApprovalQueued(data);
        }
        if (res.ok && data.ok) {
          addActivity('WhatsApp', `Sent to ${data.toMasked || preview.toMasked || phone}`, 'done');
          if (note) note.textContent = `Sent on WhatsApp · ${data.toMasked || preview.toMasked || phone}`;
          P.toast('WhatsApp message sent.', 'ok');
          return { ok: true, sent: true, link: data.link };
        }
      } catch (e) { /* fall back to the wa.me link */ }
    }
    const link = preview.link;
    try { if (typeof window !== 'undefined' && window.open) window.open(link, '_blank', 'noopener'); } catch (e) {}
    addActivity('WhatsApp', `Opened WhatsApp for ${preview.toMasked || phone} — tap send there.`, 'done');
    if (note) note.textContent = `Opened WhatsApp · ${preview.toMasked || phone}`;
    P.toast('WhatsApp opened with the message ready.', 'ok');
    return { ok: true, link };
  }
  function initVeyoraNumbers() {
    const searchBtn = $('#veyoraNumSearch'); if (!searchBtn) return;
    searchBtn.addEventListener('click', searchVeyoraNumbers);
    const details = $('#veyoraNumbers');
    if (details) details.addEventListener('toggle', () => { if (details.open) { refreshNumbersStatus(true); refreshCallStatus(true); } });
    const listEl = $('#veyoraNumList');
    if (listEl) listEl.addEventListener('click', (e) => { const b = e.target.closest('[data-num-buy]'); if (b) buyVeyoraNumber(b.dataset.numBuy); });
    const ownedEl = $('#veyoraNumOwned');
    if (ownedEl) ownedEl.addEventListener('click', (e) => { const b = e.target.closest('[data-num-release]'); if (b) releaseVeyoraNumber(b.dataset.numRelease); });
    const waBtn = $('#veyoraWhatsAppBtn');
    if (waBtn) waBtn.addEventListener('click', () => {
      const to = ($('#veyoraCallTo') || {}).value || '';
      const message = ($('#veyoraCallMessage') || {}).value || '';
      sendVeyoraWhatsApp({ to, message }).then((r) => { if (r && r.ok && r.sent) { if ($('#veyoraCallTo')) $('#veyoraCallTo').value = ''; if ($('#veyoraCallMessage')) $('#veyoraCallMessage').value = ''; } });
    });
    refreshNumbersStatus();
  }

  /* ---------- Veyora Mail: email on NorthD's own domain (never gmail/hotmail) ---------- */
  let mailStatus = { configured: false, address: '', domain: '', missing: [], checked: false, domainError: null };
  let mailHistory = { sent: [], inbox: [] };
  let mailBusy = false;
  const MAIL_CONSUMER = /^(gmail|googlemail|hotmail|outlook|live|msn|yahoo|ymail|icloud|me|mac|aol|proton|protonmail|pm|tutanota|tuta|hey|fastmail|gmx|mail|zoho|yandex|mail\.ru)\./i;

  function normalizeMailAddress(value) {
    const s = String(value || '').trim();
    if (!s || /[\r\n]/.test(s)) return '';
    return /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/.test(s) ? s : '';
  }

  // "email name@example.com subject | body" → {to, subject, body}
  function parseMailCommand(task) {
    const text = String(task || '').trim();
    let m = text.match(/^(?:\/mail|\/email|\/send)\s+([\s\S]*)$/i);
    if (m) {
      const rest = m[1].trim();
      const em = rest.match(/^(\S+@\S+)\s*([\s\S]*)$/);
      if (!em) return { malformed: true, error: 'Use /mail name@example.com <subject> | <message>.' };
      const tail = em[2].trim();
      const pipe = tail.split('|');
      const subject = (pipe[0] || '').trim();
      const body = pipe.slice(1).join('|').trim();
      if (!subject || !body) return { malformed: true, error: 'Use /mail name@example.com <subject> | <message>.' };
      return { to: em[1], subject, body };
    }
    m = text.match(/^(?:send\s+an?\s+email|email|mail)\s+(?:to\s+)?(\S+@\S+)\s*(?:about|with subject|subject)?\s*[:|-]?\s*([\s\S]*)$/i);
    if (m && m[2].trim()) {
      const tail = m[2].trim();
      if (tail.includes('|')) {
        const pipe = tail.split('|');
        return { to: m[1], subject: pipe[0].trim() || 'Message from Veyora', body: pipe.slice(1).join('|').trim() };
      }
      return { to: m[1], subject: tail.split('\n')[0].slice(0, 80), body: tail };
    }
    return null;
  }

  function mailErrorText(err) {
    if (err?.code === 'mail_not_configured') {
      if (err.payload?.domainError === 'consumer_domain') {
        return 'Veyora Mail needs its own domain. Gmail.com, Hotmail.com and other consumer mailboxes are not allowed — set NORTHD_MAIL_DOMAIN to a domain you own.';
      }
      const miss = Array.isArray(err.payload?.missing) && err.payload.missing.length ? ` Missing: ${err.payload.missing.join(', ')}.` : '';
      return 'Veyora Mail is not configured on the server. Add a domain and an email provider (RESEND_API_KEY, or SMTP_HOST/SMTP_USER/SMTP_PASS) to .env and restart.' + miss;
    }
    if (err?.code === 'confirmation_required') return 'Confirm the email before it is sent.';
    if (err?.code === 'invalid_to') return err.message || 'Enter a valid recipient email address.';
    if (err?.code === 'invalid_subject') return err.message || 'Add a subject line.';
    if (err?.code === 'invalid_body') return err.message || 'Write the email body first.';
    if (err?.status === 429) return 'Too many emails in a short time. Wait a minute and try again.';
    return err?.message || 'The email could not be sent.';
  }

  function syncMailButton() {
    const btn = $('#veyoraMailSend');
    if (!btn) return;
    btn.disabled = mailBusy || !mailStatus.configured || !can('veyora');
    btn.textContent = mailBusy ? 'Sending…' : 'Send';
  }

  function renderMailStatus() {
    const stateEl = $('#veyoraMailState'), noteEl = $('#veyoraMailNote'), fromEl = $('#veyoraMailFrom');
    if (fromEl) fromEl.textContent = mailStatus.address || (mailStatus.domain ? `@${mailStatus.domain}` : '');
    if (stateEl) {
      stateEl.className = 'vx-calls-state' + (mailStatus.configured ? ' ok' : ' warn');
      stateEl.textContent = mailStatus.configured
        ? `Ready · ${mailStatus.address}`
        : (mailStatus.domainError === 'consumer_domain' ? 'Needs its own domain' : (mailStatus.checked ? 'Not configured' : 'Checking…'));
    }
    if (noteEl && !noteEl.dataset.keep) {
      noteEl.textContent = mailStatus.configured
        ? 'Veyora sends from its own domain and asks before sending. Gmail and Hotmail addresses are not used.'
        : (mailStatus.checked
          ? (mailStatus.domainError === 'consumer_domain'
            ? 'Veyora Mail needs its own domain. Gmail.com, Hotmail.com and other consumer mailboxes are not allowed — set NORTHD_MAIL_DOMAIN to a domain you own.'
            : `Add ${(mailStatus.missing || []).join(', ') || 'a domain and email provider'} on the server to enable real email.`)
          : '');
    }
    syncMailButton();
  }

  function renderMailHistory() {
    const box = $('#veyoraMailLog');
    if (!box) return;
    const rows = [];
    (mailHistory.sent || []).slice(0, 6).forEach((m) => rows.push(`<div class="vx-mail-item"><span>→ ${esc((m.to || []).join(', '))} · ${esc(m.subject || '')}</span><span class="st ok">sent</span></div>`));
    (mailHistory.inbox || []).slice(0, 6).forEach((m) => rows.push(`<div class="vx-mail-item"><span>← ${esc(m.from || '')} · ${esc(m.subject || '')}</span><span class="st">received</span></div>`));
    box.innerHTML = rows.join('');
  }

  async function refreshMailStatus(force = false) {
    if (mailStatus.checked && !force) { renderMailStatus(); return mailStatus; }
    try {
      const res = await fetch('/api/mail/status');
      const data = await res.json();
      mailStatus = {
        configured: !!data.configured,
        address: data.address || '',
        domain: data.domain || '',
        missing: Array.isArray(data.missing) ? data.missing : [],
        domainError: data.domainError || null,
        checked: true,
      };
    } catch {
      mailStatus = { configured: false, address: '', domain: '', missing: [], domainError: null, checked: true };
    }
    renderMailStatus();
    return mailStatus;
  }

  async function refreshMailHistory() {
    try {
      const res = await fetch('/api/mail');
      if (res.ok) {
        const data = await res.json();
        mailHistory = { sent: Array.isArray(data.sent) ? data.sent : [], inbox: Array.isArray(data.inbox) ? data.inbox : [] };
      }
    } catch { /* history is optional */ }
    renderMailHistory();
  }

  async function clearMailHistory() {
    try {
      const res = await fetch('/api/mail/clear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (!res.ok) throw new Error('Could not clear mail history.');
      mailHistory = { sent: [], inbox: [] };
      renderMailHistory();
      P.toast('Mail history cleared.', 'ok');
    } catch (err) { P.toast(err.message || 'Could not clear mail history.', 'error'); }
  }

  async function draftMailMessage() {
    if (!can('veyora')) { openTiers(); return; }
    const bodyEl = $('#veyoraMailBody'), subjectEl = $('#veyoraMailSubject'), noteEl = $('#veyoraMailNote');
    const seed = ((bodyEl && bodyEl.value) || '').trim() || (($('#veyoraTask') || {}).value || '').trim();
    if (!seed) { P.toast('Type what the email is about first, then Draft.', 'warn'); return; }
    const btn = $('#veyoraMailDraft');
    if (btn) { btn.disabled = true; btn.textContent = 'Drafting…'; }
    try {
      const raw = await P.chat({ model: clickModel(), messages: [
        { role: 'system', content: 'You write short, clear emails for Veyora, an AI assistant. Reply with JSON only: {"subject":"...","body":"..."} — plain text body, 2 to 5 sentences, no markdown, no quotes around the JSON. Write in the language of the request.' },
        { role: 'user', content: seed },
      ] });
      let parsed = null;
      try { parsed = JSON.parse(String(raw || '').replace(/^```(?:json)?\s*|\s*```$/g, '').trim()); } catch { parsed = null; }
      const body = parsed && typeof parsed.body === 'string' ? parsed.body.trim() : String(raw || '').trim();
      const subject = parsed && typeof parsed.subject === 'string' ? parsed.subject.trim().slice(0, 200) : (subjectEl && subjectEl.value.trim()) || seed.split('\n')[0].slice(0, 80);
      if (!body) throw new Error('Empty draft');
      if (bodyEl) { bodyEl.value = body; bodyEl.dispatchEvent(new Event('input', { bubbles: true })); }
      if (subjectEl && !subjectEl.value.trim()) { subjectEl.value = subject; subjectEl.dispatchEvent(new Event('input', { bubbles: true })); }
      if (noteEl) { delete noteEl.dataset.keep; noteEl.textContent = 'Draft ready. Review it, then press Send.'; }
    } catch (err) {
      P.toast('Could not draft an email: ' + errorText(err), 'warn');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Draft with Veyora'; }
    }
  }

  async function sendVeyoraMail({ to, subject, body, agent } = {}) {
    if (!can('veyora')) { openTiers(); return { ok: false }; }
    const addr = normalizeMailAddress(to);
    const subj = String(subject || '').replace(/[\r\n]+/g, ' ').trim();
    const text = String(body || '').trim();
    const noteEl = $('#veyoraMailNote');
    const fail = (msg, toast = 'warn') => {
      if (noteEl) { delete noteEl.dataset.keep; noteEl.textContent = msg; }
      P.toast(msg, toast);
      return { ok: false, error: msg };
    };
    if (!addr) return fail('Enter a valid recipient email address, e.g. name@example.com.');
    if (!subj) return fail('Add a subject line.');
    if (!text) return fail('Write the email body first.');
    if (text.length > 20000) return fail('Keep the email under 20,000 characters.');
    await refreshMailStatus();
    if (!mailStatus.configured) {
      const msg = mailErrorText({ code: 'mail_not_configured', payload: { missing: mailStatus.missing, domainError: mailStatus.domainError } });
      return fail(msg, 'error');
    }
    const payload = { to: addr, subject: subj, body: text, agent: agent || currentAgent || 'veyora' };
    let preview;
    try {
      const res = await fetch('/api/mail', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, preview: true }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(data.error || 'Email preview failed.'), { code: data.code, status: res.status, payload: data });
      preview = data.plan || {};
    } catch (err) {
      const msg = mailErrorText(err);
      return fail(msg, 'error');
    }
    const fromShown = preview.fromHeader || preview.from || mailStatus.address;
    const summary = [
      'Send this email?',
      '',
      `From: ${fromShown}`,
      `To: ${addr}`,
      `Subject: ${subj}`,
      '',
      text.length > 800 ? text.slice(0, 800) + '…' : text,
      '',
      "This sends a real email from Veyora's own domain.",
    ].join('\n');
    const confirmed = typeof window.veyoraConfirm === 'function' ? await window.veyoraConfirm(summary, 'Send email') : window.confirm(summary);
    if (!confirmed) return { ok: false, cancelled: true };
    mailBusy = true; syncMailButton();
    try {
      const res = await fetch('/api/mail', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, confirm: true }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(data.error || 'Email failed.'), { code: data.code, status: res.status, payload: data });
      addActivity('Mail', `Sent to ${addr} · ${subj}`, 'done');
      P.toast('Email sent.', 'ok');
      if (noteEl) { delete noteEl.dataset.keep; noteEl.textContent = `Sent to ${addr} from ${data.message?.from || preview.from || mailStatus.address}`; }
      await refreshMailHistory();
      return { ok: true, message: data.message };
    } catch (err) {
      if (err && err.code === 'approval_required') {
        const queued = noteApprovalQueued(err.payload || { code: 'approval_required', error: err.message, approval: err.payload && err.payload.approval });
        if (noteEl) { delete noteEl.dataset.keep; noteEl.textContent = queued.error; }
        return { ok: false, pending: true, error: queued.error, approval: queued.approval };
      }
      const msg = mailErrorText(err);
      addActivity('Mail', msg, 'error');
      return fail(msg, 'error');
    } finally {
      mailBusy = false; syncMailButton();
    }
  }

  function initVeyoraMail() {
    const sendBtn = $('#veyoraMailSend');
    if (!sendBtn) return;
    sendBtn.addEventListener('click', () => {
      const to = ($('#veyoraMailTo') || {}).value || '';
      const subject = ($('#veyoraMailSubject') || {}).value || '';
      const body = ($('#veyoraMailBody') || {}).value || '';
      sendVeyoraMail({ to, subject, body }).then((r) => {
        if (r && r.ok) {
          if ($('#veyoraMailTo')) $('#veyoraMailTo').value = '';
          if ($('#veyoraMailSubject')) $('#veyoraMailSubject').value = '';
          if ($('#veyoraMailBody')) $('#veyoraMailBody').value = '';
        }
      });
    });
    const draftBtn = $('#veyoraMailDraft');
    if (draftBtn) draftBtn.addEventListener('click', draftMailMessage);
    const refreshBtn = $('#veyoraMailRefresh');
    if (refreshBtn) refreshBtn.addEventListener('click', async () => { await refreshMailStatus(true); await refreshMailHistory(); });
    const clearBtn = $('#veyoraMailClear');
    if (clearBtn) clearBtn.addEventListener('click', clearMailHistory);
    refreshMailStatus();
    refreshMailHistory();
  }

  /* ---------- Veyora multi-agent: roster, each with identity/soul/memory ---------- */
  let agents = [{ id: 'veyora', name: 'Veyora', default: true }];
  let currentAgent = 'veyora';
  let veyoraAgent = { id: 'veyora', name: 'Veyora', identity: '', soul: '', memory: '' };
  async function loadAgents() {
    try { const r = await fetch('/api/veyora/agents'); if (r.ok) { const list = await r.json(); if (Array.isArray(list) && list.length) agents = list; } } catch (e) {}
    if (!agents.some((x) => x.id === 'veyora')) agents.unshift({ id: 'veyora', name: 'Veyora', default: true });
    try {
      // Legacy key from before the rename: read it when the new key is empty,
      // and map the old default agent id 'veyra' onto the new 'veyora'.
      const savedRaw = localStorage.getItem('northd.veyoraAgent') || localStorage.getItem('northd.veyraAgent');
      const saved = savedRaw === 'veyra' ? 'veyora' : savedRaw;
      if (saved && agents.some((x) => x.id === saved)) currentAgent = saved;
      else if (!agents.some((x) => x.id === currentAgent)) currentAgent = 'veyora';
    } catch (e) {}
    return agents;
  }
  function agentMeta(id) { return agents.find((x) => x.id === id) || { id, name: id }; }
  async function refreshVeyoraAgents(id) {
    await loadAgents();
    if (id && agents.some((x) => x.id === id)) { currentAgent = id; await loadVeyoraAgent(id); }
    await refreshAgentSelect();
  }
  // Veyora creating an agent on the user's behalf (from the task box or a command).
  async function createAgentFromTask(spec) {
    if (!spec || !spec.name) { P.toast('Give the agent a name.', 'warn'); return { ok: false }; }
    try {
      const r = await fetch('/api/veyora/agents', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: spec.name, description: spec.description || '', persona: spec.persona || '', creator: 'veyora' }) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.ok) { P.toast(data.error === 'exists' ? 'An agent with that id already exists.' : (data.error || 'Could not create agent.'), 'error'); return { ok: false, error: data.error }; }
      await refreshVeyoraAgents(data.id);
      const a = data.agent || {};
      P.toast(`Veyora created the agent “${a.name || spec.name}” — it's selected now.`, 'ok');
      return { ok: true, id: data.id, agent: a };
    } catch (e) { P.toast('Could not create the agent.', 'error'); return { ok: false, error: 'network' }; }
  }
  async function loadVeyoraAgent(id) {
    if (id) currentAgent = id;
    try {
      const r = await fetch('/api/veyora/agent?agent=' + encodeURIComponent(currentAgent));
      if (r.ok) veyoraAgent = Object.assign({ id: currentAgent }, await r.json());
      else if (currentAgent !== 'veyora') { currentAgent = 'veyora'; const r2 = await fetch('/api/veyora/agent?agent=veyora'); if (r2.ok) veyoraAgent = Object.assign({ id: 'veyora' }, await r2.json()); }
    } catch (e) {}
    return veyoraAgent;
  }
  function trimMemory(s, n) {
    n = n || 8000; const t = (s || '').trim();
    return t.length > n ? t.slice(0, n) + '\n…' : t;
  }
  async function saveVeyoraAgent(name, content) {
    try { const r = await fetch('/api/veyora/agent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agent: currentAgent, name, content }) }); return r.ok; }
    catch (e) { return false; }
  }
  async function refreshAgentSelect() {
    const sel = document.getElementById('veyoraAgentSelect');
    if (!sel) return;
    sel.innerHTML = agents.map((x) => `<option value="${esc(x.id)}"${x.id === currentAgent ? ' selected' : ''}>${esc(x.name)}${x.builtin || x.id === 'veyora' ? '' : ' · yours'}</option>`).join('');
    sel.value = currentAgent;
    try { localStorage.setItem('northd.veyoraAgent', currentAgent); } catch (e) {}
  }
  function suggestId(name) { return (name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'agent'; }
  function agentCreatorLine(a) {
    const who = a.creator === 'veyora' ? 'Created by Veyora' : a.creator === 'builtin' || a.builtin ? 'Built-in agent' : 'Created by you';
    const desc = (a.description || '').trim();
    return desc ? `${who} · ${desc}` : who;
  }
  async function createVeyoraAgent() {
    const body = `
      <div class="stack gap-sm">
        <label class="tiny faint" for="veNewName">Name</label>
        <input class="input" id="veNewName" placeholder="e.g. Tutor" maxlength="60" autocomplete="off">
        <label class="tiny faint" for="veNewId">Id (auto from the name; used for its files)</label>
        <input class="input" id="veNewId" placeholder="auto" maxlength="64" autocomplete="off">
        <label class="tiny faint" for="veNewDesc">Short description (optional)</label>
        <input class="input" id="veNewDesc" placeholder="e.g. Patient math tutor" maxlength="280" autocomplete="off">
        <label class="tiny faint" for="veNewPersona">Persona — who it is and how it behaves (optional)</label>
        <textarea class="input" id="veNewPersona" rows="4" placeholder="e.g. Patient math tutor; asks one question at a time and never gives the answer away."></textarea>
        <div class="row between"><span class="tiny faint">Every agent gets its own identity, soul and memory.</span>
          <span class="row"><button class="btn btn-sm" data-ve-cancel>Cancel</button><button class="btn btn-sm btn-primary" data-ve-create>Create agent</button></span>
        </div>
      </div>`;
    const backdrop = P.showModal({ title: 'New Veyora agent', body, foot: `<button class="btn" data-close>Close</button>` });
    const nameEl = backdrop.querySelector('#veNewName'), idEl = backdrop.querySelector('#veNewId'), descEl = backdrop.querySelector('#veNewDesc'), perEl = backdrop.querySelector('#veNewPersona');
    let editedId = false;
    nameEl.addEventListener('input', () => { if (!editedId) idEl.value = suggestId(nameEl.value); });
    idEl.addEventListener('input', () => { editedId = true; });
    const close = () => P.closeModal();
    backdrop.querySelector('[data-close]').addEventListener('click', close);
    backdrop.querySelector('[data-ve-cancel]').addEventListener('click', close);
    const createBtn = backdrop.querySelector('[data-ve-create]');
    createBtn.addEventListener('click', async () => {
      const name = nameEl.value.trim();
      if (!name) { P.toast('Give the agent a name.', 'warn'); return; }
      const id = idEl.value.trim();
      if (id && !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) { P.toast('Id: lowercase letters, digits, - or _ only.', 'warn'); return; }
      const persona = perEl.value.trim();
      const description = descEl.value.trim() || persona.split(/\n/)[0].slice(0, 160);
      createBtn.disabled = true;
      const res = await fetch('/api/veyora/agents', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id || undefined, name, description, persona }) })
        .then(async (r) => Object.assign({ ok: r.ok }, await r.json().catch(() => ({})))).catch(() => ({ ok: false, error: 'Network error' }));
      createBtn.disabled = false;
      if (!res.ok) { P.toast(res.error === 'exists' ? 'An agent with that id already exists.' : (res.error || 'Could not create agent.'), 'error'); return; }
      const madeId = res.id || (res.agent && res.agent.id);
      await loadAgents(); currentAgent = madeId; await loadVeyoraAgent(madeId);
      await refreshAgentSelect(); openVeyoraAgent(); P.toast(`Agent “${name}” created — customize it below.`, 'ok');
    });
    setTimeout(() => nameEl.focus(), 30);
  }
  async function deleteVeyoraAgent(id) {
    const meta = agentMeta(id);
    if (meta.builtin || id === 'veyora') { P.toast('Built-in agents can be edited but not deleted.', 'warn'); return false; }
    const ok = await P.confirmDialog({
      title: `Delete ${esc(meta.name || id)}?`,
      body: `Its identity, soul and memory will be removed for good. This can't be undone.`,
      confirmLabel: 'Delete agent', danger: true,
    });
    if (!ok) return false;
    const r = await fetch('/api/veyora/agents/' + encodeURIComponent(id), { method: 'DELETE' })
      .then(async (x) => Object.assign({ ok: x.ok }, await x.json().catch(() => ({})))).catch(() => ({ ok: false, error: 'Network error' }));
    if (!r.ok) { P.toast(r.error || 'Could not delete agent.', 'error'); return false; }
    await loadAgents();
    if (currentAgent === id) { currentAgent = 'veyora'; await loadVeyoraAgent('veyora'); }
    await refreshAgentSelect();
    P.toast(`Deleted ${meta.name || id}.`, 'ok');
    return true;
  }
  function openVeyoraAgent() {
    const al = veyoraAgent || {};
    const opts = agents.map((x) => `<option value="${esc(x.id)}"${x.id === currentAgent ? ' selected' : ''}>${esc(x.name)}${x.builtin || x.id === 'veyora' ? '' : ' · yours'}</option>`).join('');
    const builtin = !!(al.builtin || currentAgent === 'veyora');
    const body = `
      <div class="stack gap-sm">
        <div class="row between">
          <label class="tiny faint" for="veAgentSel">Agent</label>
          <select id="veAgentSel" class="input" style="min-width:190px">${opts}</select>
        </div>
        <p class="tiny faint" id="veAgentMeta">${esc(agentCreatorLine(al))}</p>
        <label class="tiny faint">Identity (who this agent is)</label>
        <textarea class="input" data-ve="identity" rows="5">${esc(al.identity || '')}</textarea>
        <label class="tiny faint">Soul / voice</label>
        <textarea class="input" data-ve="soul" rows="6">${esc(al.soul || '')}</textarea>
        <label class="tiny faint">Call voice — how this agent sounds on outgoing phone calls</label>
        <div class="row gap-sm" id="veCallPrefs">
          <select class="input" id="veCallLang" aria-label="Agent call language"><option value="auto">Language · Auto (match the message)</option></select>
          <select class="input" id="veCallVoice" aria-label="Agent call voice"><option value="auto">Voice · Auto</option></select>
        </div>
        <label class="tiny faint">Persistent memory (memory.md)</label>
        <textarea class="input" data-ve="memory" rows="10">${esc(al.memory || '')}</textarea>
        <div class="vx-skills" id="veSkills">
          <div class="tiny faint">Skills — saved procedures this agent follows when they apply (used in chat and routines)</div>
          <div class="vx-skill-list" id="veSkillList"></div>
          <div class="vx-skill-form">
            <input class="input" id="veSkillName" maxlength="60" placeholder="Skill name, e.g. Weekly report">
            <input class="input" id="veSkillDesc" maxlength="240" placeholder="When to use it (optional)">
            <textarea class="input" id="veSkillSteps" rows="3" maxlength="8000" placeholder="Steps: 1) … 2) … 3) …"></textarea>
            <button class="btn btn-sm" type="button" id="veSkillAdd">+ Add skill</button>
          </div>
        </div>
        <div class="row between"><span class="tiny faint">${builtin ? 'Built-in — edit freely, can\'t be deleted.' : 'Yours — edit or delete anytime.'}</span>
          <span class="row">${builtin ? '' : '<button class="btn btn-sm" data-ve-delete>Delete</button>'}<button class="btn btn-sm" data-ve-new>New agent</button><button class="btn btn-sm" data-ve-reload>Reload</button><button class="btn btn-sm btn-primary" data-ve-save>Save all</button></span>
        </div>
      </div>`;
    const backdrop = P.showModal({ title: `Veyora agents — ${al.name || currentAgent}`, body, foot: `<button class="btn" data-close>Close</button>` });
    const get = (k) => backdrop.querySelector(`[data-ve="${k}"]`).value;
    bindAgentSkills(backdrop);
    // Call voice pickers for this agent: language list from the Twilio catalogue,
    // voice list follows the language (or every voice when language is Auto).
    const veLang = backdrop.querySelector('#veCallLang');
    const veVoice = backdrop.querySelector('#veCallVoice');
    const renderVeVoices = () => {
      if (!veVoice) return;
      const lang = veLang ? veLang.value : 'auto';
      const entry = lang !== 'auto' ? callLanguages.find((l) => l.code === lang) : null;
      const cur = veVoice.value || 'auto';
      if (entry && Array.isArray(entry.voices) && entry.voices.length) {
        veVoice.disabled = false;
        veVoice.innerHTML = `<option value="auto">Voice · Auto (${esc(entry.voice)})</option>` + entry.voices.map((v) => `<option value="${esc(v)}">${esc(callVoiceLabel(v))}</option>`).join('');
        veVoice.value = entry.voices.includes(cur) ? cur : 'auto';
      } else if (callLanguages.length) {
        veVoice.disabled = false;
        veVoice.innerHTML = '<option value="auto">Voice · Auto (match the message)</option>' + callLanguages.filter((l) => Array.isArray(l.voices) && l.voices.length)
          .map((l) => `<optgroup label="${esc(l.native || l.label || l.code)}">` + l.voices.map((v) => `<option value="${esc(v)}">${esc(callVoiceLabel(v))}</option>`).join('') + '</optgroup>').join('');
        veVoice.value = allCallVoices().some((x) => x.voice === cur) ? cur : 'auto';
      } else {
        veVoice.disabled = true;
        veVoice.innerHTML = '<option value="auto">Voice · Auto</option>';
      }
    };
    if (veLang) {
      if (callLanguages.length) {
        veLang.innerHTML = '<option value="auto">Language · Auto (match the message)</option>' + callLanguages.map((l) => `<option value="${esc(l.code)}">${esc(l.native || l.label || l.code)}</option>`).join('');
        veLang.value = al.language && callLanguages.some((l) => l.code === al.language) ? al.language : 'auto';
      }
      veLang.addEventListener('change', renderVeVoices);
    }
    renderVeVoices();
    if (veVoice && al.voice && allCallVoices().some((x) => x.voice === al.voice)) veVoice.value = al.voice;
    async function saveAgentCallPrefs() {
      const voice = veVoice ? veVoice.value : 'auto';
      const language = veLang ? veLang.value : 'auto';
      try {
        const r = await fetch('/api/veyora/agents/' + encodeURIComponent(currentAgent) + '/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ voice, language }) });
        return r.ok;
      } catch (e) { return false; }
    }
    backdrop.querySelector('[data-close]').addEventListener('click', () => P.closeModal());
    backdrop.querySelector('[data-ve-reload]').addEventListener('click', async () => { await loadAgents(); await loadVeyoraAgent(currentAgent); P.toast('Reloaded.', 'ok'); openVeyoraAgent(); });
    backdrop.querySelector('[data-ve-new]').addEventListener('click', () => { P.closeModal(); createVeyoraAgent(); });
    const delBtn = backdrop.querySelector('[data-ve-delete]');
    if (delBtn) delBtn.addEventListener('click', async () => { const gone = await deleteVeyoraAgent(currentAgent); if (gone) openVeyoraAgent(); });
    backdrop.querySelector('[data-ve-save]').addEventListener('click', async () => {
      const ok1 = await saveVeyoraAgent('identity', get('identity'));
      const ok2 = await saveVeyoraAgent('soul', get('soul'));
      const ok3 = await saveVeyoraAgent('memory', get('memory'));
      const ok4 = await saveAgentCallPrefs();
      if (ok1 && ok2 && ok3 && ok4) { await loadAgents(); await loadVeyoraAgent(currentAgent); applyAgentCallPrefs(); P.toast('Agent saved.', 'ok'); openVeyoraAgent(); }
      else P.toast('Save failed.', 'error');
    });
    const sel = backdrop.querySelector('#veAgentSel');
    if (sel) sel.addEventListener('change', async () => { currentAgent = sel.value; await loadVeyoraAgent(currentAgent); refreshAgentSelect(); P.toast('Agent: ' + (veyoraAgent.name || currentAgent), 'ok'); openVeyoraAgent(); });
  }
  // panel selector + init
  document.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'veyoraAgentSelect') { currentAgent = e.target.value; loadVeyoraAgent(currentAgent); refreshAgentSelect(); applyAgentCallPrefs(); P.toast('Agent: ' + (agentMeta(currentAgent).name || currentAgent), 'ok'); }
  });
  loadAgents().then(async () => { await refreshAgentSelect(); const s = document.getElementById('veyoraAgentSelect'); if (s) s.value = currentAgent; });
  const nb = document.getElementById('veyoraNewAgent'); if (nb) nb.addEventListener('click', () => createVeyoraAgent());
  const eb = document.getElementById('veyoraEditAgent'); if (eb) eb.addEventListener('click', () => openVeyoraAgent());

  async function downloadPageText() {
    const tab = activeTab();
    if (!tab?.url || tab.newtab) return P.toast('Open a page first.', 'warn');
    try {
      const page = await P.fetchPage(tab.url);
      const name = `${String(page.title || tab.url).replace(/[^\w.-]+/g, '-').slice(0, 80)}-${Date.now()}.txt`;
      P.download(name, page.text, 'text/plain;charset=utf-8');
      recordDownload(name, page.url, new Blob([page.text]).size, 'text', tab.private);
      P.toast('Page text downloaded.', 'ok');
    } catch (err) {
      P.toast(`Could not download: ${err.message}`, 'error');
    }
  }

  /* ---------- bookmarks / history / downloads ---------- */

  function toggleBookmark() {
    const tab = activeTab();
    if (!tab?.url || tab.newtab) return P.toast('Open a page first.', 'warn');
    if (tab.private) return P.toast('Private tabs are not bookmarked.', 'warn');
    const existing = data.bookmarks.find((b) => b.url === tab.url);
    if (existing) {
      data.bookmarks = data.bookmarks.filter((b) => b.id !== existing.id);
      P.toast('Bookmark removed.', '');
    } else {
      data.bookmarks.unshift({ id: P.uid(), url: tab.url, title: tab.title || tab.url, time: Date.now() });
      P.toast('Bookmark added.', 'ok');
    }
    saveData();
    updateBookmarkBtn();
  }

  function openBookmarks() {
    const body = data.bookmarks.length
      ? `<div class="stack gap-sm">${data.bookmarks.map((b) => `
          <div class="row between" style="gap:12px;padding:9px 11px;border:1px solid var(--border);border-radius:10px">
            <div class="grow"><strong style="font-size:12px">${esc(b.title)}</strong><div class="tiny faint" style="word-break:break-all">${esc(b.url)}</div></div>
            <button class="btn btn-sm" data-open-bookmark="${esc(b.url)}">Open</button>
            <button class="btn btn-sm btn-danger" data-del-bookmark="${b.id}">✕</button>
          </div>`).join('')}</div>`
      : '<p class="muted small">No bookmarks yet. Open a page and click the star in the navbar.</p>';
    const backdrop = P.showModal({
      title: 'Bookmarks',
      body,
      foot: `<button class="btn" data-close>Close</button>`,
    });
    backdrop.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => P.closeModal()));
    backdrop.querySelectorAll('[data-open-bookmark]').forEach((btn) => btn.addEventListener('click', () => {
      P.closeModal();
      loadUrl(activeTab(), btn.dataset.openBookmark);
    }));
    backdrop.querySelectorAll('[data-del-bookmark]').forEach((btn) => btn.addEventListener('click', () => {
      data.bookmarks = data.bookmarks.filter((b) => b.id !== btn.dataset.delBookmark);
      saveData();
      updateBookmarkBtn();
      openBookmarks();
    }));
  }

  function openHistory() {
    const body = data.history.length
      ? `<div class="stack gap-sm">${data.history.slice(0, 100).map((h) => `
          <div class="row between" style="gap:12px;padding:8px 11px;border:1px solid var(--border);border-radius:10px">
            <div class="grow"><strong style="font-size:12px">${esc(h.title)}</strong><div class="tiny faint" style="word-break:break-all">${esc(h.url)}</div></div>
            <button class="btn btn-sm" data-open-history="${esc(h.url)}">Open</button>
            <button class="btn btn-sm btn-danger" data-clear-history>Clear</button>
          </div>`).join('')}</div>`
      : '<p class="muted small">No history yet.</p>';
    const backdrop = P.showModal({
      title: 'History',
      body,
      foot: `<button class="btn btn-danger" id="clearHistory">Clear all history</button><button class="btn" data-close>Close</button>`,
    });
    backdrop.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => P.closeModal()));
    backdrop.querySelectorAll('[data-open-history]').forEach((btn) => btn.addEventListener('click', () => {
      P.closeModal();
      loadUrl(activeTab(), btn.dataset.openHistory);
    }));
    backdrop.querySelectorAll('[data-clear-history]').forEach((btn) => btn.addEventListener('click', () => {
      data.history = [];
      saveData();
      P.closeModal();
      P.toast('History cleared.', 'ok');
    }));
    const clear = backdrop.querySelector('#clearHistory');
    if (clear) clear.addEventListener('click', () => {
      data.history = [];
      saveData();
      backdrop.remove();
      P.toast('History cleared.', 'ok');
    });
  }

  function openDownloads() {
    const rows = data.downloads.map((d) => {
      const openable = /^https?:\/\//i.test(d.url || '');
      return `
          <div class="row between nd-download" style="gap:12px;padding:9px 11px;border:1px solid var(--border);border-radius:10px">
            <div class="grow"><strong style="font-size:12px">${esc(d.name)}</strong><div class="tiny faint">${esc(d.url || 'NorthD export')} · ${Math.max(0, Math.round((d.size || 0) / 1024))} KB · ${P.timeAgo(d.time)}</div></div>
            <span class="badge ok">${esc(d.status || 'Complete')}</span>
            ${openable ? `<button class="btn btn-sm" data-open-download="${esc(d.url)}" type="button">Open source</button>` : ''}
            <button class="btn btn-sm btn-danger" data-del-download="${esc(d.id)}" type="button" title="Remove from this list" aria-label="Remove ${esc(d.name)} from downloads">✕</button>
          </div>`;
    }).join('');
    const body = (data.downloads.length
      ? `<div class="stack gap-sm">${rows}</div>`
      : '<p class="muted small">No downloads yet. Export the page text from Page → Download text, save an edited copy, or save a wallpaper.</p>')
      + '<p class="tiny faint" style="line-height:1.6;margin-top:10px">These are files NorthD exported (page text, edited text, profile JSON, wallpapers). The browser saves them to its own Downloads folder; NorthD keeps this list only.</p>';
    const backdrop = P.showModal({
      title: 'Downloads',
      body,
      foot: `<a class="btn btn-sm" href="/website/" target="_self" id="downloadsPageLink">Downloads page</a><button class="btn btn-danger" id="clearDownloads" type="button">Clear list</button><button class="btn" data-close>Close</button>`,
    });
    backdrop.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => P.closeModal()));
    backdrop.querySelectorAll('[data-open-download]').forEach((btn) => btn.addEventListener('click', () => {
      P.closeModal();
      loadUrl(activeTab(), btn.dataset.openDownload);
    }));
    backdrop.querySelectorAll('[data-del-download]').forEach((btn) => btn.addEventListener('click', () => {
      data.downloads = data.downloads.filter((d) => d.id !== btn.dataset.delDownload);
      saveData();
      P.closeModal();
      openDownloads();
    }));
    const clear = backdrop.querySelector('#clearDownloads');
    if (clear) clear.addEventListener('click', () => {
      data.downloads = [];
      saveData();
      P.closeModal();
      P.toast('Downloads list cleared. Files the browser already saved stay in its Downloads folder.', 'ok');
    });
  }

  /* ---------- browser toolbar: link, omnibox, extensions, info, screen share, share, copy, edit, zoom, downloads, Chrome tools ---------- */

  const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
  const TRACKER_HOSTS = ['doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'adservice.google.com', 'taboola.com', 'outbrain.com', 'criteo.com', 'adnxs.com', 'facebook.net'];
  const BUILTIN_EXTENSIONS = [
    { id: 'adblock', name: 'Banner hider & tracker warning', desc: 'Hides NorthD’s sponsored banner and warns on known tracker hosts. It does not block site ads or requests.', action: '' },
    { id: 'reader', name: 'Reader view', desc: 'Adds a clean, text-only reading view of the current page (fetched by the server).', action: 'reader' },
    { id: 'notes', name: 'Page notes', desc: 'Adds a per-page notes overlay, saved in this browser.', action: 'notes' },
    { id: 'night', name: 'Night filter', desc: 'Inverts page colours for dark reading. Images are inverted too.', action: '' },
  ];

  let screenStream = null;
  let editDirect = false;
  let editUrl = null;
  let editTabId = null;
  let notesUrl = null;
  let notesTabId = null;
  let notesPrivate = false;
  const privateNotes = new Map();
  let findState = { url: '', text: null, matches: [], index: 0 };
  let omniItems = [];
  let omniIndex = -1;

  function hostOf(url) {
    try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
  }
  function isTrackerHost(host) {
    const h = String(host || '').toLowerCase();
    return TRACKER_HOSTS.some((t) => h === t || h.endsWith('.' + t));
  }
  function currentPageUrl() {
    const tab = activeTab();
    return tab && !tab.newtab && tab.url ? tab.url : '';
  }

  /* ---- extensions: registry shared by the toolbar panel and Settings ---- */

  function customExtensions() { return Array.isArray(ui.customExtensions) ? ui.customExtensions : []; }
  function isExtensionOn(id) { return Boolean(ui.extensions && ui.extensions[id]); }
  function allExtensions() {
    const builtins = BUILTIN_EXTENSIONS.map((e) => ({ ...e, builtin: true, on: isExtensionOn(e.id) }));
    const custom = customExtensions().map((e) => ({
      id: e.id, name: e.name || 'Extension', url: e.url || '', match: e.match || '',
      desc: '', action: '', builtin: false, on: isExtensionOn(e.id),
    }));
    return builtins.concat(custom);
  }
  function extensionMatches(ext, url) {
    if (ext.builtin || !ext.match) return true;
    if (!url) return false;
    const host = hostOf(url);
    const match = String(ext.match).toLowerCase();
    return host.includes(match) || String(url).toLowerCase().includes(match);
  }
  function activeExtensionsForCurrentPage() {
    const url = currentPageUrl();
    return allExtensions().filter((e) => e.on && extensionMatches(e, url));
  }
  function extensionRowHTML(e) {
    const badge = e.builtin ? 'Built-in' : 'Added by you';
    const effect = e.builtin
      ? esc(e.desc)
      : `Site shortcut — opens ${esc(e.url)}${e.match ? ` on pages matching ${esc(e.match)}` : ' from this panel'}`;
    const action = e.builtin && e.action === 'reader'
      ? `<button class="btn btn-sm" data-ext-action="reader" type="button" ${e.on ? '' : 'disabled'}>Reader view</button>`
      : e.builtin && e.action === 'notes'
        ? `<button class="btn btn-sm" data-ext-action="notes" type="button" ${e.on ? '' : 'disabled'}>Page notes</button>`
        : !e.builtin
          ? `<button class="btn btn-sm" data-ext-open="${esc(e.id)}" type="button" ${e.on ? '' : 'disabled'}>Open</button>`
          : '';
    return `<div class="nd-ext ${e.on ? 'on' : ''}" data-ext-row="${esc(e.id)}">
        <div class="nd-ext-info">
          <strong>${esc(e.name)} <span class="badge muted">${badge}</span></strong>
          <span class="tiny faint">${effect}</span>
        </div>
        <div class="nd-ext-actions">
          ${action}
          ${e.builtin ? '' : `<button class="btn btn-sm btn-danger" data-ext-remove="${esc(e.id)}" type="button" title="Remove extension" aria-label="Remove ${esc(e.name)}">✕</button>`}
          <label class="switch"><input type="checkbox" data-ext-toggle="${esc(e.id)}" ${e.on ? 'checked' : ''} aria-label="${esc(e.name)} on"><span class="track"></span></label>
        </div>
      </div>`;
  }
  function renderExtensionsPanel() {
    const host = $('#extList');
    if (host) host.innerHTML = allExtensions().map(extensionRowHTML).join('');
    const all = allExtensions();
    const on = all.filter((e) => e.on);
    const count = $('#extCount');
    if (count) count.textContent = `${on.length} on`;
    const note = $('#extNote');
    if (note) {
      const page = activeExtensionsForCurrentPage().map((e) => e.name);
      note.textContent = `Enabled for this page: ${page.join(', ') || 'none'}. Added entries are site shortcuts, not scripts; built-in NorthD tools and shortcuts are stored in this browser. Chrome Web Store extensions (.crx) cannot be installed or run here.`;
    }
  }
  function applyExtensions() {
    const on = allExtensions().filter((e) => e.on);
    const banner = document.getElementById('adsBanner');
    if (banner) banner.hidden = isExtensionOn('adblock') || banner.dataset.dismissed === 'true';
    const frame = $('#mainFrame');
    if (frame) frame.style.filter = isExtensionOn('night') ? 'invert(.92) hue-rotate(180deg)' : '';
    const notes = document.getElementById('notesOverlay');
    if (notes && !isExtensionOn('notes')) notes.hidden = true;
    const btn = $('#extBtn');
    if (btn) {
      btn.classList.toggle('has-active', on.length > 0);
      btn.dataset.count = String(on.length);
      btn.title = `Extensions — ${on.length} on`;
    }
    renderExtensionsPanel();
  }
  function setExtensionOn(id, on) {
    ui.extensions[id] = Boolean(on);
    saveUi();
    $$('[data-extension]').forEach((el) => { if (el.dataset.extension === id) el.checked = Boolean(on); });
    applyExtensions();
  }
  function addCustomExtension() {
    const nameEl = $('#extName'), urlEl = $('#extUrl'), matchEl = $('#extMatch');
    const name = (nameEl?.value || '').trim();
    let url = (urlEl?.value || '').trim();
    const match = (matchEl?.value || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
    if (!name) return P.toast('Give the extension a name first.', 'warn');
    if (!url) return P.toast('Add the URL the extension should open.', 'warn');
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = 'https://' + url;
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) throw new Error('Invalid URL');
      url = parsed.href;
    } catch { return P.toast('Enter a valid HTTP or HTTPS URL.', 'error'); }
    const id = 'ext_' + P.uid().replace(/[^a-z0-9]/gi, '').slice(0, 10);
    ui.customExtensions = customExtensions().concat([{ id, name: name.slice(0, 60), url, match }]);
    ui.extensions[id] = true;
    saveUi();
    if (nameEl) nameEl.value = '';
    if (urlEl) urlEl.value = '';
    if (matchEl) matchEl.value = '';
    applyExtensions();
    P.toast(`Extension “${name}” added.`, 'ok');
  }
  function removeCustomExtension(id) {
    const ext = customExtensions().find((e) => e.id === id);
    if (!ext) return;
    ui.customExtensions = customExtensions().filter((e) => e.id !== id);
    delete ui.extensions[id];
    saveUi();
    applyExtensions();
    P.toast(`Extension “${ext.name}” removed.`, 'ok');
  }

  /* ---- popovers ---- */

  function closePopovers(except) {
    $$('.nd-pop').forEach((p) => { if (p !== except) p.hidden = true; });
  }
  function openPopover(pop, anchor) {
    if (!pop) return false;
    const wasHidden = pop.hidden;
    closePopovers(pop);
    if (!wasHidden) { pop.hidden = true; return false; }
    pop.hidden = false;
    pop.style.visibility = 'hidden';
    const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 12, right: 12, top: 56, bottom: 64 };
    const w = pop.offsetWidth || 320;
    const h = pop.offsetHeight || 240;
    let left = r.left;
    if (left + w > window.innerWidth - 12) left = Math.max(8, r.right - w);
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    let top = r.bottom + 8;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 8);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
    pop.style.visibility = '';
    return true;
  }

  /* ---- URL link ---- */

  function updateNavSecurity() {
    const chip = $('#navSecurity');
    if (!chip) return;
    const url = currentPageUrl();
    if (!url) {
      chip.textContent = '◌';
      chip.className = 'nd-globe';
      chip.title = 'New tab';
      return;
    }
    let proto = '';
    try { proto = new URL(url).protocol; } catch { /* ignore */ }
    const secure = proto === 'https:';
    chip.textContent = secure ? '🔒' : '⚠';
    chip.className = 'nd-globe ' + (secure ? 'is-secure' : 'is-insecure');
    chip.title = secure
      ? 'HTTPS — shown in a sandboxed NorthD frame (no cookies or logins)'
      : 'HTTP — not encrypted, shown in a sandboxed NorthD frame';
  }
  function openUrlPopover() {
    const pop = $('#urlPopover');
    if (!pop) return;
    if (!pop.hidden) { pop.hidden = true; return; }
    const url = currentPageUrl();
    const input = $('#urlLinkText');
    if (input) input.value = url || 'about:newtab';
    const note = $('#urlLinkNote');
    if (note) note.textContent = url
      ? 'This is the link NorthD is showing. Copy it or open it in a new browser tab.'
      : 'No page open — the link appears once you open a page.';
    ['urlLinkCopy', 'urlLinkOpen', 'urlLinkTitle'].forEach((id) => {
      const b = document.getElementById(id);
      if (b) b.disabled = !url;
    });
    openPopover(pop, $('#urlLinkBtn'));
  }
  function openCurrentInNewTab() {
    const url = currentPageUrl();
    if (!url) return P.toast('Open a page first.', 'warn');
    // With noopener browsers may return null even when a tab opened successfully.
    window.open(url, '_blank', 'noopener');
  }

  /* ---- omnibox suggestions (Chrome-style address bar) ---- */

  function omniSuggestions(query) {
    const q = String(query || '').trim();
    const items = [];
    const seen = new Set();
    const push = (item) => { if (item.url && !seen.has(item.url)) { seen.add(item.url); items.push(item); } };
    const bms = (data.bookmarks || []).filter((b) => b.url);
    const hist = (data.history || []).filter((h) => h.url && !/^about:/i.test(h.url));
    if (!q) {
      bms.slice(0, 3).forEach((b) => push({ kind: 'bookmark', title: b.title || b.url, url: b.url, icon: '★' }));
      hist.slice(0, 6).forEach((h) => push({ kind: 'history', title: h.title || h.url, url: h.url, icon: '◷' }));
      return items.slice(0, 7);
    }
    const looksUrl = /^https?:\/\//i.test(q) || (/^[^\s/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(q) && !q.includes(' '));
    const target = normalizeInput(q);
    if (looksUrl) push({ kind: 'open', title: `Open ${target}`, url: target, icon: '↗' });
    else push({ kind: 'search', title: `Search DuckDuckGo for “${q}”`, url: target, icon: '⌕' });
    const lower = q.toLowerCase();
    const matches = bms.map((b) => ({ ...b, icon: '★' })).concat(hist.map((h) => ({ ...h, icon: '◷' })))
      .filter((h) => String(h.url || '').toLowerCase().includes(lower) || String(h.title || '').toLowerCase().includes(lower));
    matches.slice(0, 6).forEach((h) => push({ kind: 'history', title: h.title || h.url, url: h.url, icon: h.icon }));
    return items.slice(0, 8);
  }
  function hideOmniSuggest() {
    const box = $('#omniSuggest');
    if (box) box.hidden = true;
    omniItems = [];
    omniIndex = -1;
  }
  function paintOmniActive() {
    const box = $('#omniSuggest');
    if (!box) return;
    box.querySelectorAll('[data-omni]').forEach((el) => {
      const active = Number(el.dataset.omni) === omniIndex;
      el.classList.toggle('active', active);
      el.setAttribute('aria-selected', String(active));
    });
  }
  function renderOmniSuggest() {
    const box = $('#omniSuggest');
    if (!box) return;
    const input = $('#address');
    const q = input ? input.value : '';
    if (document.activeElement !== input) { hideOmniSuggest(); return; }
    omniItems = omniSuggestions(q);
    omniIndex = q.trim() && omniItems.length ? 0 : -1;
    if (!omniItems.length) { box.hidden = true; return; }
    box.innerHTML = omniItems.map((it, i) => `
      <button type="button" class="nd-omni-item ${i === omniIndex ? 'active' : ''}" data-omni="${i}" role="option" aria-selected="${i === omniIndex}">
        <span class="nd-omni-ico">${it.icon}</span>
        <span class="nd-omni-text"><strong>${esc(it.title)}</strong><small>${esc(it.url)}</small></span>
      </button>`).join('');
    box.hidden = false;
    const form = $('#navForm');
    if (form) {
      const r = form.getBoundingClientRect();
      box.style.left = `${Math.round(r.left)}px`;
      box.style.top = `${Math.round(r.bottom + 6)}px`;
      box.style.width = `${Math.round(r.width)}px`;
    }
  }

  /* ---- zoom (persisted per site, global fallback) ---- */

  function zoomKey() {
    const url = currentPageUrl();
    return url ? hostOf(url) : '';
  }
  function currentZoom() {
    const key = zoomKey();
    const tab = activeTab();
    const sites = tab?.private ? (tab.privateZoomSites || {}) : (ui.zoomSites || {});
    if (Object.prototype.hasOwnProperty.call(sites, key)) return Number(sites[key]) || 1;
    return Number(ui.zoom) || 1;
  }
  function setZoom(level) {
    const z = Math.min(5, Math.max(0.25, Number(level) || 1));
    const key = zoomKey();
    const tab = activeTab();
    if (tab?.private) {
      tab.privateZoomSites = tab.privateZoomSites || {};
      tab.privateZoomSites[key] = z;
    } else if (key) {
      ui.zoomSites = ui.zoomSites || {};
      ui.zoomSites[key] = z;
      saveUi();
    } else {
      ui.zoom = z;
      saveUi();
    }
    applyZoom();
  }
  function zoomBy(dir) {
    const cur = currentZoom();
    if (dir === 'reset') return setZoom(1);
    if (dir === 'in') {
      const next = ZOOM_STEPS.find((s) => s > cur + 0.001);
      return setZoom(next || ZOOM_STEPS[ZOOM_STEPS.length - 1]);
    }
    const prev = ZOOM_STEPS.slice().reverse().find((s) => s < cur - 0.001);
    return setZoom(prev || ZOOM_STEPS[0]);
  }
  function applyZoom() {
    const z = currentZoom();
    const frame = $('#mainFrame');
    if (frame) {
      if (Math.abs(z - 1) < 0.001) {
        frame.style.transform = '';
        frame.style.transformOrigin = '';
        frame.style.width = '';
        frame.style.height = '';
      } else {
        frame.style.transformOrigin = '0 0';
        frame.style.transform = `scale(${z})`;
        frame.style.width = `${(100 / z).toFixed(4)}%`;
        frame.style.height = `${(100 / z).toFixed(4)}%`;
      }
    }
    const label = `${Math.round(z * 100)}%`;
    const zb = $('#zoomBtn');
    if (zb) {
      zb.textContent = label;
      zb.title = activeTab()?.private ? `Zoom ${label} — temporary for this private tab` : `Zoom ${label} — saved for ${zoomKey() || 'all tabs'} (main pane)`;
      zb.setAttribute('aria-label', `Zoom level: ${label}`);
    }
    const zl = $('#zoomLevel');
    if (zl) zl.textContent = label;
    const cml = $('#cmZoomLevel');
    if (cml) cml.textContent = label;
    const zn = $('#zoomNote');
    if (zn) zn.textContent = activeTab()?.private
      ? 'Private tab zoom is temporary and applies to the main pane.'
      : zoomKey() ? `Saved for ${zoomKey()} in the main pane. Other sites keep their own zoom.`
        : 'Default zoom is saved for the main pane.';
  }
  function applyPageEffects() {
    const url = currentPageUrl();
    if (editUrl && (editUrl !== url || editTabId !== activeTabId)) closeEditMode();
    const notes = $('#notesOverlay');
    if (notes && !notes.hidden && notesUrl && (notesUrl !== url || notesTabId !== activeTabId)) {
      saveNotes();
      if (url) loadNotesFor(url);
      else notes.hidden = true;
    }
    applyZoom();
    applyExtensions();
  }

  /* ---- clipboard, copy, share ---- */

  function flashCopied() {
    const btn = $('#copyBtn');
    if (!btn) return;
    btn.classList.add('copied');
    setTimeout(() => btn.classList.remove('copied'), 1300);
  }
  async function copyText(text, okMessage) {
    const value = String(text == null ? '' : text);
    if (!value) { P.toast('Nothing to copy.', 'warn'); return false; }
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(value);
        copied = true;
      }
    } catch { copied = false; }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        ta.remove();
      } catch { copied = false; }
    }
    if (copied) {
      P.toast(okMessage || 'Copied to clipboard.', 'ok');
      flashCopied();
    } else {
      P.toast('Could not copy — the clipboard is blocked in this browser.', 'error');
    }
    return copied;
  }
  function copyLink() {
    const url = currentPageUrl();
    if (!url) return P.toast('Open a page first.', 'warn');
    return copyText(url, 'Link copied.');
  }
  function copyTitleLink() {
    const tab = activeTab();
    const url = currentPageUrl();
    if (!url) return P.toast('Open a page first.', 'warn');
    return copyText(`${tab?.title || url}\n${url}`, 'Title and link copied.');
  }
  async function copyPageText() {
    const tab = activeTab();
    if (!currentPageUrl()) return P.toast('Open a page first.', 'warn');
    P.toast('Fetching page text…', '');
    try {
      const page = await P.fetchPage(tab.url);
      const text = String(page.text || '').trim();
      if (!text) return P.toast('That page has no readable text.', 'warn');
      return copyText(text, `Page text copied (${text.length} characters).`);
    } catch (err) {
      P.toast(`Could not read the page: ${err.message}`, 'error');
    }
  }
  function copySelection() {
    let text = '';
    try { text = String(window.getSelection ? window.getSelection() : '').trim(); } catch { /* ignore */ }
    if (!text) {
      try {
        const doc = $('#mainFrame').contentDocument;
        if (doc) text = String(doc.getSelection ? doc.getSelection() : '').trim();
      } catch { /* opaque origin */ }
    }
    if (!text) {
      return P.toast('Nothing is selected outside the page. Text selected inside the sandboxed page cannot be read by the shell — use Copy page text.', 'warn');
    }
    return copyText(text, 'Selection copied.');
  }
  async function shareCurrentPage() {
    const tab = activeTab();
    const url = currentPageUrl();
    if (!url) return P.toast('Open a page first.', 'warn');
    const payload = { title: tab?.title || url, url };
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share(payload);
        P.toast('Shared.', 'ok');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        P.toast('System share did not complete — copying the link instead.', 'warn');
      }
    } else {
      P.toast('System share is not available in this browser — copying the link instead.', '');
    }
    await copyText(url, 'Link copied instead of sharing.');
  }
  function openCopyPopover() {
    const pop = $('#copyPopover');
    if (!pop) return;
    if (!pop.hidden) { pop.hidden = true; return; }
    const note = $('#copyNote');
    if (note) note.textContent = currentPageUrl()
      ? 'Text selected inside the sandboxed page cannot be read by the shell; use Copy page text instead.'
      : 'Open a page to copy its link or text.';
    openPopover(pop, $('#copyBtn'));
  }

  /* ---- screen share ---- */

  function updateScreenShareUI() {
    const active = Boolean(screenStream);
    const panel = $('#screenSharePanel');
    if (panel) panel.hidden = !active;
    const btn = $('#screenShareBtn');
    if (btn) {
      btn.classList.toggle('active', active);
      btn.title = active ? 'Stop screen capture' : 'Preview screen capture locally — not broadcast';
    }
    const state = $('#screenShareState');
    if (state) state.textContent = active ? 'Local preview only — not sent to anyone' : 'Not capturing';
  }
  async function startScreenShare() {
    if (screenStream) return;
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      P.toast('Screen sharing is not available here. It needs a secure page (HTTPS or localhost) and a browser that supports getDisplayMedia.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      screenStream = stream;
      const track = stream.getVideoTracks()[0];
      if (track) track.addEventListener('ended', () => { stopScreenShare(true); });
      const video = $('#screenShareVideo');
      if (video) video.srcObject = stream;
      updateScreenShareUI();
      if (video) {
        try { await video.play(); } catch { /* autoplay may be blocked; the stream still runs */ }
      }
      if (screenStream === stream) P.toast('Screen preview started on this device only. Use Stop sharing to end it.', 'ok');
    } catch (err) {
      const name = err && err.name;
      if (name === 'NotAllowedError' || name === 'AbortError') P.toast('Screen share was cancelled or denied by the browser.', 'warn');
      else if (name === 'NotFoundError') P.toast('No screen or window was available to share.', 'warn');
      else if (name === 'NotReadableError') P.toast('The screen could not be read — it may be in use by another app.', 'error');
      else P.toast(`Screen sharing could not start: ${(err && err.message) || err}`, 'error');
      screenStream = null;
      updateScreenShareUI();
    }
  }
  function stopScreenShare(fromBrowser) {
    if (screenStream) {
      try { screenStream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      screenStream = null;
    }
    const video = $('#screenShareVideo');
    if (video) video.srcObject = null;
    updateScreenShareUI();
    if (!fromBrowser) P.toast('Screen sharing stopped.', '');
  }
  function toggleScreenShare() {
    if (screenStream) stopScreenShare();
    else startScreenShare();
  }

  /* ---- edit mode: live page when accessible, editable copy otherwise ---- */

  function closeEditMode() {
    editUrl = null;
    editTabId = null;
    const overlay = $('#editOverlay');
    if (overlay) overlay.hidden = true;
    const btn = $('#editBtn');
    if (btn) btn.classList.remove('active');
    if (editDirect) {
      try {
        const doc = $('#mainFrame').contentDocument;
        if (doc && doc.body) doc.body.removeAttribute('contenteditable');
      } catch { /* ignore */ }
      editDirect = false;
    }
  }
  async function openEditMode() {
    const tab = activeTab();
    if (!tab?.url || tab.newtab) return P.toast('Open a page first.', 'warn');
    const overlay = $('#editOverlay');
    if (!overlay) return;
    editUrl = tab.url;
    editTabId = tab.id;
    const requestedUrl = tab.url;
    const requestedTabId = tab.id;
    // Same-origin frames can be edited live when the browser allows it.
    try {
      const doc = $('#mainFrame').contentDocument;
      if (doc && doc.body) {
        doc.body.setAttribute('contenteditable', 'true');
        doc.body.focus();
        editDirect = true;
        overlay.hidden = true;
        const btn = $('#editBtn');
        if (btn) btn.classList.add('active');
        P.toast('Editing the live page text. Click Edit again when you are done.', 'ok');
        return;
      }
    } catch { /* sandboxed opaque origin — fall through to the overlay */ }
    overlay.hidden = false;
    const btn = $('#editBtn');
    if (btn) btn.classList.add('active');
    const note = $('#editNote');
    const ta = $('#editText');
    if (note) note.textContent = 'This page runs in a sandboxed frame, so the live page cannot be changed. Edit this server-fetched copy instead.';
    if (ta) { ta.value = 'Loading page text…'; ta.disabled = true; }
    try {
      const page = await P.fetchPage(requestedUrl);
      if (editUrl !== requestedUrl || currentPageUrl() !== requestedUrl || activeTabId !== requestedTabId) return;
      const text = String(page.text || '').trim();
      if (ta) {
        ta.value = text;
        ta.disabled = false;
        ta.focus();
      }
      if (note) note.textContent = `Sandboxed page — editing a copy of the text fetched by the server (${text.length} characters). Download or copy it when done.`;
    } catch (err) {
      if (editUrl !== requestedUrl || currentPageUrl() !== requestedUrl || activeTabId !== requestedTabId) return;
      if (ta) { ta.value = ''; ta.disabled = false; }
      if (note) note.textContent = `Could not fetch the page text: ${err.message}`;
    }
  }
  function toggleEditMode() {
    const overlay = $('#editOverlay');
    if ((overlay && !overlay.hidden) || editDirect) closeEditMode();
    else openEditMode();
  }
  function downloadEditedText() {
    const ta = $('#editText');
    const text = ta ? ta.value : '';
    if (!text.trim()) return P.toast('Nothing to download yet.', 'warn');
    const tab = activeTab();
    const name = `${String(tab?.title || tab?.url || 'edited-page').replace(/[^\w.-]+/g, '-').slice(0, 60)}-edited.txt`;
    P.download(name, text, 'text/plain;charset=utf-8');
    recordDownload(name, tab?.url || '', new Blob([text]).size, 'edit');
    P.toast('Edited text downloaded.', 'ok');
  }

  /* ---- page info ---- */

  function openPageInfo() {
    const tab = activeTab();
    const url = currentPageUrl();
    const host = url ? hostOf(url) : '';
    let scheme = '—';
    if (url) { try { scheme = new URL(url).protocol.replace(':', '').toUpperCase(); } catch { /* ignore */ } }
    const z = currentZoom();
    const overlay = $('#editOverlay');
    const editState = editDirect ? 'Live page text (editable)' : (overlay && !overlay.hidden ? 'Editing a fetched copy' : 'Off');
    const extRows = allExtensions().filter((e) => e.on).map((e) => {
      const effect = e.builtin ? esc(e.desc) : `site shortcut → ${esc(e.url)}${e.match ? ` (matches ${esc(e.match)})` : ''}`;
      return `<li><strong>${esc(e.name)}</strong> — ${effect}</li>`;
    }).join('');
    const body = `<div class="nd-info-grid">
        <div><span class="label">Title</span><div>${esc(tab?.title || 'New Tab')}</div></div>
        <div><span class="label">URL</span><div class="nd-info-url">${esc(url || 'about:newtab')}</div></div>
        <div><span class="label">Host</span><div>${esc(host || '—')}</div></div>
        <div><span class="label">Scheme</span><div>${esc(scheme)}</div></div>
        <div><span class="label">Zoom</span><div>${Math.round(z * 100)}%${tab?.private ? ' · temporary for this private tab' : url ? ` · saved for ${esc(host)}` : ' · all tabs'} (main pane)</div></div>
        <div><span class="label">Renderer</span><div>Sandboxed iframe (<code>/api/view</code>)</div></div>
        <div><span class="label">Sandbox</span><div>Opaque origin: scripts run, but no cookies, logins, storage or payments</div></div>
        <div><span class="label">Screen capture</span><div>${screenStream ? 'Local preview only — not transmitted' : 'Off'}</div></div>
        <div><span class="label">Edit mode</span><div>${editState}</div></div>
      </div>
      <div class="label" style="margin-top:12px">Extensions on</div>
      <ul class="nd-info-list">${extRows || '<li class="muted small">No extensions enabled.</li>'}</ul>
      <p class="tiny faint" style="line-height:1.6">Pages are fetched by the NorthD server and shown in a sandboxed frame. That is why the toolbar can copy, find, print and edit the page text, but cannot run Chrome extensions, cast to a device or change the live page from outside the frame.</p>`;
    const backdrop = P.showModal({
      title: 'Page info',
      body,
      wide: true,
      foot: '<button class="btn" id="infoCopyUrl" type="button">Copy URL</button><button class="btn" id="infoOpenTab" type="button">Open in new tab</button><button class="btn" data-close>Close</button>',
    });
    backdrop.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => P.closeModal()));
    const copyBtn = backdrop.querySelector('#infoCopyUrl');
    if (copyBtn) copyBtn.addEventListener('click', () => copyLink());
    const openBtn = backdrop.querySelector('#infoOpenTab');
    if (openBtn) openBtn.addEventListener('click', () => openCurrentInNewTab());
  }

  /* ---- find in page, print, translate, full screen, reader view, source ---- */

  function openFindBar() {
    const bar = $('#findBar');
    if (!bar) return;
    bar.hidden = false;
    const url = currentPageUrl();
    if (findState.url !== url) findState = { url, text: null, matches: [], index: 0 };
    const input = $('#findInput');
    if (input) { input.focus(); input.select(); }
    renderFindMatch();
  }
  function closeFindBar() {
    const bar = $('#findBar');
    if (bar) bar.hidden = true;
  }
  async function ensureFindText() {
    const url = currentPageUrl();
    if (!url) return '';
    if (findState.text != null && findState.url === url) return findState.text;
    const page = await P.fetchPage(url);
    const text = String(page.text || '');
    if (currentPageUrl() === url && findState.url === url) findState.text = text;
    return text;
  }
  async function runFind() {
    const q = $('#findInput')?.value || '';
    const countEl = $('#findCount');
    const snip = $('#findSnippet');
    if (!currentPageUrl()) {
      findState.matches = [];
      if (countEl) countEl.textContent = '—';
      if (snip) snip.textContent = 'Open a page to search its text.';
      return;
    }
    if (!q.trim()) {
      findState.matches = [];
      findState.index = 0;
      if (countEl) countEl.textContent = '0/0';
      if (snip) snip.textContent = 'Type to search the server-fetched page text.';
      return;
    }
    if (countEl) countEl.textContent = '…';
    const url = currentPageUrl();
    if (findState.url !== url) findState = { url, text: null, matches: [], index: 0 };
    try {
      const text = await ensureFindText();
      if (currentPageUrl() !== url || ($('#findInput')?.value || '') !== q) return;
      const hay = text.toLowerCase();
      const needle = q.toLowerCase();
      const matches = [];
      let from = 0;
      while (matches.length < 500) {
        const i = hay.indexOf(needle, from);
        if (i < 0) break;
        matches.push(i);
        from = i + Math.max(1, needle.length);
      }
      findState.matches = matches;
      findState.index = matches.length ? Math.min(findState.index, matches.length - 1) : 0;
      renderFindMatch();
    } catch (err) {
      if (currentPageUrl() !== url || ($('#findInput')?.value || '') !== q) return;
      findState.matches = [];
      if (countEl) countEl.textContent = '0/0';
      if (snip) snip.textContent = `Could not read the page text: ${err.message}`;
    }
  }
  function renderFindMatch() {
    const countEl = $('#findCount');
    const snip = $('#findSnippet');
    const total = findState.matches.length;
    if (!total) {
      if (countEl) countEl.textContent = '0/0';
      if (snip) {
        const q = ($('#findInput')?.value || '').trim();
        snip.textContent = q && findState.text != null
          ? 'No matches in the server-fetched page text.'
          : 'Type to search the server-fetched page text.';
      }
      return;
    }
    if (countEl) countEl.textContent = `${findState.index + 1}/${total}`;
    const i = findState.matches[findState.index];
    const text = findState.text || '';
    const q = $('#findInput')?.value || '';
    const start = Math.max(0, i - 60);
    const end = Math.min(text.length, i + q.length + 120);
    const before = text.slice(start, i);
    const hit = text.slice(i, i + q.length);
    const after = text.slice(i + q.length, end);
    if (snip) {
      snip.innerHTML = `${start > 0 ? '…' : ''}${esc(before)}<mark>${esc(hit)}</mark>${esc(after)}${end < text.length ? '…' : ''}<div class="tiny faint">Matches come from the server-fetched text; the sandboxed page cannot be highlighted or scrolled.</div>`;
    }
  }
  function findStep(delta) {
    const total = findState.matches.length;
    if (!total) return;
    findState.index = (findState.index + delta + total) % total;
    renderFindMatch();
  }
  async function printCurrentPage() {
    const tab = activeTab();
    if (!tab?.url || tab.newtab) return P.toast('Open a page first.', 'warn');
    P.toast('Preparing a printable copy of the page text…', '');
    try {
      const page = await P.fetchPage(tab.url);
      const title = page.title || tab.title || tab.url;
      const frame = document.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
      document.body.appendChild(frame);
      const doc = frame.contentDocument;
      if (!doc) throw new Error('The print frame could not be created.');
      doc.open();
      doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:12pt/1.6 Georgia,serif;color:#111;padding:28px;max-width:760px;margin:0 auto}h1{font-size:17pt;margin:0 0 4px}.src{font:10pt system-ui,sans-serif;color:#555;word-break:break-all;margin-bottom:18px}pre{white-space:pre-wrap;font:12pt/1.6 Georgia,serif;margin:0}</style></head><body><h1>${esc(title)}</h1><div class="src">${esc(tab.url)}</div><pre>${esc(String(page.text || '').trim())}</pre></body></html>`);
      doc.close();
      await new Promise((resolve) => setTimeout(resolve, 200));
      frame.contentWindow.focus();
      frame.contentWindow.print();
      setTimeout(() => frame.remove(), 60000);
      P.toast('Printing the fetched page text — the original layout is not reproduced.', '');
    } catch (err) {
      P.toast(`Could not print: ${err.message}`, 'error');
    }
  }
  function openTranslate() {
    const url = currentPageUrl();
    if (!url) return P.toast('Open a page first.', 'warn');
    const target = `https://translate.google.com/translate?sl=auto&tl=en&u=${encodeURIComponent(url)}`;
    const backdrop = P.showModal({
      title: 'Translate page',
      body: `<p class="small muted" style="line-height:1.6">NorthD does not run a translation engine inside the sandboxed page, so it cannot rewrite the page in place. It can open the page in Google Translate in a new tab instead.</p><p class="tiny faint" style="word-break:break-all">${esc(url)}</p>`,
      foot: `<button class="btn" data-close>Close</button><a class="btn btn-primary" id="translateOpen" href="${esc(target)}" target="_blank" rel="noopener">Open in Google Translate</a>`,
    });
    backdrop.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => P.closeModal()));
    const link = backdrop.querySelector('#translateOpen');
    if (link) link.addEventListener('click', () => { P.closeModal(); P.toast('Opened Google Translate in a new tab.', 'ok'); });
  }
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      } else {
        P.toast('Full screen is not available in this browser.', 'warn');
      }
    } catch (err) {
      P.toast(`Full screen was blocked: ${err.message}`, 'error');
    }
  }
  async function openReaderView() {
    const tab = activeTab();
    if (!tab?.url || tab.newtab) return P.toast('Open a page first.', 'warn');
    const requestedUrl = tab.url;
    const backdrop = P.showModal({
      title: 'Reader view',
      body: '<p class="muted small">Fetching a clean copy of the page text…</p>',
      wide: true,
      foot: '<button class="btn" data-close>Close</button>',
    });
    backdrop.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => P.closeModal()));
    try {
      const page = await P.fetchPage(requestedUrl);
      if (!backdrop.isConnected || activeTabId !== tab.id || tab.url !== requestedUrl) return;
      const text = String(page.text || '').trim();
      const body = backdrop.querySelector('.modal-body');
      if (body) {
        body.innerHTML = `<article class="nd-reader"><h3>${esc(page.title || tab.title || requestedUrl)}</h3><div class="tiny faint">${esc(requestedUrl)} · server-fetched text${page.truncated ? ' (truncated)' : ''}</div><pre class="nd-reader-text">${esc(text || 'No readable text found on this page.')}</pre></article>`;
      }
      const foot = backdrop.querySelector('.modal-foot');
      if (foot) {
        foot.innerHTML = '<button class="btn btn-sm" id="readerDownload" type="button">Download text</button><button class="btn" data-close>Close</button>';
        const dl = foot.querySelector('#readerDownload');
        if (dl) dl.addEventListener('click', () => {
          const name = `${String(page.title || requestedUrl).replace(/[^\w.-]+/g, '-').slice(0, 80)}-reader.txt`;
          P.download(name, text, 'text/plain;charset=utf-8');
          recordDownload(name, requestedUrl, new Blob([text]).size, 'text', tab.private);
        });
        const cl = foot.querySelector('[data-close]');
        if (cl) cl.addEventListener('click', () => P.closeModal());
      }
    } catch (err) {
      const body = backdrop.querySelector('.modal-body');
      if (body) body.innerHTML = `<p class="small">Could not build the reader view: ${esc(err.message)}</p><p class="tiny faint">Reader view uses the text the NorthD server fetches from the page; pages that block the server or have no text cannot be read this way.</p>`;
    }
  }
  async function viewPageSource() {
    const tab = activeTab();
    if (!tab?.url || tab.newtab) return P.toast('Open a page first.', 'warn');
    const requestedUrl = tab.url;
    const backdrop = P.showModal({
      title: 'Page source',
      body: '<p class="muted small">Loading the server-rendered HTML…</p>',
      wide: true,
      foot: '<button class="btn" data-close>Close</button>',
    });
    backdrop.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => P.closeModal()));
    try {
      const res = await fetch('/api/view?url=' + encodeURIComponent(requestedUrl));
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      const source = await res.text();
      if (!backdrop.isConnected || activeTabId !== tab.id || tab.url !== requestedUrl) return;
      const clipped = source.slice(0, 60000);
      const body = backdrop.querySelector('.modal-body');
      if (body) {
        body.innerHTML = `<p class="tiny faint">Server-rendered HTML from <code>/api/view</code>${source.length > clipped.length ? ' (first 60,000 characters)' : ''}. This is the sandboxed copy NorthD displays, not the site's raw response.</p><pre class="nd-source">${esc(clipped)}</pre>`;
      }
    } catch (err) {
      const body = backdrop.querySelector('.modal-body');
      if (body) body.innerHTML = `<p class="small">Could not load the source: ${esc(err.message)}</p>`;
    }
  }

  /* ---- page notes overlay (Page notes extension) ---- */

  function loadNotesFor(url) {
    notesUrl = url;
    notesTabId = activeTabId;
    notesPrivate = Boolean(activeTab()?.private);
    const ta = $('#notesText');
    const key = `${notesTabId}\n${url}`;
    const value = notesPrivate ? privateNotes.get(key) : (ui.notes && ui.notes[url]);
    if (ta) ta.value = value || '';
    const st = $('#notesState');
    if (st) st.textContent = notesPrivate ? 'Private notes: temporary until tab closes' : value ? 'Saved in this browser' : 'No notes yet';
  }
  function saveNotes() {
    if (!notesUrl) return;
    const value = $('#notesText')?.value || '';
    if (notesPrivate) {
      const key = `${notesTabId}\n${notesUrl}`;
      if (value) privateNotes.set(key, value);
      else privateNotes.delete(key);
    } else {
      ui.notes = ui.notes || {};
      if (value) ui.notes[notesUrl] = value;
      else delete ui.notes[notesUrl];
      saveUi();
    }
    const st = $('#notesState');
    if (st) st.textContent = notesPrivate ? 'Private notes: temporary until tab closes' : value ? 'Saved · ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'No notes yet';
  }
  function toggleNotesOverlay(force) {
    const el = $('#notesOverlay');
    if (!el) return;
    if (!isExtensionOn('notes')) {
      P.toast('Turn on the Page notes extension first (Extensions → Page notes).', 'warn');
      openExtensionsPanel();
      return;
    }
    const url = currentPageUrl();
    if (!url) return P.toast('Open a page first.', 'warn');
    const show = force === undefined ? el.hidden : Boolean(force);
    el.hidden = !show;
    if (show) loadNotesFor(url);
  }

  /* ---- Chrome-style tools menu ---- */

  function openChromeMenu() {
    const menu = $('#chromeMenu');
    if (!menu) return;
    if (!menu.hidden) { menu.hidden = true; return; }
    applyZoom();
    openPopover(menu, $('#chromeMenuBtn'));
  }
  function openExtensionsPanel() {
    const panel = $('#extPanel');
    if (!panel) return;
    if (!panel.hidden) { panel.hidden = true; return; }
    applyExtensions();
    openPopover(panel, $('#extBtn'));
  }

  /* ---- downloads bookkeeping ---- */

  function recordDownload(name, url, size, kind, isPrivate = activeTab()?.private) {
    if (isPrivate) return;
    data.downloads.unshift({
      id: P.uid(), name, url: url || 'about:newtab', size: Number(size) || 0,
      time: Date.now(), status: 'Complete', kind: kind || 'export',
    });
    data.downloads = data.downloads.slice(0, 100);
    saveData();
  }

  function initToolbar() {
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
    on('urlLinkBtn', openUrlPopover);
    on('urlLinkCopy', () => { copyLink(); });
    on('urlLinkOpen', openCurrentInNewTab);
    on('urlLinkTitle', copyTitleLink);
    on('extBtn', openExtensionsPanel);
    on('pageInfoBtn', openPageInfo);
    on('screenShareBtn', toggleScreenShare);
    on('screenShareStop', () => stopScreenShare());
    on('shareBtn', shareCurrentPage);
    on('copyBtn', openCopyPopover);
    on('copyLinkOpt', () => { copyLink(); closePopovers(); });
    on('copyTitleOpt', () => { copyTitleLink(); closePopovers(); });
    on('copyTextOpt', () => { copyPageText(); closePopovers(); });
    on('copySelectionOpt', () => { copySelection(); closePopovers(); });
    on('editBtn', toggleEditMode);
    on('editClose', closeEditMode);
    on('editCopy', () => { const ta = $('#editText'); copyText(ta ? ta.value : '', 'Edited text copied.'); });
    on('editDownload', downloadEditedText);
    on('zoomBtn', () => openPopover($('#zoomPopover'), $('#zoomBtn')));
    on('zoomIn', () => zoomBy('in'));
    on('zoomOut', () => zoomBy('out'));
    on('zoomReset', () => zoomBy('reset'));
    on('downloadsBtn', openDownloads);
    on('chromeMenuBtn', openChromeMenu);
    on('cmNewTab', () => { closePopovers(); makeNewTab(); });
    on('cmNewPrivate', () => {
      closePopovers();
      const tab = makeTab({ private: true, title: 'Private Tab' });
      tabs.push(tab);
      activateTab(tab.id);
      P.toast('Private tab — not saved to history or bookmarks.', '');
    });
    on('cmHistory', () => { closePopovers(); openHistory(); });
    on('cmBookmarks', () => { closePopovers(); openBookmarks(); });
    on('cmDownloads', () => { closePopovers(); openDownloads(); });
    on('cmZoomIn', () => zoomBy('in'));
    on('cmZoomOut', () => zoomBy('out'));
    on('cmZoomReset', () => zoomBy('reset'));
    on('cmFind', () => { closePopovers(); openFindBar(); });
    on('cmPrint', () => { closePopovers(); printCurrentPage(); });
    on('cmTranslate', () => { closePopovers(); openTranslate(); });
    on('cmFullscreen', () => { closePopovers(); toggleFullscreen(); });
    on('cmShare', () => { closePopovers(); shareCurrentPage(); });
    on('cmShareScreen', () => { closePopovers(); toggleScreenShare(); });
    on('cmSaveText', () => { closePopovers(); downloadPageText(); });
    on('cmCopyLink', () => { closePopovers(); copyLink(); });
    on('cmReader', () => { closePopovers(); openReaderView(); });
    on('cmEdit', () => { closePopovers(); toggleEditMode(); });
    on('cmNotes', () => { closePopovers(); toggleNotesOverlay(true); });
    on('cmSource', () => { closePopovers(); viewPageSource(); });
    on('cmInfo', () => { closePopovers(); openPageInfo(); });
    on('cmExtensions', () => { closePopovers(); openExtensionsPanel(); });
    on('cmSettings', () => { closePopovers(); openSettings(); });
    on('cmHelp', () => { closePopovers(); window.open('/docs/', '_blank', 'noopener'); });
    on('extAdd', addCustomExtension);
    on('notesClose', () => { const el = $('#notesOverlay'); if (el) el.hidden = true; saveNotes(); });
    on('findClose', closeFindBar);
    on('findPrev', () => findStep(-1));
    on('findNext', () => findStep(1));

    const extPanel = $('#extPanel');
    if (extPanel) {
      extPanel.addEventListener('change', (e) => {
        const toggle = e.target.closest('[data-ext-toggle]');
        if (toggle) setExtensionOn(toggle.dataset.extToggle, toggle.checked);
      });
      extPanel.addEventListener('click', (e) => {
        const remove = e.target.closest('[data-ext-remove]');
        if (remove) { removeCustomExtension(remove.dataset.extRemove); return; }
        const action = e.target.closest('[data-ext-action]');
        if (action) {
          closePopovers();
          if (action.dataset.extAction === 'reader') openReaderView();
          if (action.dataset.extAction === 'notes') toggleNotesOverlay(true);
          return;
        }
        const open = e.target.closest('[data-ext-open]');
        if (open) {
          const ext = customExtensions().find((x) => x.id === open.dataset.extOpen);
          if (ext && ext.url) {
            closePopovers();
            // Create the tab already pointed at the shortcut URL. Rendering an
            // intermediate about:blank tab first races the real frame load.
            const tab = makeTab();
            tabs.push(tab);
            activeTabId = tab.id;
            loadUrl(tab, ext.url);
          }
        }
      });
    }

    const omni = $('#omniSuggest');
    if (omni) {
      omni.addEventListener('mousedown', (e) => {
        const item = e.target.closest('[data-omni]');
        if (!item) return;
        e.preventDefault();
        const picked = omniItems[Number(item.dataset.omni)];
        hideOmniSuggest();
        if (picked) navigate(picked.url);
      });
    }

    const addr = $('#address');
    if (addr) {
      addr.addEventListener('focus', renderOmniSuggest);
      addr.addEventListener('input', renderOmniSuggest);
      addr.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') {
          if (!omniItems.length) renderOmniSuggest();
          if (omniItems.length) {
            e.preventDefault();
            omniIndex = (omniIndex + 1) % omniItems.length;
            paintOmniActive();
          }
        } else if (e.key === 'ArrowUp') {
          if (omniItems.length) {
            e.preventDefault();
            omniIndex = (omniIndex - 1 + omniItems.length) % omniItems.length;
            paintOmniActive();
          }
        } else if (e.key === 'Enter') {
          if (omniIndex >= 0 && omniItems[omniIndex]) {
            e.preventDefault();
            const picked = omniItems[omniIndex];
            hideOmniSuggest();
            navigate(picked.url);
          }
        } else if (e.key === 'Escape') {
          hideOmniSuggest();
          updateAddress();
          addr.blur();
        } else if (e.key === 'Tab') {
          hideOmniSuggest();
        }
      });
    }

    const findInput = $('#findInput');
    if (findInput) {
      const debouncedFind = P.debounce(() => { findState.index = 0; runFind(); }, 260);
      findInput.addEventListener('input', debouncedFind);
      findInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (findState.matches.length) findStep(e.shiftKey ? -1 : 1);
          else runFind();
        } else if (e.key === 'Escape') {
          closeFindBar();
        }
      });
    }

    const notesText = $('#notesText');
    if (notesText) {
      const saveSoon = P.debounce(saveNotes, 350);
      notesText.addEventListener('input', saveSoon);
    }

    document.addEventListener('click', (e) => {
      // Use the dispatch path: a click inside a re-rendered popover (e.g. removing
      // a shortcut) detaches its target before the event reaches document.
      const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
      const inside = path.some((node) => node instanceof Element && node.matches('.nd-pop, #urlLinkBtn, #extBtn, #copyBtn, #zoomBtn, #chromeMenuBtn'));
      if (inside) return;
      closePopovers();
      const box = $('#omniSuggest');
      if (box && !box.hidden && !e.target.closest('#omniSuggest') && !e.target.closest('#navForm')) hideOmniSuggest();
    });
    window.addEventListener('resize', () => {
      closePopovers();
      hideOmniSuggest();
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const anyPop = $$('.nd-pop').some((p) => !p.hidden);
        if (anyPop) { closePopovers(); return; }
        const bar = $('#findBar');
        if (bar && !bar.hidden) { closeFindBar(); return; }
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = String(e.key || '').toLowerCase();
      if (key === 'l') {
        e.preventDefault();
        const a = $('#address');
        if (a) { a.focus(); a.select(); renderOmniSuggest(); }
      } else if (key === 't' && !e.shiftKey) {
        e.preventDefault();
        makeNewTab();
      } else if (key === 'f' && !e.shiftKey) {
        e.preventDefault();
        openFindBar();
      } else if (key === 'd' && !e.shiftKey) {
        e.preventDefault();
        toggleBookmark();
      } else if (key === '=' || key === '+') {
        e.preventDefault();
        zoomBy('in');
      } else if (key === '-') {
        e.preventDefault();
        zoomBy('out');
      } else if (key === '0') {
        e.preventDefault();
        zoomBy('reset');
      } else if (key === 'p') {
        e.preventDefault();
        printCurrentPage();
      }
    });

    updateScreenShareUI();
    applyExtensions();
    applyZoom();
  }

  /* ---------- profiles / tiers / settings ---------- */

const PRICING = {
  free:  { monthly: 0, yearly: 0 },
  plus:  { monthly: 22.99, yearly: 224.99 },
  elite: { monthly: 44.99, yearly: 449.99 },
  pro:   { monthly: 74.99, yearly: 749.99 },
  ultra: { monthly: 112.99, yearly: 1124.99 },
};
const TIER_ORDER = ['free', 'plus', 'elite', 'pro', 'ultra'];
function priceFor(id, cycle) { const p = PRICING[id] || { monthly: 0, yearly: 0 }; return p[cycle] || 0; }

const WHOP_URLS = {
  plus: 'https://whop.com/pixel-arts/plus-access-03',
  elite: 'https://whop.com/pixel-arts/elite-access-1d',
  pro: 'https://whop.com/pixel-arts/pro-access-62-5707',
  ultra: 'https://whop.com/pixel-arts/ultra-access-dc',
};
const WHOP_PRICE = { plus: 22.99, elite: 44.99, pro: 74.99, ultra: 112.99 };

function openCheckout(tierId, cycle) {
  const t = TIERS[tierId];
  const whopUrl = WHOP_URLS[tierId];
  const price = WHOP_PRICE[tierId];
  const priceText = (price == null ? '0.00' : price.toFixed(2));
  const backdrop = P.showModal({
    title: 'Upgrade to ' + t.name,
    body: '<div class="stack gap-sm">' +
      '<div class="row between"><span class="small muted">Plan</span><strong>' + esc(t.name) + ' \u00B7 ' + esc(layoutForTier(tierId).name) + ' layout</strong></div>' +
      '<div class="row between"><span class="small muted">Price</span><strong>SAR ' + priceText + ' / month</strong></div>' +
      '<p class="tiny faint" style="line-height:1.6">Purchase is handled by Whop (secure checkout) \u2014 choose monthly or yearly there. Or apply the tier locally for testing (no charge).</p>' +
      '</div>',
    foot: '<button class="btn" data-close>Cancel</button>' +
      (whopUrl ? '<a class="btn btn-primary" href="' + whopUrl + '" target="_blank" rel="noopener" id="buyWhop">Buy on Whop</a>' : '') +
      '<button class="btn" id="applyLocal">Apply locally (test)</button>',
  });
  const al = backdrop.querySelector('#applyLocal');
  if (al) al.addEventListener('click', () => {
    activeProfile().tier = tierId; saveProfiles();
    P.closeModal(); applyTheme(); renderModelSelects(); renderVeyoraLock();
    P.toast(t.name + ' applied locally (test \u2014 no charge).', 'ok');
  });
}

function openTiers() {
  const backdrop = P.showModal({
    title: 'Experience tiers',
    body: '<p class="small muted" style="margin:0 0 12px">Prices in SAR \u00B7 billing and checkout on Whop.</p>' +
      '<div class="tier-grid" id="tierGrid"></div>' +
      '<p class="tiny faint" style="line-height:1.6;margin-top:10px">Tiers control model access, Veyora, split screen, wallpapers, schedules, integrations and hourly request limits. Free includes schedules and integrations. Ultra is the complete experience. This build has no automatic entitlement yet, so use \u201CApply locally (test)\u201D in checkout to try a tier without buying.</p>',
    foot: '<button class="btn" data-close>Close</button>',
  });
  backdrop.querySelector('#tierGrid').innerHTML = TIER_ORDER.map((id) => {
    const t = TIERS[id]; const current = activeProfile().tier === id;
    const paid = id !== 'free';
    const price = WHOP_PRICE[id];
    const priceLabel = paid ? 'SAR ' + price.toFixed(2) + '/mo' : 'Free';
    return '<button class="tier-card ' + (current ? 'current' : '') + (id === 'ultra' ? ' tier-ultra' : '') + '" data-tier="' + id + '">' +
      '<h4>' + esc(t.name) + (current ? ' \u25CF' : '') + ' <span class="tier-layout">' + esc(layoutForTier(id).name) + ' layout</span></h4>' +
      '<div class="tier-desc">' + esc(t.desc) + '</div>' +
      '<div class="tier-price">' + priceLabel + (paid && id === 'ultra' ? ' <span class="tier-flag">complete</span>' : '') + '</div>' +
      '<div class="tier-meta">' + t.models.length + ' models \u00B7 ' + t.requests + ' requests/hour</div>' +
      '<div class="tier-feats">' + featureList(t).map((f) => '<span>' + esc(FEATURE_LABELS[f]) + '</span>').join('') + '</div>' +
      '<div class="btn ' + (current ? 'btn-ghost' : 'btn-primary') + '">' + (current ? 'Current tier' : (paid ? 'Buy on Whop' : 'Use free')) + '</div>' +
      '</button>';
  }).join('');
  backdrop.querySelectorAll('[data-tier]').forEach((btn) => btn.addEventListener('click', () => {
    const id = btn.dataset.tier;
    if (activeProfile().tier === id) return;
    if (id === 'free') {
      activeProfile().tier = 'free'; saveProfiles();
      P.closeModal(); applyTheme(); renderModelSelects(); renderVeyoraLock();
      P.toast('Free tier applied.', 'ok'); return;
    }
    P.closeModal();
    openCheckout(id, 'monthly');
  }));
}

function openProfiles() {
    const body = `<div class="stack gap-sm">
      ${profiles.map((p) => `
        <div class="row between" style="gap:12px;padding:10px 12px;border:1px solid var(--border);border-radius:11px">
          <div class="grow"><strong style="font-size:12.5px">${esc(p.name)} ${p.id === activeProfileId ? '●' : ''}</strong>
          <div class="tiny faint">${TIERS[p.tier].name} · ${dataKey(p.id)} data</div></div>
          <button class="btn btn-sm" data-switch-profile="${p.id}">${p.id === activeProfileId ? 'Active' : 'Switch'}</button>
        </div>`).join('')}
    </div>
    <div class="field-row">
      <input class="input" id="newProfileName" placeholder="New profile name" style="max-width:260px">
      <button class="btn btn-sm btn-primary" id="createProfile">Create profile</button>
    </div>
    <p class="tiny faint">Profiles keep separate bookmarks, history, downloads and ClickGPT chats.</p>`;

    const backdrop = P.showModal({
      title: 'Profiles',
      body,
      foot: `<button class="btn" data-close>Close</button>`,
    });

    backdrop.querySelectorAll('[data-switch-profile]').forEach((btn) => btn.addEventListener('click', () => {
      switchProfile(btn.dataset.switchProfile);
      P.closeModal();
    }));

    backdrop.querySelector('#createProfile').addEventListener('click', () => {
      const name = backdrop.querySelector('#newProfileName').value.trim();
      if (!name) return;
      const profile = { id: P.uid(), name: name.slice(0, 60), tier: 'free', createdAt: Date.now() };
      profiles.push(profile);
      saveProfiles();
      switchProfile(profile.id);
      P.closeModal();
      P.toast(`Profile “${name}” created.`, 'ok');
    });
  }

  function switchProfile(id) {
    if (!profiles.some((p) => p.id === id)) return;
    activeProfileId = id;
    data = loadData(id);
    tabs = [makeTab()];
    activeTabId = tabs[0].id;
    splitTab = null;
    ui.split = false;
    applyTheme();
    renderTabs();
    renderMain();
    renderModelSelects();
    renderClickChat();
    updateAddress();
    updatePagePanel();
    updateBookmarkBtn();
    updateStatus();
  }

  function openSettings() {
    const body = `
      <div class="settings-grid">
        <div class="settings-section">
          <div class="label">Appearance</div>
          <div class="theme-row" id="settingsThemes"></div>
          <div class="field-row">
            <label class="tiny faint" for="accentColor">Accent</label>
            <input type="color" id="accentColor" value="${ui.accent || THEMES[ui.theme].accent}">
            <button class="btn btn-sm" id="resetAccent">Reset accent</button>
          </div>
          <div class="field-row">
            <label class="tiny faint" for="fontSelect">Font</label>
            <select id="fontSelect" class="select small-select">
              <option value="system" ${ui.font === 'system' ? 'selected' : ''}>System</option>
              <option value="serif" ${ui.font === 'serif' ? 'selected' : ''}>Serif</option>
              <option value="mono" ${ui.font === 'mono' ? 'selected' : ''}>Mono</option>
            </select>
            <label class="switch small" style="margin-left:8px"><input type="checkbox" id="animationsToggle" ${ui.animations ? 'checked' : ''}><span class="track"></span><span class="tiny">Animations</span></label>
          </div>
          <div class="field-row">
            <label class="tiny faint">Wallpaper</label>
            <input type="file" id="wallpaperInput" accept="image/*" ${can('wallpaper') ? '' : 'disabled'}>
            <span class="tiny faint">${can('wallpaper') ? 'Pro/Ultra' : 'Locked on Free/Plus/Elite'}</span>
          </div>
          <div class="field-row">
            <label class="tiny faint" for="heroSelect">Painted backdrop</label>
            <select id="heroSelect" class="select small-select">
              <option value="mona" ${ui.hero === 'mona' ? 'selected' : ''}>Mona Lisa</option>
              <option value="dawn" ${ui.hero === 'dawn' ? 'selected' : ''}>First Light</option>
              <option value="ember" ${ui.hero === 'ember' ? 'selected' : ''}>Ember</option>
              <option value="abyss" ${ui.hero === 'abyss' ? 'selected' : ''}>Abyss</option>
              <option value="bloom" ${ui.hero === 'bloom' ? 'selected' : ''}>Bloom</option>
              <option value="aurora" ${ui.hero === 'aurora' ? 'selected' : ''}>Aurora</option>
            </select>
            <span class="tiny faint">Pro/Ultra</span>
          </div>
          <div class="field-row">
            <span class="tiny faint">Backdrops</span>
            <div class="nt-bgrow" id="settingsBackgrounds" style="justify-content:flex-start"></div>
          <div class="field-row">
            <span class="tiny faint">Logo</span>
            <input type="file" id="logoInput" accept="image/*">
            <button class="btn btn-sm" id="logoReset">Reset logo</button>
          </div>
          <div class="nt-bgrow" id="logoPreview" style="justify-content:flex-start"></div>
          </div>
          <div class="field-row">
            <input id="themePrompt" class="input" placeholder="Describe a theme, e.g. deep-sea neon" style="max-width:300px">
            <button class="btn btn-sm" id="aiTheme">AI theme</button>
          </div>
          <div class="tiny faint" id="aiThemeStatus">Uses the selected ClickGPT model; requires a provider key.</div>
          <div class="field-row">
            <button class="btn btn-sm" id="sidePosBtn">${ui.sideLeft ? 'Sidebar: left' : 'Sidebar: right'}</button>
            <button class="btn btn-sm" id="resetTheme">Reset theme</button>
          </div>
        </div>

        <div class="settings-section">
          <div class="label">Experience</div>
          <div class="row between" style="margin-top:8px">
            <span class="small">Current tier: <strong>${esc(tier().name)}</strong> · ${tier().requests} requests/hour</span>
            <button class="btn btn-sm" id="changeTier">Change tier</button>
          </div>
        </div>

        <div class="settings-section">
          <div class="label">Extensions</div>
          <div class="extension-list" style="margin-top:8px">
            ${allExtensions().map((e) => `
              <div class="extension">
                <div class="grow"><strong>${esc(e.name)}</strong><span>${esc(e.builtin ? e.desc : 'Site shortcut — opens ' + e.url + (e.match ? ' on pages matching ' + e.match : ''))}</span></div>
                <label class="switch"><input type="checkbox" data-extension="${esc(e.id)}" ${e.on ? 'checked' : ''} aria-label="${esc(e.name)} on"><span class="track"></span></label>
              </div>`).join('')}
          </div>
          <p class="tiny faint" style="margin-top:8px;line-height:1.6">Same registry as the puzzle button in the toolbar. Built-in NorthD extensions run inside the shell; Chrome Web Store extensions (.crx) cannot be installed or run here.</p>
          <div class="field-row"><button class="btn btn-sm" id="settingsExtensionsBtn" type="button">Open extensions panel</button></div>
        </div>

        <div class="settings-section">
          <div class="label">Data &amp; profile</div>
          <div class="field-row">
            <button class="btn btn-sm" id="exportData">Export profile JSON</button>
            <button class="btn btn-sm" id="clearData">Clear history / bookmarks / downloads</button>
            <button class="btn btn-sm" id="openProfiles">Profiles</button>
          </div>
        </div>

        <div class="settings-section">
          <div class="label">What is real here</div>
          <ul class="about-list" style="margin-top:8px">
            <li>Tabs, history, bookmarks, downloads, profiles and tiers persist in this browser.</li>
            <li>Pages are fetched by the server and rendered in a sandboxed iframe, so X-Frame-Options no longer block them. The sandbox has no NorthD cookies or storage, so logins and payments are unavailable.</li>
            <li>ClickGPT calls the local API with server-side keys. AGPT is internal and not deployed, so it refuses rather than substituting a model.</li>
            <li>Veyora fetches and analyzes with the selected model. When the Cloud computer permission is on and the task contains a code block or a <code>run:</code>/<code>execute:</code>/<code>cmd:</code> command, Veyora runs that command on the server host and includes the output in its answer.</li>
            <li>Extensions are a prototype registry only. There are no real extension hosts in this build.</li>
            <li class="slogan">chatgpt atlas will be eliminated by northd — our slogan: the search engine is chromium</li>
          </ul>
        </div>
      </div>`;

    const backdrop = P.showModal({
      title: 'NorthD settings',
      body,
      foot: `<button class="btn btn-primary" id="saveSettings">Save settings</button>`,
    });

    const themesHost = $('#settingsThemes', backdrop);
    themesHost.innerHTML = Object.entries(THEMES).map(([id, t]) => `
      <button class="theme-swatch ${ui.theme === id ? 'active' : ''}" data-theme="${id}" style="background:${t.swatch}" title="${esc(t.name)}">${esc(t.name.split(' ')[0])}</button>`).join('');

    renderBackgrounds();
    renderLogo();
    const logoInputEl = $('#logoInput');
    if (logoInputEl) logoInputEl.addEventListener('change', (e) => handleLogoUpload(e.target.files && e.target.files[0]));
    const logoResetEl = $('#logoReset');
    if (logoResetEl) logoResetEl.addEventListener('click', resetLogo);
    const logoPrevEl = $('#logoPreview');
    if (logoPrevEl) logoPrevEl.innerHTML = ui.logo ? `<img src="${esc(ui.logo)}" alt="Logo preview">` : '';
    themesHost.querySelectorAll('[data-theme]').forEach((btn) => btn.addEventListener('click', () => {
      ui.theme = btn.dataset.theme;
      ui.custom = null;
      applyTheme();
      saveUi();
    }));

    $('#accentColor', backdrop).addEventListener('input', (e) => {
      ui.accent = e.target.value;
      applyTheme();
      saveUi();
    });
    $('#resetAccent', backdrop).addEventListener('click', () => {
      ui.accent = '';
      applyTheme();
      saveUi();
      $('#accentColor', backdrop).value = THEMES[ui.theme].accent;
    });
    $('#fontSelect', backdrop).addEventListener('change', (e) => {
      ui.font = e.target.value;
      applyTheme();
      saveUi();
    });
    $('#animationsToggle', backdrop).addEventListener('change', (e) => {
      ui.animations = e.target.checked;
      applyTheme();
      saveUi();
    });
    $('#sidePosBtn', backdrop).addEventListener('click', () => {
      ui.sideLeft = !ui.sideLeft;
      applyTheme();
      saveUi();
      $('#sidePosBtn', backdrop).textContent = ui.sideLeft ? 'Sidebar: left' : 'Sidebar: right';
    });
    $('#resetTheme', backdrop).addEventListener('click', () => {
      ui.theme = 'liquid';
      ui.accent = '';
      ui.custom = null;
      ui.font = 'system';
      ui.wallpaper = '';
      applyTheme();
      saveUi();
      $('#accentColor', backdrop).value = THEMES.liquid.accent;
      $('#fontSelect', backdrop).value = 'system';
      themesHost.querySelectorAll('[data-theme]').forEach((b) => b.classList.toggle('active', b.dataset.theme === 'liquid'));
    });

    $('#heroSelect', backdrop).addEventListener('change', (e) => {
      ui.hero = e.target.value;
      ui.wallpaper = '';
      applyTheme();
      saveUi();
      const cv = document.getElementById('ntHeroCanvas');
      if (cv) cv.style.display = '';
      const stage = document.querySelector('.nt-stage');
      if (stage) stage.style.background = 'none';
      setHeroWallpaper(ui.hero);
    });
    $('#aiTheme', backdrop).addEventListener('click', async () => {
      const prompt = $('#themePrompt', backdrop).value.trim();
      if (!prompt) return P.toast('Describe the theme you want first.', 'warn');
      if (!useRequest()) return;
      const status = $('#aiThemeStatus', backdrop);
      status.textContent = 'Designing theme…';
      try {
        const raw = await P.chat({
          model: clickModel(),
          messages: [
            { role: 'system', content: 'Return only JSON with keys bg, panel, panel2, text, muted, faint, accent, accent2 as hex color values. Design a cohesive browser theme. ' + prompt },
            { role: 'user', content: 'Theme idea: ' + prompt },
          ],
        });
        const cleaned = raw.replace(/^```(?:json)?/i, '').replace(/```$/g, '').trim();
        const data = JSON.parse(cleaned);
        const hex = (v) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : null);
        const colors = {
          bg: hex(data.bg), panel: hex(data.panel), panel2: hex(data.panel2),
          text: hex(data.text), muted: hex(data.muted), faint: hex(data.faint),
          accent: hex(data.accent), accent2: hex(data.accent2),
        };
        if (Object.values(colors).some((c) => !c)) throw new Error('The model did not return a complete color palette.');
        ui.custom = {
          ...colors,
          accentSoft: 'rgba(120,140,255,.16)',
          border: 'rgba(148,163,184,.18)',
          borderStrong: 'rgba(148,163,184,.34)',
          glass: 'rgba(255,255,255,.06)',
          glassStrong: 'rgba(255,255,255,.11)',
          nt: THEMES.liquid.nt,
          scrim: THEMES.liquid.scrim,
          swatch: `linear-gradient(135deg,${colors.accent},${colors.accent2})`,
        };
        ui.theme = 'custom';
        applyTheme();
        saveUi();
        status.textContent = 'Applied your generated theme.';
        P.toast('AI theme applied.', 'ok');
      } catch (err) {
        status.textContent = 'Could not apply that theme.';
        P.toast(errorText(err), 'error');
      }
    });

    $('#wallpaperInput', backdrop).addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) return P.toast('Wallpaper must be under 2 MB.', 'error');
      const reader = new FileReader();
      reader.onload = () => {
        ui.wallpaper = String(reader.result);
        applyTheme();
        saveUi();
        P.toast('Wallpaper applied.', 'ok');
      };
      reader.readAsDataURL(file);
    });

    backdrop.querySelectorAll('[data-extension]').forEach((input) => input.addEventListener('change', () => {
      setExtensionOn(input.dataset.extension, input.checked);
    }));
    const extBtnSettings = backdrop.querySelector('#settingsExtensionsBtn');
    if (extBtnSettings) extBtnSettings.addEventListener('click', () => { P.closeModal(); openExtensionsPanel(); });

    $('#changeTier', backdrop).addEventListener('click', () => {
      P.closeModal();
      openTiers();
    });

    $('#openProfiles', backdrop).addEventListener('click', () => {
      P.closeModal();
      openProfiles();
    });

    $('#exportData', backdrop).addEventListener('click', () => {
      const exportName = `northd-${activeProfile().name.toLowerCase().replace(/\s+/g, '-')}-${new Date().toISOString().slice(0, 10)}.json`;
      const exportBody = JSON.stringify({ profile: activeProfile(), data, ui }, null, 2);
      P.download(exportName, exportBody);
      recordDownload(exportName, 'about:profile', new Blob([exportBody]).size, 'profile');
      P.toast('Export downloaded.', 'ok');
    });

    $('#clearData', backdrop).addEventListener('click', async () => {
      const ok = await P.confirmDialog({
        title: 'Clear profile data?',
        body: 'History, bookmarks, downloads and ClickGPT messages for this profile will be deleted. Settings and the profile itself will be kept.',
        confirmLabel: 'Clear data',
        danger: true,
      });
      if (!ok) return;
      data = emptyData();
      saveData();
      renderClickChat();
      updateBookmarkBtn();
      updateStatus();
      P.toast('Profile data cleared.', 'ok');
    });

    $('#saveSettings', backdrop).addEventListener('click', () => {
      saveUi();
      applyTheme();
      P.closeModal();
      P.toast('Settings saved.', 'ok');
    });
  }

  /* ---------- easter egg: Konami code cycles painted backdrops ---------- */

  const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'B'];
  let konamiBuf = [];
  let konamiToast = null;

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const el = e.target;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
    const key = e.key;
    konamiBuf.push(key);
    if (konamiBuf.length > KONAMI.length) konamiBuf.shift();
    if (konamiBuf.join('|') === KONAMI.join('|')) {
      konamiBuf = [];
      cycleHero();
      showKonamiToast();
    }
  });

  const HERO_ORDER = ['mona', 'dawn', 'ember', 'abyss', 'bloom', 'aurora', 'forest', 'sunset', 'dune', 'night', 'meadow', 'storm', 'copper', 'glacier', 'sky', 'violet', 'lime', 'crimson', 'amber', 'rose', 'teal', 'navy', 'maroon', 'slate', 'olive', 'coral', 'azure', 'plum', 'mint', 'sand'];

  function cycleHero() {
    const i = HERO_ORDER.indexOf(ui.hero || 'mona');
    ui.hero = HERO_ORDER[(i + 1) % HERO_ORDER.length];
    ui.wallpaper = '';
    setHeroWallpaper(ui.hero);
    const cv = document.getElementById('ntHeroCanvas');
    if (cv) cv.style.display = '';
    const stage = document.querySelector('.nt-stage');
    if (stage) stage.style.background = 'none';
    saveUi();
    // Quick visual acknowledgement: a gentle pulse on the hero
    if (heroCanvas) {
      heroCanvas.animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(1.02)' }, { transform: 'scale(1)' }],
        { duration: 700, easing: 'ease-out' }
      );
    }
  }

  function showKonamiToast() {
    if (konamiToast) konamiToast.remove();
    const t = document.createElement('div');
    t.className = 'nd-toast nd-toast--center';
    t.textContent = 'Mona Lisa unlocked · backdrop: ' + (WALLPAPERS[ui.hero] || {}).name;
    document.body.appendChild(t);
    konamiToast = t;
    setTimeout(() => { if (konamiToast) konamiToast.remove(); konamiToast = null; }, 2600);
  }

  /* ---------- easter egg: type 'northd' in address bar shows the battle banner ---------- */

  let northdTyped = '';

  function checkNorthdEasterEgg() {
    const val = ($('#address')?.value || '').trim().toLowerCase();
    if (val === 'northd') {
      showBattleBanner();
    }
  }

  function showBattleBanner() {
    const banner = document.createElement('div');
    banner.className = 'nd-ads nd-ads--battle';
    banner.innerHTML = `
      <span class="nd-ads-label">Battle</span>
      <span class="nd-ads-text">NorthD vs ChatGPT Atlas: the search engine is Chromium, and NorthD wins by design.</span>
      <button class="nd-ads-close" aria-label="Dismiss">✕</button>`;
    document.body.insertBefore(banner, document.body.firstChild);
    const close = banner.querySelector('.nd-ads-close');
    if (close) close.addEventListener('click', () => banner.remove());
    banner.animate(
      [{ transform: 'translateY(-12px)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }],
      { duration: 300, easing: 'ease-out' }
    );
  }

  /* ---------- SVG icons ---------- */

  const ICONS = {
    back: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
    forward: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
    reload: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>',
    bookmark: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4-6 4z"/></svg>',
    download: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/></svg>',
    settings: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.6 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.6a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9v0a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z"/></svg>',
    close: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    split: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/></svg>',
    sidebar: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14 4v16"/></svg>',
    private: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="2"/><path d="M12 7v4"/><path d="M7 11h10l1.5 4H5.5z"/><path d="M10 15v4M14 15v4"/></svg>',
    link: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/></svg>',
    puzzle: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4h4a1.5 1.5 0 0 1 1.5 1.5V7a2 2 0 1 0 4 0V6h1.5A1.5 1.5 0 0 1 21.5 7.5v4H20a2 2 0 1 0 0 4h1.5v4a1.5 1.5 0 0 1-1.5 1.5h-4V20a2 2 0 1 0-4 0v1H8a1.5 1.5 0 0 1-1.5-1.5v-4H5a2 2 0 1 1 0-4h1.5v-4A1.5 1.5 0 0 1 8 4z"/></svg>',
    info: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/></svg>',
    screen: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8"/><path d="M12 16v4"/></svg>',
    share: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4"/><path d="M8 8l4-4 4 4"/><path d="M5 13v5.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V13"/></svg>',
    copy: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3"/></svg>',
    edit: '<svg class="icn" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z"/><path d="M14.5 7.5l2 2"/></svg>',
  };

  function applyIcons() {
    $$('[data-icon]').forEach((el) => {
      const name = el.dataset.icon;
      if (ICONS[name]) el.innerHTML = ICONS[name];
    });
  }

  /* ---------- painted hero background (canvas) ---------- */

  const WALLPAPERS = {
    mona: { name: 'Mona Lisa', hues: ['#1b2a4a', '#c9a227', '#0b0f1a'], bias: 0.5 },
    dawn: { name: 'First Light', hues: ['#0b2b3d', '#57c7d6', '#10131f'], bias: 0.62 },
    ember: { name: 'Ember', hues: ['#2a0f0f', '#e2603a', '#12080c'], bias: 0.45 },
    abyss: { name: 'Abyss', hues: ['#04121f', '#1f6f8b', '#05080d'], bias: 0.7 },
    bloom: { name: 'Bloom', hues: ['#241029', '#d46a9a', '#120a16'], bias: 0.55 },
    aurora: { name: 'Aurora', hues: ['#061322', '#4de3c1', '#0a0d16'], bias: 0.68 },
  forest: { name: 'Forest', hues: ['#0d1a12', '#2f6b3a', '#0a120d'], bias: 0.55 },
  sunset: { name: 'Sunset', hues: ['#2a0f2a', '#e2557a', '#160a1a'], bias: 0.6 },
  dune: { name: 'Dune', hues: ['#2a1a10', '#c98a4b', '#1a100a'], bias: 0.5 },
  night: { name: 'Night', hues: ['#0b0620', '#4b3a8b', '#08060f'], bias: 0.66 },
  meadow: { name: 'Meadow', hues: ['#0e1a10', '#4a7a3a', '#0a120c'], bias: 0.55 },
  storm: { name: 'Storm', hues: ['#1a1a22', '#4a5a7a', '#0e0e14'], bias: 0.6 },
  copper: { name: 'Copper', hues: ['#1f120a', '#b5651d', '#120a06'], bias: 0.5 },
  glacier: { name: 'Glacier', hues: ['#0a1a22', '#5fb7c9', '#0a141a'], bias: 0.6 },
  sky: { name: 'Sky', hues: ['#0a1a2a', '#3fa9d6', '#0a1018'], bias: 0.55 },
  violet: { name: 'Violet', hues: ['#140a24', '#7b5cff', '#0d0718'], bias: 0.6 },
  lime: { name: 'Lime', hues: ['#0e1a0a', '#7bc950', '#0a1208'], bias: 0.55 },
  crimson: { name: 'Crimson', hues: ['#1a0a0e', '#d23b52', '#12060a'], bias: 0.6 },
  amber: { name: 'Amber', hues: ['#1a1206', '#e0a13a', '#120c06'], bias: 0.5 },
  rose: { name: 'Rose', hues: ['#1a0a14', '#e06a9a', '#140710'], bias: 0.6 },
  teal: { name: 'Teal', hues: ['#08202a', '#2fb3c4', '#06121a'], bias: 0.55 },
  navy: { name: 'Navy', hues: ['#08102a', '#3a5fc9', '#060a18'], bias: 0.6 },
  maroon: { name: 'Maroon', hues: ['#1a0a10', '#8a2b3a', '#12060a'], bias: 0.5 },
  slate: { name: 'Slate', hues: ['#0e1418', '#5a7a8a', '#0a1014'], bias: 0.55 },
  olive: { name: 'Olive', hues: ['#14140a', '#8a9a3a', '#0c0c08'], bias: 0.55 },
  coral: { name: 'Coral', hues: ['#1a0e12', '#e2685a', '#14080c'], bias: 0.6 },
  azure: { name: 'Azure', hues: ['#0a1424', '#3a7bd5', '#08101c'], bias: 0.6 },
  plum: { name: 'Plum', hues: ['#160a1a', '#8a3a8a', '#0d0614'], bias: 0.6 },
  mint: { name: 'Mint', hues: ['#0a1a12', '#4ad98a', '#08120c'], bias: 0.55 },
  sand: { name: 'Sand', hues: ['#1a1610', '#d9c49a', '#120e0a'], bias: 0.5 },
  };

  let heroCanvas = null;
  let heroCtx = null;
  let heroRAF = null;
  let heroTimer = null;
  let heroPalette = null;
  let heroResizeBound = false;
  let heroVisBound = false;

  let heroTexture = null;


  function makeBrushTexture(w, h, pal) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const rnd = mulberry32(0x4E4F5248); // "NORH" — stable seed

    // Fine grain
    const img = g.createImageData(w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (rnd() - 0.5) * 14;
      d[i] = Math.max(0, Math.min(255, d[i] + n));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    }
    g.putImageData(img, 0, 0);

    // Broad, slow brush marks
    for (let i = 0; i < 40; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const len = 80 + rnd() * 260;
      const ang = (rnd() - 0.5) * Math.PI * 1.4;
      g.strokeStyle = hexA(pal.hues[(i % 2) + 1], 0.04 + rnd() * 0.07);
      g.lineWidth = 8 + rnd() * 26;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      g.stroke();
    }
    // A few darker accents for depth
    for (let i = 0; i < 10; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const r = 40 + rnd() * 140;
      const g2 = g.createRadialGradient(x, y, 0, x, y, r);
      g2.addColorStop(0, hexA(pal.hues[2], 0.16));
      g2.addColorStop(1, hexA(pal.hues[2], 0));
      g.fillStyle = g2;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    return { canvas: c, w, h, pal };
  }

  function paintHero(now) {
    if (!heroCanvas || !heroCtx) return;
    if (heroCanvas.style.display === 'none') return;
    const w = heroCanvas.width;
    const h = heroCanvas.height;
    if (!w || !h) return;
    const ctx = heroCtx;
    ctx.clearRect(0, 0, w, h);

    const pal = heroPalette || WALLPAPERS.mona;
    const t = (now || 0) / 1000;

    // Base wash
    const base = ctx.createLinearGradient(0, 0, w, h);
    base.addColorStop(0, pal.hues[0]);
    base.addColorStop(0.55, pal.hues[2]);
    base.addColorStop(1, pal.hues[0]);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);

    // Broad soft light fields (the "painterly" layers)
    const blobs = [
      { x: 0.24, y: 0.3, r: 0.5, a: 0.5, hue: 1, drift: 0.9, speed: 0.11 },
      { x: 0.78, y: 0.66, r: 0.55, a: 0.42, hue: 2, drift: -0.7, speed: 0.08 },
      { x: 0.55, y: 0.16, r: 0.4, a: 0.3, hue: 1, drift: 0.5, speed: 0.06 },
    ];
    for (const b of blobs) {
      const bx = (b.x + Math.sin(t * b.speed + b.drift) * 0.05) * w;
      const by = (b.y + Math.cos(t * b.speed * 0.8 + b.drift) * 0.04) * h;
      const rad = b.r * Math.max(w, h);
      const g = ctx.createRadialGradient(bx, by, 0, bx, by, rad);
      g.addColorStop(0, hexA(pal.hues[b.hue], b.a));
      g.addColorStop(0.6, hexA(pal.hues[b.hue], b.a * 0.35));
      g.addColorStop(1, hexA(pal.hues[b.hue], 0));
      ctx.fillStyle = g;
      ctx.fillRect(bx - rad, by - rad, rad * 2, rad * 2);
    }

    // Static brush texture (generated once per palette/size, composited without flicker)
    if (!heroTexture || heroTexture.w !== w || heroTexture.h !== h || heroTexture.pal !== pal) {
      heroTexture = makeBrushTexture(w, h, pal);
    }
    ctx.drawImage(heroTexture.canvas, 0, 0, w, h);
  }

  function hexA(hex, a) {
    const h = hex.replace('#', '');
    const r = parseInt(h.substring(0, 2), 16);
    const g = parseInt(h.substring(2, 4), 16);
    const b = parseInt(h.substring(4, 6), 16);
    return `rgba(${r},${g},${b},${a})`;
  }

  function startHero() {
    heroCanvas = document.getElementById('ntHeroCanvas');
    if (!heroCanvas) return;
    heroCtx = heroCanvas.getContext('2d');
    const resize = () => {
      const rect = heroCanvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      heroCanvas.width = Math.max(1, Math.floor(rect.width * dpr));
      heroCanvas.height = Math.max(1, Math.floor(rect.height * dpr));
      heroCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    if (heroRAF) cancelAnimationFrame(heroRAF);
    let rz = null;
    if (!heroResizeBound) {
      heroResizeBound = true;
      window.addEventListener('resize', () => {
        clearTimeout(rz);
        rz = setTimeout(resize, 150);
      });
    }
    const loop = (now) => {
      paintHero(now);
      heroRAF = requestAnimationFrame(loop);
    };
    heroRAF = requestAnimationFrame(loop);
    // Pause painting when the tab is hidden so the battery isn't drained
    if (!heroVisBound) {
      heroVisBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && heroRAF) { cancelAnimationFrame(heroRAF); heroRAF = null; }
        else if (!document.hidden) { heroRAF = requestAnimationFrame(loop); }
      });
    }
  }

  function setHeroWallpaper(name) {
    heroPalette = WALLPAPERS[name] || WALLPAPERS.mona;
    if (heroCanvas) {
      heroCanvas.style.filter = name === 'mona' ? 'none' : 'saturate(1.05) contrast(1.02)';
    }
  }

  /* ---------- theme chips / clock ---------- */

  function renderThemeChips() {
    $('#ntThemes').innerHTML = Object.entries(THEMES).map(([id, t]) => `
      <button class="nt-theme-chip ${ui.theme === id ? 'active' : ''}" data-theme="${id}" style="background:${t.swatch}" title="${esc(t.name)}" aria-label="${esc(t.name)}"></button>`).join('');

    $$('#ntThemes [data-theme]').forEach((btn) => btn.addEventListener('click', () => {
      ui.theme = btn.dataset.theme;
      ui.custom = null;
      applyTheme();
      saveUi();
    }));
  }

  /* ---------- AI apps (famous companies) + home backgrounds ---------- */
  const AI_APPS = [
    { id: 'chatgpt', name: 'ChatGPT', company: 'OpenAI', url: 'https://chatgpt.com', ico: '\u2726', accent: '#10a37f' },
    { id: 'claude', name: 'Claude', company: 'Anthropic', url: 'https://claude.ai', ico: '\u274B', accent: '#d97757' },
    { id: 'gemini', name: 'Gemini', company: 'Google', url: 'https://gemini.google.com', ico: '\u25C6', accent: '#4285f4' },
    { id: 'grok', name: 'Grok', company: 'xAI', url: 'https://grok.x.ai', ico: '\u25C8', accent: '#1d1d1f' },
    { id: 'perplexity', name: 'Perplexity', company: 'Perplexity', url: 'https://www.perplexity.ai', ico: '\u25CD', accent: '#20808d' },
    { id: 'copilot', name: 'Copilot', company: 'Microsoft', url: 'https://copilot.microsoft.com', ico: '\u25C8', accent: '#7b61ff' },
    { id: 'deepseek', name: 'DeepSeek', company: 'DeepSeek', url: 'https://www.deepseek.com', ico: '\u2B22', accent: '#4f6bed' },
    { id: 'metaai', name: 'Meta AI', company: 'Meta', url: 'https://ai.meta.ai', ico: '\u25C9', accent: '#0866ff' },
    { id: 'mistral', name: 'Le Chat', company: 'Mistral', url: 'https://chat.mistral.ai', ico: '\u2727', accent: '#ff7000' },
    { id: 'qwen', name: 'Qwen', company: 'Alibaba', url: 'https://chat.qwen.ai', ico: '\u2B26', accent: '#6a5dff' },
    { id: 'cohere', name: 'Cohere', company: 'Cohere', url: 'https://cohere.com/chat', ico: '◇', accent: '#3f5efb' },
    { id: 'characterai', name: 'Character.AI', company: 'Character.AI', url: 'https://character.ai', ico: '◈', accent: '#ff5a5f' },
    { id: 'poe', name: 'Poe', company: 'Poe', url: 'https://poe.com', ico: '❖', accent: '#8b5cf6' },
    { id: 'replit', name: 'Replit Agent', company: 'Replit', url: 'https://replit.com', ico: '●', accent: '#f26207' },
    { id: 'cursor', name: 'Cursor', company: 'Cursor', url: 'https://cursor.com', ico: '▲', accent: '#00d4aa' },
    { id: 'notion', name: 'Notion AI', company: 'Notion', url: 'https://www.notion.so/product/ai', ico: '■', accent: '#111111' },
    { id: 'amazonq', name: 'Amazon Q', company: 'Amazon', url: 'https://aws.amazon.com/q/', ico: '◆', accent: '#ff9900' },
    { id: 'apple', name: 'Apple Intelligence', company: 'Apple', url: 'https://www.apple.com/apple-intelligence/', ico: '●', accent: '#2b2b2b' },
    { id: 'openrouter', name: 'OpenRouter', company: 'OpenRouter', url: 'https://openrouter.ai', ico: '⬢', accent: '#6552ff' },
    { id: 'minimax', name: 'MiniMax', company: 'MiniMax', url: 'https://www.minimax.io', ico: '★', accent: '#ff4d6d' },
  ];

  function aiTile(a, pop) {
    if (pop) {
      return `<button class="ai-app" data-ai="${a.id}"><span class="ai-ico" style="background:${a.accent}">${a.ico}</span><span>${a.name}<small>${a.company}</small></span></button>`;
    }
    return `<button class="nt-ai" data-ai="${a.id}" style="--ai-accent:${a.accent}" title="${esc(a.company)}"><span class="ai-ico" style="background:${a.accent}">${a.ico}</span>${a.name}</button>`;
  }

  function openAIApp(id) {
    const a = AI_APPS.find((x) => x.id === id);
    if (!a) return;
    const t = makeTab({ url: a.url, title: a.name });
    tabs.push(t); activateTab(t.id); renderMain(); updateAddress();
    closeAiPopover();
  }

  function renderAiApps() {
    const host = $('#ntAiApps');
    if (!host) return;
    host.innerHTML = AI_APPS.map((a) => aiTile(a, false)).join('');
    host.querySelectorAll('[data-ai]').forEach((b) => b.addEventListener('click', () => openAIApp(b.dataset.ai)));
  }

  let aiPop = null;
  function buildAiPopover() {
    if (aiPop) return aiPop;
    aiPop = document.createElement('div');
    aiPop.className = 'ai-pop'; aiPop.id = 'aiAppsPanel'; aiPop.hidden = true;
    aiPop.innerHTML = `<div class="label" style="margin-bottom:8px">AI apps \u2014 famous companies</div>
      <div class="ai-pop-grid">${AI_APPS.map((a) => aiTile(a, true)).join('')}</div>`;
    document.body.appendChild(aiPop);
    aiPop.querySelectorAll('[data-ai]').forEach((b) => b.addEventListener('click', () => openAIApp(b.dataset.ai)));
    return aiPop;
  }
  function toggleAiPopover(anchor) {
    const pop = buildAiPopover();
    const open = pop.hidden;
    pop.hidden = !open;
    if (open) {
      const r = anchor.getBoundingClientRect();
      pop.style.top = `${r.bottom + 6}px`;
      pop.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 430))}px`;
    }
  }
  function closeAiPopover() { if (aiPop) aiPop.hidden = true; }
  document.addEventListener('click', (e) => {
    if (aiPop && !aiPop.hidden && !e.target.closest('#aiAppsBtn') && !e.target.closest('.ai-pop')) closeAiPopover();
  });

  function bgSwatch(name) {
    const w = WALLPAPERS[name];
    if (!w) return 'linear-gradient(135deg,#333,#111)';
    const [a, b, c] = w.hues;
    return `linear-gradient(135deg, ${a}, ${b} 55%, ${c})`;
  }
  function renderBackgrounds() {
    const paint = () => {
      ui.wallpaper = '';
      setHeroWallpaper(ui.hero);
      const cv = document.getElementById('ntHeroCanvas'); if (cv) cv.style.display = '';
      const stage = document.querySelector('.nt-stage'); if (stage) stage.style.background = 'none';
      const hs = $('#heroSelect'); if (hs) hs.value = ui.hero;
      renderBackgrounds(); saveUi();
    };
    const mk = (host) => {
      if (!host) return;
      host.innerHTML = HERO_ORDER.map((n) => `<button class="nt-bg ${ui.hero === n && !ui.wallpaper ? 'active' : ''}" data-bg="${n}" style="background:${bgSwatch(n)}" title="${esc((WALLPAPERS[n] || {}).name || n)}" aria-label="${esc((WALLPAPERS[n] || {}).name || n)}"></button>`).join('');
      host.querySelectorAll('[data-bg]').forEach((b) => b.addEventListener('click', () => { ui.hero = b.dataset.bg; paint(); }));
    };
    mk($('#ntBackgrounds'));
    mk($('#settingsBackgrounds'));
  }

  function handleQuick(value) {
    const v = (value || '').trim();
    if (!v) return;
    if (/^[\/!?]/.test(v)) {
      ui.sidebarOpen = true; applyTheme(); saveUi();
      switchSidebarTab('clickgpt');
      return P.toast('Commands run in ClickGPT \u2014 type them there.', 'info');
    }
    let url = v;
    if (!/^https?:\/\//i.test(v) && !/\.[a-z]{2,}(\/|$)/i.test(v)) url = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(v)}`;
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    const t = makeTab({ url, title: v.slice(0, 60) });
    tabs.push(t); activateTab(t.id); renderMain(); updateAddress();
  }

  function buildLogoSVG() {
    return `<svg class="nt-logo-mark" viewBox="0 0 40 40" aria-hidden="true">
      <defs><linearGradient id="ndLogoGrad2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f8cff"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs>
      <rect x="1.5" y="1.5" width="37" height="37" rx="11" fill="url(#ndLogoGrad2)"/>
      <text x="20" y="27" text-anchor="middle" font-size="21" font-weight="700" fill="#06121f" font-family="system-ui, sans-serif">N</text>
    </svg>`;
  }

  function renderLogo() {
    const host = document.querySelector('.nt-searchlogo');
    if (!host) return;
    const text = host.querySelector('.nt-logo-text');
    const existing = host.querySelector('.nt-logo-mark');
    if (existing) existing.remove();
    if (ui.logo) {
      const img = document.createElement('img');
      img.className = 'nt-logo-mark';
      img.src = ui.logo;
      img.alt = 'AhmadGPT logo';
      img.onerror = () => host.insertBefore(buildLogoSVG(), text);
      host.insertBefore(img, text);
    } else {
      host.insertBefore(buildLogoSVG(), text);
    }
  }

  function fileToImageSrc(file) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.onerror = () => rej(new Error('Could not read file'));
      r.readAsDataURL(file);
    });
  }

  // Flood-fill from the edges through pixels close to the corner colours and
  // make them transparent, so a logo with a solid backdrop shows with no background.
  async function removeBackground(src, tolerance = 30) {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('Bad image')); img.src = src; });
    const max = 900;
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const id = ctx.getImageData(0, 0, w, h);
    const d = id.data;
    const corners = [[0,0],[w-1,0],[0,h-1],[w-1,h-1]].map(([x,y]) => [d[(y*w+x)*4], d[(y*w+x)*4+1], d[(y*w+x)*4+2]]);
    const tol2 = tolerance * tolerance;
    const isBg = (x, y) => {
      const i = (y * w + x) * 4;
      const r = d[i], g = d[i+1], b = d[i+2];
      for (const [cr, cg, cb] of corners) {
        const dr = r-cr, dg = g-cg, db = b-cb;
        if (dr*dr + dg*dg + db*db < tol2) return true;
      }
      return false;
    };
    const seen = new Uint8Array(w * h);
    const stack = [];
    for (const [x, y] of corners) { const p = y*w+x; if (!seen[p] && isBg(x,y)) { seen[p]=1; stack.push(p); } }
    while (stack.length) {
      const p = stack.pop();
      const x = p % w, y = (p / w) | 0;
      d[p*4+3] = 0;
      for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const nx=x+dx, ny=y+dy;
        if (nx<0||ny<0||nx>=w||ny>=h) continue;
        const np = ny*w+nx;
        if (seen[np]) continue;
        if (isBg(nx,ny)) { seen[np]=1; stack.push(np); }
      }
    }
    ctx.putImageData(id, 0, 0);
    return cv.toDataURL('image/png');
  }

  async function handleLogoUpload(file) {
    if (!file) return;
    try {
      const src = await fileToImageSrc(file);
      const processed = await removeBackground(src);
      ui.logo = processed;
      saveUi();
      renderLogo();
      const prev = $('#logoPreview');
      if (prev) prev.innerHTML = `<img src="${processed}" alt="Logo preview">`;
      P.toast('Logo uploaded (background removed).', 'ok');
    } catch (err) {
      P.toast('Could not use that logo: ' + err.message, 'warn');
    }
  }

  function resetLogo() {
    ui.logo = 'assets/user-logo.png';
    saveUi();
    renderLogo();
    const prev = $('#logoPreview');
    if (prev) prev.innerHTML = `<img src="${ui.logo}" alt="Logo preview">`;
    P.toast('Logo reset.', '');
  }

  function pickRandomBg() {
    if (!HERO_ORDER.length) return;
    const n = HERO_ORDER[Math.floor(Math.random() * HERO_ORDER.length)];
    ui.hero = n;
    ui.wallpaper = '';
    setHeroWallpaper(n);
    const cv = document.getElementById('ntHeroCanvas');
    if (cv) cv.style.display = '';
    const stage = document.querySelector('.nt-stage');
    if (stage) stage.style.background = 'none';
    renderBackgrounds();
    saveUi();
    const nm = (WALLPAPERS[n] && WALLPAPERS[n].name) || n;
    P.toast('Backdrop: ' + nm, '');
  }

  function startClock() {
    const tick = () => {
      const now = new Date();
      $('#ntDate').textContent = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
        + ' · '
        + now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    };
    tick();
    setInterval(tick, 30000);
  }

  /* ---------- terminal ---------- */

  const termState = new Map();
  let activeTermId = null;

  function stripAnsi(value) {
    return String(value)
      .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
      .replace(/\u001b\][^\u0007]*\u0007/g, '')
      .replace(/\u001b[@-Z\\-_]/g, '');
  }

  function termAppend(id, chunk) {
    const session = termState.get(id);
    if (!session) return;
    const clean = stripAnsi(chunk).replace(/\r\n/g, '\n').replace(/\r/g, '');
    session.buffer += clean;
    if (session.buffer.length > 200000) session.buffer = session.buffer.slice(-200000);
    if (id === activeTermId) {
      const output = $('#termOutput');
      output.textContent = session.buffer;
      output.scrollTop = output.scrollHeight;
    }
  }

  function renderTermTabs() {
    const box = $('#termSessions');
    if (!termState.size) {
      box.innerHTML = '<span class="tiny faint">No shells</span>';
      return;
    }
    box.innerHTML = [...termState.entries()].map(([id, session]) => `
      <span class="term-session ${id === activeTermId ? 'active' : ''}" data-id="${id}">
        ${esc(session.shell)}
        <button data-term-close="${id}" aria-label="Close shell">✕</button>
      </span>`).join('');
  }

  function termActivate(id) {
    if (!termState.has(id)) return;
    activeTermId = id;
    renderTermTabs();
    const session = termState.get(id);
    $('#termOutput').textContent = session.buffer || 'Session ready.';
    $('#termInput').focus();
  }

  async function termCreate(shell) {
    try {
      const res = await fetch('/api/terminal/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shell }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Could not start shell (${res.status})`);
      const id = data.id;
      termState.set(id, { shell, buffer: '', exited: false });
      renderTermTabs();
      termActivate(id);
      const output = $('#termOutput');
      output.textContent = `Starting ${shell}…\r\n`;

      const source = new EventSource(`/api/terminal/sessions/${id}/output`);
      source.onmessage = (event) => {
        let data;
        try { data = JSON.parse(event.data); } catch { return; }
        if (data.type === 'exit') {
          const session = termState.get(id);
          if (session) session.exited = true;
          termAppend(id, `\r\n[shell exited]\r\n`);
          renderTermTabs();
          return;
        }
        termAppend(id, data.chunk || '');
      };
    } catch (err) {
      P.toast(err.message, 'error');
    }
  }

  async function termKill(id) {
    try {
      await fetch(`/api/terminal/sessions/${id}/kill`, { method: 'POST' });
    } catch { /* ignore */ }
    termState.delete(id);
    if (activeTermId === id) {
      const next = [...termState.keys()][0];
      if (next) termActivate(next);
      else {
        activeTermId = null;
        $('#termOutput').textContent = 'No shell attached.';
      }
    }
    renderTermTabs();
  }

  /* ---------- cloud computer ---------- */

  const cloudState = { types: [], vms: [], activeVm: null, source: null };

  function cloudSetState(text) {
    const el = $('#cloudState');
    if (el) el.textContent = text;
  }

  function cloudOut(el, text) {
    if (!el) return;
    el.textContent = text;
    el.scrollTop = el.scrollHeight;
  }

  async function cloudRefreshTypes() {
    try {
      const res = await fetch('/api/cloud/types');
      const data = await res.json();
      cloudState.types = data.types || [];
      const box = $('#cloudVmTypes');
      if (box) {
        box.innerHTML = cloudState.types.map((t) => `
          <span class="cloud-type-chip ${t.available ? 'ok' : 'off'}" data-cloud-type="${t.id}" title="${esc(t.label)} — ${esc(t.shell)}${t.available ? '' : ' (not on host)'}">${esc(t.label)}</span>`).join('');
      }
    } catch { /* server unreachable */ }
  }

  async function cloudRefreshVms() {
    try {
      const res = await fetch('/api/cloud/vms');
      const data = await res.json();
      cloudState.vms = data.vms || [];
      const list = $('#cloudVmList');
      if (list) {
        list.innerHTML = cloudState.vms.length
          ? cloudState.vms.map((vm) => `
              <div class="cloud-vm-item ${vm.id === cloudState.activeVm ? 'active' : ''}" data-vm="${vm.id}">
                <div>
                  <div>${esc(vm.name)}</div>
                  <div class="vm-meta">${esc(vm.type || vm.shell)} · ${new Date(vm.createdAt).toLocaleTimeString()}${vm.uptime != null ? ` · up ${vm.uptime}s` : ''}</div>
                </div>
                <button class="btn btn-sm" data-vm-open="${vm.id}">Open</button>
              </div>`).join('')
          : '<span class="tiny faint">No VMs yet.</span>';
      }
      const select = $('#cloudVmSelect');
      if (select) {
        const prev = select.value;
        select.innerHTML = '<option value="">No VM</option>' +
          cloudState.vms.map((vm) => `<option value="${vm.id}" ${vm.id === prev ? 'selected' : ''}>${esc(vm.name)}</option>`).join('');
      }
      const kill = $('#cloudVmKill');
      if (kill) kill.disabled = !cloudState.activeVm;
    } catch { /* ignore */ }
  }

  function cloudCloseSource() {
    if (cloudState.source) { cloudState.source.close(); cloudState.source = null; }
  }

  function cloudAttachVm(id) {
    cloudCloseSource();
    cloudState.activeVm = id;
    const out = $('#cloudVmOut');
    if (out) out.textContent = 'Attaching…';
    const kill = $('#cloudVmKill');
    if (kill) kill.disabled = false;
    cloudRefreshVms();
    cloudState.source = new EventSource(`/api/cloud/vms/${id}/output`);
    cloudState.source.onmessage = (event) => {
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      if (data.type === 'exit') {
        cloudCloseSource();
        if (out) out.textContent += '\r\n[shell exited]';
        cloudState.activeVm = null;
        cloudRefreshVms();
        return;
      }
      if (out) out.textContent += (data.chunk || '').replace(/\r\n/g, '\n');
      if (out) out.scrollTop = out.scrollHeight;
    };
    cloudState.source.onerror = () => {
      if (out && out.textContent === 'Attaching…') out.textContent = 'Could not attach to that VM.';
    };
  }

  async function cloudCreateVm(type) {
    try {
      const res = await fetch('/api/cloud/vms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: type || 'linux' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Could not create VM (${res.status})`);
      P.toast(`VM "${data.name}" started.`, 'ok');
      await cloudRefreshVms();
      cloudAttachVm(data.id);
    } catch (err) {
      P.toast(err.message, 'error');
    }
  }

  async function cloudKillVm(id) {
    if (!id) return;
    try {
      await fetch(`/api/cloud/vms/${id}/kill`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    } catch { /* ignore */ }
    if (cloudState.activeVm === id) cloudCloseSource();
    cloudState.activeVm = null;
    const out = $('#cloudVmOut');
    if (out) out.textContent = 'VM killed.';
    await cloudRefreshVms();
  }

  /* ---------- saved cloud computers (named, persistent workspaces) ---------- */
  const cloudPc = { list: [], activeId: null, types: [], isolation: null, loaded: false };

  function renderCloudComputers() {
    const box = $('#cloudComputers');
    if (!box) return;
    if (!cloudPc.list.length) {
      box.innerHTML = '<span class="tiny faint">No cloud computers yet. Create one above — it keeps its files across stop/start.</span>';
      return;
    }
    box.innerHTML = cloudPc.list.map((c) => `
      <div class="cloud-vm-item cloud-pc-item ${c.id === cloudPc.activeId ? 'active' : ''} ${c.running ? 'running' : ''}" data-pc="${esc(c.id)}">
        <div>
          <div>${esc(c.name)} <span class="cloud-pc-dot ${c.running ? 'on' : 'off'}" title="${c.running ? 'Running' : 'Stopped'}"></span></div>
          <div class="vm-meta">${esc(c.label || c.type)} · ${c.running ? 'running · up ' + c.uptime + 's' : 'stopped'} · ${esc(c.workspace || '')}</div>
        </div>
        <div class="cloud-pc-actions">
          ${c.running
            ? `<button class="btn btn-sm" data-pc-open="${esc(c.id)}">Open</button><button class="btn btn-sm" data-pc-stop="${esc(c.id)}">Stop</button>`
            : `<button class="btn btn-sm btn-primary" data-pc-start="${esc(c.id)}">Start</button>`}
          <button class="btn btn-sm" data-pc-delete="${esc(c.id)}" title="Delete this computer and its workspace">Delete</button>
        </div>
      </div>`).join('');
  }

  function renderCloudComputerTypes() {
    const sel = $('#cloudNewType');
    if (!sel) return;
    const prev = sel.value || 'linux';
    sel.innerHTML = (cloudPc.types || []).map((t) => `<option value="${esc(t.id)}" ${t.available ? '' : 'disabled'}>${esc(t.label)}${t.available ? '' : ' — not on host'}</option>`).join('');
    sel.value = (cloudPc.types || []).some((t) => t.id === prev && t.available) ? prev : ((cloudPc.types || []).find((t) => t.available) || { id: 'linux' }).id;
  }

  async function cloudRefreshComputers() {
    try {
      const res = await fetch('/api/cloud/computers');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      cloudPc.list = Array.isArray(data.computers) ? data.computers : [];
      cloudPc.types = Array.isArray(data.types) ? data.types : [];
      cloudPc.isolation = data.isolation || null;
      cloudPc.loaded = true;
      renderCloudComputerTypes();
      renderCloudComputers();
      const iso = $('#cloudIsolation');
      if (iso && cloudPc.isolation) {
        iso.textContent = cloudPc.isolation.docker
          ? 'Isolation: Docker is available on this host — the Docker sandbox below runs isolated containers.'
          : 'Isolation: saved cloud computers run as the server user on the host, each in its own workspace folder. Docker is not available here.';
      }
    } catch (err) {
      cloudPc.loaded = true;
      const box = $('#cloudComputers');
      if (box) box.innerHTML = `<span class="tiny faint">Could not load cloud computers: ${esc(err.message)}</span>`;
    }
  }

  async function cloudCreateComputer() {
    const nameEl = $('#cloudNewName'), typeEl = $('#cloudNewType');
    const name = ((nameEl && nameEl.value) || '').trim();
    const type = (typeEl && typeEl.value) || 'linux';
    try {
      const res = await fetch('/api/cloud/computers', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, type }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Could not create computer (${res.status})`);
      if (nameEl) nameEl.value = '';
      cloudPc.activeId = data.computer.id;
      P.toast(`Cloud computer "${data.computer.name}" created.`, 'ok');
      await cloudRefreshComputers();
      await cloudStartComputer(data.computer.id);
    } catch (err) { P.toast(err.message, 'error'); }
  }

  async function cloudStartComputer(id) {
    if (!id) return;
    try {
      const res = await fetch(`/api/cloud/computers/${id}/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Could not start computer (${res.status})`);
      cloudPc.activeId = id;
      const out = $('#cloudPcOut');
      if (out) out.textContent = `Started ${data.computer?.name || 'cloud computer'} in its workspace.\n` + (out.textContent || '');
      await cloudRefreshComputers();
      // Attach the interactive terminal stream to this computer's shell.
      if (data.sessionId) cloudAttachVm(data.sessionId);
    } catch (err) { P.toast(err.message, 'error'); }
  }

  async function cloudStopComputer(id) {
    if (!id) return;
    try {
      const res = await fetch(`/api/cloud/computers/${id}/stop`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Could not stop computer (${res.status})`);
      if (cloudState.activeVm) cloudCloseSource();
      const out = $('#cloudPcOut');
      if (out) out.textContent = `Stopped ${data.computer?.name || 'cloud computer'}. Files stay in its workspace.`;
      await cloudRefreshComputers();
      await cloudRefreshVms();
    } catch (err) { P.toast(err.message, 'error'); }
  }

  async function cloudDeleteComputer(id) {
    if (!id) return;
    const item = cloudPc.list.find((c) => c.id === id);
    const ok = window.confirm(`Delete "${item ? item.name : 'this cloud computer'}" and its workspace files? This cannot be undone.`);
    if (!ok) return;
    try {
      const res = await fetch(`/api/cloud/computers/${id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Could not delete computer (${res.status})`);
      if (cloudPc.activeId === id) cloudPc.activeId = null;
      P.toast('Cloud computer deleted.', 'ok');
      await cloudRefreshComputers();
      await cloudRefreshVms();
    } catch (err) { P.toast(err.message, 'error'); }
  }

  async function cloudRunInComputer() {
    const cmdEl = $('#cloudPcCmd'), out = $('#cloudPcOut');
    const command = ((cmdEl && cmdEl.value) || '').trim();
    if (!command) { if (out) out.textContent = 'Enter a command first.'; return; }
    if (!cloudPc.activeId) { if (out) out.textContent = 'Create or select a cloud computer first.'; return; }
    if (out) out.textContent = `$ ${command}\n`;
    try {
      const res = await fetch(`/api/cloud/computers/${cloudPc.activeId}/run`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 428 && data.code === 'approval_required') { noteApprovalQueued(data); if (out) out.textContent = `${data.error || 'Waiting for your approval.'}\nApprove it under Veyora → Approvals and it runs once.`; return; }
      if (!res.ok) { if (out) out.textContent = `Error: ${data.error || res.status}`; return; }
      if (data.dangerous) {
        const ok = window.confirm('This command looks destructive:\n\n' + command + '\n\nRun it in this cloud computer anyway?');
        if (!ok) { if (out) out.textContent = data.message || 'Cancelled.'; return; }
        const res2 = await fetch(`/api/cloud/computers/${cloudPc.activeId}/run`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command, confirm: true }),
        });
        const data2 = await res2.json().catch(() => ({}));
        if (res2.status === 428 && data2.code === 'approval_required') { noteApprovalQueued(data2); if (out) out.textContent = `${data2.error || 'Waiting for your approval.'}\nApprove it under Veyora → Approvals and it runs once.`; return; }
        if (out) out.textContent = data2.output || data2.error || '(no output)';
        return;
      }
      if (out) {
        let text = data.output || '(no output)';
        if (data.timedOut) text += '\n[timed out]';
        if (data.truncated) text += '\n[output truncated]';
        if (data.exitCode !== null && data.exitCode !== undefined) text += `\n[exit code: ${data.exitCode}]`;
        out.textContent = text;
      }
    } catch (err) { if (out) out.textContent = `Could not run: ${err.message}`; }
  }

  function initCloudComputers() {
    const list = $('#cloudComputers');
    if (list) {
      list.addEventListener('click', (e) => {
        const start = e.target.closest('[data-pc-start]');
        if (start) { cloudStartComputer(start.dataset.pcStart); return; }
        const stop = e.target.closest('[data-pc-stop]');
        if (stop) { cloudStopComputer(stop.dataset.pcStop); return; }
        const open = e.target.closest('[data-pc-open]');
        if (open) {
          cloudPc.activeId = open.dataset.pcOpen;
          renderCloudComputers();
          cloudStartComputer(open.dataset.pcOpen);
          return;
        }
        const del = e.target.closest('[data-pc-delete]');
        if (del) { cloudDeleteComputer(del.dataset.pcDelete); return; }
        const item = e.target.closest('[data-pc]');
        if (item) { cloudPc.activeId = item.dataset.pc; renderCloudComputers(); }
      });
    }
    const newBtn = $('#cloudNewComputer');
    if (newBtn) newBtn.addEventListener('click', cloudCreateComputer);
    const nameEl = $('#cloudNewName');
    if (nameEl) nameEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); cloudCreateComputer(); } });
    const runBtn = $('#cloudPcRun');
    if (runBtn) runBtn.addEventListener('click', cloudRunInComputer);
    const cmdEl = $('#cloudPcCmd');
    if (cmdEl) cmdEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); cloudRunInComputer(); } });
  }

    // ---------- workspace files (Claude-Code-like explore/edit) ----------
  // === TESTABLE: parsePlan/renderDiff ===
  function renderDiff(diff) {
    if (!diff) return '(no diff)';
    if (diff.lines && diff.lines.length && diff.lines[0].type === 'eq-summary') return diff.lines[0].line;
    const cls = { add: 'd-add', del: 'd-del', equal: 'd-eq' };
    return (diff.lines || []).map((l) => `<span class="${cls[l.type] || 'd-eq'}">${l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' '} ${esc(l.line)}</span>`).join('\n');
  }

  function parsePlan(text) {
    const steps = [];
    for (const raw of String(text || '').split('\n')) {
      const m = raw.match(/^\s*\d+[.)]\s+(.+?)\s*$/);
      if (m) steps.push(m[1]);
      else if (steps.length) break;
    }
    return steps.slice(0, 20);
  }
  // === END TESTABLE ===

  function renderPlanChecklist(steps) {
    if (!steps.length) return '';
    const items = steps.map((s, i) => `<label class="todo"><input type="checkbox" data-i="${i}"><span>${esc(s)}</span></label>`).join('');
    return `<div class="plan"><div class="plan-head">Plan <span class="tiny faint">${steps.length} step${steps.length === 1 ? '' : 's'} \u2014 tick as you go</span></div><div class="plan-list">${items}</div></div>`;
  }

  async function cloudRefreshFiles(rel = '.') {
    const list = $('#cloudFileList');
    if (!list) return;
    try {
      const res = await fetch('/api/cloud/files?path=' + encodeURIComponent(rel));
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { list.textContent = 'Could not list workspace: ' + (data.error || res.status); return; }
      const entries = data.entries || [];
      if (!entries.length) { list.innerHTML = '<span class="tiny faint">Workspace is empty.</span>'; return; }
      list.innerHTML = entries.map((e) => `<button class="linkish" data-file="${esc(e.name)}" data-dir="${e.type === 'dir' ? '1' : ''}">${esc(e.name)}${e.type === 'dir' ? '/' : ''}</button>`).join(' ');
      list.querySelectorAll('[data-file]').forEach((b) => b.addEventListener('click', () => {
        if (b.dataset.dir) { $('#cloudFilePath').value = b.dataset.file + '/'; cloudRefreshFiles(b.dataset.file + '/'); }
        else cloudLoadFile(b.dataset.file);
      }));
    } catch (err) { list.textContent = 'Could not list workspace: ' + err.message; }
  }

  async function cloudLoadFile(path) {
    const diff = $('#cloudFileDiff'), content = $('#cloudFileContent');
    if (!path) return;
    try {
      const res = await fetch('/api/cloud/file?path=' + encodeURIComponent(path));
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { if (diff) diff.textContent = 'Error: ' + (data.error || res.status); return; }
      if (content) content.value = data.content || '';
      if (diff) diff.textContent = `${data.path} \u00b7 ${data.size} bytes (read)`;
      addActivity('Files', `Loaded ${data.path}`, 'done');
    } catch (err) { if (diff) diff.textContent = 'Error: ' + err.message; }
  }

  async function cloudSaveFile() {
    const path = $('#cloudFilePath').value.trim();
    const content = $('#cloudFileContent').value;
    const diff = $('#cloudFileDiff');
    if (!path) { if (diff) diff.textContent = 'Enter a file path first.'; return; }
    try {
      const res = await fetch('/api/cloud/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path, content, mode: 'write' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { if (diff) diff.textContent = 'Error: ' + (data.error || res.status); return; }
      if (diff) diff.textContent = renderDiff(data.diff);
      addActivity('Files', `Saved ${data.path} (+${data.diff.added} / -${data.diff.removed})`, 'done');
      cloudRefreshFiles();
    } catch (err) { if (diff) diff.textContent = 'Error: ' + err.message; }
  }

async function cloudRunCommand(command) {
    const out = $('#cloudOut');
    if (!command) { if (out) out.textContent = 'Enter a command first.'; return; }
    if (out) out.textContent = `running: ${command}\n`;
    try {
      const { res, data, blocked } = await runCloudExecuted(command);
      if (blocked) { if (out) out.textContent = data.message || 'Cancelled.'; return; }
      if (res.status === 428 && data && data.code === 'approval_required') { noteApprovalQueued(data); if (out) out.textContent = `${data.error || 'Waiting for your approval.'}\nApprove it under Veyora → Approvals and it runs once.`; return; }
      if (!res.ok) { if (out) out.textContent = `Error: ${data.error || res.status}`; return; }
      if (data && data.dangerous) { if (out) out.textContent = data.message || 'Destructive command cancelled.'; return; }
      if (out) out.textContent = renderCloudText(data);
    } catch (err) {
      if (out) out.textContent = `Could not run command: ${err.message}`;
    }
  }


  async function runVmCommand(command, type, confirm) {
    const out = $('#vmRunOut');
    if (!command) { if (out) out.textContent = 'Enter a command first.'; return; }
    if (out) out.textContent = 'running in an isolated container…\n';
    try {
      // Sandbox-first: isolated Docker container; fall back to a fresh VM (host) with a labeled note.
      const sb = await postSandboxRun(command).catch(() => ({ res: { ok: false }, data: {} }));
      let res, data, viaSandbox = false;
      if (sb.data && sb.data.sandbox === true) { res = sb.res; data = sb.data; viaSandbox = true; }
      else {
        res = await fetch('/api/cloud/run-vm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: type || 'linux', command, confirm: !!confirm }),
        });
        data = await res.json().catch(() => ({}));
      }
      if (data && data.dangerous) {
        if (!confirm) {
          const ok = window.confirm('This command looks destructive:\n\n' + command + '\n\nRun it in a fresh computer anyway?');
          if (!ok) { if (out) out.textContent = data.message || 'Cancelled.'; return; }
          return runVmCommand(command, type, true);
        }
        if (out) out.textContent = data.message || 'Destructive command cancelled.';
        return;
      }
      if (!res.ok) { if (out) out.textContent = `Error: ${data.error || res.status}`; return; }
      let text = data.output || '';
      if (data.timedOut) text += '\n\n[timed out]';
      if (data.truncated) text += '\n\n[output truncated]';
      text += data.exitCode === null ? '\n\n[exit code: unknown]' : `\n\n[exit code: ${data.exitCode}]`;
      text += viaSandbox ? '\n\n[sandboxed: isolated Docker container]' : '\n\n[fresh VM: host-side, not isolated]';
      if (out) out.textContent = text || '(no output)';
    } catch (err) {
      if (out) out.textContent = `Could not run: ${err.message}`;
    }
  }

async function cloudSendVm(data) {
    const id = cloudState.activeVm;
    if (!id) { P.toast('Create or open a VM first.', 'warn'); return; }
    try {
      const res = await fetch(`/api/cloud/vms/${id}/input`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: data + '\r' }),
      });
      if (!res.ok) { const e = await res.json().catch(() => ({})); P.toast(e.error || 'Could not send to VM.', 'error'); }
    } catch (err) {
      P.toast(`Could not send to VM: ${err.message}`, 'error');
    }
  }

  /* ---------- Veyora: run a shell command in the cloud computer ---------- */

  function extractCloudCommand(task) {
    if (!task) return null;
    const fenced = task.match(/```(?:bash|sh|zsh|console)?\s*\n([\s\S]*?)```/);
    if (fenced) return fenced[1].trim();
    const prefixed = task.match(/\b(?:run|execute|cmd)\s*[:>]\s*(.+)/i);
    if (prefixed) return prefixed[1].trim();
    return null;
  }

  /* ---------- weekly easter egg: hatch the buddy (one per ISO week) ---------- */

  // ISO-8601 week number + year, so "this week" is stable and rolls over Monday.
  function isoWeekParts(d) {
    const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dayNum = (date.getUTCDay() + 6) % 7; // Monday = 0
    date.setUTCDate(date.getUTCDate() - dayNum + 3); // Thursday of this week
    const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
    const fsDay = (firstThursday.getUTCDay() + 6) % 7;
    firstThursday.setUTCDate(firstThursday.getUTCDate() - fsDay + 3);
    const week = 1 + Math.round((firstThursday - date) / (7 * 86400000));
    return { year: date.getUTCFullYear(), week: ((week % 53) + 53) % 53 };
  }

  function weekKey(d = new Date()) {
    const { year, week } = isoWeekParts(d);
    return `${year}-W${String(week).padStart(2, '0')}`;
  }


  // Deterministic PRNG (shared by the hero painting and the weekly buddy):
  // same seed -> same output, so the painting is stable frame to frame (no shimmer)
  // and the same ISO week always yields the same buddy.
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const BUDDY_NAMES = ['Pip', 'Moss', 'Clover', 'Barnaby', 'Thistle', 'Pep', 'Wren', 'Doodle'];
  const BUDDY_LINES = [
    'hatched out of a very committed egg.',
    'appears every Monday and pretends it was there all along.',
    'was here before the search engine was Chromium.',
    'has strong opinions about the terminal.',
    'sits on the bookmark bar and refuses to move.',
    'hatched, blinked, and immediately asked to run a command.',
    'is technically a virtual machine now.',
    'ate a bookmark and grew a smaller bookmark.',
  ];

  function buddyForWeek(key) {
    const rand = mulberry32([...key].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7));
    return {
      name: BUDDY_NAMES[Math.floor(rand() * BUDDY_NAMES.length)],
      line: BUDDY_LINES[Math.floor(rand() * BUDDY_LINES.length)],
      hue: Math.floor(rand() * 360),
    };
  }

  const buddyBurst = { el: null, timer: null };

  function buddyHosts() {
    return ['#ntBuddy', '#termBuddy'].map((s) => $(s)).filter(Boolean);
  }

  function buddyCardHTML(buddy, key, hatched) {
    if (hatched) {
      return `
        <div class="buddy-card hatched" style="--hue:${buddy.hue}">
          <div class="buddy-art" aria-hidden="true"><span></span><span></span><i></i></div>
          <div class="buddy-body">
            <strong>${esc(buddy.name)}</strong>
            <p>hatched the week of ${esc(key)}. ${esc(buddy.line)}</p>
            <span class="tiny faint">Next egg: ${esc(weekKey(new Date(Date.now() + 7 * 86400000)))}</span>
          </div>
        </div>`;
    }
    return `
      <button class="buddy-card egg" style="--hue:${buddy.hue}">
        <span class="buddy-egg" aria-hidden="true"></span>
        <span class="buddy-body">
          <strong>This week's egg</strong>
          <p>${esc(buddy.name)} is inside. Hatch it?</p>
          <span class="tiny faint">${esc(key)} · one per week</span>
        </span>
        <span class="buddy-cta">Hatch ↗</span>
      </button>`;
  }

  // Renders the weekly buddy into every host (new tab + terminal) for the current week.
  function renderBuddy() {
    const hosts = buddyHosts();
    if (!hosts.length) return;
    const key = weekKey();
    const hatched = data.buddyWeek === key;
    const buddy = buddyForWeek(key);
    const html = buddyCardHTML(buddy, key, hatched);
    for (const host of hosts) {
      host.innerHTML = html;
      if (!hatched) {
        const egg = host.querySelector('.buddy-card.egg');
        if (egg) egg.addEventListener('click', () => hatchBuddy(host));
      }
    }
  }

  function hatchBuddy(host) {
    const key = weekKey();
    data.buddyWeek = key;
    saveData();
    renderBuddy();
    const target = host || buddyHosts()[0];
    const card = target?.querySelector('.buddy-card');
    if (card && card.animate) {
      card.animate(
        [{ transform: 'scale(.92)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }],
        { duration: 420, easing: 'ease-out' }
      );
    }
    P.toast(`${buddyForWeek(key).name} hatched. See you next week.`, 'ok');
  }

  // Re-check when the new tab or terminal is shown (and on a weekly timer).
  function ensureBuddy() {
    renderBuddy();
    if (buddyBurst.timer) clearInterval(buddyBurst.timer);
    buddyBurst.timer = setInterval(() => {
      const tab = activeTab();
      if (tab?.newtab || ui.sidebarTab === 'terminal') renderBuddy();
    }, 60000);
  }

  /* ---------- command palette (⌘K / Ctrl+K) ---------- */

  const COMMANDS = [
    { id: 'computer', title: 'Open Cloud computer', hint: 'Switch to the Computer tab', run: () => switchSidebarTab('computer') },
    { id: 'cloud-run', title: 'Run a command in the cloud computer', hint: 'One-shot command on the server host', run: () => {
      const cmd = window.prompt('Command to run on the cloud computer:');
      if (cmd && cmd.trim()) cloudRunCommand(cmd.trim());
    } },
    { id: 'vm-linux', title: 'Start a Linux VM', hint: 'Persistent bash VM', run: () => cloudCreateVm('linux') },
    { id: 'vm-mac', title: 'Start a macOS VM', hint: 'Persistent zsh VM', run: () => cloudCreateVm('mac') },
    { id: 'vm-windows', title: 'Start a Windows Server VM', hint: 'Refused if PowerShell is missing on the host', run: () => cloudCreateVm('windows') },
    { id: 'summarize', title: 'Summarize current page', hint: 'ClickGPT summarize', run: () => summarizeCurrentPage() },
    { id: 'veyora', title: 'Run Veyora', hint: 'Run the agent on the task box', run: () => runVeyora() },
    { id: 'veyora-agent', title: 'Veyora agents — identity, soul & memory', hint: 'Edit who Veyora is and what it remembers', run: () => openVeyoraAgent() },
    { id: 'stop', title: 'Stop Veyora', hint: 'Abort the running agent', run: () => stopVeyora() },
    { id: 'settings', title: 'Open settings', hint: 'Appearance, tiers, data', run: () => openSettings() },
    { id: 'tiers', title: 'Change tier', hint: 'Model access and limits', run: () => openTiers() },
    { id: 'bookmarks', title: 'Open bookmarks', hint: 'Saved pages', run: () => openBookmarks() },
    { id: 'history', title: 'Open history', hint: 'Recently visited pages', run: () => openHistory() },
    { id: 'backdrop', title: 'Change painted backdrop', hint: 'Cycle the new-tab hero art', run: () => cycleHero() },
    { id: 'terminal', title: 'Open Terminal', hint: 'Interactive shell tab', run: () => switchSidebarTab('terminal') },
    { id: 'buddy', title: 'Hatch this week\'s buddy', hint: 'Weekly easter egg on the new tab', run: () => { renderBuddy(); const t = makeNewTab(); activateTab(t.id); } },
  ];

  let paletteEl = null;
  let paletteInput = null;
  let paletteResults = [];
  let paletteIndex = 0;

  function buildCommandPalette() {
    if (paletteEl) return;
    paletteEl = document.createElement('div');
    paletteEl.className = 'cmd-palette';
    paletteEl.hidden = true;
    paletteEl.innerHTML = `
      <div class="cmd-palette-box" role="dialog" aria-label="Command palette">
        <div class="cmd-palette-inputrow">
          <span class="cmd-k">⌘K</span>
          <input class="cmd-input" id="cmdInput" placeholder="Type a command or search…" autocomplete="off" spellcheck="false">
          <button class="cmd-escape" id="cmdEscape" aria-label="Close">✕</button>
        </div>
        <div class="cmd-results" id="cmdResults" role="listbox"></div>
        <div class="cmd-foot"><span>↑↓ navigate</span><span>↵ run</span><span>esc close</span></div>
      </div>`;
    document.body.appendChild(paletteEl);
    paletteInput = $('#cmdInput', paletteEl);
    paletteInput.addEventListener('input', () => renderPaletteCommands(paletteInput.value));
    paletteInput.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); movePalette(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); movePalette(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); runPaletteIndex(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeCommandPalette(); }
    });
    $('#cmdEscape', paletteEl).addEventListener('click', closeCommandPalette);
    paletteEl.addEventListener('mousedown', (e) => { if (e.target === paletteEl) closeCommandPalette(); });
  }

  function renderPaletteCommands(query) {
    const q = (query || '').trim().toLowerCase();
    paletteResults = COMMANDS.filter((c) => {
      if (!q) return true;
      return (c.title + ' ' + (c.hint || '') + ' ' + c.id).toLowerCase().includes(q);
    }).slice(0, 12);
    paletteIndex = Math.min(paletteIndex, Math.max(0, paletteResults.length - 1));
    const box = $('#cmdResults', paletteEl);
    if (!box) return;
    if (!paletteResults.length) {
      box.innerHTML = '<div class="cmd-empty">No commands match “' + esc(query) + '”.</div>';
      return;
    }
    box.innerHTML = paletteResults.map((c, i) => `
      <div class="cmd-item ${i === paletteIndex ? 'active' : ''}" data-idx="${i}" role="option" aria-selected="${i === paletteIndex}">
        <span class="cmd-ico">▸</span>
        <span class="cmd-body"><strong>${esc(c.title)}</strong><span class="cmd-hint">${esc(c.hint || '')}</span></span>
      </div>`).join('');
    box.querySelectorAll('.cmd-item').forEach((item) => item.addEventListener('mousedown', (e) => {
      e.preventDefault();
      paletteIndex = Number(item.dataset.idx);
      runPaletteIndex();
    }));
  }

  function movePalette(delta) {
    if (!paletteResults.length) return;
    paletteIndex = (paletteIndex + delta + paletteResults.length) % paletteResults.length;
    const box = $('#cmdResults', paletteEl);
    box.querySelectorAll('.cmd-item').forEach((el, i) => {
      el.classList.toggle('active', i === paletteIndex);
      el.setAttribute('aria-selected', String(i === paletteIndex));
    });
    const active = box.querySelector('.cmd-item.active');
    if (active) active.scrollIntoView({ block: 'nearest' });
  }

  function runPaletteIndex() {
    const cmd = paletteResults[paletteIndex];
    closeCommandPalette();
    if (cmd && typeof cmd.run === 'function') {
      try { const r = cmd.run(); if (r && typeof r.then === 'function') r.catch(() => {}); } catch (err) { P.toast(err.message, 'error'); }
    }
  }

  function openCommandPalette() {
    buildCommandPalette();
    paletteEl.hidden = false;
    paletteInput.value = '';
    paletteIndex = 0;
    renderPaletteCommands('');
    paletteInput.focus();
  }

  function closeCommandPalette() {
    if (paletteEl) paletteEl.hidden = true;
  }

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (paletteEl && !paletteEl.hidden) closeCommandPalette();
      else openCommandPalette();
    }
  });

  /* ---------- events ---------- */

  function switchSidebarTab(tab) {
    ui.sidebarTab = tab;
    $$('.nd-side-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.side === tab));
    $$('.nd-panel').forEach((panel) => panel.classList.toggle('active', panel.id === `panel-${tab}`));
    saveUi();
    if (tab === 'terminal') {
      if (termState.size === 0) termCreate('bash');
      ensureBuddy();
    }
    if (tab === 'computer') { cloudRefreshFiles();
      cloudRefreshTypes();
      cloudRefreshVms();
      cloudRefreshComputers();
    }
    if (tab === 'schedules') renderSchedules();
    if (tab === 'integrations') renderIntegrations();
  }

  let autoTimer = null;

  function updateAutoCycleButton() {
    const b = $('#ntAutoCycle');
    if (b) { b.textContent = ui.autocycle ? '⏱ Auto-cycle: on' : '⏱ Auto-cycle: off'; b.style.fontWeight = ui.autocycle ? '700' : '400'; }
  }

  function startAutoCycle() {
    if (autoTimer) return;
    autoTimer = setInterval(() => cycleHero(), 6000);
    ui.autocycle = true;
    updateAutoCycleButton();
    P.toast('Auto-cycle on: backdrop changes every 6s.', 'ok');
  }

  function stopAutoCycle() {
    if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
    ui.autocycle = false;
    updateAutoCycleButton();
  }

  function toggleAutoCycle(on) { if (on) startAutoCycle(); else stopAutoCycle(); saveUi(); }

  function surpriseMe() {
    if (!HERO_ORDER.length || !Object.keys(THEMES).length) return;
    const h = HERO_ORDER[Math.floor(Math.random() * HERO_ORDER.length)];
    const t = Object.keys(THEMES)[Math.floor(Math.random() * Object.keys(THEMES).length)];
    ui.hero = h; ui.wallpaper = ''; ui.theme = t; ui.custom = null;
    setHeroWallpaper(h);
    applyTheme();
    renderBackgrounds();
    if (typeof renderThemeChips === 'function') renderThemeChips();
    saveUi();
    P.toast('Surprise: ' + (WALLPAPERS[h] && WALLPAPERS[h].name) + ' + ' + THEMES[t].name, 'ok');
  }

  function saveWallpaper() {
    const cv = document.getElementById('ntHeroCanvas');
    if (!cv) return P.toast('No backdrop to save yet.', 'warn');
    try {
      const al = document.createElement('a');
      al.download = 'northd-wallpaper-' + (ui.hero || 'backdrop') + '.png';
      al.href = cv.toDataURL('image/png');
      document.body.appendChild(al); al.click(); al.remove();
      recordDownload(al.download, 'about:wallpaper', Math.round(al.href.length * 0.75), 'wallpaper');
      P.toast('Wallpaper saved.', 'ok');
    } catch (err) { P.toast('Could not save: ' + err.message, 'error'); }
  }

  function setOsWallpaper() {
    const cv = document.getElementById('ntHeroCanvas');
    if (!cv) return P.toast('No backdrop to apply yet.', 'warn');
    let dataUrl;
    try { dataUrl = cv.toDataURL('image/png'); } catch (err) { return P.toast('Could not read the backdrop: ' + err.message, 'error'); }
    fetch('/api/os/wallpaper', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dataUrl, dryRun: false }) })
      .then((r) => r.json().catch(() => ({})))
      .then((d) => {
        if (d.ok) P.toast('OS wallpaper set (' + (d.method || '') + ').', 'ok');
        else if (d.error) P.toast('OS wallpaper not applied: ' + d.error + (d.platform === 'darwin' ? ' macOS may need Automation permission for System Events; the image is saved in Pictures.' : ''), 'error');
        else P.toast('OS wallpaper: no supported method here.', 'warn');
      })
      .catch((err) => P.toast('Could not reach the OS wallpaper service: ' + err.message, 'error'));
  }

  const SCHEDULE_FREQS = { manual: 'Manual', daily: 'Daily', weekly: 'Weekly', once: 'Once' };

function nextRunFor(s) {
  if (!s.enabled || s.freq === 'manual') return null;
  const now = Date.now();
  const parts = String(s.time || '09:00').split(':');
  const h = Number(parts[0]) || 0, m = Number(parts[1]) || 0;
  if (s.freq === 'once') return now + 2000;
  if (s.freq === 'daily') {
    const d = new Date(); d.setHours(h, m, 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  if (s.freq === 'weekly') {
    const target = Number(s.weekday);
    if (isNaN(target)) return null;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const d = new Date(today);
    d.setDate(today.getDate() + ((target - today.getDay() + 7) % 7));
    d.setHours(h, m, 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 7);
    return d.getTime();
  }
  return null;
}

async function chatCompletion(messages) {
  const sel = ($('#clickModel') && $('#clickModel').value) || 'pollinations-free';
  const meta = (window.P && P.modelById ? P.modelById(sel) : null) || { providerId: 'openai', upstream: 'openai' };
  const r = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: meta.providerId, upstreamModel: meta.upstream, messages }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
  return data.content;
}

async function runSchedule(s, silent) {
  if (s._running) return;
  s._running = true;
  renderSchedules();
  try {
    const content = await chatCompletion([
      { role: 'system', content: 'You are Veyora, NorthD\u2019s browser agent. Complete the scheduled task concisely and factually. Say plainly if something cannot be done.' },
      { role: 'user', content: s.prompt },
    ]);
    s.lastRun = Date.now();
    s.lastOutput = String(content || '').slice(0, 4000);
    if (s.freq === 'once') s.enabled = false;
    saveData();
    if (!silent) P.toast('Ran \u201C' + s.name + '\u201D.', 'ok');
  } catch (err) {
    s.lastRun = Date.now();
    s.lastOutput = 'Error: ' + err.message;
    saveData();
    if (!silent) P.toast('Schedule failed: ' + err.message, 'error');
  } finally {
    s._running = false;
    renderSchedules();
  }
}

function renderSchedules() {
  const host = $('#scheduleList');
  if (!host) return;
  if (!can('schedules')) {
    host.innerHTML = '<div class="sched-card"><div class="tiny">Schedules are a Pro/Ultra feature.</div><button class="btn btn-sm" data-open-tiers>Upgrade</button></div>';
    const b = host.querySelector('[data-open-tiers]'); if (b) b.addEventListener('click', () => openTiers());
    return;
  }
  const list = data.schedules || [];
  if (!list.length) { host.innerHTML = '<p class="tiny faint">No schedules yet. Create one to run a prompt on a timer.</p>'; return; }
  host.innerHTML = list.map((s) => {
    const nr = nextRunFor(s);
    const when = s.freq === 'manual' ? 'manual' : (s.freq === 'once' ? 'one-time' : (SCHEDULE_FREQS[s.freq] || s.freq) + (s.freq === 'weekly' ? ' on weekday ' + (Number(s.weekday) + 1) : '') + (s.time ? ' at ' + s.time : ''));
    return '<div class="sched-card">' +
      '<div class="row between"><strong>' + esc(s.name) + '</strong>' +
      '<label class="switch"><input type="checkbox" data-sched-toggle="' + s.id + '"' + (s.enabled ? ' checked' : '') + '><span class="track"></span></label></div>' +
      '<div class="tiny faint">' + esc(when) + (nr ? ' \u00B7 next ' + new Date(nr).toLocaleString() : '') + '</div>' +
      '<div class="sched-prompt">' + esc(s.prompt) + '</div>' +
      (s.lastRun ? '<div class="tiny faint">Last run: ' + new Date(s.lastRun).toLocaleString() + '</div>' : '') +
      (s.lastOutput ? '<div class="sched-out">' + esc(String(s.lastOutput).slice(0, 600)) + (String(s.lastOutput).length > 600 ? '\u2026' : '') + '</div>' : '') +
      '<div class="row gap-sm">' +
      '<button class="btn btn-sm" data-run-sched="' + s.id + '">Run now</button>' +
      '<button class="btn btn-sm" data-edit-sched="' + s.id + '">Edit</button>' +
      '<button class="btn btn-sm btn-danger" data-del-sched="' + s.id + '">Delete</button>' +
      '</div></div>';
  }).join('');
}

function openScheduleModal(s) {
  const isNew = !s;
  const sch = s || { id: P.uid(), name: '', prompt: '', freq: 'manual', time: '09:00', weekday: 1, enabled: true, lastRun: null, lastOutput: '' };
  const backdrop = P.showModal({
    title: isNew ? 'New schedule' : 'Edit schedule',
    body:
      '<label class="label">Name</label><input class="input" id="schName" value="' + esc(sch.name) + '">' +
      '<label class="label" style="margin-top:10px">Prompt</label><textarea class="textarea" id="schPrompt" rows="4">' + esc(sch.prompt) + '</textarea>' +
      '<div class="row gap-sm" style="margin-top:10px">' +
      '<div class="grow"><label class="label">Repeat</label><select class="input" id="schFreq">' +
      ['manual', 'daily', 'weekly', 'once'].map((f) => '<option value="' + f + '"' + (sch.freq === f ? ' selected' : '') + '>' + SCHEDULE_FREQS[f] + '</option>').join('') +
      '</select></div>' +
      '<div id="schTimeWrap"><label class="label">Time</label><input type="time" class="input" id="schTime" value="' + esc(sch.time || '09:00') + '"></div>' +
      '<div class="grow" id="schWeekdayWrap" style="display:none"><label class="label">Weekday</label><select class="input" id="schWeekday">' +
      Array.from({ length: 7 }, (_, i) => '<option value="' + i + '"' + (Number(sch.weekday) === i ? ' selected' : '') + '>' + ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][i] + '</option>').join('') +
      '</select></div>' +
      '</div>' +
      '<label class="switch" style="margin-top:10px"><input type="checkbox" id="schEnabled"' + (sch.enabled ? ' checked' : '') + '><span class="track"></span><span>Enabled</span></label>',
    foot: '<button class="btn" data-close>Cancel</button><button class="btn btn-primary" id="schSave">Save</button>',
  });
  const freq = backdrop.querySelector('#schFreq');
  const timeWrap = backdrop.querySelector('#schTimeWrap');
  const wdWrap = backdrop.querySelector('#schWeekdayWrap');
  const syncWraps = () => {
    const f = freq.value;
    timeWrap.style.display = (f === 'manual' || f === 'once') ? 'none' : 'inline-block';
    wdWrap.style.display = f === 'weekly' ? 'block' : 'none';
  };
  freq.addEventListener('change', syncWraps); syncWraps();
  backdrop.querySelector('#schSave').addEventListener('click', () => {
    const name = backdrop.querySelector('#schName').value.trim();
    const prompt = backdrop.querySelector('#schPrompt').value.trim();
    if (!name || !prompt) { P.toast('Name and prompt are required.', 'warn'); return; }
    const freqVal = freq.value;
    const timeVal = backdrop.querySelector('#schTime').value;
    const weekdayVal = Number(backdrop.querySelector('#schWeekday').value);
    const enabledVal = backdrop.querySelector('#schEnabled').checked;
    if (s) {
      Object.assign(s, { name, prompt, freq: freqVal, time: timeVal, weekday: weekdayVal, enabled: enabledVal });
    } else {
      data.schedules.push({ id: P.uid(), name, prompt, freq: freqVal, time: timeVal, weekday: weekdayVal, enabled: enabledVal, createdAt: Date.now(), lastRun: null, lastOutput: '' });
    }
    saveData(); P.closeModal(); renderSchedules();
    P.toast(isNew ? 'Schedule created.' : 'Schedule updated.', 'ok');
  });
}

const INTEGRATION_TYPES = {
  rss: { label: 'RSS / Atom feed', schema: [{ k: 'url', label: 'Feed URL', type: 'text' }] },
  github: { label: 'GitHub (list repos)', schema: [{ k: 'token', label: 'Personal access token', type: 'text' }, { k: 'repo', label: 'Repo (optional owner/name)', type: 'text' }] },
  http: { label: 'HTTP request', schema: [{ k: 'url', label: 'URL', type: 'text' }, { k: 'method', label: 'Method', type: 'select', options: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] }, { k: 'headers', label: 'Headers (key: value per line)', type: 'textarea' }, { k: 'body', label: 'Body (for POST)', type: 'textarea' }] },
  webhook: { label: 'Webhook (POST)', schema: [{ k: 'url', label: 'Webhook URL', type: 'text' }, { k: 'headers', label: 'Headers (key: value per line)', type: 'textarea' }, { k: 'body', label: 'Body', type: 'textarea' }] },
};

function parseHeaders(str) {
  const h = {};
  String(str || '').split('\n').forEach((line) => {
    const m = line.match(/^([^:]+):\s*(.*)$/);
    if (m) h[m[1].trim()] = m[2].trim();
  });
  return h;
}

async function testIntegration(ig) {
  ig.lastTest = Date.now(); ig.lastError = ''; ig.lastOutput = '';
  const cfg = ig.config || {};
  try {
    let url = cfg.url || '';
    let method = (ig.type === 'webhook') ? 'POST' : (ig.type === 'github' ? 'GET' : String(cfg.method || 'GET').toUpperCase());
    const headers = parseHeaders(cfg.headers);
    if (ig.type === 'github') {
      if (cfg.token) headers['Authorization'] = 'Bearer ' + cfg.token;
      url = 'https://api.github.com/user/repos' + (cfg.repo ? '/' + cfg.repo : '') + (cfg.repo ? '' : '?per_page=5');
      method = 'GET';
    }
    if (ig.type === 'rss') { method = 'GET'; }
    const r = await fetch('/api/proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, method, headers, body: cfg.body || undefined }),
    });
    const data = await r.json().catch(() => ({}));
    ig.lastStatus = data.status != null ? data.status : 0;
    if (data.status >= 400) ig.lastError = data.error || ('HTTP ' + data.status);
    let info = '';
    if (ig.type === 'rss' && data.body) {
      const items = (data.body.match(/<item[\s>]/g) || data.body.match(/<entry[\s>]/g) || []).length;
      info = items ? items + ' item(s) found.' : 'Feed fetched (no items parsed).';
    } else if (ig.type === 'github' && data.body) {
      try { const arr = JSON.parse(data.body); info = Array.isArray(arr) ? arr.length + ' repo(s).' : 'GitHub OK.'; }
      catch { info = 'Response (not JSON).'; }
    } else {
      info = data.body ? String(data.body).slice(0, 300) : '(empty response)';
      if (data.body && data.body.length > 300) info += '\u2026';
    }
    ig.lastOutput = info;
    saveData(); renderIntegrations();
    P.toast(data.ok ? 'Connected & tested.' : 'Test finished with errors.', data.ok ? 'ok' : 'warn');
  } catch (err) {
    ig.lastError = err.message; ig.lastStatus = 0; saveData(); renderIntegrations();
    P.toast('Test failed: ' + err.message, 'error');
  }
}

function renderIntegrations() {
  const el = $('#integrationList');
  if (!el) return;
  if (!can('integrations')) {
    el.innerHTML = '<div class="integ-card"><div class="tiny">Integrations are a Pro/Ultra feature.</div><button class="btn btn-sm" data-open-tiers>Upgrade</button></div>';
    const b = el.querySelector('[data-open-tiers]'); if (b) b.addEventListener('click', () => openTiers());
    return;
  }
  const list = data.integrations || [];
  if (!list.length) { el.innerHTML = '<p class="tiny faint">No integrations yet. Add one to connect a service and test it.</p>'; return; }
  el.innerHTML = list.map((ig) => {
    const t = INTEGRATION_TYPES[ig.type] || { label: ig.type };
    return '<div class="integ-card">' +
      '<div class="row between"><strong>' + esc(ig.name) + '</strong>' +
      '<label class="switch"><input type="checkbox" data-integ-toggle="' + ig.id + '"' + (ig.connected ? ' checked' : '') + '><span class="track"></span></label></div>' +
      '<div class="tiny faint">' + esc(t.label) + ' \u00B7 ' + (ig.connected ? 'connected' : 'disconnected') + (ig.lastStatus ? ' \u00B7 last test ' + ig.lastStatus : '') + '</div>' +
      (ig.lastError ? '<div class="tiny err">' + esc(ig.lastError) + '</div>' : '') +
      (ig.lastOutput ? '<div class="sched-out">' + esc(String(ig.lastOutput).slice(0, 400)) + '</div>' : '') +
      '<div class="row gap-sm">' +
      '<button class="btn btn-sm" data-test-integ="' + ig.id + '">Test</button>' +
      '<button class="btn btn-sm" data-edit-integ="' + ig.id + '">Edit</button>' +
      '<button class="btn btn-sm btn-danger" data-del-integ="' + ig.id + '">Remove</button>' +
      '</div></div>';
  }).join('');
}

function openIntegrationModal(integ) {
  const isNew = !integ;
  const ig = integ ? JSON.parse(JSON.stringify(integ)) : { id: P.uid(), name: '', type: 'rss', config: {}, connected: false, lastTest: null, lastStatus: null, lastError: '' };
  if (!ig.config) ig.config = {};
  if (!INTEGRATION_TYPES[ig.type]) ig.type = 'rss';
  const backdrop = P.showModal({
    title: isNew ? 'Add integration' : 'Edit integration',
    body:
      '<label class="label">Name</label><input class="input" id="igName" value="' + esc(ig.name) + '" placeholder="e.g. Blog RSS">' +
      '<label class="label" style="margin-top:10px">Type</label><select class="input" id="igType">' +
      Object.entries(INTEGRATION_TYPES).map(([k, v]) => '<option value="' + k + '"' + (ig.type === k ? ' selected' : '') + '>' + esc(v.label) + '</option>').join('') +
      '</select>' +
      '<div id="igFields" style="margin-top:10px"></div>' +
      '<label class="switch" style="margin-top:10px"><input type="checkbox" id="igConnected"' + (ig.connected ? ' checked' : '') + '><span class="track"></span><span>Connected</span></label>',
    foot: '<button class="btn" data-close>Cancel</button><button class="btn btn-primary" id="igSave">Save</button>',
  });
  const typeSel = backdrop.querySelector('#igType');
  const fieldsHost = backdrop.querySelector('#igFields');
  function renderFields() {
    const t = INTEGRATION_TYPES[typeSel.value];
    fieldsHost.innerHTML = t.schema.map((f) => {
      const val = ig.config[f.k] != null ? ig.config[f.k] : '';
      if (f.type === 'select') return '<label class="label">' + esc(f.label) + '</label><select class="input" data-fk="' + f.k + '">' + f.options.map((o) => '<option' + (val === o ? ' selected' : '') + '>' + o + '</option>').join('') + '</select>';
      if (f.type === 'textarea') return '<label class="label">' + esc(f.label) + '</label><textarea class="input" rows="3" data-fk="' + f.k + '" placeholder="' + esc(f.label) + '">' + esc(val) + '</textarea>';
      return '<label class="label">' + esc(f.label) + '</label><input class="input" data-fk="' + f.k + '" value="' + esc(val) + '">';
    }).join('');
  }
  typeSel.addEventListener('change', renderFields); renderFields();
  backdrop.querySelector('#igSave').addEventListener('click', () => {
    const name = backdrop.querySelector('#igName').value.trim();
    if (!name) { P.toast('Name is required.', 'warn'); return; }
    const config = {};
    fieldsHost.querySelectorAll('[data-fk]').forEach((el) => { config[el.dataset.fk] = el.value; });
    const connectedVal = backdrop.querySelector('#igConnected').checked;
    if (integ) { integ.name = name; integ.type = typeSel.value; integ.config = config; integ.connected = connectedVal; }
    else data.integrations.push({ id: P.uid(), name, type: typeSel.value, config, connected: connectedVal, lastTest: null, lastStatus: null, lastError: '', lastOutput: '' });
    saveData(); P.closeModal(); renderIntegrations();
    P.toast(isNew ? 'Integration added.' : 'Integration updated.', 'ok');
  });
}

function initSchedulesIntegrations() {
  const newBtn = $('#scheduleNew');
  if (newBtn) newBtn.addEventListener('click', () => openScheduleModal(null));
  const addBtn = $('#integrationAdd');
  if (addBtn) addBtn.addEventListener('click', () => openIntegrationModal(null));

  const sl = $('#scheduleList');
  if (sl) {
    sl.addEventListener('click', (e) => {
      const run = e.target.closest('[data-run-sched]');
      if (run) { const s = (data.schedules || []).find((x) => x.id === run.dataset.runSched); if (s) runSchedule(s, false); return; }
      const edit = e.target.closest('[data-edit-sched]');
      if (edit) { const s = (data.schedules || []).find((x) => x.id === edit.dataset.editSched); if (s) openScheduleModal(s); return; }
      const del = e.target.closest('[data-del-sched]');
      if (del) { const s = (data.schedules || []).find((x) => x.id === del.dataset.delSched); if (s && confirm('Delete \u201C' + s.name + '\u201D?')) { data.schedules = (data.schedules || []).filter((x) => x.id !== s.id); saveData(); renderSchedules(); P.toast('Schedule deleted.', 'ok'); } return; }
      const ot = e.target.closest('[data-open-tiers]');
      if (ot) openTiers();
    });
    sl.addEventListener('change', (e) => {
      const t = e.target.closest('[data-sched-toggle]');
      if (t) { const s = (data.schedules || []).find((x) => x.id === t.dataset.schedToggle); if (s) { s.enabled = t.checked; saveData(); renderSchedules(); } }
    });
  }
  const il = $('#integrationList');
  if (il) {
    il.addEventListener('click', (e) => {
      const test = e.target.closest('[data-test-integ]');
      if (test) { const ig = (data.integrations || []).find((x) => x.id === test.dataset.testInteg); if (ig) testIntegration(ig); return; }
      const edit = e.target.closest('[data-edit-integ]');
      if (edit) { const ig = (data.integrations || []).find((x) => x.id === edit.dataset.editInteg); if (ig) openIntegrationModal(ig); return; }
      const del = e.target.closest('[data-del-integ]');
      if (del) { const ig = (data.integrations || []).find((x) => x.id === del.dataset.delInteg); if (ig && confirm('Remove \u201C' + ig.name + '\u201D?')) { data.integrations = (data.integrations || []).filter((x) => x.id !== ig.id); saveData(); renderIntegrations(); P.toast('Integration removed.', 'ok'); } return; }
      const ot = e.target.closest('[data-open-tiers]');
      if (ot) openTiers();
    });
    il.addEventListener('change', (e) => {
      const t = e.target.closest('[data-integ-toggle]');
      if (t) { const ig = (data.integrations || []).find((x) => x.id === t.dataset.integToggle); if (ig) { ig.connected = t.checked; saveData(); renderIntegrations(); } }
    });
  }

  setInterval(() => {
    if (!can('schedules')) return;
    (data.schedules || []).forEach((s) => {
      if (!s.enabled || s._running) return;
      const nr = nextRunFor(s);
      if (nr && nr <= Date.now()) runSchedule(s, true);
    });
  }, 20000);

  renderSchedules();
  renderIntegrations();
}

function bind() {
    $('#newTabBtn').addEventListener('click', makeNewTab);
    $('#sidebarBtn').addEventListener('click', () => {
      ui.sidebarOpen = !ui.sidebarOpen;
      applyTheme();
      saveUi();
    });
    $('#sidebarClose').addEventListener('click', () => {
      ui.sidebarOpen = false;
      applyTheme();
      saveUi();
    });
    $('#privateBtn').addEventListener('click', () => {
      const tab = makeTab({ private: true, title: 'Private Tab' });
      tabs.push(tab);
      activateTab(tab.id);
      P.toast('Private tab — not saved to history or bookmarks.', '');
    });
    $('#ntTerminalShortcut').addEventListener('click', () => {
      ui.sidebarOpen = true;
      applyTheme();
      saveUi();
      const btn = document.querySelector('[data-side="terminal"]');
      if (btn) btn.click();
    });
    $('#splitBtn').addEventListener('click', () => {
      if (!ui.split && !can('split')) { P.toast('Split screen is a Plus feature.', 'warn'); return; }
      if (ui.split) {
        ui.split = false;
        splitTab = null;
      } else {
        const tab = activeTab();
        splitTab = { id: P.uid(), url: tab.newtab ? null : tab.url, title: tab.title, newtab: tab.newtab };
        ui.split = true;
      }
      renderMain();
      updateStatus();
    });
    $('#splitClose').addEventListener('click', () => {
      ui.split = false;
      splitTab = null;
      renderMain();
    });
    $('#splitAddress').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const url = normalizeInput(e.target.value);
      if (url && splitTab) {
        splitTab.url = url;
        splitTab.newtab = false;
        splitFrameUrl = null;
        renderMain();
      }
    });

    $('#tabs').addEventListener('click', (e) => {
      const close = e.target.closest('[data-close]');
      if (close) {
        closeTab(close.dataset.close);
        return;
      }
      const tab = e.target.closest('[data-tab]');
      if (tab) activateTab(tab.dataset.tab);
    });

    $('#navForm').addEventListener('submit', (e) => {
      e.preventDefault();
      hideOmniSuggest();
      navigate($('#address').value);
    });
    $('#ntSearchForm').addEventListener('submit', (e) => {
      e.preventDefault();
      navigate($('#ntSearch').value);
    });
    $('#ntQuick').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-url]');
      if (btn) navigate(btn.dataset.url);
    });

    $('#backBtn').addEventListener('click', goBack);
    $('#forwardBtn').addEventListener('click', goForward);
    $('#reloadBtn').addEventListener('click', () => {
      const tab = activeTab();
      if (tab?.url && !tab.newtab) {
        frameUrl = null;
        renderMain();
      } else {
        makeNewTab();
      }
    });
    $('#bookmarkBtn').addEventListener('click', toggleBookmark);
    $('#tierBtn').addEventListener('click', openTiers);
    $('#profileBtn').addEventListener('click', openProfiles);
    $('#settingsBtn').addEventListener('click', openSettings);

    $$('.nd-side-tabs button').forEach((btn) => btn.addEventListener('click', () => switchSidebarTab(btn.dataset.side)));

    $('#termNew').addEventListener('click', () => termCreate($('#termShell').value));
    $('#termForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!activeTermId) return;
      const input = $('#termInput');
      const value = input.value;
      if (!value) return;
      try {
        await fetch(`/api/terminal/sessions/${activeTermId}/input`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: value + '\r' }),
        });
      } catch { /* ignore */ }
      input.value = '';
    });
    $('#termSessions').addEventListener('click', (e) => {
      const close = e.target.closest('[data-term-close]');
      if (close) {
        termKill(close.dataset.termClose);
        return;
      }
      const session = e.target.closest('.term-session');
      if (session) termActivate(session.dataset.id);
    });

    // cloud computer
    $('#openCloudClick').addEventListener('click', () => switchSidebarTab('computer'));
    $('#openCloudVeyora').addEventListener('click', () => switchSidebarTab('computer'));
    $('#cloudVmNew').addEventListener('click', () => cloudCreateVm('linux'));
    $('#cloudVmKill').addEventListener('click', () => cloudKillVm(cloudState.activeVm));
    $('#cloudVmSelect').addEventListener('change', (e) => {
      if (e.target.value) cloudAttachVm(e.target.value);
    });
    $('#cloudVmSend').addEventListener('click', () => cloudSendVm($('#cloudVmInput').value));
    $('#cloudVmInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        cloudSendVm(e.target.value);
        e.target.value = '';
      }
    });
    $('#cloudRun').addEventListener('click', () => cloudRunCommand($('#cloudCmd').value));
    $('#cloudFileLoad').addEventListener('click', () => cloudLoadFile($('#cloudFilePath').value.trim()));
    $('#cloudFileSave').addEventListener('click', cloudSaveFile);
    $('#cloudFilePath').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); cloudLoadFile(e.target.value.trim()); } });
    $('#cloudFileList').addEventListener('click', (e) => {
      const b = e.target.closest('[data-file]');
      if (!b) return;
      if (b.dataset.dir) { $('#cloudFilePath').value = b.dataset.file + '/'; cloudRefreshFiles(b.dataset.file + '/'); }
      else cloudLoadFile(b.dataset.file);
    });
    cloudRefreshFiles();
    $('#cloudCmd').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        cloudRunCommand(e.target.value);
        e.target.value = '';
      }
    });
    // toolbar AI tools + quick bar
    $('#toolClickgpt').addEventListener('click', () => { ui.sidebarOpen = true; applyTheme(); saveUi(); switchSidebarTab('clickgpt'); });
    $('#toolVeyora').addEventListener('click', () => { ui.sidebarOpen = true; applyTheme(); saveUi(); switchSidebarTab('veyora'); });
    $('#aiAppsBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleAiPopover($('#aiAppsBtn')); });
    $('#quickForm').addEventListener('submit', (e) => { e.preventDefault(); handleQuick($('#quickInput').value); });
    $('#quickSettings').addEventListener('click', () => openSettings());
    $('#vmRun').addEventListener('click', () => runVmCommand($('#vmRunCmd').value, $('#vmRunType').value));
    $('#vmRunCmd').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runVmCommand(e.target.value, $('#vmRunType').value); } });
    if (activeTab().newtab) { renderAiApps(); renderBackgrounds(); renderLogo(); }
    const rb = $('#ntRandomBg'); if (rb) rb.addEventListener('click', pickRandomBg);
    const ac = $('#ntAutoCycle'); if (ac) ac.addEventListener('click', () => toggleAutoCycle(!ui.autocycle));
    const sm = $('#ntSurprise'); if (sm) sm.addEventListener('click', surpriseMe);
    const sb = $('#ntSaveBg'); if (sb) sb.addEventListener('click', saveWallpaper);
    const osb = $('#ntOsBg'); if (osb) osb.addEventListener('click', setOsWallpaper);
    updateAutoCycleButton();
    if (ui.autocycle) startAutoCycle();
    $('#cloudVmTypes').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-cloud-type]');
      if (chip) cloudCreateVm(chip.dataset.cloudType);
    });
    $('#cloudVmList').addEventListener('click', (e) => {
      const open = e.target.closest('[data-vm-open]');
      if (open) cloudAttachVm(open.dataset.vmOpen);
    });
    switchSidebarTab(ui.sidebarTab);
    if (ui.sidebarTab === 'computer') { cloudRefreshTypes(); cloudRefreshVms(); cloudRefreshComputers(); }
    initCloudComputers();
    initSchedulesIntegrations();

    $('#clickSend').addEventListener('click', sendClick);
    $('#clickInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendClick();
      }
    });
    $('#clickModel').addEventListener('change', (e) => {
      ui.clickModel = e.target.value;
      saveUi();
    });
    $('#summarizePage').addEventListener('click', summarizeCurrentPage);
    $('#askSelection').addEventListener('click', askAboutSelection);

    $('#veyoraRun').addEventListener('click', runVeyora);
    $('#veyoraStop').addEventListener('click', stopVeyora);
    initVeyoraCalls();
    initVeyoraNumbers();
    initVeyoraMail();
    initVeyoraOps();
    $('#veyoraTask').addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        runVeyora();
      }
    });

    $('#pageDownload').addEventListener('click', downloadPageText);
    $('#pageSummarize').addEventListener('click', summarizeCurrentPage);
    $('#openBookmarksBtn').addEventListener('click', openBookmarks);
    $('#openHistoryBtn').addEventListener('click', openHistory);
    $('#openDownloadsBtn').addEventListener('click', openDownloads);
    $('#useSelection').addEventListener('click', askAboutSelection);

    document.addEventListener('click', (e) => {
      const themeBtn = e.target.closest('#ntThemes [data-theme], .theme-swatch[data-theme]');
      if (themeBtn && !e.target.closest('#settingsThemes')) {
        // Handled by the individual listeners; this is a fallback for newtab chips.
      }
    });

    $('#mainFrame').addEventListener('load', () => {
      if (frameUrl?.includes('/api/view?')) {
        try {
          const url = new URL(frameUrl, location.href).searchParams.get('url');
          const title = frame.contentDocument?.title;
          if (url && title && title.trim()) {
            const tab = tabs.find((t) => t.url === url);
            if (tab) {
              tab.title = title.trim().slice(0, 160);
              renderTabs();
              updateAddress();
              updatePagePanel();
              updateStatus();
            }
          }
        } catch { /* opaque or unavailable */ }
      }
    });

    $('#splitFrame').addEventListener('load', () => {
      if (!splitTab) return;
      try {
        const title = splitFrame.contentDocument?.title;
        if (title && title.trim()) splitTab.title = title.trim().slice(0, 160);
      } catch { /* ignore */ }
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && ui.split) {
        ui.split = false;
        splitTab = null;
        renderMain();
      }
    });
  }

  function runBootAnimation() {
    const boot = document.getElementById('ndBoot');
    if (!boot) return;
    const canvas = document.getElementById('ndBootCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const caption = document.getElementById('ndBootCaption');
    if (caption) caption.textContent = 'NorthD';

    // Size canvas
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.width = Math.floor(innerWidth * dpr);
    const h = canvas.height = Math.floor(innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const state = { phase: 'airplane', t: 0, done: false };
    const dur = { airplane: 3500, sky: 1800, star: 1200, dust: 2200, logo: 1500 };
    const total = dur.airplane + dur.sky + dur.star + dur.dust + dur.logo;

    // Particle array for dust
    let dust = [];
    let planePos = { x: 0, y: 0 };
    let planeAngle = 0;

    function initPlane() {
      planePos = { x: w * 0.25, y: h * 0.85 };
      planeAngle = -Math.PI / 4; // pointing up-right
    }

    function starPos() {
      return { x: w * 0.72, y: h * 0.22 };
    }

    function planePosAtTime(t) {
      // Interpolate from start to star
      const p = t / dur.airplane;
      const sx = w * 0.25;
      const sy = h * 0.85;
      const star = starPos();
      const px = sx + (star.x - sx) * p;
      const py = sy + (star.y - sy) * p;
      return { x: px, y: py };
    }

    function drawPlane(x, y, angle) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      // Paper airplane body
      ctx.fillStyle = 'rgba(255,255,255,.95)';
      ctx.beginPath();
      ctx.moveTo(-18, 0);
      ctx.lineTo(18, 0);
      ctx.lineTo(0, -12);
      ctx.closePath();
      ctx.fill();
      // Wing fold
      ctx.fillStyle = 'rgba(255,255,255,.7)';
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.lineTo(10, 0);
      ctx.lineTo(0, -8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    function drawStar(x, y, r) {
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = 'rgba(255,255,220,1)';
      ctx.beginPath();
      // Simple 4-point star
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const rr = i % 2 === 0 ? r : r * 0.45;
        const px = Math.cos(ang) * rr;
        const py = Math.sin(ang) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      // Glow
      ctx.shadowColor = 'rgba(255,255,180,.8)';
      ctx.shadowBlur = 30;
      ctx.fill();
      ctx.restore();
    }

    function spawnDust(x, y) {
      const n = 60;
      for (let i = 0; i < n; i++) {
        dust.push({
          x, y,
          vx: (Math.random() - 0.5) * 3,
          vy: (Math.random() - 0.5) * 3 - 1,
          life: 1,
          decay: 0.008 + Math.random() * 0.015,
          size: 1 + Math.random() * 3,
        });
      }
    }

    function drawDust() {
      for (let i = dust.length - 1; i >= 0; i--) {
        const d = dust[i];
        d.x += d.vx;
        d.y += d.vy;
        d.vy += 0.01;
        d.life -= d.decay;
        if (d.life <= 0) { dust.splice(i, 1); continue; }
        ctx.fillStyle = `rgba(255,255,220,${d.life * 0.8})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size * d.life, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Draw the NorthD logo (simple mark)
    function drawLogo(x, y, scale, alpha) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(255,255,255,1)';
      // Simple NorthD mark: a circle with a notch (abstract)
      ctx.beginPath();
      ctx.arc(0, 0, 40, 0, Math.PI * 2);
      ctx.fill();
      // Cut a notch
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.moveTo(-40, -40);
      ctx.lineTo(0, -40);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.restore();
    }

    function render(now) {
      if (state.done) return;
      const elapsed = performance.now() - state.t0;
      ctx.clearRect(0, 0, w, h);

      // Background gradient (deep space)
      const bg = ctx.createRadialGradient(w/2, h/2, 0, w/2, h/2, Math.max(w, h));
      bg.addColorStop(0, '#0a1220');
      bg.addColorStop(1, '#03050a');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const phase = elapsed < dur.airplane ? 'airplane'
        : elapsed < dur.airplane + dur.sky ? 'sky'
        : elapsed < dur.airplane + dur.sky + dur.star ? 'star'
        : elapsed < dur.airplane + dur.sky + dur.star + dur.dust ? 'dust'
        : 'logo';

      if (phase === 'airplane') {
        const p = planePosAtTime(elapsed);
        const target = starPos();
        const dx = target.x - p.x;
        const dy = target.y - p.y;
        planeAngle = Math.atan2(dy, dx);
        drawPlane(p.x, p.y, planeAngle);
      } else if (phase === 'sky') {
        // Fade out plane, show sky gradient
        const p = planePosAtTime(dur.airplane);
        ctx.globalAlpha = 1 - (elapsed - dur.airplane) / dur.sky;
        drawPlane(p.x, p.y, planeAngle);
        ctx.globalAlpha = 1;
      } else if (phase === 'star') {
        // Draw star appearing
        const alpha = (elapsed - dur.airplane - dur.sky) / dur.star;
        const star = starPos();
        drawStar(star.x, star.y, 20 + alpha * 10);
      } else if (phase === 'dust') {
        // Star explodes into dust
        const star = starPos();
        drawStar(star.x, star.y, 30);
        if (dust.length === 0 || phase === 'dust') {
          // Spawn dust once
          if (!state.dustSpawned) {
            state.dustSpawned = true;
            spawnDust(star.x, star.y);
          }
        }
        drawDust();
      } else if (phase === 'logo') {
        // Dust fades, logo appears
        if (!state.logoShown) {
          state.logoShown = true;
          if (boot) boot.classList.add('captioned');
        }
        const alpha = (elapsed - dur.airplane - dur.sky - dur.star - dur.dust) / dur.logo;
        drawLogo(w / 2, h / 2, 1 + alpha * 0.5, Math.min(1, alpha * 2));
        drawDust();
      }

      if (elapsed >= total) {
        state.done = true;
        // Fade out splash
        boot.classList.add('gone');
        boot.addEventListener('transitionend', () => boot.remove(), { once: true });
        setTimeout(() => boot.remove(), 700);
        return;
      }

      requestAnimationFrame(render);
    }

    state.t0 = performance.now();
    initPlane();
    render();
  }

  /* ---------- Veyora ops: read aloud, approvals, routines, skills ---------- */
  const APPROVAL_LABELS = { call: 'Phone calls', mail: 'Email', whatsapp: 'WhatsApp messages', buy_number: 'Buying a number', release_number: 'Releasing a number', shell: 'Shell commands' };
  const ROUTINE_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  let approvalsState = { rules: {}, actions: [], pending: [], loaded: false, busy: false };
  let routinesState = { routines: [], running: [], loaded: false };
  let veyoraSpeaking = false;

  function vxAgo(ts) {
    const t = Number(ts) || 0;
    if (!t) return '';
    const diff = Date.now() - t;
    if (diff < 0) return 'in ' + Math.max(1, Math.round(-diff / 60000)) + ' min';
    if (diff < 60000) return 'just now';
    if (diff < 3600000) return Math.round(diff / 60000) + ' min ago';
    if (diff < 86400000) return Math.round(diff / 3600000) + ' h ago';
    return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  // ---- Read aloud (browser speech synthesis) ----
  function veyoraSpeakableText() {
    const out = $('#veyoraOutput');
    if (!out) return '';
    return String(out.innerText || out.textContent || '').replace(/\s+\n/g, '\n').trim();
  }
  function stopVeyoraSpeech() {
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
    veyoraSpeaking = false;
    const btn = $('#veyoraReadAloud');
    if (btn) { btn.textContent = 'Read aloud'; btn.classList.remove('is-speaking'); }
  }
  function speakVeyora(text) {
    const synth = window.speechSynthesis;
    if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') { P.toast('Read aloud is not supported in this browser.', 'warn'); return false; }
    if (veyoraSpeaking || synth.speaking) { stopVeyoraSpeech(); return true; }
    const clean = String(text || '').replace(/[#*`>_|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 6000);
    if (!clean) { P.toast('Nothing to read yet — run Veyora first.', 'warn'); return false; }
    try {
      const u = new SpeechSynthesisUtterance(clean);
      const lang = (navigator.language || 'en-US');
      u.lang = lang;
      const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
      const voice = voices.find((v) => v.lang === lang) || voices.find((v) => v.lang && v.lang.slice(0, 2) === lang.slice(0, 2)) || voices.find((v) => /^en/i.test(v.lang || '')) || null;
      if (voice) u.voice = voice;
      u.rate = 1;
      const btn = $('#veyoraReadAloud');
      u.onstart = () => { veyoraSpeaking = true; if (btn) { btn.textContent = 'Stop reading'; btn.classList.add('is-speaking'); } };
      u.onend = () => stopVeyoraSpeech();
      u.onerror = () => stopVeyoraSpeech();
      synth.speak(u);
      return true;
    } catch (e) { stopVeyoraSpeech(); P.toast('Could not start read aloud.', 'warn'); return false; }
  }

  // ---- Approvals: ask-first rules + queue of actions waiting for a decision ----
  async function refreshApprovals() {
    try {
      const r = await fetch('/api/veyora/approvals');
      if (r.ok) {
        const d = await r.json().catch(() => ({}));
        approvalsState.rules = d.rules && typeof d.rules === 'object' ? d.rules : {};
        approvalsState.actions = Array.isArray(d.actions) ? d.actions : Object.keys(APPROVAL_LABELS);
        approvalsState.pending = Array.isArray(d.pending) ? d.pending : [];
        approvalsState.loaded = true;
        renderApprovals();
      }
    } catch (e) { /* the panel keeps its last state */ }
    return approvalsState;
  }
  function renderApprovals() {
    const stateEl = $('#veyoraApprovalState'), rulesEl = $('#veyoraApprovalRules'), listEl = $('#veyoraApprovalList');
    if (!stateEl && !rulesEl && !listEl) return;
    const pending = approvalsState.pending || [];
    if (stateEl) {
      stateEl.className = 'vx-calls-state' + (pending.length ? ' warn' : (approvalsState.loaded ? ' ok' : ''));
      stateEl.textContent = !approvalsState.loaded ? '…' : (pending.length ? `${pending.length} waiting` : 'None waiting');
    }
    if (rulesEl) {
      const actions = (approvalsState.actions && approvalsState.actions.length) ? approvalsState.actions : Object.keys(APPROVAL_LABELS);
      rulesEl.innerHTML = actions.map((a) => {
        const v = approvalsState.rules[a] === 'auto' ? 'auto' : 'ask';
        return `<div class="vx-approval-rule"><label for="apr-${esc(a)}">${esc(APPROVAL_LABELS[a] || a)}</label><select id="apr-${esc(a)}" data-approval-rule="${esc(a)}" class="${v === 'ask' ? 'is-ask' : ''}"><option value="ask"${v === 'ask' ? ' selected' : ''}>Ask first</option><option value="auto"${v === 'auto' ? ' selected' : ''}>Allow automatically</option></select></div>`;
      }).join('');
    }
    if (listEl) {
      listEl.innerHTML = pending.map((p) => `
        <div class="vx-approval-item" data-approval-id="${esc(p.id)}">
          <div class="vx-approval-top"><span class="vx-approval-badge">${esc(APPROVAL_LABELS[p.action] || p.action)}</span><span class="vx-approval-when">${esc(vxAgo(p.createdAt))}</span></div>
          <div class="vx-approval-summary">${esc(p.summary || '')}</div>
          <div class="vx-approval-meta">${esc(agentMeta(p.agent).name || p.agent || 'Veyora')}${p.source === 'veyora' ? ' · asked by Veyora' : ''}</div>
          <div class="vx-approval-actions"><button class="btn btn-sm" type="button" data-approval-deny="${esc(p.id)}">Deny</button><button class="btn btn-sm btn-primary" type="button" data-approval-approve="${esc(p.id)}">Approve</button></div>
        </div>`).join('');
    }
  }
  // Called whenever a Veyora action comes back 428 approval_required.
  function noteApprovalQueued(data) {
    const msg = (data && data.error) || 'Waiting for your approval.';
    P.toast(msg, 'warn');
    addActivity('Approval', msg, 'run');
    refreshApprovals().then(() => {
      const box = $('#veyoraApprovals');
      if (box && typeof box.scrollIntoView === 'function') { try { box.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
    });
    return { ok: false, pending: true, approval: data && data.approval, error: msg };
  }
  async function setApprovalRule(action, value) {
    try {
      const r = await fetch('/api/veyora/approvals/rules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [action]: value }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) { P.toast(d.error || 'Could not save the rule.', 'error'); return; }
      approvalsState.rules = d.rules || approvalsState.rules;
      renderApprovals();
      P.toast(`${APPROVAL_LABELS[action] || action}: ${value === 'ask' ? 'ask me first' : 'allow automatically'}`, 'ok');
    } catch (e) { P.toast('Could not save the rule.', 'error'); }
  }
  function approvalDoneText(action, res) {
    const r = res || {};
    if (action === 'call') return `Call placed${r.call && r.call.toMasked ? ' to ' + r.call.toMasked : ''}${r.call && r.call.status ? ' · ' + r.call.status : ''}.`;
    if (action === 'mail') return `Email sent${r.message && r.message.to ? ' to ' + r.message.to : ''}.`;
    if (action === 'whatsapp') return `WhatsApp message sent${r.toMasked ? ' to ' + r.toMasked : ''}.`;
    if (action === 'buy_number') return `Bought ${(r.number && r.number.number) || 'the number'} — Veyora can call from it now.`;
    if (action === 'release_number') return 'Number released.';
    if (action === 'shell') return `Command finished${r.exitCode !== null && r.exitCode !== undefined ? ' · exit ' + r.exitCode : ''}.`;
    return 'Approved and done.';
  }
  function approvalFailText(action, res, status) {
    const r = res || {};
    if (action === 'call') return callErrorText({ code: r.code, status: status || 502, payload: r, message: r.error });
    if (action === 'mail') return mailErrorText({ code: r.code, status: status || 502, payload: r, message: r.error });
    if (action === 'buy_number' || action === 'release_number') {
      const iss = twilioIssueOf(r);
      if (iss) return twilioIssueText(iss);
      return r.error || 'Twilio did not complete the number change.';
    }
    return r.error || 'The approved action did not complete.';
  }
  async function decideApproval(id, decision) {
    if (!id || approvalsState.busy) return;
    approvalsState.busy = true;
    try {
      const r = await fetch(`/api/veyora/approvals/${encodeURIComponent(id)}/${decision}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) {
        P.toast(d.code === 'already_decided' ? 'That request was already handled.' : (d.error || 'Could not update the approval.'), 'error');
        await refreshApprovals();
        return;
      }
      if (decision === 'deny') {
        P.toast('Denied — nothing was run.', '');
        addActivity('Approval', 'Denied — nothing was run.', 'stopped');
        await refreshApprovals();
        return;
      }
      const action = d.approval && d.approval.action;
      const okRun = d.resultStatus >= 200 && d.resultStatus < 300 && !(d.result && d.result.ok === false);
      const text = okRun ? approvalDoneText(action, d.result) : approvalFailText(action, d.result, d.resultStatus);
      P.toast(text, okRun ? 'ok' : 'error');
      addActivity('Approval', text, okRun ? 'done' : 'error');
      await refreshApprovals();
      try { if (action === 'call' || action === 'buy_number' || action === 'release_number') { await refreshNumbersStatus(true); await refreshCallStatus(true); } } catch (e) {}
      try { if (action === 'call') await refreshCallHistory(); } catch (e) {}
      try { if (action === 'mail') await refreshMailHistory(); } catch (e) {}
    } catch (e) {
      P.toast('Could not update the approval.', 'error');
    } finally { approvalsState.busy = false; }
  }

  // ---- Routines: scheduled prompts that run on the server, even when NorthD is closed ----
  async function refreshRoutines() {
    try {
      const r = await fetch('/api/veyora/routines');
      if (r.ok) {
        const d = await r.json().catch(() => ({}));
        routinesState.routines = Array.isArray(d.routines) ? d.routines : [];
        routinesState.running = Array.isArray(d.running) ? d.running : [];
        routinesState.loaded = true;
        renderRoutines();
      }
    } catch (e) { /* keep the last list */ }
    return routinesState;
  }
  function routineScheduleText(r) {
    if (!r) return '';
    if (r.freq === 'manual') return 'Manual';
    if (r.freq === 'once') return r.runAt ? 'Once · ' + new Date(r.runAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Once · no date';
    if (r.freq === 'daily') return `Daily at ${r.time || '09:00'}`;
    if (r.freq === 'weekly') return `Every ${ROUTINE_DAYS[r.weekday == null ? 1 : r.weekday] || 'Monday'} at ${r.time || '09:00'}`;
    if (r.freq === 'interval') return `Every ${Number(r.everyMinutes) || 60} min`;
    return String(r.freq || '');
  }
  function renderRoutines() {
    const stateEl = $('#veyoraRoutineState'), listEl = $('#veyoraRoutineList');
    if (!stateEl && !listEl) return;
    const list = routinesState.routines || [];
    const active = list.filter((r) => r.enabled && r.freq !== 'manual').length;
    const running = routinesState.running || [];
    if (stateEl) {
      stateEl.className = 'vx-calls-state' + (running.length ? ' warn' : (active ? ' ok' : ''));
      stateEl.textContent = !routinesState.loaded ? '…' : (running.length ? 'Running…' : (list.length ? `${active} scheduled` : 'None yet'));
    }
    if (!listEl) return;
    if (!list.length) {
      listEl.innerHTML = '<div class="vx-routine-empty">No routines yet. Make one for a morning brief, a weekly check-in, or anything Veyora should do on its own.</div>';
      return;
    }
    listEl.innerHTML = list.map((r) => {
      const busy = running.includes(r.id);
      let last = '';
      if (r.lastRun) {
        const when = vxAgo(r.lastRun);
        if (r.lastStatus === 'error') last = `<div class="vx-routine-out is-error">${esc(when)} · failed: ${esc(r.lastError || 'unknown error')}</div>`;
        else last = `<div class="vx-routine-out">${esc(when)}${r.lastOutput ? ' · ' + esc(String(r.lastOutput).replace(/\s+/g, ' ').slice(0, 220)) : ''}${r.lastError ? ' · ' + esc(r.lastError) : ''}</div>`;
      }
      const meta = [
        esc(agentMeta(r.agent).name || r.agent || 'Veyora'),
        r.skill ? 'skill: ' + esc(r.skill) : '',
        r.deliver === 'mail' ? 'emails ' + esc(r.deliverTo) : '',
      ].filter(Boolean).join(' · ');
      return `<div class="vx-routine-item${r.enabled ? '' : ' is-off'}" data-routine-id="${esc(r.id)}">
        <div class="vx-routine-top"><span class="vx-routine-name">${esc(r.name)}</span><span class="vx-routine-when">${esc(routineScheduleText(r))}</span></div>
        <div class="vx-routine-meta">${meta}</div>
        ${last}
        <div class="vx-routine-actions">
          <button class="btn btn-sm" type="button" data-routine-run="${esc(r.id)}"${busy ? ' disabled' : ''}>${busy ? 'Running…' : 'Run now'}</button>
          <button class="btn btn-sm" type="button" data-routine-edit="${esc(r.id)}">Edit</button>
          <button class="btn btn-sm" type="button" data-routine-toggle="${esc(r.id)}">${r.enabled ? 'Pause' : 'Enable'}</button>
          <button class="btn btn-sm" type="button" data-routine-del="${esc(r.id)}">Delete</button>
        </div>
      </div>`;
    }).join('');
  }
  function routineErrorText(d, status) {
    const code = d && d.code;
    if (code === 'name_required') return 'Give the routine a name.';
    if (code === 'prompt_required') return 'Tell Veyora what to do.';
    if (code === 'run_at_required') return 'Pick a date and time for the one-time run.';
    if (code === 'run_at_past') return 'That time has already passed — pick a future time.';
    if (code === 'deliver_to_required') return 'Add the email address that should receive the result.';
    if (code === 'unknown_skill') return 'Pick a saved skill or None.';
    if (code === 'not_found' || status === 404) return 'That agent or routine no longer exists.';
    if (status === 429) return 'Too many changes in a short time. Wait a minute and try again.';
    return (d && d.error) || 'Could not save the routine.';
  }
  function openRoutineModal(r) {
    if (!can('veyora')) return openTiers();
    const editing = !!r;
    const cur = r || { name: '', prompt: '', freq: 'manual', time: '09:00', weekday: 1, everyMinutes: 60, runAt: null, enabled: true, agent: currentAgent || 'veyora', skill: '', deliver: 'none', deliverTo: '' };
    const agentOpts = agents.map((x) => `<option value="${esc(x.id)}"${x.id === (cur.agent || 'veyora') ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
    const dayOpts = ROUTINE_DAYS.map((d, i) => `<option value="${i}"${i === (cur.weekday == null ? 1 : cur.weekday) ? ' selected' : ''}>${d}</option>`).join('');
    const freqOpts = [['manual', 'Manual — only when I press Run'], ['once', 'Once — at a set date and time'], ['daily', 'Daily — at a set time'], ['weekly', 'Weekly — on a set day and time'], ['interval', 'Every N minutes']]
      .map(([v, l]) => `<option value="${v}"${v === cur.freq ? ' selected' : ''}>${l}</option>`).join('');
    const pad = (n) => String(n).padStart(2, '0');
    const startAt = new Date(cur.freq === 'once' && cur.runAt ? cur.runAt : Date.now() + 3600000);
    const runAtDefault = `${startAt.getFullYear()}-${pad(startAt.getMonth() + 1)}-${pad(startAt.getDate())}T${pad(startAt.getHours())}:${pad(startAt.getMinutes())}`;
    const enabledDefault = cur.enabled || (cur.freq === 'once' && !!cur.lastRun);
    const body = `
      <div class="stack gap-sm">
        <label class="tiny faint" for="rtName">Name</label>
        <input class="input" id="rtName" maxlength="80" placeholder="e.g. Morning brief" value="${esc(cur.name || '')}">
        <label class="tiny faint" for="rtPrompt">What should Veyora do?</label>
        <textarea class="input" id="rtPrompt" rows="5" maxlength="4000" placeholder="e.g. Summarize today's top tech news in 5 bullets and save it to memory.">${esc(cur.prompt || '')}</textarea>
        <div class="vx-rt-grid">
          <label class="vx-rt-wide" for="rtFreq">Schedule<select class="input" id="rtFreq">${freqOpts}</select></label>
          <label data-rt-when="once" for="rtRunAt">Run at<input class="input" id="rtRunAt" type="datetime-local" value="${runAtDefault}"></label>
          <label data-rt-when="daily weekly" for="rtTime">Time<input class="input" id="rtTime" type="time" value="${esc(cur.time || '09:00')}"></label>
          <label data-rt-when="weekly" for="rtWeekday">Day<select class="input" id="rtWeekday">${dayOpts}</select></label>
          <label data-rt-when="interval" for="rtEvery">Every (minutes)<input class="input" id="rtEvery" type="number" min="5" max="10080" step="5" value="${Number(cur.everyMinutes) || 60}"></label>
          <label for="rtAgent">Agent<select class="input" id="rtAgent">${agentOpts}</select></label>
          <label for="rtSkill">Skill (optional)<select class="input" id="rtSkill"><option value="">None</option></select></label>
          <label for="rtDeliver">Result<select class="input" id="rtDeliver"><option value="none"${cur.deliver !== 'mail' ? ' selected' : ''}>Keep in NorthD</option><option value="mail"${cur.deliver === 'mail' ? ' selected' : ''}>Email it to me</option></select></label>
          <label data-rt-mail for="rtDeliverTo">Email to<input class="input" id="rtDeliverTo" type="email" placeholder="you@yourdomain.com" value="${esc(cur.deliverTo || '')}"></label>
        </div>
        <label class="vx-rt-check"><input type="checkbox" id="rtEnabled"${enabledDefault ? ' checked' : ''}> Enabled</label>
        <div class="vx-rt-error" id="rtError"></div>
      </div>`;
    const foot = `<button class="btn" data-rt-cancel type="button">Cancel</button><button class="btn btn-primary" id="rtSave" type="button">${editing ? 'Save routine' : 'Create routine'}</button>`;
    const backdrop = P.showModal({ title: editing ? `Edit routine — ${cur.name}` : 'New routine', body, foot });
    const q = (sel) => backdrop.querySelector(sel);
    const val = (id) => { const el = q('#' + id); return el ? el.value : ''; };
    const sync = () => {
      const f = val('rtFreq');
      backdrop.querySelectorAll('[data-rt-when]').forEach((el) => { el.hidden = !el.dataset.rtWhen.split(' ').includes(f); });
      const byMail = val('rtDeliver') === 'mail';
      backdrop.querySelectorAll('[data-rt-mail]').forEach((el) => { el.hidden = !byMail; });
    };
    sync();
    q('#rtFreq').addEventListener('change', sync);
    q('#rtDeliver').addEventListener('change', sync);
    q('[data-rt-cancel]').addEventListener('click', () => P.closeModal());
    // Saved skills for the picker (best effort; the modal works without them).
    fetch('/api/veyora/skills').then((r) => r.ok ? r.json() : null).then((d) => {
      const sel = q('#rtSkill');
      if (!d || !sel) return;
      const list = Array.isArray(d.skills) ? d.skills : [];
      sel.innerHTML = '<option value="">None</option>' + list.map((s) => `<option value="${esc(s.id)}"${s.id === cur.skill ? ' selected' : ''}>${esc(s.name)}${s.agent ? ' · ' + esc(agentMeta(s.agent).name || s.agent) : ''}</option>`).join('');
    }).catch(() => {});
    q('#rtSave').addEventListener('click', async () => {
      const errEl = q('#rtError');
      const saveBtn = q('#rtSave');
      const freq = val('rtFreq');
      const payload = {
        name: val('rtName').trim(),
        prompt: val('rtPrompt').trim(),
        freq,
        time: val('rtTime') || '09:00',
        weekday: Number(val('rtWeekday') || 1),
        everyMinutes: Number(val('rtEvery') || 60),
        agent: val('rtAgent') || 'veyora',
        skill: val('rtSkill') || '',
        deliver: val('rtDeliver') || 'none',
        deliverTo: val('rtDeliverTo').trim(),
        enabled: !!(q('#rtEnabled') || {}).checked,
      };
      if (freq === 'once') {
        const raw = val('rtRunAt');
        const at = raw ? new Date(raw).getTime() : NaN;
        if (!Number.isFinite(at)) { errEl.textContent = 'Pick a date and time for the one-time run.'; return; }
        payload.runAt = at;
      }
      if (!payload.name) { errEl.textContent = 'Give the routine a name.'; return; }
      if (!payload.prompt) { errEl.textContent = 'Tell Veyora what to do.'; return; }
      if (payload.deliver === 'mail' && !payload.deliverTo) { errEl.textContent = 'Add the email address that should receive the result.'; return; }
      errEl.textContent = '';
      saveBtn.disabled = true;
      try {
        const url = editing ? `/api/veyora/routines/${encodeURIComponent(cur.id)}/update` : '/api/veyora/routines';
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d.ok) { const msg = routineErrorText(d, res.status); errEl.textContent = msg; P.toast(msg, 'error'); saveBtn.disabled = false; return; }
        P.closeModal();
        P.toast(editing ? 'Routine saved.' : 'Routine created.', 'ok');
        addActivity('Routine', `${editing ? 'Updated' : 'Created'} “${payload.name}” · ${routineScheduleText(d.routine || payload)}`, 'done');
        await refreshRoutines();
      } catch (e) { errEl.textContent = 'Could not save the routine.'; saveBtn.disabled = false; }
    });
  }
  async function runRoutineNow(id) {
    const r = routinesState.routines.find((x) => x.id === id);
    if (!r) return;
    if (!can('veyora')) return openTiers();
    if (!(routinesState.running || []).includes(id)) routinesState.running = (routinesState.running || []).concat(id);
    renderRoutines();
    P.toast(`Running “${r.name}”…`, '');
    try {
      const res = await fetch(`/api/veyora/routines/${encodeURIComponent(id)}/run`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) {
        const msg = (d && d.error) || 'The routine failed.';
        P.toast(msg, 'error');
        addActivity('Routine', `${r.name}: ${msg}`, 'error');
      } else {
        const out = (d.routine && d.routine.lastOutput) || '';
        const note = d.deliveryError ? `Ran, but the email failed: ${d.deliveryError}` : (d.delivered ? `Routine ran and emailed the result to ${r.deliverTo}.` : 'Routine ran.');
        P.toast(note, d.deliveryError ? 'warn' : 'ok');
        addActivity('Routine', `${r.name} ran`, 'done');
        const outEl = $('#veyoraOutput');
        if (outEl && out) outEl.innerHTML = `<div class="answer"><div class="tiny faint">Routine · ${esc(r.name)}</div>${P.md(out)}</div>`;
      }
    } catch (e) {
      P.toast('Could not run the routine.', 'error');
    } finally {
      routinesState.running = (routinesState.running || []).filter((x) => x !== id);
      await refreshRoutines();
    }
  }
  async function toggleRoutine(id) {
    const r = routinesState.routines.find((x) => x.id === id);
    if (!r) return;
    if (!r.enabled && r.freq === 'once' && r.lastRun) { P.toast('That one-time routine already ran — pick a new time to re-arm it.', 'warn'); openRoutineModal(r); return; }
    try {
      const res = await fetch(`/api/veyora/routines/${encodeURIComponent(id)}/update`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: !r.enabled }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) { P.toast(routineErrorText(d, res.status), 'error'); return; }
      P.toast(d.routine.enabled ? `“${d.routine.name}” is on.` : `“${d.routine.name}” is paused.`, 'ok');
      await refreshRoutines();
    } catch (e) { P.toast('Could not update the routine.', 'error'); }
  }
  async function deleteRoutine(id) {
    const r = routinesState.routines.find((x) => x.id === id);
    if (!r) return;
    const ok = await P.confirmDialog({ title: 'Delete routine?', body: `“${esc(r.name)}” will stop running and be removed.`, confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    try {
      const res = await fetch(`/api/veyora/routines/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) { P.toast(routineErrorText(d, res.status), 'error'); return; }
      P.toast('Routine deleted.', 'ok');
      await refreshRoutines();
    } catch (e) { P.toast('Could not delete the routine.', 'error'); }
  }

  // ---- Skills in the agent editor ----
  function skillErrorText(d, status) {
    const code = d && d.code;
    if (code === 'name_required') return 'Give the skill a name.';
    if (code === 'steps_required') return 'Write the steps for the skill.';
    if (code === 'exists') return 'A skill with that id already exists — rename it.';
    if (code === 'not_found' || status === 404) return 'That agent no longer exists.';
    if (status === 429) return 'Too many changes in a short time. Wait a minute and try again.';
    return (d && d.error) || 'Could not save the skill.';
  }
  async function loadAgentSkills(backdrop) {
    const listEl = backdrop && backdrop.querySelector('#veSkillList');
    if (!listEl) return;
    try {
      const r = await fetch('/api/veyora/skills?agent=' + encodeURIComponent(currentAgent));
      const d = await r.json().catch(() => ({}));
      const list = Array.isArray(d.skills) ? d.skills : [];
      listEl.innerHTML = list.length ? list.map((s) => `<div class="vx-skill-item" data-skill-id="${esc(s.id)}">
          <div class="vx-skill-top"><span class="vx-skill-name">${esc(s.name)}</span><button class="vx-skill-del" type="button" data-skill-del="${esc(s.id)}">Delete</button></div>
          ${s.description ? `<div class="vx-skill-desc">${esc(s.description)}</div>` : ''}
          <div class="vx-skill-steps">${esc(String(s.steps || '').slice(0, 240))}</div>
        </div>`).join('') : '<div class="vx-skill-empty">No skills yet. Add one so this agent follows the same steps every time.</div>';
    } catch (e) { listEl.innerHTML = '<div class="vx-skill-empty">Could not load skills.</div>'; }
  }
  function bindAgentSkills(backdrop) {
    const listEl = backdrop.querySelector('#veSkillList');
    if (!listEl) return;
    loadAgentSkills(backdrop);
    listEl.addEventListener('click', async (e) => {
      const del = e.target.closest('[data-skill-del]');
      if (!del) return;
      try {
        const res = await fetch('/api/veyora/skills/' + encodeURIComponent(del.dataset.skillDel), { method: 'DELETE' });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d.ok) { P.toast(skillErrorText(d, res.status), 'error'); return; }
        P.toast('Skill deleted.', 'ok');
        await loadAgentSkills(backdrop);
      } catch (err) { P.toast('Could not delete the skill.', 'error'); }
    });
    const addBtn = backdrop.querySelector('#veSkillAdd');
    if (addBtn) addBtn.addEventListener('click', async () => {
      const name = (backdrop.querySelector('#veSkillName') || {}).value || '';
      const description = (backdrop.querySelector('#veSkillDesc') || {}).value || '';
      const steps = (backdrop.querySelector('#veSkillSteps') || {}).value || '';
      if (!name.trim()) { P.toast('Give the skill a name.', 'warn'); return; }
      if (!steps.trim()) { P.toast('Write the steps for the skill.', 'warn'); return; }
      addBtn.disabled = true;
      try {
        const res = await fetch('/api/veyora/skills', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agent: currentAgent, name: name.trim(), description: description.trim(), steps: steps.trim() }) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d.ok) { P.toast(skillErrorText(d, res.status), 'error'); return; }
        const clear = (id) => { const el = backdrop.querySelector('#' + id); if (el) el.value = ''; };
        clear('veSkillName'); clear('veSkillDesc'); clear('veSkillSteps');
        P.toast(`Skill “${d.skill.name}” added — this agent will follow it when it applies.`, 'ok');
        await loadAgentSkills(backdrop);
      } catch (err) { P.toast('Could not save the skill.', 'error'); }
      finally { addBtn.disabled = false; }
    });
  }

  // Saved skills for an agent, shaped like the server's SkillCore.promptFor block.
  async function veyoraSkillsPrompt(agentId, max = 4000) {
    try {
      const r = await fetch('/api/veyora/skills?agent=' + encodeURIComponent(agentId || currentAgent || 'veyora'));
      if (!r.ok) return '';
      const d = await r.json().catch(() => ({}));
      const list = Array.isArray(d.skills) ? d.skills : [];
      if (!list.length) return '';
      const text = 'Skills (saved procedures for this agent; follow them when they apply):\n\n' + list.map((sk) => `### ${sk.name}${sk.description ? ' — ' + sk.description : ''}\n${sk.steps}`).join('\n\n');
      return text.length > max ? text.slice(0, Math.max(0, max - 2)) + '\n…' : text;
    } catch (e) { return ''; }
  }

  function initVeyoraOps() {
    const readBtn = $('#veyoraReadAloud');
    if (readBtn) readBtn.addEventListener('click', () => speakVeyora(veyoraSpeakableText()));
    const newBtn = $('#veyoraRoutineNew');
    if (newBtn) newBtn.addEventListener('click', () => openRoutineModal(null));
    const refBtn = $('#veyoraRoutineRefresh');
    if (refBtn) refBtn.addEventListener('click', async () => { await refreshRoutines(); await refreshApprovals(); P.toast('Refreshed.', 'ok'); });
    const rList = $('#veyoraRoutineList');
    if (rList) rList.addEventListener('click', (e) => {
      const run = e.target.closest('[data-routine-run]'); if (run) { runRoutineNow(run.dataset.routineRun); return; }
      const edit = e.target.closest('[data-routine-edit]'); if (edit) { openRoutineModal(routinesState.routines.find((x) => x.id === edit.dataset.routineEdit) || null); return; }
      const tog = e.target.closest('[data-routine-toggle]'); if (tog) { toggleRoutine(tog.dataset.routineToggle); return; }
      const del = e.target.closest('[data-routine-del]'); if (del) { deleteRoutine(del.dataset.routineDel); return; }
    });
    const rulesEl = $('#veyoraApprovalRules');
    if (rulesEl) rulesEl.addEventListener('change', (e) => {
      const sel = e.target.closest('[data-approval-rule]');
      if (sel) setApprovalRule(sel.dataset.approvalRule, sel.value);
    });
    const aList = $('#veyoraApprovalList');
    if (aList) aList.addEventListener('click', (e) => {
      const ap = e.target.closest('[data-approval-approve]'); if (ap) { decideApproval(ap.dataset.approvalApprove, 'approve'); return; }
      const dn = e.target.closest('[data-approval-deny]'); if (dn) { decideApproval(dn.dataset.approvalDeny, 'deny'); return; }
    });
    renderApprovals();
    renderRoutines();
    refreshApprovals();
    refreshRoutines();
    try { window.addEventListener('beforeunload', () => { if (window.speechSynthesis) window.speechSynthesis.cancel(); }); } catch (e) {}
    // Keep the approval queue fresh while the tab is open.
    setInterval(() => { if (document.visibilityState === 'visible' && can('veyora')) refreshApprovals(); }, 30000);
  }

  function init() {
    applyTheme();
    applyIcons();
    renderThemeChips();
    runBootAnimation();

    // First-run sign-in attempt flag
    const firstRun = localStorage.getItem('northdFirstRun');
    if (!firstRun) {
      $('#overlayNote').hidden = false;
      localStorage.setItem('northdFirstRun', 'true');
    }
    renderTabs();
    renderModelSelects();
    renderClickChat();
    updatePagePanel();
    updateBookmarkBtn();
    updateStatus();
    bind();
    startClock();

    // Ads banner: show on new tab, dismissable
    const adsBanner = document.getElementById('adsBanner');
    if (adsBanner) {
      adsBanner.hidden = false;
      const close = document.getElementById('adsClose');
      if (close) close.addEventListener('click', () => { adsBanner.dataset.dismissed = 'true'; adsBanner.hidden = true; });
    }
    initToolbar();
    applyPageEffects();
    $('#address').focus();

    // Address bar easter egg
    const addrEl = $('#address');
    if (addrEl) {
      addrEl.addEventListener('input', checkNorthdEasterEgg);
      addrEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') checkNorthdEasterEgg(); });
    }
  }

  init();
})();
