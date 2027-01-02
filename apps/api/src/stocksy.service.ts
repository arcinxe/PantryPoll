import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import * as argon2 from 'argon2';
import QRCode from 'qrcode';
import type { FieldType, InteractionMode } from '@pantrypoll/contracts';
import { DB, StocksyDatabase } from './db/database.module';
import { resultRows } from './db/query';

type Row = Record<string, any>;
type Field = { key: string; type: string; required: boolean; status: string; options: Array<{ key: string; labelPl: string; labelEn?: string | null; descriptionPl?: string | null; descriptionEn?: string | null }> };
const tokenHash = (value: string) => createHash('sha256').update(value).digest('hex');
const randomToken = () => randomBytes(32).toString('base64url');
const rows = <T extends Row>(result: unknown) => resultRows<T>(result);
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

@Injectable()
export class StocksyService {
  constructor(@Inject(DB) private readonly db: StocksyDatabase) {}

  async login(username: unknown, password: unknown) {
    if (typeof username !== 'string' || typeof password !== 'string') throw new BadRequestException('Enter your username and password.');
    const user = rows<{ id: string; password_hash: string }>(await this.db.execute(sql`select id, password_hash from admin_users where username = ${username.trim()}`))[0];
    if (!user || !(await argon2.verify(user.password_hash, password))) throw new UnauthorizedException('The username or password is incorrect.');
    const raw = randomToken();
    const ttlDays = Number(process.env.ADMIN_SESSION_TTL_DAYS ?? 14);
    await this.db.execute(sql`insert into admin_sessions(admin_user_id, token_hash, expires_at) values (${user.id}, ${tokenHash(raw)}, now() + (${ttlDays} * interval '1 day'))`);
    return { token: raw, expiresAt: new Date(Date.now() + ttlDays * 86400000).toISOString() };
  }

  async logout(token: string | undefined) {
    if (token) await this.db.execute(sql`delete from admin_sessions where token_hash = ${tokenHash(token)}`);
  }

  async currentAdmin(userId: string) {
    return rows<Row>(await this.db.execute(sql`select id, username from admin_users where id = ${userId}`))[0] ?? null;
  }

  async listGuestIdentities() {
    return rows<Row>(await this.db.execute(sql`select gi.id,gi.last_nickname,gi.blocked_at,gi.created_at,gi.last_seen_at,count(distinct ig.invitation_id)::int invitation_count from guest_identities gi left join invitation_guests ig on ig.guest_identity_id=gi.id group by gi.id order by gi.blocked_at nulls first,gi.last_seen_at desc`));
  }

  async guestIdentityDetail(identityId:string) {
    const identity=rows<Row>(await this.db.execute(sql`select id,last_nickname,blocked_at,created_at,last_seen_at from guest_identities where id=${identityId}`))[0];
    if(!identity) throw new NotFoundException('Guest not found.');
    const history=rows<Row>(await this.db.execute(sql`select h.nickname,h.set_at,h.invitation_id,coalesce(inv.internal_name,'') invitation_name from guest_nickname_history h left join invitations inv on inv.id=h.invitation_id where h.guest_identity_id=${identityId} order by h.set_at desc,h.id desc`));
    return { ...identity, history };
  }

  async setGuestBlocked(identityId:string,blocked:boolean) {
    const guest=rows<Row>(await this.db.execute(blocked
      ? sql`update guest_identities set blocked_at=coalesce(blocked_at,now()) where id=${identityId} returning id,last_nickname,blocked_at`
      : sql`update guest_identities set blocked_at=null where id=${identityId} returning id,last_nickname,blocked_at`))[0];
    if(!guest) throw new NotFoundException('Guest not found.');
    return guest;
  }

  async listTemplates() {
    const result = rows<Row>(await this.db.execute(sql`select * from templates order by name`));
    for (const template of result) template.fields = rows<Row>(await this.db.execute(sql`select * from template_fields where template_id = ${template.id} order by sort_order, key`));
    return result;
  }

  async createTemplate(input: Row) {
    const name = requiredText(input.name, 'Template name');
    const mode = interactionMode(input.interactionMode);
    const maxVotes = optionalNonnegativeInteger(input.maxVotesPerGuest, 'Vote limit');
    if (mode !== 'vote' && maxVotes !== null) throw new BadRequestException('A vote limit is only valid for voting templates.');
    const fields = Array.isArray(input.fields) ? input.fields : [];
    return this.db.transaction(async (tx) => {
      const created = rows<Row>(await tx.execute(sql`insert into templates(name, interaction_mode, max_votes_per_guest) values (${name}, ${mode}, ${maxVotes}) returning *`))[0];
      for (let i = 0; i < fields.length; i++) await this.insertField(tx, created.id, fields[i], i);
      return created;
    });
  }

  async updateTemplate(id: string, input: Row) {
    const current = await this.getTemplate(id);
    const mode = input.interactionMode === undefined ? current.interaction_mode : interactionMode(input.interactionMode);
    const maxVotes = input.maxVotesPerGuest === undefined ? current.max_votes_per_guest : optionalNonnegativeInteger(input.maxVotesPerGuest, 'Vote limit');
    if (mode !== 'vote' && maxVotes !== null) throw new BadRequestException('A vote limit is only valid for voting templates.');
    const name = input.name === undefined ? current.name : requiredText(input.name, 'Template name');
    const status = input.status === undefined ? current.status : statusValue(input.status);
    const result = rows<Row>(await this.db.execute(sql`update templates set name = ${name}, interaction_mode = ${mode}, max_votes_per_guest = ${maxVotes}, status=${status}, updated_at = now() where id = ${id} returning *`))[0];
    return result;
  }

  async archiveTemplate(id: string) {
    await this.getTemplate(id);
    await this.db.execute(sql`update templates set status = 'archived', updated_at = now() where id = ${id}`);
    return { ok: true };
  }

  async createField(templateId: string, input: Row) {
    await this.getTemplate(templateId);
    return this.db.transaction(async (tx) => this.insertField(tx, templateId, input, Number(input.sortOrder ?? 0)));
  }

  async updateField(templateId: string, fieldId: string, input: Row) {
    const current = rows<Row>(await this.db.execute(sql`select * from template_fields where id = ${fieldId} and template_id = ${templateId}`))[0];
    if (!current) throw new NotFoundException('Field not found.');
    const type = input.type === undefined ? current.type : fieldType(input.type);
    const key = current.key;
    const adminLabelEn = input.adminLabelEn === undefined ? current.admin_label_en : requiredText(input.adminLabelEn, 'English admin label');
    const guestLabelPl = input.guestLabelPl === undefined ? current.guest_label_pl : requiredText(input.guestLabelPl, 'Polish guest label');
    const guestLabelEn = input.guestLabelEn === undefined ? current.guest_label_en : nullableText(input.guestLabelEn);
    const required = input.required === undefined ? current.required : booleanValue(input.required, 'Required');
    const guestVisible = input.guestVisible === undefined ? current.guest_visible : booleanValue(input.guestVisible, 'Guest visible');
    const showOnCard = input.showOnCard === undefined ? current.show_on_card : booleanValue(input.showOnCard, 'Show on card');
    const showOnDetail = input.showOnDetail === undefined ? current.show_on_detail : booleanValue(input.showOnDetail, 'Show on detail');
    const filterable = input.filterable === undefined ? current.filterable : booleanValue(input.filterable, 'Filterable');
    if(filterable&&!guestVisible) throw new BadRequestException('A guest filter must be visible to guests.');
    const options = input.options === undefined ? current.options : parseOptions(input.options, type);
    const sortOrder = input.sortOrder === undefined ? current.sort_order : integerValue(input.sortOrder, 'Sort order');
    await this.db.execute(sql`update template_fields set type=${type}, admin_label_en=${adminLabelEn}, guest_label_pl=${guestLabelPl}, guest_label_en=${guestLabelEn}, required=${required}, guest_visible=${guestVisible}, show_on_card=${showOnCard}, show_on_detail=${showOnDetail}, filterable=${filterable}, options=${JSON.stringify(options)}::jsonb, sort_order=${sortOrder}, updated_at=now() where id=${fieldId}`);
    return { ...current, type, key, admin_label_en: adminLabelEn, guest_label_pl: guestLabelPl, guest_label_en: guestLabelEn, required, guest_visible: guestVisible, show_on_card: showOnCard, show_on_detail: showOnDetail, filterable, options, sort_order: sortOrder };
  }

  async archiveField(templateId: string, fieldId: string) {
    await this.db.execute(sql`update template_fields set status='archived', updated_at=now() where id=${fieldId} and template_id=${templateId}`);
    return { ok: true };
  }

  async listInventories() {
    return rows<Row>(await this.db.execute(sql`select i.*, t.name as template_name, t.interaction_mode from inventories i join templates t on t.id=i.template_id order by i.sort_order, i.name_pl`));
  }

  async inventoryDetail(id: string) {
    const inventory = rows<Row>(await this.db.execute(sql`select i.*, t.name as template_name, t.interaction_mode, t.max_votes_per_guest from inventories i join templates t on t.id=i.template_id where i.id=${id}`))[0];
    if (!inventory) throw new NotFoundException('Inventory not found.');
    const fields = rows<Field & Row>(await this.db.execute(sql`select * from template_fields where template_id=${inventory.template_id} order by sort_order, key`));
    const items = rows<Row>(await this.db.execute(sql`select * from items where inventory_id=${id} order by sort_order, name_pl`));
    const warnings: Row[] = [];
    for (const item of items) {
      const problems = customValueProblems(fields, item.custom_values);
      if (problems.length) warnings.push({ itemId: item.id, itemName: item.name_pl, problems });
    }
    return { ...inventory, fields, items, warnings };
  }

  async createInventory(input: Row) {
    if (!isUuid(input.templateId)) throw new BadRequestException('Choose a template.');
    const template = await this.getTemplate(input.templateId);
    if (template.status !== 'active') throw new BadRequestException('Archived templates cannot be used for new inventories.');
    return rows<Row>(await this.db.execute(sql`insert into inventories(template_id,name_pl,name_en,description_pl,description_en,sort_order) values (${input.templateId},${requiredText(input.namePl,'Polish inventory name')},${nullableText(input.nameEn)},${nullableText(input.descriptionPl)},${nullableText(input.descriptionEn)},${integerValue(input.sortOrder ?? 0,'Sort order')}) returning *`))[0];
  }

  async updateInventory(id: string, input: Row) {
    const current = await this.getInventory(id);
    if (input.templateId !== undefined && input.templateId !== current.template_id) throw new BadRequestException('An inventory cannot be moved to another template. Create a new inventory instead.');
    const status = input.status === undefined ? current.status : statusValue(input.status);
    return rows<Row>(await this.db.execute(sql`update inventories set name_pl=${input.namePl === undefined ? current.name_pl : requiredText(input.namePl,'Polish inventory name')},name_en=${input.nameEn === undefined ? current.name_en : nullableText(input.nameEn)},description_pl=${input.descriptionPl === undefined ? current.description_pl : nullableText(input.descriptionPl)},description_en=${input.descriptionEn === undefined ? current.description_en : nullableText(input.descriptionEn)},status=${status},sort_order=${input.sortOrder === undefined ? current.sort_order : integerValue(input.sortOrder,'Sort order')},updated_at=now() where id=${id} returning *`))[0];
  }

  async reorderInventories(inventoryIds:unknown) {
    if(!Array.isArray(inventoryIds)||inventoryIds.some((id)=>!isUuid(id))||new Set(inventoryIds).size!==inventoryIds.length) throw new BadRequestException('Provide a list of unique inventory IDs.');
    await this.db.transaction(async(tx)=>{for(let index=0;index<inventoryIds.length;index++) await tx.execute(sql`update inventories set sort_order=${index},updated_at=now() where id=${inventoryIds[index]}`);});
    return {ok:true};
  }

  async createItem(inventoryId: string, input: Row) {
    const inventory = await this.getInventory(inventoryId);
    if (inventory.status !== 'active') throw new BadRequestException('Items cannot be added to an archived inventory.');
    const fields = await this.getActiveFields(inventory.template_id);
    validateCustomValues(fields, input.customValues);
    return rows<Row>(await this.db.execute(sql`insert into items(inventory_id,name_pl,name_en,description_pl,description_en,custom_values,quantity,unit,sort_order) values (${inventoryId},${requiredText(input.namePl,'Polish item name')},${nullableText(input.nameEn)},${nullableText(input.descriptionPl)},${nullableText(input.descriptionEn)},${JSON.stringify(input.customValues ?? {})}::jsonb,${optionalNonnegativeInteger(input.quantity,'Quantity')},${nullableText(input.unit)},${integerValue(input.sortOrder ?? 0,'Sort order')}) returning *`))[0];
  }

  async updateItem(inventoryId: string, itemId: string, input: Row) {
    const current = await this.getItem(inventoryId, itemId);
    const inventory = await this.getInventory(inventoryId);
    const fields = await this.getActiveFields(inventory.template_id);
    const values = input.customValues === undefined ? current.custom_values : input.customValues;
    if(input.customValues!==undefined) validateCustomValues(fields, values, current.custom_values);
    const quantity = input.quantity === undefined ? current.quantity : optionalNonnegativeInteger(input.quantity,'Quantity');
    return rows<Row>(await this.db.execute(sql`update items set name_pl=${input.namePl===undefined?current.name_pl:requiredText(input.namePl,'Polish item name')},name_en=${input.nameEn===undefined?current.name_en:nullableText(input.nameEn)},description_pl=${input.descriptionPl===undefined?current.description_pl:nullableText(input.descriptionPl)},description_en=${input.descriptionEn===undefined?current.description_en:nullableText(input.descriptionEn)},custom_values=${JSON.stringify(values)}::jsonb,quantity=${quantity},unit=${input.unit===undefined?current.unit:nullableText(input.unit)},status=${input.status===undefined?current.status:statusValue(input.status)},sort_order=${input.sortOrder===undefined?current.sort_order:integerValue(input.sortOrder,'Sort order')},updated_at=now() where id=${itemId} and inventory_id=${inventoryId} returning *`))[0];
  }

  async reorderItems(inventoryId: string, itemIds: unknown) {
    if (!Array.isArray(itemIds) || itemIds.some((id) => !isUuid(id)) || new Set(itemIds).size !== itemIds.length) throw new BadRequestException('Provide a list of unique item IDs.');
    await this.db.transaction(async (tx) => {
      for (let i=0;i<itemIds.length;i++) await tx.execute(sql`update items set sort_order=${i},updated_at=now() where id=${itemIds[i]} and inventory_id=${inventoryId}`);
    });
    return { ok: true };
  }

  async createInvitation(input: Row): Promise<Row & { url: string; token: string }> {
    if (!Array.isArray(input.inventoryIds) || input.inventoryIds.length < 1 || input.inventoryIds.length > 100 || input.inventoryIds.some((id) => !isUuid(id)) || new Set(input.inventoryIds).size !== input.inventoryIds.length) throw new BadRequestException('Select one or more unique inventories.');
    const expiresAt = new Date(String(input.expiresAt));
    if (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date()) throw new BadRequestException('Expiration must be a future date and time.');
    const show = input.showAggregateResponses === undefined ? false : booleanValue(input.showAggregateResponses,'Aggregate response visibility');
    const internalName = nullableText(input.internalName);
    const token = randomToken();
    return this.db.transaction(async (tx) => {
      const inventoryIds = sql.join(input.inventoryIds.map((id: string) => sql`${id}::uuid`), sql`, `);
      const active = rows<Row>(await tx.execute(sql`select id from inventories where id in (${inventoryIds}) and status='active'`));
      if (active.length !== input.inventoryIds.length) throw new BadRequestException('All selected inventories must be active.');
      const invitation = rows<Row>(await tx.execute(sql`insert into invitations(internal_name,token,expires_at,show_aggregate_responses) values (${internalName},${token},${expiresAt},${show}) returning *`))[0];
      for (const inventoryId of input.inventoryIds) await tx.execute(sql`insert into invitation_inventories(invitation_id,inventory_id) values (${invitation.id},${inventoryId})`);
      return { ...invitation, url: `${process.env.APP_ORIGIN ?? 'http://localhost:3000'}/i/${token}`, token };
    });
  }

  async listInvitations() {
    const invitations = rows<Row>(await this.db.execute(sql`select * from invitations order by created_at desc`));
    return invitations.map((inv) => ({ ...inv, status: invitationStatus(inv), inventories: [] }));
  }

  async invitationDetail(id: string) {
    const invitation = await this.getInvitationById(id);
    const inventories = rows<Row>(await this.db.execute(sql`select i.*,t.name as template_name,t.interaction_mode from invitation_inventories ii join inventories i on i.id=ii.inventory_id join templates t on t.id=i.template_id where ii.invitation_id=${id} order by i.sort_order,i.name_pl`));
    const url = `${process.env.APP_ORIGIN ?? 'http://localhost:3000'}/i/${invitation.token}`;
    const qrCode = await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 1, width: 360 });
    return { ...invitation, status: invitationStatus(invitation), inventories, url, qrCode };
  }

  async revokeInvitation(id: string) {
    const invitation = await this.getInvitationById(id);
    if (!invitation.revoked_at) await this.db.execute(sql`update invitations set revoked_at=now() where id=${id}`);
    return { ok: true };
  }

  async clearInventoryResponses(invitationId: string, inventoryId: string) {
    return this.db.transaction(async (tx) => {
      const invitation = rows<Row>(await tx.execute(sql`select id from invitations where id=${invitationId} for update`))[0];
      if (!invitation) throw new NotFoundException('Invitation not found.');
      const target = rows<Row>(await tx.execute(sql`select t.interaction_mode from invitation_inventories ii join inventories i on i.id=ii.inventory_id join templates t on t.id=i.template_id where ii.invitation_id=${invitationId} and ii.inventory_id=${inventoryId} for share of i,t`))[0];
      if (!target) throw new NotFoundException('Inventory is not included in this invitation.');
      if (target.interaction_mode === 'select') {
        const deleted = rows<Row>(await tx.execute(sql`delete from selections where invitation_id=${invitationId} and inventory_id=${inventoryId} returning item_id`));
        return { ok: true, cleared: deleted.length, interactionMode: 'select' };
      }
      if (target.interaction_mode === 'vote') {
        const deleted = rows<Row>(await tx.execute(sql`delete from votes where invitation_id=${invitationId} and inventory_id=${inventoryId} returning item_id`));
        return { ok: true, cleared: deleted.length, interactionMode: 'vote' };
      }
      return { ok: true, cleared: 0, interactionMode: 'browse_only' };
    });
  }

  async deleteInvitation(id: string) {
    await this.getInvitationById(id);
    await this.db.execute(sql`delete from invitations where id=${id}`);
    return { ok: true };
  }

  async invitationResults(id: string) {
    const invitation = await this.getInvitationById(id);
    const guests = rows<Row>(await this.db.execute(sql`select id,nickname,joined_at from invitation_guests where invitation_id=${id} order by nickname`));
    const items = rows<Row>(await this.db.execute(sql`select i.id item_id,i.name_pl,i.name_en,i.quantity,i.unit,inv.id inventory_id,inv.name_pl inventory_name,inv.name_en inventory_name_en,t.id template_id,t.name template_name,t.interaction_mode from invitation_inventories ii join inventories inv on inv.id=ii.inventory_id join templates t on t.id=inv.template_id join items i on i.inventory_id=inv.id where ii.invitation_id=${id} order by inv.sort_order,i.sort_order`));
    for (const item of items) {
      item.selections = rows<Row>(await this.db.execute(sql`select g.nickname,s.created_at from selections s join invitation_guests g on g.id=s.invitation_guest_id where s.invitation_id=${id} and s.item_id=${item.item_id} order by g.nickname`));
      item.votes = rows<Row>(await this.db.execute(sql`select g.nickname,v.value,v.updated_at from votes v join invitation_guests g on g.id=v.invitation_guest_id where v.invitation_id=${id} and v.item_id=${item.item_id} order by g.nickname`));
    }
    return { invitation: { ...invitation, status: invitationStatus(invitation) }, guests, items };
  }

  async joinInvitation(token: string, nicknameInput: unknown, existingCredential?: string) {
    const invitation = await this.getActiveInvitation(token);
    const nickname = requiredText(nicknameInput,'Nickname');
    if (nickname.length > 50) throw new BadRequestException('Nickname must be 50 characters or fewer.');
    return this.db.transaction(async (tx) => {
      const active=rows<Row>(await tx.execute(sql`select id from invitations where id=${invitation.id} and revoked_at is null and expires_at>clock_timestamp() for share`));
      if(!active.length) throw new ConflictException('This invitation has expired or been revoked.');
      let credential = existingCredential;
      let identity: Row | undefined;
      if (credential) identity = rows<Row>(await tx.execute(sql`select * from guest_identities where credential_hash=${tokenHash(credential)} for update`))[0];
      if (identity?.blocked_at) throw new ForbiddenException('Guest access has been blocked by the administrator.');
      if (!identity) {
        credential=randomToken();
        identity=rows<Row>(await tx.execute(sql`insert into guest_identities(credential_hash,last_nickname) values (${tokenHash(credential)},${nickname}) returning *`))[0];
      }
      if (!credential) throw new Error('Guest credential was not established.');
      identity=rows<Row>(await tx.execute(sql`update guest_identities set last_nickname=${nickname},last_seen_at=now() where id=${identity.id} returning *`))[0];
      const participation=rows<Row>(await tx.execute(sql`insert into invitation_guests(invitation_id,guest_identity_id,nickname) values (${invitation.id},${identity.id},${nickname}) on conflict(invitation_id,guest_identity_id) do update set nickname=excluded.nickname,updated_at=now() returning *`))[0];
      await tx.execute(sql`insert into guest_nickname_history(guest_identity_id,invitation_id,nickname) values (${identity.id},${invitation.id},${nickname})`);
      const inventories = rows<Row>(await tx.execute(sql`select i.id,i.name_pl,i.name_en,i.description_pl,i.description_en,t.interaction_mode,t.max_votes_per_guest,t.id template_id from invitation_inventories ii join inventories i on i.id=ii.inventory_id join templates t on t.id=i.template_id where ii.invitation_id=${invitation.id} and i.status='active' order by i.sort_order`));
      return { token: credential, participationId: participation.id, nickname, lastNickname: identity.last_nickname ?? nickname, inventories };
    });
  }

  async guestIdentityHint(token:string,credential:string|undefined) {
    await this.getActiveInvitation(token);
    if(!credential) return {lastNickname:null,joined:false};
    const identity=rows<Row>(await this.db.execute(sql`select last_nickname,blocked_at from guest_identities where credential_hash=${tokenHash(credential)}`))[0];
    if(identity?.blocked_at) throw new ForbiddenException('Guest access has been blocked by the administrator.');
    return {lastNickname:identity?.last_nickname??null,joined:!!identity};
  }

  async guestCatalogue(token: string, credential: string | undefined, filters: unknown) {
    const invitation = await this.getActiveInvitation(token);
    const { participation } = await this.getParticipation(invitation.id, credential);
    const filterMap = parseFilters(filters);
    const inventories = rows<Row>(await this.db.execute(sql`select i.*,t.interaction_mode,t.max_votes_per_guest,t.id template_id from invitation_inventories ii join inventories i on i.id=ii.inventory_id join templates t on t.id=i.template_id where ii.invitation_id=${invitation.id} and i.status='active' order by i.sort_order,i.name_pl`));
    const voteUsage = rows<Row>(await this.db.execute(sql`select i.template_id,count(*)::int used from votes v join items it on it.id=v.item_id join inventories i on i.id=it.inventory_id where v.invitation_id=${invitation.id} and v.invitation_guest_id=${participation.id} group by i.template_id`));
    const votesUsedByTemplate = new Map(voteUsage.map((row) => [row.template_id, Number(row.used)]));
    for (const inventory of inventories) {
      inventory.myVotesUsed = votesUsedByTemplate.get(inventory.template_id) ?? 0;
      inventory.fields = rows<Row>(await this.db.execute(sql`select id,key,type,guest_label_pl,guest_label_en,required,guest_visible,show_on_card,show_on_detail,filterable,options,sort_order from template_fields where template_id=${inventory.template_id} and status='active' order by sort_order,key`));
      const clauses: ReturnType<typeof sql>[] = [sql`inventory_id=${inventory.id} and status='active'`];
      const inventoryFilters = filterMap[inventory.id];
      if (inventoryFilters !== undefined) {
        if (!isRecord(inventoryFilters)) throw new BadRequestException('Filters must be an object.');
        for (const [key,value] of Object.entries(inventoryFilters)) {
          if(value===undefined||value===null||value===''||(Array.isArray(value)&&value.length===0)||(isRecord(value)&&value.min===undefined&&value.max===undefined&&Object.keys(value).length===0)) continue;
          const field = inventory.fields.find((f: Row) => f.key===key && f.filterable && f.guest_visible);
          if (!field) throw new BadRequestException(`Field ${key} is not available as a filter.`);
          clauses.push(filterClause(field as Row,value));
        }
      }
      const query = sql`select * from items where ${sql.join(clauses,sql` and `)} order by sort_order,name_pl`;
      inventory.items = rows<Row>(await this.db.execute(query));
      for (const item of inventory.items) {
        const visibleValues:Row={};
        for(const field of inventory.fields) if(field.guest_visible&&Object.hasOwn(item.custom_values??{},field.key)) visibleValues[field.key]=item.custom_values[field.key];
        item.custom_values=visibleValues;
        delete item.inventory_id;
        const ownSelection = rows<Row>(await this.db.execute(sql`select 1 from selections where invitation_id=${invitation.id} and item_id=${item.id} and invitation_guest_id=${participation.id}`)).length>0;
        const ownVote = rows<Row>(await this.db.execute(sql`select value from votes where invitation_id=${invitation.id} and item_id=${item.id} and invitation_guest_id=${participation.id}`))[0]?.value ?? null;
        item.mySelection = ownSelection;
        item.myVote = ownVote;
        if (invitation.show_aggregate_responses && inventory.interaction_mode==='select') {
          const count = Number(rows<{count:string}>(await this.db.execute(sql`select count(*)::text count from selections where invitation_id=${invitation.id} and item_id=${item.id}`))[0]?.count ?? 0);
          item.aggregate = { selectedCount: count, remaining: item.quantity === null ? null : Math.max(0,item.quantity-count), unavailable: item.quantity===0 || (item.quantity!==null && count>=item.quantity) };
        } else if (inventory.interaction_mode==='select') {
          const count = item.quantity === null ? 0 : Number(rows<{count:string}>(await this.db.execute(sql`select count(*)::text count from selections where invitation_id=${invitation.id} and item_id=${item.id}`))[0]?.count ?? 0);
          item.aggregate = { unavailable: item.quantity===0 || (item.quantity!==null && count>=item.quantity) };
        } else if (invitation.show_aggregate_responses && inventory.interaction_mode==='vote') {
          const totals=rows<Row>(await this.db.execute(sql`select count(*) filter(where value=1)::int upvotes,count(*) filter(where value=-1)::int downvotes from votes where invitation_id=${invitation.id} and item_id=${item.id}`))[0];
          item.aggregate = totals;
        }
        item.photoUrl = item.photo_path ? `/api/guest/${token}/items/${item.id}/photo` : null;
        delete item.photo_path;
        delete item.quantity;
      }
    }
    return { invitation: { showAggregateResponses: invitation.show_aggregate_responses }, inventories };
  }

  async updateNickname(token: string, credential: string | undefined, value: unknown) {
    const invitation=await this.getActiveInvitation(token); const { participation, identity }=await this.getParticipation(invitation.id,credential);
    const nickname=requiredText(value,'Nickname'); if (nickname.length>50) throw new BadRequestException('Nickname must be 50 characters or fewer.');
    return this.db.transaction(async (tx) => {
      const active=rows<Row>(await tx.execute(sql`select id from invitations where id=${invitation.id} and revoked_at is null and expires_at>clock_timestamp() for share`));
      if(!active.length) throw new ConflictException('This invitation has expired or been revoked.');
      const joined=rows<Row>(await tx.execute(sql`select id from invitation_guests where id=${participation.id} and invitation_id=${invitation.id} for update`));
      if(!joined.length) throw new UnauthorizedException('Join this invitation to continue.');
      await tx.execute(sql`update invitation_guests set nickname=${nickname},updated_at=now() where id=${participation.id}`);
      await tx.execute(sql`update guest_identities set last_nickname=${nickname},last_seen_at=now() where id=${identity.id}`);
      if(participation.nickname!==nickname) await tx.execute(sql`insert into guest_nickname_history(guest_identity_id,invitation_id,nickname) values (${identity.id},${invitation.id},${nickname})`);
      return { nickname };
    });
  }

  async selectItem(token: string, credential: string | undefined, itemId: string, selected: boolean) {
    const invitation=await this.getActiveInvitation(token); const { participation }=await this.getParticipation(invitation.id,credential);
    return this.db.transaction(async (tx) => {
      const active=rows<Row>(await tx.execute(sql`select id from invitations where id=${invitation.id} and revoked_at is null and expires_at>clock_timestamp() for share`));
      if(!active.length) throw new ConflictException('This invitation has expired or been revoked.');
      if(!selected) {
        await tx.execute(sql`delete from selections where invitation_id=${invitation.id} and item_id=${itemId} and invitation_guest_id=${participation.id}`);
        return { selected:false };
      }
      const item=rows<Row>(await tx.execute(sql`select i.id,i.inventory_id,i.quantity,i.status,inv.template_id,t.interaction_mode from items i join inventories inv on inv.id=i.inventory_id join templates t on t.id=inv.template_id join invitation_inventories ii on ii.inventory_id=inv.id and ii.invitation_id=${invitation.id} where i.id=${itemId} and inv.status='active' for update of i for share of inv,t`))[0];
      if (!item || item.status!=='active') throw new NotFoundException('Item is not available in this invitation.');
      if (item.interaction_mode!=='select') throw new BadRequestException('This inventory does not allow selections.');
      const exists=rows<Row>(await tx.execute(sql`select 1 from selections where invitation_id=${invitation.id} and item_id=${itemId} and invitation_guest_id=${participation.id}`)).length>0;
      if (exists) return { selected:true };
      if (item.quantity===0) throw new ConflictException('This item is unavailable.');
      if (item.quantity!==null) {
        const count=Number(rows<{count:string}>(await tx.execute(sql`select count(*)::text count from selections where invitation_id=${invitation.id} and item_id=${itemId}`))[0]?.count ?? 0);
        if (count>=item.quantity) throw new ConflictException('This item is no longer available.');
      }
      await tx.execute(sql`insert into selections(invitation_id,inventory_id,item_id,invitation_guest_id) values (${invitation.id},${item.inventory_id},${itemId},${participation.id})`);
      return { selected:true };
    });
  }

  async setVote(token: string, credential: string | undefined, itemId: string, value: unknown) {
    if (value!==-1 && value!==1) throw new BadRequestException('Vote must be -1 or +1.');
    const invitation=await this.getActiveInvitation(token); const { participation }=await this.getParticipation(invitation.id,credential);
    return this.db.transaction(async (tx) => {
      const active=rows<Row>(await tx.execute(sql`select id from invitations where id=${invitation.id} and revoked_at is null and expires_at>clock_timestamp() for share`));
      if(!active.length) throw new ConflictException('This invitation has expired or been revoked.');
      const item=rows<Row>(await tx.execute(sql`select i.id,i.inventory_id,i.status,inv.template_id,t.interaction_mode,t.max_votes_per_guest from items i join inventories inv on inv.id=i.inventory_id join templates t on t.id=inv.template_id join invitation_inventories ii on ii.inventory_id=inv.id and ii.invitation_id=${invitation.id} where i.id=${itemId} and inv.status='active' for update of i for share of inv,t`))[0];
      if (!item || item.status!=='active') throw new NotFoundException('Item is not available in this invitation.');
      if (item.interaction_mode!=='vote') throw new BadRequestException('This inventory does not allow voting.');
      await tx.execute(sql`select id from invitation_guests where id=${participation.id} and invitation_id=${invitation.id} for update`);
      const current=rows<Row>(await tx.execute(sql`select value from votes where invitation_id=${invitation.id} and item_id=${itemId} and invitation_guest_id=${participation.id}`))[0];
      if (!current && item.max_votes_per_guest!==null) {
        const count=Number(rows<{count:string}>(await tx.execute(sql`select count(*)::text count from votes v join items i on i.id=v.item_id join inventories inv on inv.id=i.inventory_id where v.invitation_id=${invitation.id} and v.invitation_guest_id=${participation.id} and inv.template_id=${item.template_id}`))[0]?.count ?? 0);
        if (count>=item.max_votes_per_guest) throw new ConflictException('You have reached the vote limit for this template.');
      }
      await tx.execute(sql`insert into votes(invitation_id,inventory_id,item_id,invitation_guest_id,value) values (${invitation.id},${item.inventory_id},${itemId},${participation.id},${value}) on conflict(invitation_id,item_id,invitation_guest_id) do update set value=excluded.value,updated_at=now()`);
      return { value };
    });
  }

  async removeVote(token:string,credential:string|undefined,itemId:string) {
    const invitation=await this.getActiveInvitation(token); const {participation}=await this.getParticipation(invitation.id,credential);
    return this.db.transaction(async (tx) => {
      const active=rows<Row>(await tx.execute(sql`select id from invitations where id=${invitation.id} and revoked_at is null and expires_at>clock_timestamp() for share`));
      if(!active.length) throw new ConflictException('This invitation has expired or been revoked.');
      await tx.execute(sql`delete from votes v using items i,invitation_inventories ii where v.invitation_id=${invitation.id} and v.item_id=${itemId} and v.invitation_guest_id=${participation.id} and i.id=v.item_id and ii.invitation_id=v.invitation_id and ii.inventory_id=i.inventory_id`);
      return { value:null };
    });
  }

  async savePhoto(inventoryId:string,itemId:string,buffer:Buffer) {
    const item=await this.getItem(inventoryId,itemId); const kind=detectImage(buffer);
    const max=Number(process.env.MAX_PHOTO_BYTES ?? 5*1024*1024);
    if (buffer.length>max) throw new BadRequestException(`Photo must be ${Math.floor(max/1024/1024)} MB or smaller.`);
    if (!kind) throw new BadRequestException('Use a JPEG, PNG, or WebP image.');
    const directory=process.env.UPLOAD_DIR ?? './uploads'; await mkdir(directory,{recursive:true});
    const filename=`${randomUUID()}.${kind}`; const path=join(directory,filename); await writeFile(path,buffer,{flag:'wx'});
    try { await this.db.execute(sql`update items set photo_path=${filename},updated_at=now() where id=${itemId} and inventory_id=${inventoryId}`); }
    catch(error) { await unlink(path).catch(()=>undefined); throw error; }
    if (item.photo_path) await unlink(join(directory,item.photo_path)).catch(()=>undefined);
    return { photoUrl:`/api/admin/inventories/${inventoryId}/items/${itemId}/photo` };
  }

  async removePhoto(inventoryId:string,itemId:string) {
    const item=await this.getItem(inventoryId,itemId); await this.db.execute(sql`update items set photo_path=null,updated_at=now() where id=${itemId}`);
    if(item.photo_path) await unlink(join(process.env.UPLOAD_DIR??'./uploads',item.photo_path)).catch(()=>undefined);
    return {ok:true};
  }

  async readPhoto(itemId:string) {
    const item=rows<Row>(await this.db.execute(sql`select photo_path from items where id=${itemId}`))[0];
    if (!item?.photo_path) throw new NotFoundException('Photo not found.');
    if (item.photo_path.includes('/') || item.photo_path.includes('\\')) throw new NotFoundException('Photo not found.');
    try { return { buffer: await readFile(join(process.env.UPLOAD_DIR??'./uploads',item.photo_path)), type: imageType(item.photo_path) }; }
    catch { throw new NotFoundException('Photo not found.'); }
  }

  async photoAllowedForGuest(token:string,credential:string|undefined,itemId:string) {
    const invitation=await this.getActiveInvitation(token); await this.getParticipation(invitation.id,credential);
    const found=rows<Row>(await this.db.execute(sql`select 1 from items i join inventories inv on inv.id=i.inventory_id join invitation_inventories ii on ii.inventory_id=i.inventory_id where i.id=${itemId} and ii.invitation_id=${invitation.id} and i.status='active' and inv.status='active'`));
    if(!found.length) throw new NotFoundException('Photo not found.');
  }

  async photoAllowedForAdmin(itemId:string) { await this.readPhoto(itemId); }

  private async insertField(tx: any, templateId: string, input: Row, index: number) {
    const key=requiredText(input.key,'Stable field key');
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(key)) throw new BadRequestException('Field keys must start with a lowercase letter and contain only lowercase letters, numbers, and underscores.');
    const type=fieldType(input.type); const options=parseOptions(input.options??[],type);
    const guestVisible=input.guestVisible===undefined?true:booleanValue(input.guestVisible,'Guest visible');
    const filterable=input.filterable===undefined?false:booleanValue(input.filterable,'Filterable');
    if(filterable&&!guestVisible) throw new BadRequestException('A guest filter must be visible to guests.');
    return rows<Row>(await tx.execute(sql`insert into template_fields(template_id,key,type,admin_label_en,guest_label_pl,guest_label_en,required,guest_visible,show_on_card,show_on_detail,filterable,options,sort_order) values (${templateId},${key},${type},${requiredText(input.adminLabelEn,'English admin label')},${requiredText(input.guestLabelPl,'Polish guest label')},${nullableText(input.guestLabelEn)},${input.required===undefined?false:booleanValue(input.required,'Required')},${guestVisible},${input.showOnCard===undefined?false:booleanValue(input.showOnCard,'Show on card')},${input.showOnDetail===undefined?true:booleanValue(input.showOnDetail,'Show on detail')},${filterable},${JSON.stringify(options)}::jsonb,${integerValue(input.sortOrder??index,'Sort order')}) returning *`))[0];
  }

  private async getTemplate(id:string) { const result=rows<Row>(await this.db.execute(sql`select * from templates where id=${id}`))[0]; if(!result) throw new NotFoundException('Template not found.'); return result; }
  private async getInventory(id:string) { const result=rows<Row>(await this.db.execute(sql`select * from inventories where id=${id}`))[0]; if(!result) throw new NotFoundException('Inventory not found.'); return result; }
  private async getItem(inventoryId:string,itemId:string) { const result=rows<Row>(await this.db.execute(sql`select * from items where inventory_id=${inventoryId} and id=${itemId}`))[0]; if(!result) throw new NotFoundException('Item not found.'); return result; }
  private async getActiveFields(templateId:string) { return rows<Field & Row>(await this.db.execute(sql`select * from template_fields where template_id=${templateId} order by sort_order`)); }
  private async getInvitationById(id:string) { const result=rows<Row>(await this.db.execute(sql`select * from invitations where id=${id}`))[0]; if(!result) throw new NotFoundException('Invitation not found.'); return result; }
  private async getActiveInvitation(token:string) { const result=rows<Row>(await this.db.execute(sql`select * from invitations where token=${token}`))[0]; if(!result) throw new NotFoundException('Invitation not found.'); if(result.revoked_at) throw new ConflictException('This invitation has been revoked.'); if(new Date(result.expires_at)<=new Date()) throw new ConflictException('This invitation has expired.'); return result; }
  private async getParticipation(invitationId:string,credential:string|undefined) {
    if(!credential) throw new UnauthorizedException('Join this invitation to continue.');
    const identity=rows<Row>(await this.db.execute(sql`select * from guest_identities where credential_hash=${tokenHash(credential)}`))[0];
    if(!identity) throw new UnauthorizedException('Join this invitation to continue.');
    if(identity.blocked_at) throw new ForbiddenException('Guest access has been blocked by the administrator.');
    const participation=rows<Row>(await this.db.execute(sql`select * from invitation_guests where invitation_id=${invitationId} and guest_identity_id=${identity.id}`))[0];
    if(!participation) throw new UnauthorizedException('Join this invitation to continue.');
    return {identity,participation};
  }
}

function requiredText(value:unknown,label:string) { if(typeof value!=='string'||!value.trim()) throw new BadRequestException(`${label} is required.`); return value.trim(); }
function nullableText(value:unknown) { if(value===undefined||value===null||value==='') return null; if(typeof value!=='string') throw new BadRequestException('Expected text.'); return value.trim()||null; }
function booleanValue(value:unknown,label:string) { if(typeof value!=='boolean') throw new BadRequestException(`${label} must be true or false.`); return value; }
function integerValue(value:unknown,label:string) { if(!Number.isInteger(value)) throw new BadRequestException(`${label} must be an integer.`); return value as number; }
function optionalNonnegativeInteger(value:unknown,label:string) { if(value===undefined||value===null||value==='') return null; const number=Number(value); if(!Number.isInteger(number)||number<0) throw new BadRequestException(`${label} must be a non-negative integer or blank.`); return number; }
function interactionMode(value:unknown):InteractionMode { if(value!=='browse_only'&&value!=='select'&&value!=='vote') throw new BadRequestException('Choose browse only, select, or vote.'); return value; }
function fieldType(value:unknown):FieldType { if(!['short_text','long_text','number','boolean','single_choice','multiple_choice'].includes(String(value))) throw new BadRequestException('Choose a supported field type.'); return String(value) as FieldType; }
function statusValue(value:unknown) { if(value!=='active'&&value!=='archived') throw new BadRequestException('Status must be active or archived.'); return value; }
function parseOptions(value:unknown,type:string) {
  if(type!=='single_choice'&&type!=='multiple_choice') return [];
  if(!Array.isArray(value)) throw new BadRequestException('Choice options must be a list.');
  const keys=new Set<string>();
  return value.map((option) => {
    if(!isRecord(option)) throw new BadRequestException('Each choice option must be an object.');
    const key=requiredText(option.key,'Choice option key'); if(!/^[a-z][a-z0-9_]{0,62}$/.test(key)||keys.has(key)) throw new BadRequestException('Choice option keys must be unique stable lowercase keys.'); keys.add(key);
    const descriptionPl=nullableText(option.descriptionPl);
    const descriptionEn=nullableText(option.descriptionEn);
    return {key,labelPl:requiredText(option.labelPl,'Polish choice label'),labelEn:nullableText(option.labelEn),descriptionPl,descriptionEn};
  });
}
function customValueProblems(fields:Field[],value:unknown) {
  const problems:string[]=[]; const values=isRecord(value)?value:{};
  for(const field of fields) {
    if(field.status==='archived') continue;
    const entry=values[field.key];
    if(entry===undefined||entry===null||entry==='') { if(field.required) problems.push(`${field.key}: a value is required.`); continue; }
    if((field.type==='short_text'||field.type==='long_text')&&isRecord(entry)&&!String(entry.pl??'').trim()&&!String(entry.en??'').trim()) { if(field.required) problems.push(`${field.key}: a Polish value is required.`); continue; }
    const invalid=field.type==='short_text'||field.type==='long_text' ? !(isRecord(entry)&&typeof entry.pl==='string'&&entry.pl.trim()) : field.type==='number' ? typeof entry!=='number'||!Number.isFinite(entry) : field.type==='boolean' ? typeof entry!=='boolean' : field.type==='single_choice' ? typeof entry!=='string'||!field.options.some(o=>o.key===entry) : !Array.isArray(entry)||entry.some((x)=>typeof x!=='string'||!field.options.some(o=>o.key===x));
    if(invalid && ((field.type!=='short_text'&&field.type!=='long_text')||field.required||String((entry as Row)?.pl??'').trim())) problems.push(`${field.key}: value does not match the current ${field.type} definition.`);
  }
  for(const key of Object.keys(values)) if(!fields.some((f)=>f.key===key)) problems.push(`${key}: field is not defined by the active template.`);
  return problems;
}
function validateCustomValues(fields:Field[],value:unknown,previous?:unknown) {
  const values=value===undefined?{}:value;
  if(!isRecord(values)) throw new BadRequestException('Custom values must be an object.');
  const problems=customValueProblems(fields,values); const old=isRecord(previous)?previous:{};
  for(const field of fields) if(field.status==='archived'&&JSON.stringify(old[field.key]??null)!==JSON.stringify(values[field.key]??null)) problems.push(`${field.key}: archived field values are read-only and must be preserved.`);
  if(problems.length) throw new BadRequestException({message:'Item values do not match the template.',problems});
}
function parseFilters(value:unknown) { if(value===undefined||value===null||value==='') return {}; if(typeof value==='string') { try { return JSON.parse(value); } catch { throw new BadRequestException('Filters must be valid JSON.'); } } if(!isRecord(value)) throw new BadRequestException('Filters must be an object.'); return value; }
function filterClause(field:Row,value:unknown) {
  if(field.type==='short_text'||field.type==='long_text') { if(typeof value!=='string'||value.length>100) throw new BadRequestException('Text filter must be 100 characters or fewer.'); const match=`%${value}%`; return sql`(coalesce(custom_values -> ${field.key} ->> 'pl','') ilike ${match} or coalesce(custom_values -> ${field.key} ->> 'en','') ilike ${match})`; }
  if(field.type==='number') { if(!isRecord(value)) throw new BadRequestException('Number filter must have min and/or max.'); const min=value.min===undefined?null:value.min; const max=value.max===undefined?null:value.max; if((min!==null&&(typeof min!=='number'||!Number.isFinite(min)))||(max!==null&&(typeof max!=='number'||!Number.isFinite(max)))||(min!==null&&max!==null&&min>max)) throw new BadRequestException('Number range is invalid.'); return sql`case when (custom_values ->> ${field.key}) ~ '^-?[0-9]+(\\.[0-9]+)?$' then ((custom_values ->> ${field.key})::numeric >= coalesce(${min},'-Infinity'::numeric) and (custom_values ->> ${field.key})::numeric <= coalesce(${max},'Infinity'::numeric)) else false end`; }
  if(field.type==='boolean') { if(typeof value!=='boolean') throw new BadRequestException('Boolean filter must be true or false.'); return sql`custom_values ->> ${field.key} = ${String(value)}`; }
  const choices=Array.isArray(value)?value:[value]; if(choices.some(x=>typeof x!=='string'||!field.options?.some((o:Row)=>o.key===x))) throw new BadRequestException('Choice filter contains an unknown option.');
  const choiceArray=sql`array[${sql.join((choices as string[]).map((choice)=>sql`${choice}`),sql`, `)}]::text[]`;
  if(field.type==='single_choice') return sql`custom_values ->> ${field.key} = any(${choiceArray})`;
  return sql`coalesce(custom_values -> ${field.key},'[]'::jsonb) ?| ${choiceArray}`;
}
function invitationStatus(invitation:Row) { if(invitation.revoked_at) return 'revoked'; if(new Date(invitation.expires_at)<=new Date()) return 'expired'; return 'active'; }
function detectImage(buffer:Buffer) { if(buffer.length>=3&&buffer[0]===0xff&&buffer[1]===0xd8&&buffer[2]===0xff) return 'jpg'; if(buffer.length>=8&&buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'png'; if(buffer.length>=12&&buffer.toString('ascii',0,4)==='RIFF'&&buffer.toString('ascii',8,12)==='WEBP') return 'webp'; return null; }
function imageType(filename:string) { const extension=extname(filename).toLowerCase(); return extension==='.jpg'?'image/jpeg':extension==='.png'?'image/png':'image/webp'; }
