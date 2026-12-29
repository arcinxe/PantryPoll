import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

export const adminUsers = pgTable('admin_users', {
  id: uuid('id').primaryKey().defaultRandom(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: createdAt(), updatedAt: updatedAt()
}, (t) => [uniqueIndex('admin_users_singleton_unique').on(sql`(true)`)]);

export const adminSessions = pgTable('admin_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  adminUserId: uuid('admin_user_id').notNull().references(() => adminUsers.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt()
}, (t) => [index('admin_sessions_expiry_idx').on(t.expiresAt)]);

export const templates = pgTable('templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  interactionMode: text('interaction_mode').notNull(),
  maxVotesPerGuest: integer('max_votes_per_guest'),
  status: text('status').notNull().default('active'),
  createdAt: createdAt(), updatedAt: updatedAt()
}, (t) => [check('templates_mode_check', sql`${t.interactionMode} in ('browse_only','select','vote')`), check('templates_status_check', sql`${t.status} in ('active','archived')`), check('templates_vote_limit_check', sql`${t.maxVotesPerGuest} is null or ${t.maxVotesPerGuest} >= 0`)]);

export const templateFields = pgTable('template_fields', {
  id: uuid('id').primaryKey().defaultRandom(),
  templateId: uuid('template_id').notNull().references(() => templates.id, { onDelete: 'cascade' }),
  key: text('key').notNull(), type: text('type').notNull(), adminLabelEn: text('admin_label_en').notNull(),
  guestLabelPl: text('guest_label_pl').notNull(), guestLabelEn: text('guest_label_en'),
  required: boolean('required').notNull().default(false), guestVisible: boolean('guest_visible').notNull().default(true),
  showOnCard: boolean('show_on_card').notNull().default(false), showOnDetail: boolean('show_on_detail').notNull().default(true),
  filterable: boolean('filterable').notNull().default(false), options: jsonb('options').notNull().default(sql`'[]'::jsonb`),
  sortOrder: integer('sort_order').notNull().default(0), status: text('status').notNull().default('active'),
  createdAt: createdAt(), updatedAt: updatedAt()
}, (t) => [unique('template_fields_template_key_unique').on(t.templateId, t.key), check('template_fields_type_check', sql`${t.type} in ('short_text','long_text','number','boolean','single_choice','multiple_choice')`), check('template_fields_status_check', sql`${t.status} in ('active','archived')`)]);

export const inventories = pgTable('inventories', {
  id: uuid('id').primaryKey().defaultRandom(), templateId: uuid('template_id').notNull().references(() => templates.id),
  namePl: text('name_pl').notNull(), nameEn: text('name_en'), descriptionPl: text('description_pl'), descriptionEn: text('description_en'),
  status: text('status').notNull().default('active'), sortOrder: integer('sort_order').notNull().default(0), createdAt: createdAt(), updatedAt: updatedAt()
}, (t) => [unique('inventories_id_template_unique').on(t.id, t.templateId), check('inventories_status_check', sql`${t.status} in ('active','archived')`), index('inventories_template_idx').on(t.templateId)]);

export const items = pgTable('items', {
  id: uuid('id').primaryKey().defaultRandom(), inventoryId: uuid('inventory_id').notNull().references(() => inventories.id, { onDelete: 'cascade' }),
  namePl: text('name_pl').notNull(), nameEn: text('name_en'), descriptionPl: text('description_pl'), descriptionEn: text('description_en'),
  customValues: jsonb('custom_values').notNull().default(sql`'{}'::jsonb`), photoPath: text('photo_path'), quantity: integer('quantity'), unit: text('unit'),
  status: text('status').notNull().default('active'), sortOrder: integer('sort_order').notNull().default(0), createdAt: createdAt(), updatedAt: updatedAt()
}, (t) => [unique('items_id_inventory_unique').on(t.id, t.inventoryId), check('items_quantity_nonnegative', sql`${t.quantity} is null or ${t.quantity} >= 0`), check('items_status_check', sql`${t.status} in ('active','archived')`), index('items_inventory_order_idx').on(t.inventoryId, t.status, t.sortOrder)]);

export const invitations = pgTable('invitations', {
  id: uuid('id').primaryKey().defaultRandom(), internalName: text('internal_name'), token: text('token').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(), revokedAt: timestamp('revoked_at', { withTimezone: true }),
  showAggregateResponses: boolean('show_aggregate_responses').notNull().default(false), createdAt: createdAt()
}, (t) => [index('invitations_expiry_idx').on(t.expiresAt, t.revokedAt)]);

export const invitationInventories = pgTable('invitation_inventories', {
  invitationId: uuid('invitation_id').notNull().references(() => invitations.id, { onDelete: 'cascade' }),
  inventoryId: uuid('inventory_id').notNull().references(() => inventories.id)
}, (t) => [primaryKey({ columns: [t.invitationId, t.inventoryId] })]);

export const guestIdentities = pgTable('guest_identities', {
  id: uuid('id').primaryKey().defaultRandom(), credentialHash: text('credential_hash').notNull().unique(), lastNickname: text('last_nickname'), blockedAt: timestamp('blocked_at', { withTimezone: true }), createdAt: createdAt(), lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow()
});

export const invitationGuests = pgTable('invitation_guests', {
  id: uuid('id').primaryKey().defaultRandom(), invitationId: uuid('invitation_id').notNull().references(() => invitations.id, { onDelete: 'cascade' }),
  guestIdentityId: uuid('guest_identity_id').notNull().references(() => guestIdentities.id, { onDelete: 'cascade' }), nickname: text('nickname').notNull(), joinedAt: createdAt(), updatedAt: updatedAt()
}, (t) => [unique('invitation_guests_invitation_identity_unique').on(t.invitationId, t.guestIdentityId), unique('invitation_guests_id_invitation_unique').on(t.id, t.invitationId)]);

export const guestNicknameHistory = pgTable('guest_nickname_history', {
  id: uuid('id').primaryKey().defaultRandom(), guestIdentityId: uuid('guest_identity_id').notNull().references(() => guestIdentities.id, { onDelete: 'cascade' }),
  invitationId: uuid('invitation_id').references(() => invitations.id, { onDelete: 'set null' }), nickname: text('nickname').notNull(), setAt: timestamp('set_at', { withTimezone: true }).notNull().defaultNow()
}, (t) => [index('guest_nickname_history_identity_set_at_idx').on(t.guestIdentityId, t.setAt)]);

export const selections = pgTable('selections', {
  invitationId: uuid('invitation_id').notNull(), inventoryId: uuid('inventory_id').notNull(), itemId: uuid('item_id').notNull(), invitationGuestId: uuid('invitation_guest_id').notNull(), createdAt: createdAt()
}, (t) => [
  primaryKey({ columns: [t.invitationId, t.itemId, t.invitationGuestId] }),
  foreignKey({ name: 'selections_invitation_inventory_fk', columns: [t.invitationId, t.inventoryId], foreignColumns: [invitationInventories.invitationId, invitationInventories.inventoryId] }).onDelete('cascade'),
  foreignKey({ name: 'selections_item_inventory_fk', columns: [t.itemId, t.inventoryId], foreignColumns: [items.id, items.inventoryId] }).onDelete('cascade'),
  foreignKey({ name: 'selections_guest_invitation_fk', columns: [t.invitationGuestId, t.invitationId], foreignColumns: [invitationGuests.id, invitationGuests.invitationId] }).onDelete('cascade'),
  index('selections_item_invitation_idx').on(t.invitationId, t.itemId)
]);

export const votes = pgTable('votes', {
  invitationId: uuid('invitation_id').notNull(), inventoryId: uuid('inventory_id').notNull(), itemId: uuid('item_id').notNull(), invitationGuestId: uuid('invitation_guest_id').notNull(),
  value: integer('value').notNull(), createdAt: createdAt(), updatedAt: updatedAt()
}, (t) => [
  primaryKey({ columns: [t.invitationId, t.itemId, t.invitationGuestId] }),
  foreignKey({ name: 'votes_invitation_inventory_fk', columns: [t.invitationId, t.inventoryId], foreignColumns: [invitationInventories.invitationId, invitationInventories.inventoryId] }).onDelete('cascade'),
  foreignKey({ name: 'votes_item_inventory_fk', columns: [t.itemId, t.inventoryId], foreignColumns: [items.id, items.inventoryId] }).onDelete('cascade'),
  foreignKey({ name: 'votes_guest_invitation_fk', columns: [t.invitationGuestId, t.invitationId], foreignColumns: [invitationGuests.id, invitationGuests.invitationId] }).onDelete('cascade'),
  check('votes_value_check', sql`${t.value} in (-1, 1)`), index('votes_template_count_idx').on(t.invitationId, t.invitationGuestId, t.inventoryId)
]);
