<script lang="ts">
  import { getContext } from 'svelte';
  import { translate, type Language } from '#lib/localization.ts';
  import type { AppearanceContext } from './appearance-context';

  const { preferences, applyLanguage, applyTheme } = getContext<AppearanceContext>('stocksy-appearance');

  function closeMenu(event: MouseEvent) {
    const details = (event.currentTarget as HTMLElement).closest('details');
    if (details) details.open = false;
  }
</script>

<nav class="appearance-controls" aria-label={translate(preferences.language, 'Appearance and language')}>
  <details class="choice-menu">
    <summary>{translate(preferences.language, 'Language')}</summary>
    <div class="menu-options">
      <button type="button" aria-pressed={preferences.language === 'en'} onclick={(event) => { applyLanguage('en' as Language); closeMenu(event); }}>{translate(preferences.language, 'English')}</button>
      <button type="button" aria-pressed={preferences.language === 'pl'} onclick={(event) => { applyLanguage('pl' as Language); closeMenu(event); }}>{translate(preferences.language, 'Polish')}</button>
    </div>
  </details>
  <details class="choice-menu">
    <summary>{translate(preferences.language, 'Theme')}</summary>
    <div class="menu-options">
      <button type="button" aria-pressed={preferences.theme === 'system'} onclick={(event) => { applyTheme('system'); closeMenu(event); }}>{translate(preferences.language, 'Device')}</button>
      <button type="button" aria-pressed={preferences.theme === 'light'} onclick={(event) => { applyTheme('light'); closeMenu(event); }}>{translate(preferences.language, 'Light')}</button>
      <button type="button" aria-pressed={preferences.theme === 'dark'} onclick={(event) => { applyTheme('dark'); closeMenu(event); }}>{translate(preferences.language, 'Dark')}</button>
    </div>
  </details>
</nav>

<style>
  .appearance-controls{display:flex;align-items:center;gap:.45rem;font:600 .78rem system-ui,sans-serif}
  .choice-menu{position:relative}
  .choice-menu summary{list-style:none;cursor:pointer;padding:.48rem .68rem;border:1px solid transparent;border-radius:.55rem;color:inherit;white-space:nowrap}
  .choice-menu summary::-webkit-details-marker{display:none}
  .choice-menu summary::after{content:'⌄';margin-left:.35rem;opacity:.7}
  .choice-menu[open] summary{background:#edf1eb;border-color:#d4ddd2}
  .menu-options{position:absolute;z-index:30;top:calc(100% + .35rem);right:0;min-width:8.5rem;padding:.3rem;border:1px solid #d5ddd3;border-radius:.65rem;background:#fffefa;color:#26352c;box-shadow:0 .5rem 1.4rem #17241d20}
  .menu-options button{display:flex;width:100%;justify-content:space-between;align-items:center;gap:1rem;padding:.5rem .65rem;border:0;border-radius:.4rem;background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer}
  .menu-options button:hover,.menu-options button[aria-pressed="true"]{background:#edf1eb}
  .menu-options button[aria-pressed="true"]::after{content:'✓';color:#315d42}
  :global(html[data-theme="dark"] .choice-menu[open] summary),:global(html[data-theme="dark"] .menu-options button:hover),:global(html[data-theme="dark"] .menu-options button[aria-pressed="true"]){background:#2b352e}
  :global(html[data-theme="dark"] .menu-options){background:#222a25;color:#e5ebe6;border-color:#48564b}
  :global(html[data-theme="dark"] .menu-options button[aria-pressed="true"]::after){color:#9ed6a9}
  @media(max-width:520px){.appearance-controls{gap:.15rem;font-size:.73rem}.choice-menu summary{padding:.42rem .45rem}}
</style>
