<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import AppearanceControls from '#lib/AppearanceControls.svelte';
  import { chooseGuestLanguage, localized, translate } from '#lib/localization.ts';

  const tr=(key:string)=>translate(language,key);

  type ChoiceOption = {key:string;labelPl:string;labelEn?:string|null;descriptionPl?:string|null;descriptionEn?:string|null};
  type Field = { key:string; type:string; guest_label_pl:string; guest_label_en:string|null; guest_visible:boolean; show_on_card:boolean; show_on_detail:boolean; filterable:boolean; options:ChoiceOption[] };
  type Item = { id:string; name_pl:string; name_en:string|null; description_pl:string|null; description_en:string|null; custom_values:Record<string,any>; quantity:number|null; unit:string|null; photoUrl:string|null; mySelection:boolean; myVote:number|null; aggregate?:Record<string,any> };
  type Inventory = { id:string; name_pl:string; name_en:string|null; description_pl:string|null; description_en:string|null; interaction_mode:string; max_votes_per_guest:number|null; myVotesUsed:number; fields:Field[]; items:Item[] };

  let token = $derived(page.params.token);
  let language = $state<'pl'|'en'>('pl');
  let nickname = $state('');
  let needsJoin = $state(true);
  let inventories = $state<Inventory[]>([]);
  let showAggregate = $state(false);
  let activeInventory = $state('');
  let filters = $state<Record<string,Record<string,any>>>({});
  let search = $state('');
  let itemLayout = $state<'grid'|'compact'|'large-photo'>('grid');
  let widePhotos = $state<Record<string,boolean>>({});
  let busy = $state(false);
  let message = $state('');
  let error = $state('');
  let detail = $state<Item|null>(null);

  const text = (pl:string|null|undefined,en:string|null|undefined) => localized(pl,en,language);
  const label = (field:Field) => text(field.guest_label_pl,field.guest_label_en);
  const valueText = (value:any) => typeof value==='object'&&value ? text(value.pl,value.en) : String(value ?? '');
  function fieldValue(field:Field,value:any) { if(field.type==='boolean')return value?(tr('Yes')):(tr('No')); if(field.type==='single_choice')return optionLabel(field.options.find((option)=>option.key===value)??{key:String(value??''),labelPl:String(value??'')}); if(field.type==='multiple_choice')return Array.isArray(value)?value.map((key)=>optionLabel(field.options.find((option)=>option.key===key)??{key,labelPl:key})).join(', '):''; return valueText(value); }
  function selectedOptions(field:Field,value:any):ChoiceOption[] { const keys=field.type==='single_choice'?[value]:Array.isArray(value)?value:[]; return keys.filter((key):key is string=>typeof key==='string').map((key)=>field.options.find((option)=>option.key===key)??{key,labelPl:key}); }
  function hasChoiceValues(field:Field) { return field.type==='single_choice'||field.type==='multiple_choice'; }
  const currentInventory = $derived(inventories.find((inventory)=>inventory.id===activeInventory));
  const votesLeft = $derived(currentInventory?.max_votes_per_guest == null ? 0 : Math.max(0,currentInventory.max_votes_per_guest-currentInventory.myVotesUsed));
  const visibleItems = $derived((currentInventory?.items ?? []).filter((item)=>!search || `${item.name_pl} ${item.name_en ?? ''}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())));

  async function request(path:string, init:RequestInit={}) {
    const response=await fetch(path,{...init,headers:{...(init.headers??{})}});
    const result=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(Array.isArray(result.message)?result.message.join(' '):result.message??'Request failed.');
    return result;
  }
  async function refresh() {
    const payload=filters;
    const headers:Record<string,string>={};
    if(Object.keys(payload).length) headers['x-stocksy-filters']=JSON.stringify(payload);
    const result=await request(`/api/guest/${token}/catalogue`,{headers});
    inventories=result.inventories; showAggregate=result.invitation.showAggregateResponses;
    if(!activeInventory&&inventories[0]) activeInventory=inventories[0].id;
  }
  onMount(()=>{
    const stored=localStorage.getItem('stocksy-language');
    const storedItemLayout=localStorage.getItem('stocksy-item-layout');
    if(storedItemLayout==='grid'||storedItemLayout==='compact'||storedItemLayout==='large-photo')itemLayout=storedItemLayout;
    language=chooseGuestLanguage(navigator.languages.length?navigator.languages:[navigator.language],stored);
    document.documentElement.lang=language==='pl'?'pl-PL':'en-US';
    const languageChanged=(event:Event)=>{const next=(event as CustomEvent<'pl'|'en'>).detail;if(next==='pl'||next==='en')language=next;};
    window.addEventListener('stocksy-language-change',languageChanged);
    const timer=window.setInterval(()=>{if(!needsJoin)void refresh().catch((e)=>{if(e instanceof Error&&e.message.includes('blocked')){inventories=[];needsJoin=false;error=tr('Your access has been blocked by the host.');}});},5000);
    void (async()=>{
      try { const hint=await request(`/api/guest/${token}/identity`); nickname=hint.lastNickname??''; await refresh(); needsJoin=false; }
      catch(e) { if(e instanceof Error&&e.message==='Join this invitation to continue.') needsJoin=true; else if(e instanceof Error&&e.message.includes('revoked')) { needsJoin=false; error=tr('This invitation has been revoked.'); } else if(e instanceof Error&&e.message.includes('expired')) { needsJoin=false; error=tr('This invitation has expired.'); } else if(e instanceof Error&&e.message.includes('blocked')) { needsJoin=false; error=tr('Your access has been blocked by the host.'); } else needsJoin=true; }
    })();
    return()=>{window.clearInterval(timer);window.removeEventListener('stocksy-language-change',languageChanged);};
  });
  function setItemLayout(next:'grid'|'compact'|'large-photo') { itemLayout=next; localStorage.setItem('stocksy-item-layout',next); }
  function setLanguage(next:'pl'|'en') { language=next; document.documentElement.lang=next==='pl'?'pl-PL':'en-US'; localStorage.setItem('stocksy-language',next); window.dispatchEvent(new CustomEvent('stocksy-language-change',{detail:next})); }
  async function join(event:SubmitEvent) {
    event.preventDefault(); busy=true; error='';
    try { const result=await request(`/api/guest/${token}/join`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({nickname})}); nickname=result.nickname; needsJoin=false; await refresh(); }
    catch(e) { error=e instanceof Error?e.message:'Could not join this invitation.'; }
    finally { busy=false; }
  }
  async function selection(item:Item) {
    error=''; message='';
    try { const result=await request(`/api/guest/${token}/items/${item.id}/selection`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({selected:!item.mySelection})}); item.mySelection=result.selected; message=tr('Selection saved.'); await refresh(); }
    catch(e) { error=e instanceof Error?e.message:'Could not update selection.'; await refresh().catch(()=>undefined); }
  }
  async function vote(item:Item,value:number) {
    error=''; message='';
    try { if(item.myVote===value) { await request(`/api/guest/${token}/items/${item.id}/vote`,{method:'DELETE'}); item.myVote=null; }
      else { const result=await request(`/api/guest/${token}/items/${item.id}/vote`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({value})}); item.myVote=result.value; }
      await refresh();
    } catch(e) { error=e instanceof Error?e.message:'Could not update vote.'; await refresh().catch(()=>undefined); }
  }
  function setPhotoAspect(itemId:string,image:HTMLImageElement) { widePhotos[itemId]=image.naturalWidth/image.naturalHeight>4/3; }
  function setFilter(key:string,value:any) { filters={...filters,[activeInventory]:{...(filters[activeInventory]??{}),[key]:value}}; }
  function clearFilter(key:string) { const next={...(filters[activeInventory]??{})}; delete next[key]; filters={...filters,[activeInventory]:next}; }
  function toggleFilterOption(key:string,option:string,checked:boolean) { const selected=(filters[activeInventory]?.[key]??[]) as string[]; const next=checked?[...new Set([...selected,option])]:selected.filter((value)=>value!==option); if(next.length)setFilter(key,next);else clearFilter(key); }
  function optionLabel(option:ChoiceOption) { return text(option.labelPl,option.labelEn); }
  function optionDescription(option:ChoiceOption) { return text(option.descriptionPl,option.descriptionEn); }
</script>

<svelte:head><title>{currentInventory ? text(currentInventory.name_pl,currentInventory.name_en) : 'PantryPoll'} · PantryPoll</title><meta name="referrer" content="no-referrer" /></svelte:head>

<div class="shell">
  <header class="topbar"><div class="brand-lockup"><a class="wordmark" href="/"><img src="/pantrypoll-logo.png" alt="" />PantryPoll</a><span class="brand-tagline">Gimme this, not that!</span></div><AppearanceControls /></header>
  {#if error && !needsJoin && !inventories.length}
    <main class="empty"><p class="eyebrow">PantryPoll</p><h1>{error}</h1><p>{tr('Ask your host for a current invitation.')}</p></main>
  {:else if needsJoin}
    <main class="join-layout"><section class="intro"><p class="eyebrow">{tr('A private catalog invitation')}</p><h1>{tr('See what’s on the table.')}</h1><p>{tr('Choose a nickname to open the catalogue and keep track of your responses.')}</p></section><form class="join-card" onsubmit={join}><label>{tr('Your nickname')}<input bind:value={nickname} maxlength="50" required autocomplete="nickname" /></label>{#if error}<p class="error" role="alert">{error}</p>{/if}<button disabled={busy}>{busy?(tr('One moment…')):(tr('Open catalogue'))}</button><small>{tr('Your nickname is visible to the host only.')}</small></form></main>
  {:else}
    <main class="catalogue">
      <section class="welcome"><div><p class="eyebrow">{tr('A shared catalog')}</p><h1>{tr('Welcome,')} {nickname}</h1><p>{tr('Browse the collections and mark what interests you.')}</p></div><button class="quiet" onclick={()=>{needsJoin=true;}}> {tr('Change nickname')}</button></section>
      <nav class="collections">{#each inventories as inventory}<button class={{ active: activeInventory===inventory.id }} onclick={()=>{activeInventory=inventory.id;search='';}}>{text(inventory.name_pl,inventory.name_en)}</button>{/each}</nav>
      {#if currentInventory}
        <section class="collection-heading"><div><h2>{text(currentInventory.name_pl,currentInventory.name_en)}</h2>{#if text(currentInventory.description_pl,currentInventory.description_en)}<p>{text(currentInventory.description_pl,currentInventory.description_en)}</p>{/if}</div><div class="collection-tools"><label class="layout-choice">{tr('Layout')}<select value={itemLayout} onchange={(event)=>setItemLayout(event.currentTarget.value as 'grid'|'compact'|'large-photo')}><option value="grid">{tr('Grid')}</option><option value="compact">{tr('Compact list')}</option><option value="large-photo">{tr('Large photo')}</option></select></label><input class="search" placeholder={tr('Search items…')} bind:value={search} /></div></section>
        {#if currentInventory.fields.some((field)=>field.filterable&&field.guest_visible)}
          <details class="filters"><summary>{tr('Filters')}</summary><div class="filter-grid">{#each currentInventory.fields.filter((field)=>field.filterable&&field.guest_visible) as field}
            <div class="filter-field"><span class="filter-label">{label(field)}</span>
              {#if field.type==='short_text'||field.type==='long_text'}<input value={filters[activeInventory]?.[field.key]??''} oninput={(event)=>setFilter(field.key,event.currentTarget.value)} />
              {:else if field.type==='number'}<div class="range"><input type="number" placeholder={tr('Min')} value={filters[activeInventory]?.[field.key]?.min??''} oninput={(event)=>setFilter(field.key,{...(filters[activeInventory]?.[field.key]??{}),min:event.currentTarget.value===''?undefined:Number(event.currentTarget.value)})} /><input type="number" placeholder={tr('Max')} value={filters[activeInventory]?.[field.key]?.max??''} oninput={(event)=>setFilter(field.key,{...(filters[activeInventory]?.[field.key]??{}),max:event.currentTarget.value===''?undefined:Number(event.currentTarget.value)})} /></div>
              {:else if field.type==='boolean'}<select value={filters[activeInventory]?.[field.key]===undefined?'':String(filters[activeInventory][field.key])} onchange={(event)=>event.currentTarget.value===''?clearFilter(field.key):setFilter(field.key,event.currentTarget.value==='true')}><option value="">{tr('Any')}</option><option value="true">{tr('Yes')}</option><option value="false">{tr('No')}</option></select>
              {:else if field.type==='multiple_choice'}<div class="choice-filter">{#each field.options as option}<label><input type="checkbox" checked={(filters[activeInventory]?.[field.key]??[]).includes(option.key)} onchange={(event)=>toggleFilterOption(field.key,option.key,event.currentTarget.checked)} /><span>{optionLabel(option)}</span></label>{/each}</div>
              {:else}<select value={filters[activeInventory]?.[field.key]??''} onchange={(event)=>event.currentTarget.value?setFilter(field.key,event.currentTarget.value):clearFilter(field.key)}><option value="">{tr('Any')}</option>{#each field.options as option}<option value={option.key}>{optionLabel(option)}</option>{/each}</select>{/if}
            </div>
          {/each}<button class="filter-apply" onclick={refresh}>{tr('Apply filters')}</button></div></details>
        {/if}
        {#if error}<p class="notice error" role="alert">{error}</p>{/if}{#if message}<p class="notice success" role="status">{message}</p>{/if}
        <div class={`cards layout-${itemLayout}`}>{#each visibleItems as item (item.id)}
          <article class="card"><button class="card-open" onclick={()=>detail=item} aria-label={`${tr('Details:')} ${text(item.name_pl,item.name_en)}`}>
            {#if item.photoUrl}<img src={item.photoUrl} alt="" loading="lazy" class:wide-photo={widePhotos[item.id]} onload={(event)=>setPhotoAspect(item.id,event.currentTarget as HTMLImageElement)} />{:else}<div class="photo-placeholder"><span>✳</span></div>{/if}
            <div class="card-title"><h3>{text(item.name_pl,item.name_en)}</h3></div></button>
            <div class="card-content">{#each currentInventory.fields.filter((field)=>field.guest_visible&&field.show_on_card&&item.custom_values?.[field.key]!==undefined) as field}<p class={{'field-line':true,'choice-field-line':hasChoiceValues(field)}}><span>{label(field)}</span> {#if hasChoiceValues(field)}<span class="choice-values">{#each selectedOptions(field,item.custom_values[field.key]) as option}<span class="choice-value">{optionLabel(option)}{#if optionDescription(option)}<details class="choice-info"><summary aria-label={`${tr('More information about')} ${optionLabel(option)}`}>i</summary><span class="choice-info-text">{optionDescription(option)}</span></details>{/if}</span>{/each}</span>{:else}{fieldValue(field,item.custom_values[field.key])}{/if}</p>{/each}
            </div>
            <div class="response">{#if currentInventory.interaction_mode==='select'}<button class={{ action: true, selected: item.mySelection }} disabled={!item.mySelection&&item.aggregate?.unavailable} onclick={()=>selection(item)}>{item.mySelection?(tr('✓ Selected · undo')):(item.aggregate?.unavailable?(tr('Unavailable')):(tr('I’d like this')))}</button>{#if showAggregate&&item.aggregate}<small>{item.aggregate.selectedCount} {tr('selections')}{item.aggregate.remaining!==null?` · ${item.aggregate.remaining} ${tr('left')}`:''}</small>{:else if item.aggregate?.unavailable}<small>{tr('Unavailable')}</small>{/if}
            {:else if currentInventory.interaction_mode==='vote'}<div class="vote-actions"><button class={{ 'vote-up-on': item.myVote===1 }} aria-label={tr('Upvote')} onclick={()=>vote(item,1)}>↑</button><button class={{ 'vote-down-on': item.myVote===-1 }} aria-label={tr('Downvote')} onclick={()=>vote(item,-1)}>↓</button>{#if showAggregate&&item.aggregate}<span>+{item.aggregate.upvotes} / −{item.aggregate.downvotes}</span>{/if}</div>{/if}</div>
          </article>
        {:else}<p class="no-items">{tr('No items match these filters.')}</p>{/each}</div>
      {/if}
    </main>
    {#if currentInventory?.interaction_mode==='vote'&&currentInventory.max_votes_per_guest!==null}
      <aside class="vote-quota" aria-label={tr('Votes remaining')}>
        <div class="vote-quota-copy"><strong>{tr('Votes remaining')}</strong><span>{votesLeft} / {currentInventory.max_votes_per_guest}</span></div>
        <div class="vote-quota-track" role="meter" aria-label={tr('Votes remaining')} aria-valuemin="0" aria-valuemax={currentInventory.max_votes_per_guest} aria-valuenow={votesLeft}><span style={`width:${currentInventory.max_votes_per_guest===0?0:(votesLeft/currentInventory.max_votes_per_guest)*100}%`}></span></div>
      </aside>
  {/if}
  {/if}
</div>

{#if detail}
  <div class="modal-backdrop" role="presentation" onclick={(event)=>{if(event.target===event.currentTarget)detail=null;}} onkeydown={(event)=>{if(event.key==='Escape')detail=null;}}><dialog open class="modal" aria-modal="true" aria-label={text(detail.name_pl,detail.name_en)}><button class="close" onclick={()=>detail=null} aria-label={tr('Close')}>×</button>{#if detail.photoUrl}<img class="detail-photo" src={detail.photoUrl} alt="" />{/if}<p class="eyebrow">{text(currentInventory?.name_pl,currentInventory?.name_en)}</p><h2>{text(detail.name_pl,detail.name_en)}</h2>{#if text(detail.description_pl,detail.description_en)}<p>{text(detail.description_pl,detail.description_en)}</p>{/if}<dl>{#each currentInventory?.fields.filter((field)=>field.guest_visible&&field.show_on_detail&&detail?.custom_values?.[field.key]!==undefined)??[] as field}<dt>{label(field)}</dt><dd>{#if hasChoiceValues(field)}<span class="choice-values">{#each selectedOptions(field,detail.custom_values[field.key]) as option}<span class="choice-value">{optionLabel(option)}{#if optionDescription(option)}<details class="choice-info"><summary aria-label={`${tr('More information about')} ${optionLabel(option)}`}>i</summary><span class="choice-info-text">{optionDescription(option)}</span></details>{/if}</span>{/each}</span>{:else}{fieldValue(field,detail.custom_values[field.key])}{/if}</dd>{/each}</dl>{#if currentInventory?.interaction_mode==='select'}<button class="action" disabled={!detail.mySelection&&detail.aggregate?.unavailable} onclick={()=>{selection(detail!);detail=null;}}>{detail.mySelection?(tr('Remove my selection')):(tr('I’d like this'))}</button>{/if}</dialog></div>
{/if}

<style>
  :global(*){box-sizing:border-box}:global(body){margin:0;background:#f5f3ed;color:#24342a;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.shell{min-height:100vh}.topbar{height:auto;min-height:4.5rem;gap:.45rem;padding:0 clamp(1rem,5vw,4rem);display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #dfe3da;background:#fffefa}.brand-lockup{display:flex;align-items:center;gap:.7rem}.brand-tagline{font-size:.77rem;font-weight:650;color:#647368;white-space:nowrap}.wordmark{font-size:1.15rem;font-weight:850;letter-spacing:-.04em;color:#244b38;text-decoration:none}.join-layout{width:min(68rem,100%);margin:auto;padding:clamp(2rem,8vw,7rem) 1.25rem;display:grid;grid-template-columns:1.2fr .8fr;gap:clamp(2rem,8vw,7rem);align-items:center}.intro h1,.welcome h1{font-size:clamp(2.5rem,7vw,5rem);line-height:1.02;letter-spacing:-.065em;margin:.4rem 0 1rem}.intro>p:last-child,.welcome p{color:#657168;line-height:1.65;font-size:1.05rem;max-width:35rem}.eyebrow{font-size:.72rem;letter-spacing:.14em;text-transform:uppercase;font-weight:800;color:#71816a}.join-card{padding:1.6rem;border:1px solid #d8ded3;border-radius:1.4rem;background:#fffefa;display:grid;gap:1rem;box-shadow:0 1rem 3rem #24342a0d}.join-card label,.filter-grid label{display:grid;gap:.45rem;font-weight:650;font-size:.86rem}input,select{min-width:0;padding:.75rem .85rem;border:1px solid #cbd4c8;border-radius:.65rem;background:white;color:#24342a;font:inherit}.join-card button,.filter-apply{border:0;border-radius:999px;background:#244b38;color:white;padding:.85rem 1rem;font:inherit;font-weight:700;cursor:pointer}.join-card small{color:#788179;line-height:1.5}.catalogue{width:min(78rem,100%);padding:clamp(1.2rem,4vw,3rem) 1.25rem 5rem;margin:auto}.welcome{display:flex;align-items:flex-end;justify-content:space-between;gap:1rem;padding:1.4rem 0 2.3rem}.welcome h1{font-size:clamp(2rem,5vw,3.8rem)}.welcome p{margin-bottom:0}.quiet{border:1px solid #cdd6ca;background:transparent;border-radius:999px;padding:.65rem .95rem;color:#3d5a48;font:inherit;font-weight:650;white-space:nowrap;cursor:pointer}.collections{display:flex;gap:.55rem;overflow:auto;padding:.6rem 0 1rem;border-bottom:1px solid #dce1d8}.collections button{border:1px solid #d4dbd1;border-radius:999px;background:#fffefa;padding:.65rem 1rem;color:#536156;font:inherit;font-weight:650;white-space:nowrap;cursor:pointer}.collections button.active{background:#244b38;color:white;border-color:#244b38}.collection-tools{display:flex;align-items:end;gap:.55rem}.layout-choice{display:grid;gap:.25rem;font-size:.73rem;font-weight:650;white-space:nowrap}.layout-choice select{padding:.62rem 1.8rem .62rem .7rem}.collection-heading{display:flex;align-items:end;justify-content:space-between;gap:1rem;padding:2rem 0 1rem}.collection-heading h2{margin:0;font-size:1.8rem;letter-spacing:-.04em}.collection-heading p{color:#68756b;line-height:1.5}.search{width:min(100%,17rem)}.filters{margin:.5rem 0 1.2rem;padding:.9rem 1rem;border:1px solid #dce1d8;border-radius:1rem;background:#fffefa}.filters summary{font-weight:700;cursor:pointer}.filter-grid{display:flex;flex-wrap:wrap;gap:1rem;align-items:end;padding-top:1rem}.filter-grid label{min-width:11rem}.range{display:flex;gap:.4rem}.filter-apply{padding:.7rem 1rem}.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,15.5rem),1fr));gap:1rem;padding-top:1rem}.cards.layout-compact{grid-template-columns:1fr}.cards.layout-large-photo .card-open img,.cards.layout-large-photo .photo-placeholder{height:min(72vw,21rem)}.cards.layout-large-photo{grid-template-columns:1fr}.cards.layout-large-photo .card-open img,.cards.layout-large-photo .photo-placeholder{height:min(68vw,27rem);object-fit:contain;background:#e9eee7}.cards.layout-compact .card{display:flex;align-items:center;gap:.35rem}.cards.layout-compact .card-open{flex:1;min-width:0}.cards.layout-compact .card-open img,.cards.layout-compact .photo-placeholder{display:none}.cards.layout-compact .card-content{padding:.65rem;flex:1 1 auto;min-width:0}.cards.layout-compact .card h3{margin:0;font-size:.95rem}.cards.layout-compact .field-line{display:none}.cards.layout-compact .field-line.choice-field-line{display:block}.cards.layout-compact .response{min-height:0;flex:none;padding:.35rem .5rem}.cards.layout-compact .action{padding:.5rem .65rem;font-size:.75rem}.cards.layout-compact .vote-actions{gap:.2rem}.cards.layout-compact .vote-actions button{width:2rem;height:2rem}.cards.layout-compact .vote-actions span{display:none}.card{overflow:hidden;border:1px solid #dbe0d7;border-radius:1.2rem;background:#fffefa;box-shadow:0 .5rem 1.5rem #26372a08}.card-open{padding:0;width:100%;border:0;background:none;text-align:left;color:inherit;cursor:pointer}.card-open img,.photo-placeholder{display:block;width:100%;height:12rem;object-fit:cover}.photo-placeholder{display:grid;place-items:center;background:linear-gradient(140deg,#dfe7d9,#f2e7d6);color:#68816c;font-size:3rem}.card-content{padding:1rem 1rem .7rem}.card h3{margin:0 0 .65rem;font-size:1.13rem;letter-spacing:-.02em}.field-line{margin:.35rem 0;color:#606d62;font-size:.84rem;line-height:1.4}.field-line>span:first-child{font-weight:700;color:#354b3c}.choice-values{display:inline-flex;flex-wrap:wrap;align-items:center;gap:.2rem .55rem}.choice-value{display:inline-flex;align-items:center;gap:.2rem;font-weight:500}.choice-info{display:inline-block;vertical-align:middle}.choice-info summary{display:inline-grid;width:1.15rem;height:1.15rem;place-items:center;list-style:none;border:1px solid #91a292;border-radius:50%;background:#eef3ed;color:#315d42;font-size:.7rem;font-weight:800;line-height:1;cursor:pointer}.choice-info summary::-webkit-details-marker{display:none}.choice-info summary:focus-visible{outline:2px solid #4d8960;outline-offset:2px}.choice-info-text{display:block;max-width:min(16rem,70vw);margin:.3rem 0;padding:.5rem .65rem;border:1px solid #d5ddd3;border-radius:.55rem;background:#f6f8f4;color:#34443a;font-size:.8rem;font-weight:400;line-height:1.45;white-space:normal}.response{min-height:3.3rem;padding:.2rem 1rem 1rem;display:flex;align-items:center;justify-content:space-between;gap:.5rem}.response small{font-size:.76rem;color:#758078}.action{border:0;border-radius:999px;background:#244b38;color:white;padding:.7rem .95rem;font:inherit;font-size:.85rem;font-weight:700;cursor:pointer}.action.selected,.vote-up-on{background:#348453!important;border-color:#287344!important;color:white!important}.vote-down-on{background:#c94c4c!important;border-color:#ae3e3e!important;color:white!important}.action:disabled{background:#d9ded6;color:#677167;cursor:not-allowed}.vote-actions{display:flex;align-items:center;gap:.5rem}.vote-actions button{width:2.4rem;height:2.4rem;border:1px solid #d6ddd4;border-radius:50%;background:#fff;font-size:1.2rem;color:#36533f;cursor:pointer}.vote-actions span{font-size:.8rem;color:#637067;margin-left:.4rem}.no-items{grid-column:1/-1;color:#68756b;padding:2rem 0}.notice{padding:.8rem 1rem;border-radius:.7rem}.error{color:#9e3b34;background:#fbeceb}.success{color:#276146;background:#e8f4e9}.empty{min-height:75vh;display:grid;place-content:center;text-align:center;padding:2rem}.empty h1{max-width:40rem}.modal-backdrop{position:fixed;inset:0;z-index:5;display:grid;place-items:center;padding:1rem;background:#17241dcc}.modal{position:relative;width:min(100%,42rem);max-height:90vh;overflow:auto;padding:clamp(1.2rem,4vw,2rem);border-radius:1.3rem;background:#fffefa}.close{position:absolute;right:1rem;top:1rem;width:2.5rem;height:2.5rem;border:0;border-radius:50%;background:#fff;color:#24342a;font-size:1.5rem;cursor:pointer}.detail-photo{display:block;width:100%;max-height:22rem;object-fit:cover;border-radius:.8rem;margin-bottom:1.5rem}.modal h2{font-size:2rem;letter-spacing:-.04em;margin:.4rem 0}.modal p{line-height:1.6;color:#617065}.modal dl{display:grid;grid-template-columns:minmax(8rem,.4fr) 1fr;gap:.65rem 1rem;margin:1.5rem 0}.modal dt{font-weight:700;color:#536156}.modal dd{margin:0;color:#34443a}
  :global(html[data-theme="dark"] .topbar){background:#101612;border-color:#344138;color:#edf2eb}:global(html[data-theme="dark"] .wordmark){color:#edf2eb}:global(html[data-theme="dark"] .brand-tagline){color:#b4c0b6}:global(html[data-theme="dark"] .layout-choice){color:#e5ebe6}:global(html[data-theme="dark"] .field-line>span:first-child){color:#c3e3c9!important}:global(html[data-theme="dark"] .choice-info summary){background:#2b352e;color:#bce2c4;border-color:#78927c}:global(html[data-theme="dark"] .choice-info-text){background:#17211b;color:#e5ebe6;border-color:#48564b}:global(html[data-theme="dark"] .response small),:global(html[data-theme="dark"] .vote-actions span){color:#c3d0c6!important}:global(html[data-theme="dark"] dialog.modal .eyebrow){color:#9bc7a3!important}:global(html[data-theme="dark"] dialog.modal dt){color:#c3d0c6!important}:global(html[data-theme="dark"] dialog.modal dd){color:#eef3ef!important}:global(.filter-field){display:grid;align-content:start;gap:.4rem}:global(.filter-label){font-size:.82rem;font-weight:700}:global(.choice-filter){display:grid;gap:.45rem}:global(.choice-filter label){display:grid;grid-template-columns:1.15rem minmax(0,1fr);align-items:center;gap:.45rem;font-size:.8rem;font-weight:500}:global(.choice-filter input){width:1rem;height:1rem;margin:0;padding:0;justify-self:center;accent-color:#315b40}:global(.choice-filter label span){line-height:1.25}
  @media(max-width:650px){.join-layout{grid-template-columns:1fr;gap:1rem;padding-top:3rem}.welcome{align-items:flex-start;flex-direction:column}.collection-heading{align-items:stretch;flex-direction:column}.collection-tools{align-items:stretch;flex-direction:column}.search{width:100%}.cards.layout-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.card-open img,.photo-placeholder{height:8rem}.cards.layout-compact{grid-template-columns:1fr}.modal dl{grid-template-columns:1fr;gap:.2rem}.modal dd{margin-bottom:.6rem}}

  .catalogue{padding-bottom:7rem}.vote-quota{position:fixed;z-index:4;left:50%;bottom:max(.75rem,env(safe-area-inset-bottom));transform:translateX(-50%);width:min(40rem,calc(100% - 1.5rem));padding:.75rem 1rem;border:1px solid #d6ded4;border-radius:1rem;background:#fffefa;box-shadow:0 .4rem 1.4rem #18251c24}.vote-quota-copy{display:flex;align-items:center;justify-content:space-between;gap:.75rem;margin-bottom:.45rem;font-size:.86rem}.vote-quota-copy span{font-variant-numeric:tabular-nums;font-weight:750}.vote-quota-track{height:.55rem;overflow:hidden;border-radius:999px;background:#e5e9e2}.vote-quota-track span{display:block;height:100%;border-radius:inherit;background:#348453;transition:width .2s ease}:global(html[data-theme="dark"] .vote-quota){background:#17211b;border-color:#3a4b3f;color:#edf2eb}:global(html[data-theme="dark"] .vote-quota-track){background:#344238}
  .card-title{padding:.75rem 1rem .15rem}.card-title h3{margin:0 0 .45rem}.cards.layout-grid .card-open img,.cards.layout-grid .photo-placeholder{height:auto;aspect-ratio:4/3}.cards.layout-grid .card-open img{object-fit:cover}.cards.layout-grid .card-open img.wide-photo{object-fit:contain;background:#fff}.cards.layout-grid .photo-placeholder{display:grid}
  .wordmark img{width:2.4rem;height:2.4rem;object-fit:contain;vertical-align:middle;margin-right:.45rem}
</style>
