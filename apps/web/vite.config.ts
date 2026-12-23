import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Where this build will actually be served from.
 *
 * Canonical links, Open Graph URLs and the sitemap all have to be absolute —
 * a relative `og:image` is ignored, and a canonical pointing at the wrong
 * origin is worse than none. None of that can be derived at runtime, because
 * the crawler reading it may never run the script.
 *
 * Defaults to the GitHub Pages address rather than to a placeholder, so a
 * build with nothing configured is still correct for the deployment that
 * actually exists.
 */
const SITE_URL = (process.env.WEB_SITE_URL ?? 'https://soboku-labs.github.io/mon/').replace(
  /\/*$/,
  '/',
);

/**
 * Substitute `%SITE_URL%` in the HTML.
 *
 * Vite only replaces `%BASE_URL%` and `%VITE_*%` from the environment, and a
 * `%VITE_SITE_URL%` that nobody set ships to production as that literal string
 * inside a canonical tag. Doing it here means the fallback above applies and
 * the output always contains a real URL.
 */
function siteUrl(): Plugin {
  return {
    name: 'site-url',
    transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', SITE_URL),
  };
}

/**
 * The web app's build.
 *
 * `base` is set from the environment for the same reason the Expo build did:
 * GitHub Pages serves a project site from `/<repo>/`, not the domain root, so
 * every asset URL has to carry the prefix — and baking it in would break local
 * development and any other host.
 */
/**
 * A content security policy, written into the built page.
 *
 * The app keeps its session token in the browser, so the thing worth defending
 * against is somebody else's script running in this page — that is the one
 * event that hands the token over. Nothing in the app injects markup today
 * (there is no `innerHTML` anywhere in it), and this makes that a property the
 * browser enforces rather than one a future change has to remember: scripts
 * from this origin only, no `eval`, no plugins, nowhere to post a form to, and
 * network calls only to this origin and the API it was built against.
 *
 * As a `<meta>` because GitHub Pages serves no custom headers. Two directives
 * do not work from a meta tag — `frame-ancestors` and reporting — so framing
 * is refused in the app itself instead; see `main.tsx`.
 *
 * `style-src` allows inline because React writes `style` attributes and the
 * page paints its background before the stylesheet arrives. Inline *style*
 * cannot run code, which is the distinction that matters.
 *
 * Build only. The dev server injects its own inline scripts and a websocket,
 * and a policy strict enough to be worth having would break both.
 */
function contentSecurityPolicy(): Plugin {
  const api = (process.env.VITE_API_URL ?? '').trim();
  let apiOrigin = '';
  try {
    apiOrigin = api ? new URL(api).origin : '';
  } catch {
    apiOrigin = '';
  }

  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self'${apiOrigin ? ` ${apiOrigin}` : ''}`,
    "media-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
  ].join('; ');

  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace(
        '<meta charset="utf-8" />',
        `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />\n    <meta name="referrer" content="strict-origin-when-cross-origin" />`,
      ),
  };
}

export default defineConfig({
  plugins: [react(), siteUrl(), contentSecurityPolicy()],
  base: process.env.WEB_BASE_URL ?? '/',
  resolve: {
    /*
     * One React, whatever the lockfile says.
     *
     * This is a workspace, and the mobile app pins the React its SDK was built
     * against. When the web app's version drifted one patch ahead, npm kept
     * both: the app rendered with one copy and the virtualised word list
     * called hooks on the other, which has no component in progress — so
     * `/words` died with "Cannot read properties of null (reading
     * 'useReducer')". Versions are aligned again, and this makes the bundler
     * refuse a second copy if they ever drift.
     */
    dedupe: ['react', 'react-dom'],
  },
  build: {
    target: 'es2022',
    // One small app; a vendor split would cost a round trip to save nothing.
    cssCodeSplit: false,
    reportCompressedSize: true,
  },
});
