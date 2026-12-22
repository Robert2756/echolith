// Spendenlink: einfacher Link ohne Skripte von außen
{ const u = 'https://ko-fi.com/echolith', a = document.getElementById('support'); if (u) { a.href = u; a.hidden = false; } }
// Nur für die Website: Info-Fenster, Warnung vor dem Schließen, Offline-Betrieb
{
const box = document.getElementById('about'), win = document.getElementById('win'), shut = () => { box.hidden = true; win.focus({ preventScroll: true }); };
document.getElementById('info').onclick = () => { box.hidden = false; document.getElementById('aboutx').focus(); }; document.getElementById('aboutx').onclick = shut; box.onpointerdown = e => { if (e.target === box) shut(); }; box.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') shut(); };
addEventListener('beforeunload', e => { if (ECHO.S.V.some(v => v.body) || ECHO.S.L.length > 1 || ECHO.S.L.some(l => l.val.startsWith('own')) || ECHO.V.on) { e.preventDefault(); e.returnValue = ''; } });
if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') navigator.serviceWorker?.register('sw.js').catch(() => { });
}
