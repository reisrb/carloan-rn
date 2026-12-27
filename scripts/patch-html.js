const fs = require('fs');
const path = require('path');

const htmlPath = path.join(__dirname, '../dist/index.html');
let html = fs.readFileSync(htmlPath, 'utf8');

// PWA metas plus scheme-aware document background: Expo's generated
// index.html has no background, so the page behind the app (overscroll,
// sheet rise, pre-JS loading) would be white even on a dark phone.
// The app follows the phone theme, and so does the document.
const inject = `
<link rel="apple-touch-icon" href="/icon-apple.png" />
<link rel="manifest" href="/manifest.json" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
<meta name="apple-mobile-web-app-title" content="CarLoan" />
<meta name="color-scheme" content="light dark" />
<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)" />
<meta name="theme-color" content="#F2F2F7" media="(prefers-color-scheme: light)" />
<style>
  html { color-scheme: light dark; }
  html, body, #root { background-color: #000000; }
  @media (prefers-color-scheme: light) {
    html, body, #root { background-color: #F2F2F7; }
  }
</style>`;

html = html.replace('</head>', inject + '\n</head>');
fs.writeFileSync(htmlPath, html);
