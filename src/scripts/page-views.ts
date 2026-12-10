import { readPageViews } from '../utils/page-views.mjs';

// Opt-in local previews can read public counts without sending a pageview.
const previewReads = import.meta.env.DEV && import.meta.env.PUBLIC_PREVIEW_PAGE_VIEWS === 'true';
if (location.origin === 'https://caihuaplus.github.io' || previewReads) {
  for (const element of document.querySelectorAll<HTMLElement>('[data-page-view-path]:not([data-preview])')) {
    const path = element.dataset.pageViewPath;
    if (!path) continue;
    readPageViews(path).then((result) => {
      if (result.status !== 'ok' || result.count <= 0) return;
      const value = element.querySelector<HTMLElement>('[data-page-view-value]');
      if (!value) return;
      value.textContent = result.count.toLocaleString('zh-CN');
      element.setAttribute('aria-label', `页面访问次数 ${result.count}`);
      element.hidden = false;
    });
  }
}
