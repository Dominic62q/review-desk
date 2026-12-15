import './theme';
import { createApp } from 'vue';
import App from './App.vue';
import './styles.css';
import './chat.css';

// Inside the Mac app (desktop/): the top bar becomes the title bar, and links that would open a new tab
// navigate instead, which the app catches and hands to the default browser.
if (navigator.userAgent.includes('ReviewDeskApp')) {
  document.documentElement.classList.add('mac-app');
  document.addEventListener(
    'click',
    (e) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target !== '_blank' || e.defaultPrevented) return;
      e.preventDefault();
      location.href = a.href;
    },
    true,
  );
}

createApp(App).mount('#app');
