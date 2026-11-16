import type { StrapiApp } from '@strapi/strapi/admin';
import { Fullscreen, Plugin, TableCellProperties, TableProperties } from 'ckeditor5';
import {
  type PluginConfig,
  defaultHtmlPreset,
  setPluginConfig,
} from '@_sh/strapi-plugin-ckeditor';
import { ar } from './ar';
import SiteFilter from './site-filter';
import Logo from './extensions/motmaina-logo.png';

// Rich text preset "motmaina": legacy /acp CKEditor 5 toolbar (acp_includes/ckeditor.php) plus horizontal line and
// Strapi Media Library. The plugin's default HTML preset already bundles every plugin legacy markup needs
// (GeneralHtmlSupport for inline styles/classes/iframes, Table + column resize, Image resize/style/caption,
// Font*, Alignment, lists with properties, MediaEmbed, SourceEditing, StrapiMediaLib + StrapiUploadAdapter,
// licenseKey GPL), so only toolbar, media providers and Fullscreen are overridden here.
// RTL: the plugin sets the content language from the entry locale for localized fields, so `ar` entries are RTL.
// ponytail: GeneralHtmlSupport allows all attributes/styles (the plugin's default, keeps script/on*/javascript: disallowed); tighten if untrusted editors are ever added.
const ytEmbed = (match: RegExpMatchArray) =>
  '<div style="position:relative;padding-bottom:56.25%;height:0;">' +
  `<iframe src="https://www.youtube.com/embed/${match[1]}" ` +
  'style="position:absolute;top:0;left:0;width:100%;height:100%;" ' +
  'frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe></div>';

// CKEditor 5 emits a random data-list-item-id on every <li>; legacy markup has none, so drop it from the stored HTML.
class NoListItemIds extends Plugin {
  init() {
    const data = this.editor.data;
    const get = data.get.bind(data);
    data.get = (options = {}) => get({ skipListItemIds: true, ...options });
  }
}

const CKEConfig = (): PluginConfig => ({
  presets: [
    {
      ...defaultHtmlPreset,
      name: 'motmaina',
      description: 'Motmaina: legacy /acp CKEditor 5 toolbar',
      editorConfig: {
        ...defaultHtmlPreset.editorConfig,
        // TableProperties/TableCellProperties dropped: they rewrite or drop cell border-style/width on legacy tables
        // (legacy toolbar has no table-properties UI); GeneralHtmlSupport keeps those styles verbatim instead.
        plugins: [
          ...(defaultHtmlPreset.editorConfig.plugins ?? []).filter(
            (p) => p !== TableProperties && p !== TableCellProperties
          ),
          Fullscreen,
          NoListItemIds,
        ],
        toolbar: {
          items: [
            'heading', '|',
            'bold', 'italic', 'strikethrough', 'underline', '|',
            'bulletedList', 'numberedList', 'todoList', '|',
            'outdent', 'indent', '|',
            'undo', 'redo',
            'fontSize', 'fontColor', 'fontBackgroundColor', '|',
            'alignment', '|',
            'link', 'uploadImage', 'strapiMediaLib', 'blockQuote', 'insertTable', 'horizontalLine', '|',
            'mediaEmbed', 'sourceEditing', 'fullscreen',
          ],
          shouldNotGroupWhenFull: true,
        },
        balloonToolbar: undefined, // legacy has no balloon toolbar
        table: { contentToolbar: ['tableColumn', 'tableRow', 'mergeTableCells'] }, // legacy default
        // fidelity: do not add target/rel to links or marker classes/styles to list items
        // LP-46 (cms F8): link options. Normal link = neither toggle on (no rel). CKEditor merges `rel` as a token list, so
        // "nofollow" alone -> rel="nofollow"; "noindex + nofollow" (alone or with the other on) -> rel="noindex nofollow".
        // ponytail: two toggles, not radios (decorators cannot be mutually exclusive); the noindex toggle already implies nofollow.
        link: {
          ...defaultHtmlPreset.editorConfig.link,
          addTargetToExternalLinks: false,
          decorators: {
            // order matters: upcast tries decorators in order, so the two-token one must come first or reload drops noindex
            noindexNofollow: { mode: 'manual', label: 'Noindex + nofollow', attributes: { rel: 'noindex nofollow' } },
            nofollow: { mode: 'manual', label: 'Nofollow', attributes: { rel: 'nofollow' } },
          },
        },
        list: { ...defaultHtmlPreset.editorConfig.list, enableListItemMarkerFormatting: false },
        mediaEmbed: {
          previewsInData: true,
          providers: [
            {
              name: 'youtube',
              url: [
                /^https:\/\/youtu\.be\/([\w-]+)/,
                /^https:\/\/www\.youtube\.com\/watch\?v=([\w-]+)/,
                /^https:\/\/www\.youtube\.com\/embed\/([\w-]+)/,
              ],
              html: ytEmbed,
            },
          ],
        },
      },
    },
  ],
});

// Admin branding: replace user-facing "Strapi" with "Motmaina CMS".
// ponytail: browser tab suffix "| Strapi" is hard-coded in @strapi/admin (PageHelpers), not configurable; patch-package if it matters.
export default {
  config: {
    locales: ['ar'],
    tutorials: false,
    notifications: { releases: false },
    // Colors from the Motmaina tech-plan doc theme (accent #d7263d, warm red-tinted neutrals). Danger/success/warning
    // keep Strapi defaults so status colors stay distinct. Dark mode: only the primary scale is re-tinted.
    theme: {
      light: {
        colors: {
          primary100: '#ffe5ea',
          primary200: '#f7b8c3',
          primary500: '#e55a6c',
          primary600: '#d7263d',
          primary700: '#b01d31',
          buttonPrimary500: '#e55a6c',
          buttonPrimary600: '#d7263d',
          neutral0: '#ffffff',
          neutral100: '#fff7f8',
          neutral150: '#fcebee',
          neutral200: '#f2d0d7',
          neutral300: '#d9a3af',
          neutral400: '#b07f8b',
          neutral500: '#9a6270',
          neutral600: '#7a4452',
          neutral700: '#5c2c39',
          neutral800: '#2b0f16',
          neutral900: '#1f0a10',
          neutral1000: '#140508',
        },
      },
      dark: {
        colors: {
          primary100: '#3b1219',
          primary200: '#6e1d2a',
          primary500: '#e8475b',
          primary600: '#f0697a',
          primary700: '#f58c99',
          buttonPrimary500: '#e8475b',
          buttonPrimary600: '#d7263d',
        },
      },
    },
    auth: { logo: Logo },
    menu: { logo: Logo },
    head: { favicon: Logo },
    translations: {
      ar,
      en: {
        'Auth.form.welcome.title': 'Welcome to Motmaina CMS!',
        'Auth.form.welcome.subtitle': 'Log in to your Motmaina CMS account',
        'Auth.form.register.subtitle':
          'Credentials are only used to authenticate in Motmaina CMS. All saved data will be stored in your database.',
        'app.components.LeftMenu.navbrand.title': 'Motmaina CMS',
        'Settings.permissions.users.listview.header.subtitle': 'All the users who have access to the Motmaina CMS admin panel',
      },
    },
  },
  register() {
    setPluginConfig(CKEConfig());
  },
  bootstrap(app: StrapiApp) {
    // cms F14 follow-up (LP-54): Sites dropdown next to the list-view Filters button (the built-in relation filter is free text).
    app.getPlugin('content-manager').injectComponent('listView', 'actions', { name: 'site-filter', Component: SiteFilter });
    // The admin ships <meta name="referrer" content="same-origin">, so YouTube/Vimeo previews in the editor get no
    // Referer and refuse to play (YouTube error 153). Send the bare origin to cross-origin embeds instead (no paths leak).
    document.querySelector('meta[name="referrer"]')?.setAttribute('content', 'strict-origin-when-cross-origin');
    // Doc fonts: Source Sans 3 body, Bricolage Grotesque headings. The design system hard-codes the body font (no theme
    // key), so override it with CSS; `html body` outranks its `body` rule, which styled-components injects later.
    // Google Fonts passes the default CSP (style-src/font-src allow https:).
    // Arabic uses Ping AR+LT, the console admin face (public/fonts, same files as console/public/fonts). The
    // lang rule outranks the English ones, including buttons and headings.
    const fonts = document.createElement('link');
    fonts.rel = 'stylesheet';
    fonts.href = 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700&family=Source+Sans+3:wght@400;600;700&display=swap';
    const css = document.createElement('style');
    css.textContent =
      "@font-face{font-family:'Ping AR+LT';src:url('/fonts/ping-arlt-regular.woff2') format('woff2');font-weight:400;font-style:normal;font-display:swap}" +
      "@font-face{font-family:'Ping AR+LT';src:url('/fonts/ping-arlt-medium.woff2') format('woff2');font-weight:500;font-style:normal;font-display:swap}" +
      "@font-face{font-family:'Ping AR+LT';src:url('/fonts/ping-arlt-bold.woff2') format('woff2');font-weight:700;font-style:normal;font-display:swap}" +
      "html body, html body :is(button, input, textarea, select) { font-family: 'Source Sans 3', 'Segoe UI', system-ui, sans-serif; }" +
      "html body :is(h1, h2) { font-family: 'Bricolage Grotesque', 'Segoe UI', system-ui, sans-serif; }" +
      "html[lang|='ar'] body, html[lang|='ar'] body :is(button, input, textarea, select, h1, h2) { font-family: 'Ping AR+LT', 'Segoe UI', system-ui, sans-serif; }";
    document.head.append(fonts, css);
  },
};
