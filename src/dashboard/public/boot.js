// Runs before the page is painted: tells the stylesheet that scripts work, so
// the plain text the server wrote into <main> for search engines (prerender.js)
// is never shown under the app that is about to draw the page.
document.documentElement.classList.add("js");
