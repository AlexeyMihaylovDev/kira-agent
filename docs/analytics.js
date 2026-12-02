(() => {
  'use strict';
  // Optional first-party GA4 Measurement ID (e.g. 'G-XXXXXXXXXX').
  // Kept empty by default so zero visitor data is ever sent to third parties.
  const id = '';
  if (!id) return;

  const key = 'kira-analytics-consent-v1';
  const lang = document.documentElement.lang;
  const labels =
    lang === 'ru'
      ? {
          settings: 'Приватность',
          title: 'Статистика посещений',
          body: 'Разрешить Google Analytics для статистики посещений? Счётчик загружается только после согласия.',
          details: 'Подробнее',
          decline: 'Отказаться',
          allow: 'Разрешить',
        }
      : lang === 'he'
        ? {
            settings: 'פרטיות',
            title: 'סטטיסטיקת ביקורים',
            body: 'לאפשר Google Analytics למדידת ביקורים? המונה נטען רק לאחר הסכמה.',
            details: 'פרטים נוספים',
            decline: 'לסרב',
            allow: 'לאפשר אנליטיקס',
          }
        : {
            settings: 'Privacy settings',
            title: 'Visit statistics',
            body: 'Allow Google Analytics to measure visits? The tracker loads only after you agree.',
            details: 'Details',
            decline: 'Decline',
            allow: 'Allow analytics',
          };
  const ui = document.createElement('div');
  ui.innerHTML = `<button type="button" data-consent-settings hidden class="kira-privacy-settings">${labels.settings}</button><aside class="kira-consent" data-consent-banner aria-labelledby="kira-consent-title" hidden><h2 id="kira-consent-title">${labels.title}</h2><p>${labels.body} <a href="/privacy/">${labels.details}</a></p><div><button type="button" data-consent="denied">${labels.decline}</button><button type="button" data-consent="granted">${labels.allow}</button></div></aside>`;
  document.body.append(ui);
  const footer = document.querySelector('footer');
  const settings = ui.querySelector('[data-consent-settings]');
  if (footer && settings) { settings.classList.add('in-footer'); footer.append(settings); }
  const banner = ui.querySelector('[data-consent-banner]');
  if (!banner) return;
  let choice = null;
  let loaded = false;
  let returnFocus = null;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved?.expires > Date.now() && ['granted', 'denied'].includes(saved.value)) choice = saved.value;
  } catch { choice = null; }
  const start = () => {
    if (choice !== 'granted' || loaded || location.hostname !== 'ki-ra.me' || navigator.globalPrivacyControl) return;
    loaded = true;
    window['ga-disable-' + id] = false;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('consent', 'default', {analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'});
    window.gtag('js', new Date());
    let referrer = '';
    try { const url = new URL(document.referrer); referrer = url.origin + url.pathname; } catch {}
    window.gtag('config', id, {page_location: location.origin + location.pathname, page_referrer: referrer, allow_google_signals: false, allow_ad_personalization_signals: false});
    const google = document.createElement('script');
    google.async = true;
    google.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
    document.head.append(google);
  };
  for (const button of document.querySelectorAll('[data-consent-settings]')) {
    button.hidden = false;
    button.addEventListener('click', () => {
      returnFocus = button;
      banner.hidden = false;
      banner.querySelector('button').focus();
    });
  }
  for (const button of banner.querySelectorAll('[data-consent]')) button.addEventListener('click', () => {
    choice = button.dataset.consent;
    try { localStorage.setItem(key, JSON.stringify({value: choice, expires: Date.now() + 365 * 86400000})); }
    catch { banner.dataset.persistence = 'current-page'; }
    banner.hidden = true;
    returnFocus?.focus();
    if (choice === 'denied') { window['ga-disable-' + id] = true; window.gtag?.('consent', 'update', {analytics_storage: 'denied'}); }
    else if (loaded) { window['ga-disable-' + id] = false; window.gtag?.('consent', 'update', {analytics_storage: 'granted'}); }
    else start();
  });
  if (choice === 'granted') start();
  else if (!choice && !navigator.globalPrivacyControl) banner.hidden = false;
})();
