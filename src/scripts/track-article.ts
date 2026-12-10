import { isLiveArticle } from '../utils/page-views.mjs';

const article = document.querySelector<HTMLElement>('[data-goatcounter-path]');
const path = article?.dataset.goatcounterPath;
if (path && isLiveArticle(location, path) && !document.querySelector('script[data-goatcounter]')) {
  const script = document.createElement('script');
  script.src = 'https://gc.zgo.at/count.js';
  script.async = true;
  script.dataset.goatcounter = 'https://caihuaplus.goatcounter.com/count';
  script.dataset.goatcounterSettings = JSON.stringify({ no_onload: true });
  script.onload = () => {
    try {
      const counter = (window as typeof window & { goatcounter?: { count: (vars: { path: string }) => void } }).goatcounter;
      counter?.count({ path });
    } catch { /* Analytics must not interrupt reading. */ }
  };
  document.head.append(script);
}
