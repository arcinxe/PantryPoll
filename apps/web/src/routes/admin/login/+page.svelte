<script lang="ts">
  import { goto } from '$app/navigation';
  import { onMount } from 'svelte';
  import { chooseLanguage, translate, type Language } from '#lib/localization.ts';
  let locale=$state<Language>('en');
  const tr=(key:string)=>translate(locale,key);
  onMount(()=>{locale=chooseLanguage(navigator.languages.length?navigator.languages:[navigator.language],localStorage.getItem('stocksy-language'));const sync=(event:Event)=>{const next=(event as CustomEvent<Language>).detail;if(next==='pl'||next==='en')locale=next;};window.addEventListener('stocksy-language-change',sync);return()=>window.removeEventListener('stocksy-language-change',sync);});
  let username = $state('');
  let password = $state('');
  let error = $state('');
  let busy = $state(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault(); busy = true; error = '';
    try {
      const response = await fetch('/api/admin/auth/login', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({username,password}) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? tr('Sign in failed.'));
      await goto('/admin');
    } catch (reason) { error = reason instanceof Error ? reason.message : tr('Sign in failed.'); }
    finally { busy = false; }
  }
</script>

<svelte:head><title>{tr('Administrator sign in · PantryPoll')}</title></svelte:head>
<main class="page">
  <a class="brand" href="/"><img src="/pantrypoll-logo.png" alt="" /><span class="brand-copy"><strong>PantryPoll</strong><small>Gimme this, not that!</small></span></a>
  <section class="panel">
    <p class="eyebrow">{tr('Private workspace')}</p><h1>{tr('Welcome back')}</h1><p class="muted">{tr('Sign in to manage your catalogues and invitations.')}</p>
    <form onsubmit={submit}>
      <label>{tr('Username')}<input autocomplete="username" bind:value={username} required /></label>
      <label>{tr('Password')}<input type="password" autocomplete="current-password" bind:value={password} required /></label>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <button disabled={busy}>{busy ? tr('Signing in…') : tr('Sign in')}</button>
    </form>
  </section>
</main>

<style>
  :global(*){box-sizing:border-box}:global(body){margin:0;background:#f5f3ed;color:#24342a;font-family:system-ui,sans-serif}.page{min-height:100vh;padding:2rem;display:grid;place-items:center}.brand{position:absolute;top:2rem;left:2rem;display:flex;align-items:center;gap:.45rem;color:#244b38;text-decoration:none;font-weight:800;font-size:1.3rem}.brand-copy{display:grid;gap:.05rem}.brand-copy small{font-size:.66rem;font-weight:650;letter-spacing:0}.panel{width:min(100%,30rem);padding:clamp(1.5rem,5vw,3rem);background:#fffefa;border:1px solid #d9ded3;border-radius:1.6rem;box-shadow:0 1.5rem 5rem #24342a12}.eyebrow{font-size:.72rem;letter-spacing:.13em;text-transform:uppercase;font-weight:750;color:#62735d}h1{font-size:2rem;margin:.5rem 0}.muted{color:#657168;line-height:1.55}form{display:grid;gap:1rem;margin-top:1.75rem}label{display:grid;gap:.45rem;font-weight:650;font-size:.9rem}input{width:100%;padding:.85rem 1rem;border:1px solid #cbd4c8;border-radius:.75rem;font:inherit;background:white}button{border:0;border-radius:999px;background:#244b38;color:white;padding:.9rem 1.2rem;font:inherit;font-weight:700;cursor:pointer}button:disabled{opacity:.6}.error{color:#a5362f}

  .brand img{width:2.4rem;height:2.4rem;object-fit:contain;vertical-align:middle;flex:none}
</style>
