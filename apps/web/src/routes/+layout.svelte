<script lang="ts">
  import { onMount, setContext } from 'svelte';
  import { page } from '$app/state';
  import AppearanceControls from '#lib/AppearanceControls.svelte';
  import type { AppearanceContext, ThemePreference } from '#lib/appearance-context.ts';
  import { chooseLanguage, translate, type Language } from '#lib/localization.ts';
  let { children } = $props();
  const preferences = $state({ theme: 'system' as ThemePreference, effective: 'light' as 'light' | 'dark', language: 'en' as Language });

  function applyLanguage(next:Language,persist=true){preferences.language=next;if(persist)localStorage.setItem('stocksy-language',next);document.documentElement.lang=next==='pl'?'pl-PL':'en-US';window.dispatchEvent(new CustomEvent('stocksy-language-change',{detail:next}));}
  function applyTheme(next: 'system' | 'light' | 'dark') {
    preferences.theme = next;
    if (typeof localStorage !== 'undefined') localStorage.setItem('stocksy-theme', next);
    preferences.effective = next === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : next;
    document.documentElement.dataset.theme = preferences.effective;
    document.documentElement.style.colorScheme = preferences.effective;
  }
  const appearanceContext: AppearanceContext = { preferences, applyLanguage, applyTheme };
  setContext('stocksy-appearance', appearanceContext);

  onMount(() => {
    const saved = localStorage.getItem('stocksy-theme');
    applyTheme(saved === 'light' || saved === 'dark' ? saved : 'system');
    applyLanguage(chooseLanguage(navigator.languages.length ? navigator.languages : [navigator.language], localStorage.getItem('stocksy-language')));
    const media = matchMedia('(prefers-color-scheme: dark)');
    const changed = () => { if (preferences.theme === 'system') applyTheme('system'); };
    const syncLanguage = (event:Event) => { const next=(event as CustomEvent<Language>).detail; if(next==='en'||next==='pl'){preferences.language=next;document.documentElement.lang=next==='pl'?'pl-PL':'en-US';} };
    media.addEventListener('change', changed);
    window.addEventListener('stocksy-language-change', syncLanguage);
    return () => { media.removeEventListener('change', changed); window.removeEventListener('stocksy-language-change', syncLanguage); };
  });
</script>

{#if page.url.pathname !== '/admin' && !page.url.pathname.startsWith('/i/')}
  <header class="app-topbar"><AppearanceControls /></header>
{/if}
{@render children()}

<style>
  .app-topbar{position:relative;z-index:20;width:100%;min-height:3.3rem;padding:.25rem clamp(1rem,4vw,3rem);display:flex;justify-content:flex-end;align-items:center;border-bottom:1px solid #dfe3da;background:#fffefa;color:#26352c}
  :global(html[data-theme="dark"] body){background:#151a17!important;color:#e5ebe6!important}
  :global(html[data-theme="dark"] .panel),:global(html[data-theme="dark"] .card),:global(html[data-theme="dark"] .hero),:global(html[data-theme="dark"] .modal),:global(html[data-theme="dark"] .result-item),:global(html[data-theme="dark"] .aggregate-grid>section){background:#222a25!important;color:#e5ebe6!important;border-color:#3a463d!important}
  :global(html[data-theme="dark"] input),:global(html[data-theme="dark"] textarea),:global(html[data-theme="dark"] select){background:#1b221d!important;color:#e5ebe6!important;border-color:#48564b!important}
  :global(html[data-theme="dark"] .muted),:global(html[data-theme="dark"] .field-line),:global(html[data-theme="dark"] .result-item p),:global(html[data-theme="dark"] .modal p){color:#b4c0b6!important}
  :global(html[data-theme="dark"] .link-box){background:#1b221d!important;color:#e5ebe6!important;border-color:#48564b!important}
  :global(html[data-theme="dark"] .filters){background:#222a25!important;color:#e5ebe6!important;border-color:#48564b!important}
  :global(html[data-theme="dark"] .filters summary),:global(html[data-theme="dark"] .filters label){color:#e5ebe6!important}
  :global(html[data-theme="dark"] .admin-shell select){background:#1b221d url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2716%27 height=%2716%27 viewBox=%270 0 16 16%27 fill=%27none%27 stroke=%27%23e5ebe6%27 stroke-width=%272%27 stroke-linecap=%27round%27 stroke-linejoin=%27round%27%3E%3Cpath d=%27m3 6 5 5 5-5%27/%3E%3C/svg%3E") no-repeat right .85rem center / 1rem!important}
  :global(html[data-theme="dark"] .admin-shell .link){color:#b4dabb!important}
  :global(html[data-theme="dark"] .admin-shell .link.danger){color:#f29a91!important}
  :global(html[data-theme="dark"] .admin-shell .status.active){color:#83d99a!important}
  :global(html[data-theme="dark"] .admin-shell .status.expired){color:#f0c77e!important}
  :global(html[data-theme="dark"] .admin-shell .status.revoked){color:#f29a91!important}
  :global(html[data-theme="dark"] .sidebar){background:#101612!important}
  :global(html[data-theme="dark"] .app-topbar){background:#1b221d;color:#e5ebe6;border-color:#3a463d}
  :global(html[data-theme="dark"] .included span),:global(html[data-theme="dark"] .aggregate-row),:global(html[data-theme="dark"] .result-item li){background:#2b352e;color:#e5ebe6;border-color:#3a463d}
  :global(html[data-theme="dark"] .aggregate-row strong){background:#35443a!important;color:#f2f6f2!important}
  :global(html[data-theme="dark"] .page-title h1),:global(html[data-theme="dark"] h1),:global(html[data-theme="dark"] h2),:global(html[data-theme="dark"] h3){color:#e5ebe6}
</style>
