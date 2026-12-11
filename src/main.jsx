import React from 'react'
import ReactDOM from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import App from './App.jsx'
import './App.css'

if (import.meta.env.DEV) {
  Promise.all([
    import('./utils/yearInReview.js'),
    import('./utils/newsletterAdmin.js'),
  ]).then(([{ computeYearInReview }, { ADMIN_UID }]) => {
    window.__yir = async (year = new Date().getFullYear()) => {
      try {
        console.log(`[YiR] computing ${year} for admin…`);
        const result = await computeYearInReview(ADMIN_UID, year);
        console.log('[YiR] result:');
        console.log(JSON.stringify(result, null, 2));
        return result;
      } catch (err) {
        console.error('[YiR] failed:', err.message);
      }
    };
    console.log('[dev] window.__yir(year) ready — sign in first, then run: __yir(2026)');
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </React.StrictMode>,
)
