import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as schema from '../../src/db/schema';
import { StocksyService } from '../../src/stocksy.service';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';

const databaseUrl=process.env.STOCKSY_TEST_DATABASE_URL;
if(databaseUrl&&!new URL(databaseUrl).pathname.replace(/^\//,'').endsWith('_test')) throw new Error('STOCKSY_TEST_DATABASE_URL must point to a database whose name ends in _test.');
const integration=describe.skipIf(!databaseUrl);
let pool:Pool;
let db:any;
let service:StocksyService;

integration('PostgreSQL response invariants',()=>{
  beforeAll(async()=>{
    pool=new Pool({connectionString:databaseUrl});
    db=drizzle(pool,{schema});
    service=new StocksyService(db as any);
    await pool.query('select 1 from templates limit 0');
  });
  beforeEach(async()=>{
    await pool.query('delete from invitations');
    await pool.query('delete from guest_identities');
    await pool.query('delete from inventories');
    await pool.query('delete from templates');
  });
  afterAll(async()=>{if(pool) await pool.end();});

  it('serializes competing claims for quantity one while keeping capacity invitation scoped',async()=>{
    const template=await service.createTemplate({name:'Selection fixture',interactionMode:'select'});
    const inventory=await service.createInventory({templateId:template.id,namePl:'Kolekcja'});
    const item=await service.createItem(inventory.id,{namePl:'Item',quantity:1});
    const invitationA=await service.createInvitation({inventoryIds:[inventory.id],expiresAt:future()});
    const invitationB=await service.createInvitation({inventoryIds:[inventory.id],expiresAt:future()});
    const guestsA=await Promise.all([service.joinInvitation(invitationA.token,'Guest A'),service.joinInvitation(invitationA.token,'Guest B')]);
    const guestB=await service.joinInvitation(invitationB.token,'Guest C');
    const race=await Promise.allSettled(guestsA.map((guest)=>service.selectItem(invitationA.token,guest.token,item.id,true)));
    expect(race.filter((result)=>result.status==='fulfilled')).toHaveLength(1);
    expect(race.filter((result)=>result.status==='rejected'&&result.reason instanceof ConflictException)).toHaveLength(1);
    await expect(service.selectItem(invitationB.token,guestB.token,item.id,true)).resolves.toMatchObject({selected:true});
    const counts=await pool.query('select invitation_id,count(*)::int count from selections where item_id=$1 group by invitation_id',[item.id]);
    expect(counts.rows).toHaveLength(2);
    expect(counts.rows.every((row)=>row.count===1)).toBe(true);
  });

  it('records nickname history and blocks a browser identity across existing and future invitations',async()=>{
    const template=await service.createTemplate({name:'Guest management fixture',interactionMode:'browse_only'});
    const inventory=await service.createInventory({templateId:template.id,namePl:'Katalog'});
    const first=await service.createInvitation({inventoryIds:[inventory.id],expiresAt:future()});
    const guest=await service.joinInvitation(first.token,'First name');
    await service.updateNickname(first.token,guest.token,'Second name');
    const identityId=(await service.listGuestIdentities())[0].id as string;
    const detail=await service.guestIdentityDetail(identityId);
    expect(detail.history.map((entry:any)=>entry.nickname)).toEqual(['Second name','First name']);

    await service.setGuestBlocked(identityId,true);
    await expect(service.guestCatalogue(first.token,guest.token,{})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.guestIdentityHint(first.token,guest.token)).rejects.toBeInstanceOf(ForbiddenException);
    const futureInvitation=await service.createInvitation({inventoryIds:[inventory.id],expiresAt:future()});
    await expect(service.joinInvitation(futureInvitation.token,'Third name',guest.token)).rejects.toBeInstanceOf(ForbiddenException);

    await service.setGuestBlocked(identityId,false);
    await expect(service.guestCatalogue(first.token,guest.token,{})).resolves.toMatchObject({inventories:[expect.anything()]});
  });

  it('treats null as unlimited, zero as unavailable, and preserves claims above a lowered limit',async()=>{
    const template=await service.createTemplate({name:'Quantity fixture',interactionMode:'select'});
    const inventory=await service.createInventory({templateId:template.id,namePl:'Ilości'});
    const unlimited=await service.createItem(inventory.id,{namePl:'Unlimited',quantity:null});
    const unavailable=await service.createItem(inventory.id,{namePl:'Unavailable',quantity:0});
    const limited=await service.createItem(inventory.id,{namePl:'Limited',quantity:1});
    const limitedTwo=await service.createItem(inventory.id,{namePl:'Limited two',quantity:2});
    const invitation=await service.createInvitation({inventoryIds:[inventory.id],expiresAt:future()});
    const guests=await Promise.all(['One','Two','Three'].map((name)=>service.joinInvitation(invitation.token,name)));
    const unlimitedResults=await Promise.allSettled(guests.map((guest)=>service.selectItem(invitation.token,guest.token,unlimited.id,true)));
    expect(unlimitedResults.filter((result)=>result.status==='fulfilled')).toHaveLength(3);
    const twoSlotResults=await Promise.allSettled(guests.map((guest)=>service.selectItem(invitation.token,guest.token,limitedTwo.id,true)));
    expect(twoSlotResults.filter((result)=>result.status==='fulfilled')).toHaveLength(2);
    const storedQuantity=await pool.query('select quantity from items where id=$1',[limitedTwo.id]);
    expect(storedQuantity.rows[0].quantity).toBe(2);
    const zeroResults=await Promise.allSettled(guests.map((guest)=>service.selectItem(invitation.token,guest.token,unavailable.id,true)));
    expect(zeroResults.every((result)=>result.status==='rejected')).toBe(true);
    await service.selectItem(invitation.token,guests[0].token,limited.id,true);
    await service.updateItem(inventory.id,limited.id,{quantity:0});
    const afterLower=await pool.query('select count(*)::int count from selections where invitation_id=(select id from invitations where token=$1) and item_id=$2',[invitation.token,limited.id]);
    expect(afterLower.rows[0].count).toBe(1);
    await expect(service.selectItem(invitation.token,guests[1].token,limited.id,true)).rejects.toBeInstanceOf(ConflictException);
    await service.selectItem(invitation.token,guests[0].token,limited.id,false);
    const afterRelease=await pool.query('select count(*)::int count from selections where invitation_id=(select id from invitations where token=$1) and item_id=$2',[invitation.token,limited.id]);
    expect(afterRelease.rows[0].count).toBe(0);
    await service.updateItem(inventory.id,limited.id,{quantity:1});
    await expect(service.selectItem(invitation.token,guests[1].token,limited.id,true)).resolves.toMatchObject({selected:true});
  });

  it('shares the vote cap across inventories using one template and permits vote changes',async()=>{
    const template=await service.createTemplate({name:'Voting fixture',interactionMode:'vote',maxVotesPerGuest:1});
    const one=await service.createInventory({templateId:template.id,namePl:'Pierwszy'});
    const two=await service.createInventory({templateId:template.id,namePl:'Drugi'});
    const firstItem=await service.createItem(one.id,{namePl:'One'});
    const secondItem=await service.createItem(two.id,{namePl:'Two'});
    const invitation=await service.createInvitation({inventoryIds:[one.id,two.id],expiresAt:future()});
    const guest=await service.joinInvitation(invitation.token,'Guest');
    const race=await Promise.allSettled([service.setVote(invitation.token,guest.token,firstItem.id,1),service.setVote(invitation.token,guest.token,secondItem.id,-1)]);
    expect(race.filter((result)=>result.status==='fulfilled')).toHaveLength(1);
    expect(race.filter((result)=>result.status==='rejected'&&result.reason instanceof ConflictException)).toHaveLength(1);
    const acceptedIndex=race[0].status==='fulfilled'?0:1;
    const acceptedItem=acceptedIndex===0?firstItem:secondItem;
    await expect(service.setVote(invitation.token,guest.token,acceptedItem.id,acceptedIndex===0?-1:1)).resolves.toBeTruthy();
    await service.removeVote(invitation.token,guest.token,acceptedItem.id);
    const rejectedItem=acceptedIndex===0?secondItem:firstItem;
    await expect(service.setVote(invitation.token,guest.token,rejectedItem.id,rejectedItem===firstItem?1:-1)).resolves.toBeTruthy();
  });

  it('validates template-defined filters and blocks interactions in browse-only inventories',async()=>{
    const template=await service.createTemplate({name:'Filter fixture',interactionMode:'browse_only',fields:[
      {key:'origin',type:'short_text',adminLabelEn:'Origin',guestLabelPl:'Pochodzenie',filterable:true,guestVisible:true},
      {key:'caffeinated',type:'boolean',adminLabelEn:'Caffeinated',guestLabelPl:'Zawiera kofeinę',filterable:true,guestVisible:true},
      {key:'private_note',type:'short_text',adminLabelEn:'Private note',guestLabelPl:'Notatka',filterable:false,guestVisible:false}
    ]});
    const inventory=await service.createInventory({templateId:template.id,namePl:'Herbaty'});
    const included=await service.createItem(inventory.id,{namePl:'Sencha',customValues:{origin:{pl:'Japan'},caffeinated:true,private_note:{pl:'private'}}});
    await service.createItem(inventory.id,{namePl:'Rooibos',customValues:{origin:{pl:'South Africa'},caffeinated:false,private_note:{pl:'private'}}});
    const invitation=await service.createInvitation({inventoryIds:[inventory.id],expiresAt:future()});
    const guest=await service.joinInvitation(invitation.token,'Guest');
    const filtered=await service.guestCatalogue(invitation.token,guest.token,{[inventory.id]:{origin:'jap',caffeinated:true}});
    expect(filtered.inventories[0].items.map((item:any)=>item.id)).toEqual([included.id]);
    await expect(service.guestCatalogue(invitation.token,guest.token,{[inventory.id]:{private_note:'private'}})).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.selectItem(invitation.token,guest.token,included.id,true)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setVote(invitation.token,guest.token,included.id,1)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates one invitation for mixed interaction modes with a matching URL and QR code',async()=>{
    const previousOrigin=process.env.APP_ORIGIN;
    process.env.APP_ORIGIN='https://stocksy.example.test';
    try {
      const selectionTemplate=await service.createTemplate({name:'Selection fixture',interactionMode:'select'});
      const voteTemplate=await service.createTemplate({name:'Vote fixture',interactionMode:'vote'});
      const selectionInventory=await service.createInventory({templateId:selectionTemplate.id,namePl:'Wybór'});
      const voteInventory=await service.createInventory({templateId:voteTemplate.id,namePl:'Głosowanie'});
      const invitation=await service.createInvitation({inventoryIds:[selectionInventory.id,voteInventory.id],expiresAt:future()});
      const detail=await service.invitationDetail(invitation.id);
      expect(detail.url).toBe(`https://stocksy.example.test/i/${invitation.token}`);
      expect(detail.qrCode).toMatch(/^data:image\/png;base64,/);
      expect(detail.inventories.map((inventory:any)=>inventory.interaction_mode).sort()).toEqual(['select','vote']);
    } finally {
      if(previousOrigin===undefined) delete process.env.APP_ORIGIN;
      else process.env.APP_ORIGIN=previousOrigin;
    }
  });

  it('authorizes guest photo reads against invitation participation',async()=>{
    const previousUploadDir=process.env.UPLOAD_DIR;
    const uploadDir=await mkdtemp(join(tmpdir(),'stocksy-photo-test-'));
    process.env.UPLOAD_DIR=uploadDir;
    try {
      const template=await service.createTemplate({name:'Photo fixture',interactionMode:'browse_only'});
      const inventory=await service.createInventory({templateId:template.id,namePl:'Zdjęcia'});
      const item=await service.createItem(inventory.id,{namePl:'Item'});
      const invitation=await service.createInvitation({inventoryIds:[inventory.id],expiresAt:future()});
      const guest=await service.joinInvitation(invitation.token,'Guest');
      const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
      await expect(service.savePhoto(inventory.id,item.id,png)).resolves.toMatchObject({photoUrl:`/api/admin/inventories/${inventory.id}/items/${item.id}/photo`});
      await expect(service.readPhoto(item.id)).resolves.toMatchObject({type:'image/png'});
      await expect(service.photoAllowedForGuest(invitation.token,guest.token,item.id)).resolves.toBeUndefined();
      await expect(service.photoAllowedForGuest(invitation.token,undefined,item.id)).rejects.toThrow();
      const otherTemplate=await service.createTemplate({name:'Other fixture',interactionMode:'browse_only'});
      const otherInventory=await service.createInventory({templateId:otherTemplate.id,namePl:'Inna'});
      const otherInvitation=await service.createInvitation({inventoryIds:[otherInventory.id],expiresAt:future()});
      const otherGuest=await service.joinInvitation(otherInvitation.token,'Other guest');
      await expect(service.photoAllowedForGuest(otherInvitation.token,otherGuest.token,item.id)).rejects.toThrow();
    } finally {
      if(previousUploadDir===undefined) delete process.env.UPLOAD_DIR;
      else process.env.UPLOAD_DIR=previousUploadDir;
      await rm(uploadDir,{recursive:true,force:true});
    }
  });

  it('enforces guest, item, and invitation pairing in database constraints',async()=>{
    const template=await service.createTemplate({name:'Constraint fixture',interactionMode:'select'});
    const inventoryA=await service.createInventory({templateId:template.id,namePl:'A'});
    const inventoryB=await service.createInventory({templateId:template.id,namePl:'B'});
    const itemA=await service.createItem(inventoryA.id,{namePl:'A'});
    const invitationA=await service.createInvitation({inventoryIds:[inventoryA.id],expiresAt:future()});
    const invitationB=await service.createInvitation({inventoryIds:[inventoryB.id],expiresAt:future()});
    const guestA=await service.joinInvitation(invitationA.token,'A');
    const guestB=await service.joinInvitation(invitationB.token,'B');
    const ia=(await pool.query('select id from invitations where token=$1',[invitationA.token])).rows[0];
    const ib=(await pool.query('select id from invitations where token=$1',[invitationB.token])).rows[0];
    const ga=(await pool.query('select id from invitation_guests where invitation_id=$1',[ia.id])).rows[0];
    const gb=(await pool.query('select id from invitation_guests where invitation_id=$1',[ib.id])).rows[0];
    await expect(pool.query('insert into selections(invitation_id,inventory_id,item_id,invitation_guest_id) values ($1,$2,$3,$4)',[ia.id,inventoryA.id,itemA.id,gb.id])).rejects.toMatchObject({code:'23503'});
    await expect(pool.query('insert into selections(invitation_id,inventory_id,item_id,invitation_guest_id) values ($1,$2,$3,$4)',[ib.id,inventoryB.id,itemA.id,gb.id])).rejects.toMatchObject({code:'23503'});
    expect(guestA.participationId).not.toBe(guestB.participationId);
  });

  it('keeps one browser identity across invitations and scopes nickname changes to one participation',async()=>{
    const template=await service.createTemplate({name:'Identity fixture',interactionMode:'browse_only'});
    const inventory=await service.createInventory({templateId:template.id,namePl:'Katalog'});
    const firstInvitation=await service.createInvitation({inventoryIds:[inventory.id],expiresAt:future()});
    const secondInvitation=await service.createInvitation({inventoryIds:[inventory.id],expiresAt:future()});
    const first=await service.joinInvitation(firstInvitation.token,'First nickname');
    const second=await service.joinInvitation(secondInvitation.token,'Second nickname',first.token);
    const newBrowser=await service.joinInvitation(firstInvitation.token,'Another browser');
    expect(second.token).toBe(first.token);
    expect(second.participationId).not.toBe(first.participationId);
    expect(newBrowser.token).not.toBe(first.token);
    await service.updateNickname(firstInvitation.token,first.token,'Changed here');
    const names=await pool.query('select i.token,g.nickname from invitation_guests g join invitations i on i.id=g.invitation_id order by i.token');
    expect(names.rows.map((row)=>row.nickname).sort()).toEqual(['Another browser','Changed here','Second nickname']);
    const identities=await pool.query('select count(*)::int count from guest_identities');
    expect(identities.rows[0].count).toBe(2);
  });

  it('hides other guests and guest-hidden fields while exposing only permitted aggregates',async()=>{
    const template=await service.createTemplate({name:'Privacy fixture',interactionMode:'select',fields:[{key:'secret_note',type:'short_text',adminLabelEn:'Private note',guestLabelPl:'Notatka',required:false,guestVisible:false}]});
    const inventory=await service.createInventory({templateId:template.id,namePl:'Prywatna'});
    const item=await service.createItem(inventory.id,{namePl:'Item',quantity:null,customValues:{secret_note:{pl:'never expose this'}}});
    const hiddenInvitation=await service.createInvitation({inventoryIds:[inventory.id],expiresAt:future(),showAggregateResponses:false});
    const [guestOne,guestTwo]=await Promise.all([service.joinInvitation(hiddenInvitation.token,'Private Guest One'),service.joinInvitation(hiddenInvitation.token,'Private Guest Two')]);
    await service.selectItem(hiddenInvitation.token,guestOne.token,item.id,true);
    const hidden=await service.guestCatalogue(hiddenInvitation.token,guestTwo.token,undefined);
    const hiddenJson=JSON.stringify(hidden);
    expect(hiddenJson).not.toContain('Private Guest One');
    expect(hiddenJson).not.toContain('never expose this');
    expect(hiddenJson).not.toContain('selectedCount');
    expect(hidden.inventories[0].items[0].mySelection).toBe(false);

    const visibleInvitation=await service.createInvitation({inventoryIds:[inventory.id],expiresAt:future(),showAggregateResponses:true});
    const [first,second]=await Promise.all([service.joinInvitation(visibleInvitation.token,'Other Guest'),service.joinInvitation(visibleInvitation.token,'Current Guest')]);
    await service.selectItem(visibleInvitation.token,first.token,item.id,true);
    const visible=await service.guestCatalogue(visibleInvitation.token,second.token,undefined);
    const visibleJson=JSON.stringify(visible);
    expect(visible.inventories[0].items[0].aggregate).toMatchObject({selectedCount:1});
    expect(visibleJson).not.toContain('Other Guest');
  });

  it('rejects expired and revoked guest access while keeping admin results available',async()=>{
    const template=await service.createTemplate({name:'Expiry fixture',interactionMode:'browse_only'});
    const inventory=await service.createInventory({templateId:template.id,namePl:'Katalog'});
    await service.createItem(inventory.id,{namePl:'Item'});
    const expired=await service.createInvitation({inventoryIds:[inventory.id],expiresAt:future()});
    const guest=await service.joinInvitation(expired.token,'Guest');
    const expiredId=(await pool.query('select id from invitations where token=$1',[expired.token])).rows[0].id;
    await pool.query("update invitations set expires_at=now()-interval '1 minute' where id=$1",[expiredId]);
    await expect(service.guestCatalogue(expired.token,guest.token,undefined)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.updateNickname(expired.token,guest.token,'Too late')).rejects.toBeInstanceOf(ConflictException);
    await expect(service.invitationResults(expiredId)).resolves.toMatchObject({invitation:{status:'expired'}});
    const revoked=await service.createInvitation({inventoryIds:[inventory.id],expiresAt:future()});
    const revokedGuest=await service.joinInvitation(revoked.token,'Guest');
    const revokedId=(await pool.query('select id from invitations where token=$1',[revoked.token])).rows[0].id;
    await service.revokeInvitation(revokedId);
    await expect(service.guestIdentityHint(revoked.token,undefined)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.updateNickname(revoked.token,revokedGuest.token,'Too late')).rejects.toBeInstanceOf(ConflictException);
    await expect(service.removeVote(revoked.token,revokedGuest.token,'00000000-0000-4000-8000-000000000001')).rejects.toBeInstanceOf(ConflictException);
    await expect(service.invitationResults(revokedId)).resolves.toMatchObject({invitation:{status:'revoked'}});
  });

  it('clears invitation selections and guest catalogues reflect the cleared state',async()=>{
    const template=await service.createTemplate({name:'Clear selections fixture',interactionMode:'select'});
    const inventory=await service.createInventory({templateId:template.id,namePl:'Wybory'});
    const item=await service.createItem(inventory.id,{namePl:'Herbata'});
    const invitation=await service.createInvitation({inventoryIds:[inventory.id],expiresAt:future(),showAggregateResponses:true});
    const guest=await service.joinInvitation(invitation.token,'Guest');
    await service.selectItem(invitation.token,guest.token,item.id,true);
    expect((await service.guestCatalogue(invitation.token,guest.token,{})).inventories[0].items[0].mySelection).toBe(true);
    await expect(service.clearInventoryResponses(invitation.id,inventory.id)).resolves.toMatchObject({ok:true,cleared:1,interactionMode:'select'});
    const catalogue=await service.guestCatalogue(invitation.token,guest.token,{});
    expect(catalogue.inventories[0].items[0].mySelection).toBe(false);
    expect(catalogue.inventories[0].items[0].aggregate.selectedCount).toBe(0);
  });

  it('clears votes for only the selected inventory and guests see the cleared state',async()=>{
    const template=await service.createTemplate({name:'Clear votes fixture',interactionMode:'vote'});
    const inventory=await service.createInventory({templateId:template.id,namePl:'Głosy'});
    const item=await service.createItem(inventory.id,{namePl:'Herbata'});
    const invitation=await service.createInvitation({inventoryIds:[inventory.id],expiresAt:future(),showAggregateResponses:true});
    const guest=await service.joinInvitation(invitation.token,'Guest');
    await service.setVote(invitation.token,guest.token,item.id,1);
    await expect(service.clearInventoryResponses(invitation.id,inventory.id)).resolves.toMatchObject({ok:true,cleared:1,interactionMode:'vote'});
    const catalogue=await service.guestCatalogue(invitation.token,guest.token,{});
    expect(catalogue.inventories[0].items[0].myVote).toBeNull();
    expect(catalogue.inventories[0].items[0].aggregate).toMatchObject({upvotes:0,downvotes:0});
  });

  it('reports item warnings after an incompatible field change and retains archived field values',async()=>{
    const template=await service.createTemplate({name:'Evolution fixture',interactionMode:'browse_only',fields:[{key:'strength',type:'number',adminLabelEn:'Strength',guestLabelPl:'Moc',required:false,guestVisible:true}]});
    const inventory=await service.createInventory({templateId:template.id,namePl:'Ewolucja'});
    const item=await service.createItem(inventory.id,{namePl:'Item',customValues:{strength:4.2}});
    const field=(await service.listTemplates()).find((entry:any)=>entry.id===template.id)!.fields[0];
    await service.updateField(template.id,field.id,{guestLabelPl:'Moc zmieniona'});
    expect((await service.inventoryDetail(inventory.id)).items[0].custom_values).toMatchObject({strength:4.2});
    await service.updateField(template.id,field.id,{type:'boolean'});
    const changed=await service.inventoryDetail(inventory.id);
    expect(changed.warnings).toMatchObject([{itemId:item.id,itemName:'Item'}]);
    expect(changed.warnings[0].problems[0]).toContain('current boolean definition');
    await service.archiveField(template.id,field.id);
    const archived=await service.inventoryDetail(inventory.id);
    expect(archived.warnings).toHaveLength(0);
    expect(archived.items[0].custom_values).toMatchObject({strength:4.2});
  });
});

function future(){return new Date(Date.now()+60*60*1000).toISOString();}
