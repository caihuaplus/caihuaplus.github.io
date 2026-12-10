import { readPageViews } from '../utils/page-views.mjs';

// Counter reads never send a pageview. Local previews also never contact the live account.
if (location.origin === 'https://caihuaplus.github.io') {
  for (const element of document.querySelectorAll<HTMLElement>('[data-page-view-path]:not([data-preview])')) {
    const path = element.dataset.pageViewPath;
    if (!path) continue;
    readPageViews(path).then((result) => {
      if (result.status !== 'ok') return;
      const value = element.querySelector<HTMLElement>('[data-page-view-value]');
      if (!value) return;
      value.textContent = result.count.toLocaleString('zh-CN');
      element.setAttribute('aria-label', `页面访问次数 ${result.count}`);
      element.hidden = false;
    });
  }
}
