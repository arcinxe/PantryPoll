<script lang="ts">
  import { onMount } from 'svelte';
  import { chooseLanguage, translate, type Language } from '#lib/localization.ts';
  let locale=$state<Language>('en');
  const tr=(key:string)=>translate(locale,key);
  onMount(()=>{locale=chooseLanguage(navigator.languages.length?navigator.languages:[navigator.language],localStorage.getItem('stocksy-language'));const sync=(event:Event)=>{const next=(event as CustomEvent<Language>).detail;if(next==='pl'||next==='en')locale=next;};window.addEventListener('stocksy-language-change',sync);return()=>window.removeEventListener('stocksy-language-change',sync);});
</script>
<svelte:head>
  <title>{tr('PantryPoll')}</title>
  <meta name="description" content={tr('Private, invitation-based catalogs for your collections.')} />
</svelte:head>

<main>
  <section class="hero">
    <p class="eyebrow">{tr('A catalogue for sharing')}</p>
    <h1>PantryPoll</h1>
    <p class="tagline">Gimme this, not that!</p>
    <p>{tr('Manage your collections and share a guest catalogue when the moment is right.')}</p>
    <a href="/admin/login">{tr('Administrator sign in')}</a>
  </section>
</main>

<style>
  :global(*) { box-sizing: border-box; }
  :global(body) { margin: 0; min-height: 100vh; color: #23322a; background: #f5f3ed; font-family: system-ui, sans-serif; }
  main { display: grid; min-height: 100vh; place-items: center; padding: 1.5rem; }
  .hero { width: min(100%, 38rem); padding: clamp(2rem, 8vw, 5rem); border: 1px solid #d9ded3; border-radius: 2rem; background: #fffefa; box-shadow: 0 1.5rem 5rem #24342a12; }
  .tagline { margin:.3rem 0 1rem; color:#315b40; font-weight:750; letter-spacing:.01em; }
  .eyebrow { color: #62735d; font-size: .75rem; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; }
  h1 { margin: .2rem 0 1rem; font-size: clamp(3.5rem, 13vw, 6rem); letter-spacing: -.08em; line-height: 1; }
  p:not(.eyebrow) { max-width: 26rem; color: #5e6a60; font-size: 1.1rem; line-height: 1.6; }
  a { display: inline-block; margin-top: 1rem; padding: .8rem 1.1rem; border-radius: 999px; background: #244b38; color: white; text-decoration: none; font-weight: 650; }
</style>
