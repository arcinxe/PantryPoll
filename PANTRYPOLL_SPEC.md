# PantryPoll — Product and Technical Specification

**Document version:** 1.0  
**Date:** 2026-12-28  
**Status:** Approved product direction; implementation not started  
**Working name:** PantryPoll

## 1. Product summary

PantryPoll is a self-hosted web application for managing several kinds of household inventories and sharing selected inventories with guests through temporary links and QR codes.

The initial use case is a tea catalogue: the administrator manages the teas at home, creates a temporary guest link, and lets visitors browse the catalogue and select teas they would like to try. The same application must also support other inventories such as beers, SodaStream concentrates, pizza toppings, and future categories without requiring application code changes for every new category.

PantryPoll has two user-facing areas:

1. **Administration:** a private, English-language interface for one administrator to create templates, manage inventories and products, create invitations, and inspect guest responses.
2. **Guest catalogue:** a mobile-first, read-only catalogue apart from the interaction defined by each template. Guests enter a nickname, browse the inventories included in their invitation, and can select, vote, or simply browse depending on the template.

The guest interface must make it easy to share one link for an occasion even when that link contains several different inventories and interaction types.

## 2. Product principles

- **Template-driven, not hardcoded by category.** Tea, beer, toppings, and future collections use administrator-created templates.
- **Multiple independent inventories.** An administrator can create multiple inventories, including multiple inventories based on the same template.
- **One invitation, several inventories.** A single temporary invitation can expose any selected combination of inventories.
- **Mobile-first guest experience.** Guests are likely to open a QR code on their phones while visiting the home.
- **Simple identity, no guest accounts.** A browser receives a persistent anonymous identity and a nickname. There is no guest registration or password.
- **Responses are scoped to an invitation.** Selections and votes from one invitation do not reserve stock or otherwise affect another invitation.
- **No silent stock deduction.** Guest interest does not change the administrator's stored inventory quantity.
- **Polish-first item content.** The administrator works in English, while guest-facing content is authored in Polish and may optionally include English translations.
- **Small self-hosted footprint.** Avoid infrastructure that the application does not need.

## 3. Roles and permissions

### 3.1 Administrator

There is exactly one administrator in the initial version.

The administrator can:

- Sign in to the administration interface.
- Create, edit, archive, and manage templates.
- Create and manage inventories based on templates.
- Add, edit, reorder, archive, and manage inventory items.
- Upload, replace, and remove item photos.
- Create invitations containing multiple selected inventories.
- Configure invitation expiration and guest response visibility.
- Copy an invitation URL and display/download its QR code.
- Revoke invitations before they expire.
- View all responses, including the guest nickname associated with each response.
- View results after an invitation expires.
- Delete an invitation and its responses deliberately, with a confirmation step.

There is no public administrator registration, role management, or multi-administrator functionality in the MVP.

### 3.2 Guest

A guest can:

- Open an invitation link without creating an account or password.
- Enter a nickname on first use.
- Have the browser remember their anonymous identity and nickname for future visits.
- Change their nickname without receiving a new hidden identity.
- Browse all inventories included in the invitation.
- View item cards with optional photos and open item detail pages.
- Use filters enabled by the relevant template.
- Interact according to the template's interaction mode.
- Always see their own selections and votes.
- Optionally see aggregate responses from other guests when enabled for that invitation.

Guests cannot edit inventory data, templates, photos, quantities, or invitation settings. They must never see another guest's nickname or individual response history.

## 4. Core terminology

| Term | Meaning |
|---|---|
| Template | Administrator-defined schema and behaviour for a type of collection, including custom fields and interaction mode. |
| Inventory | A named collection based on one template, such as “Tea cabinet” or “Beers for New Year's Eve”. |
| Item | A product or entry inside an inventory, such as one tea, beer, concentrate, or topping. |
| Invitation | A temporary, shareable access link that exposes one or more selected inventories and controls response visibility. |
| Guest identity | A hidden, anonymous identity associated with a browser through a persistent secure cookie. |
| Guest participation | The guest's presence in one particular invitation, including the nickname shown for that invitation. |
| Selection | A guest's request/claim for an item in a selection-mode inventory. |
| Vote | A guest's upvote or downvote for an item in a voting-mode inventory. |

## 5. Template system

Templates are the core extensibility mechanism. PantryPoll must not contain special hardcoded schemas for tea, beer, toppings, or other named categories.

### 5.1 Template settings

Each template must define:

- Internal template name, managed in the English-language admin UI.
- Guest-facing inventory title/description labels where applicable, with Polish required and English optional.
- Interaction mode: `browse_only`, `select`, or `vote`.
- For voting templates, an optional maximum number of distinct items each guest may vote on. This is one shared limit across upvotes and downvotes. An unlimited setting must be supported.
- An ordered list of custom field definitions.

An inventory uses exactly one template. Multiple inventories may reuse the same template.

### 5.2 Custom field definitions

The administrator must be able to add, edit, reorder, and archive fields within a template. Each field definition must include:

- A stable machine key that is unique within the template and is not changed when the administrator edits its labels.
- An English admin label, required because the admin UI is English-only.
- A Polish guest-facing label, required.
- An optional English guest-facing label.
- A field type.
- A required/optional setting for item data.
- A setting controlling whether the field is visible to guests.
- A setting controlling whether the field appears on item cards.
- A setting controlling whether the field appears on the item detail page.
- A setting controlling whether the field is available as a guest-side filter.
- An ordering value.
- For choice fields, a list of stable option keys and translated option labels.

Initial field types:

| Type | Example | Notes |
|---|---|---|
| Short text | Producer, brewery, country | Translatable; Polish value required when the field is configured as required. |
| Long text | Brewing notes, product description | Translatable; Polish value required when the field is configured as required. |
| Number | Alcohol percentage, temperature | Numeric value; optional min/max validation may be supported. |
| Boolean | Caffeinated, contains nuts | Language-neutral value. |
| Single choice | Tea type, beer style | Uses stable option keys with translated labels. |
| Multiple choice | Flavours, ingredients | Uses stable option keys with translated labels. |

Choice option labels must have a Polish value and may have an English value. The stored item value must use stable option keys, not the translated display text.

### 5.3 Field filtering

The administrator must be able to enable filtering independently for each supported template field.

The guest interface must render filters from the template definition rather than hardcoding tea-specific filters. Initial filter behaviour:

- Short text: text match/contains filter where appropriate.
- Number: minimum/maximum range.
- Boolean: true/false selection.
- Single choice: choose one or more available option values as supported by the UI.
- Multiple choice: match selected option values.

Only fields explicitly marked as filterable may be used as filters. The backend must validate filter keys and values against the template definition; it must not accept arbitrary JSON paths from guest requests.

### 5.4 Template evolution

Template changes affect inventories using that template. Changes to labels, field ordering, visibility, and filter settings should apply without rewriting item values.

The system must protect existing data when a field is changed:

- Stable field keys must not be silently regenerated when a label changes.
- Incompatible field-type changes must be blocked or require an explicit, validated conversion.
- Removing a field from the active template should archive the field definition rather than silently deleting stored item values.
- A template currently used by inventories must not be hard-deleted. It may be archived to prevent new inventories from using it.

## 6. Inventories and items

### 6.1 Inventories

An inventory is an independently named collection based on a template. It must include:

- Internal ID.
- Template reference.
- Guest-facing name in Polish (required) and English (optional).
- Optional guest-facing description in Polish and English.
- Active/archived state.
- Display ordering and timestamps.

The administrator can create as many inventories as needed and can reuse a template for multiple inventories.

### 6.2 Items

Each item must support:

- Polish name, required.
- English name, optional.
- Polish description, optional unless the administrator marks the relevant template field as required.
- English description, optional.
- Custom values validated against the inventory's template.
- Optional photo.
- Optional quantity.
- Optional unit label.
- Active/archived state.
- Display ordering and timestamps.

The administrator must be able to add, edit, reorder, archive, and restore items. Photos are optional and must never be required to create an item.

### 6.3 Quantity and unit semantics

Quantity and unit are independent optional item properties:

- `quantity = null` means untracked/unlimited for guest selection purposes. It must **not** be treated as zero or as unavailable.
- `quantity = 0` means no guest may select the item in a selection-mode inventory.
- `quantity = N` where N is a positive integer means at most N distinct guests may select that item in one invitation.
- `unit` is an optional display label such as `bottles`, `cans`, `bags`, or `packs`.
- One guest may select a particular item at most once in one invitation. A selection consumes one claim slot, not a configurable guest-entered quantity.
- Removing a selection releases that claim slot.
- The stored inventory quantity is not decremented when a guest selects an item.

**Important scope rule:** quantity-based selection limits apply independently inside each invitation. They do not reserve physical stock globally and do not affect other active invitations. The same item with quantity 1 can therefore be selected once in invitation A and once independently in invitation B. This is intentional product behaviour, not a bug.

The unit label is descriptive. In selection-mode inventories, administrators should use countable units when they intend quantity to limit guest claims.

### 6.4 Photos

The administrator must be able to upload, replace, and remove item photos. The guest catalogue must display a sensible placeholder when an item has no photo.

Photos must be stored on persistent local storage, not in the database itself. The application must validate allowed image formats and file size, generate safe server-side filenames, and never trust the uploaded filename as a storage path. JPEG, PNG, and WebP are sufficient for the initial version. Image resizing/thumbnail generation is desirable if it can be kept simple.

## 7. Interaction modes

The interaction mode is defined by the template, not by each individual item.

### 7.1 Browse only

- Guests can view, filter, and open item details.
- No guest response controls are displayed.
- No selections or votes can be submitted through the API.

### 7.2 Selection

- Guests can select or deselect an item.
- A guest may have at most one active selection for a given item within an invitation.
- Guests can always see their own selection state.
- If item quantity is null, selections are not capacity-limited.
- If item quantity is zero, the item cannot be selected.
- If item quantity is positive, the number of active guest selections for that item in that invitation must not exceed the quantity.
- When the capacity is reached, further guests must be prevented from selecting the item and receive a clear unavailable response.
- The first successful selection wins when quantity is 1.
- Removing a selection makes its slot available again.

Capacity enforcement must be atomic on the backend. It is not sufficient to disable a button in the frontend or to check availability without protecting against concurrent requests.

### 7.3 Voting

- Guests can upvote (`+1`) or downvote (`-1`) an item.
- Each guest can have at most one vote per item per invitation.
- A guest can change an existing vote from upvote to downvote or vice versa.
- A guest can remove their vote.
- Changing the direction of an existing vote does not consume an additional vote slot.
- A template may define a maximum number of distinct items each guest may vote on.
- The configured maximum is shared between upvotes and downvotes, not a separate allowance for each direction.
- The vote limit applies per guest, per invitation, and per template. If the same template is used by multiple inventories in one invitation, the limit is shared across those inventories.
- If the maximum is unset/unlimited, no per-guest vote count cap applies.

## 8. Invitations

### 8.1 Creation

The administrator must be able to create a new invitation by:

1. Giving the invitation an optional internal name/description.
2. Selecting one or more active inventories to include.
3. Setting an expiration date and time.
4. Setting whether guests may see aggregate responses from other guests.
5. Creating the invitation.

On creation, PantryPoll must generate:

- A unique, cryptographically random invitation URL/token.
- A QR code encoding the same URL.
- An admin invitation detail page showing status, expiry, selected inventories, URL, QR code, and response access.

The URL and QR code must point to the same invitation. The administrator must be able to copy the link and display or download the QR code.

### 8.2 Expiration and revocation

An invitation has one of these states:

- Active: current time is before expiration and the invitation has not been revoked.
- Expired: expiration time has passed.
- Revoked: administrator revoked it before or after its expiration.

The administrator can revoke an active invitation at any time.

An expired or revoked invitation must reject guest reads that expose the catalogue and all guest mutations. The guest should receive a clear expired/revoked page without exposing inventory or response data.

Expiration and revocation must be checked server-side on every guest API request. Frontend-only checks are insufficient.

### 8.3 Response retention

Expiration stops guest access and interaction; it does not delete data. The administrator must retain access to invitation results after expiration or revocation.

Results remain stored until the administrator explicitly deletes the invitation and its associated response data. Deletion must require confirmation.

### 8.4 Guest visibility setting

The administrator controls one invitation-level setting: **Show aggregate responses to guests**.

When enabled:

- Selection-mode inventories may show aggregate selected counts and remaining capacity/availability.
- Voting-mode inventories may show aggregate upvote and downvote totals.
- No guest names, guest identifiers, or individual response histories are exposed.

When disabled:

- Other guests' response counts and vote totals are hidden.
- A capacity-limited item must still communicate that it is unavailable when its selection capacity is exhausted. This is necessary for the selection feature to work, but it must not reveal who selected it.
- Guests still see their own response state.

The default should be disabled unless the administrator changes it while creating the invitation.

## 9. Guest identity and nickname

Guest identity must be anonymous and browser-based. No guest account, email address, or password is required.

### 9.1 First visit

- When a browser first joins an invitation, PantryPoll asks the guest to enter a nickname.
- The backend creates an anonymous guest identity and associates it with the browser using a high-entropy opaque credential in a persistent, secure, HttpOnly cookie.
- The credential must not be the guest's visible nickname or a guessable ID.
- The database must store a hash of the credential rather than the usable cookie value.

### 9.2 Returning visits and nickname changes

- The same browser should be recognized on later visits, including visits to other invitations hosted by the same PantryPoll instance.
- The guest's most recently used nickname should be remembered and prefilled for future invitations.
- The guest can change the nickname without creating a new guest identity.
- Each invitation stores the nickname used for that guest's participation in that invitation. Changing a nickname in one invitation should update that invitation's displayed nickname while leaving the hidden identity unchanged; it should not rewrite the guest's name in previously completed invitations.
- A new browser, a different device, or a cleared cookie may create a new anonymous identity. PantryPoll does not attempt to identify the same human across browsers or devices.

The guest identity cookie must be scoped to the PantryPoll origin, use `Secure` in production, `HttpOnly`, an appropriate `SameSite` policy, and a documented expiration period.

## 10. Guest interface requirements

The guest interface must be mobile-first, responsive, and visually closer to a polished digital menu/catalogue than to an administration dashboard.

### 10.1 Language

- Admin UI: English only.
- Guest UI: Polish (`pl-PL`) and American English (`en-US`).
- Initial language is selected from the browser's preferred language.
- The guest can change language manually through a visible UI control.
- The manual preference must persist in that browser.
- Polish item names and Polish values for required translatable fields are mandatory.
- English translations are optional.
- If an English value is missing, display the Polish value for that field rather than a blank label.
- Template field labels and choice option labels follow the same Polish-required/English-optional rule.

### 10.2 Navigation and catalogue

- One invitation landing page contains all inventories selected by the administrator.
- Each inventory is presented as its own section or navigable collection.
- Each section uses the interaction mode and template fields associated with its template.
- Items appear as a list or responsive grid of cards with optional photo, name, and configured summary fields.
- Selecting an item opens a detail page or detail view with the fields configured for guest display.
- Guests can return to the catalogue without losing their current selections or votes.
- Filters are generated from the fields marked as filterable in the relevant template.
- Search by item name is desirable for usability, but must not replace template-driven filters.
- The UI must clearly distinguish the guest's own selections/votes, available items, and unavailable items.

### 10.3 Response controls

Selection and voting controls must be obvious and usable on touch screens. The UI must show clear feedback when an action succeeds, fails because an item is no longer available, or fails because the guest has reached their vote limit.

The backend is authoritative for all limits and permissions. The frontend may optimistically update the interface but must reconcile with the server response.

## 11. Administration interface requirements

The admin interface is English-only and optimized for practical desktop use, while remaining usable on a phone.

### 11.1 Main sections

- Dashboard/overview.
- Templates.
- Inventories.
- Invitations and results.
- Settings for the single administrator, as required for authentication and basic application configuration.

### 11.2 Template management

The template editor must make it possible to:

- Create and rename templates.
- Set interaction mode.
- Configure the shared vote limit for voting templates, including unlimited.
- Add, edit, reorder, and archive custom fields.
- Configure field type, required status, guest visibility, card/detail visibility, and filterability.
- Manage Polish and optional English guest labels and choice option labels.
- See validation warnings before making changes that affect existing data.

### 11.3 Inventory and item management

The administrator must be able to:

- Create an inventory from an existing template.
- Give the inventory a Polish guest-facing name and optional English translation.
- Add and edit items using fields generated from its template.
- Upload optional photos.
- Set or leave blank the optional quantity and unit.
- Reorder items.
- Archive/restore items and inventories.
- Preview the guest-facing presentation of an inventory.

### 11.4 Invitation management and results

The administrator must be able to:

- Create an invitation with multiple inventories.
- Set expiration date/time.
- Toggle aggregate guest response visibility.
- Copy the link and display/download its QR code.
- See active, expired, and revoked invitations.
- Revoke an invitation.
- View results grouped by invitation, inventory, item, and guest nickname.
- See selection counts, availability/capacity, individual admin-visible selections, vote totals, and individual admin-visible votes.
- Access results after the link expires.
- Delete an invitation and all associated results with confirmation.

## 12. Recommended technical architecture

### 12.1 Stack

| Layer | Recommendation | Rationale |
|---|---|---|
| Backend | NestJS + TypeScript | Structured Node.js API with clear modules, validation, and testability. |
| Frontend | Svelte 5 + SvelteKit 3 + TypeScript | Modern component-based frontend with routing and server rendering; a good fit for a custom admin UI and mobile guest catalogue. |
| Database | PostgreSQL | Relational integrity for templates, inventories, invitations, guests, and responses, plus JSONB for custom item attributes. |
| Database access | Drizzle ORM | Typed, SQL-oriented PostgreSQL access with explicit transactions and a straightforward path to database-specific locking when needed. |
| API | REST | Simple, well-understood interface between the SvelteKit frontend and NestJS backend. |
| Image storage | Local persistent filesystem volume | Appropriate for a single-instance self-hosted deployment; store only paths/metadata in PostgreSQL. |
| Deployment | Docker Compose | Simple deployment and upgrade path on the Proxmox host environment. |
| Reverse proxy | Existing reverse proxy, such as Caddy | Keep TLS and public routing outside the application containers. |

Use the latest mutually compatible stable releases at implementation time rather than copying stale pinned versions from this document. Use a currently supported Node.js LTS release compatible with the selected NestJS release and SvelteKit adapter.

### 12.2 Why PostgreSQL instead of MongoDB

PantryPoll has meaningful relational relationships and invariants: an invitation contains selected inventories; items belong to inventories; guests participate in invitations; selections and votes belong to a guest, invitation, and item. These are natural relational records.

Custom template fields do not require a schemaless database. Store template field definitions as structured records and each item's custom field values in a PostgreSQL `JSONB` column. This gives the application flexible user-defined attributes while retaining foreign keys, unique constraints, transactions, indexes, and relational queries for the core data.

Use ordinary relational columns for core concepts such as names, quantities, template references, invitation expiry, guest identities, selections, and votes. Use JSONB only for custom template-defined item values and field configuration that is naturally document-shaped.

Do not create a new physical database table or column for every administrator-created template field.

### 12.3 Why Svelte is suitable

Svelte is suitable for this project. The Svelte 5 line is stable, and SvelteKit provides routing, server rendering, and an official Node adapter suitable for a self-hosted Node/Docker deployment. Svelte has a smaller ecosystem and less broad LLM training prevalence than React, but it is not an experimental choice. Codex should use current official Svelte/SvelteKit documentation and modern Svelte 5 patterns rather than mixing older Svelte 4 examples into the project.

For new components, prefer the current Svelte 5 runes style consistently. Use SvelteKit's current routing and server/client conventions. Do not introduce React or another frontend framework.

### 12.4 Application structure

Use a small TypeScript monorepo/workspace with separate deployable applications:

```text
pantrypoll/
  apps/
    api/                 # NestJS backend
    web/                 # SvelteKit frontend
  packages/
    contracts/           # Shared API types/schemas where useful
  docs/
  docker-compose.yml
  .env.example
  README.md
  PANTRYPOLL_SPEC.md
```

The exact folder layout may be adjusted if the chosen tooling requires it, but keep the API and frontend clearly separated. Avoid microservices.

The SvelteKit application is the only browser-facing UI. The NestJS application owns business rules, authorization, validation, and all database writes. The browser must never connect directly to PostgreSQL.

Use one public origin for the guest and admin interfaces. Route API requests under a same-origin path such as `/api`, with the reverse proxy directing them to NestJS. This avoids unnecessary CORS and cross-site cookie complexity.

### 12.5 Database access and concurrency

Use Drizzle for schema definitions, migrations, typed normal queries, and transactions. Use explicit SQL where necessary for PostgreSQL-specific locking and constraints. Do not attempt to implement concurrency-sensitive reservation logic purely in frontend code.

For quantity-limited selection, the backend must perform the following in a single transaction:

1. Validate that the invitation is active and includes the inventory containing the item.
2. Lock a stable database row for the relevant item/capacity using PostgreSQL row-level locking or an equivalently safe atomic strategy.
3. Check the current number of selections for that item in that invitation.
4. Compare the count with the item's non-null quantity.
5. Insert the selection only if capacity remains.
6. Commit the transaction.

A unique database constraint must prevent duplicate selections by the same guest for the same item/invitation. Concurrent requests for an item with quantity 1 must result in exactly one successful claim.

For vote limits, serialize or otherwise safely protect concurrent vote mutations for the guest's participation in the invitation, so two simultaneous requests cannot bypass the configured per-template limit. Enforce one vote per guest/item/invitation with a database unique constraint.

## 13. Suggested relational data model

The following is a logical model, not a demand to copy these names literally. Codex may refine names and types while preserving the relationships and invariants.

### 13.1 Core tables

**`admin_users`**

- `id`
- `username` or fixed admin identifier
- `password_hash`
- `created_at`, `updated_at`

Only one active administrator record is supported in the MVP.

**`templates`**

- `id`
- `name` (English admin name)
- `interaction_mode` (`browse_only`, `select`, `vote`)
- `max_votes_per_guest` (nullable means unlimited; meaningful only for `vote` mode)
- `status` (`active`, `archived`)
- `created_at`, `updated_at`

**`template_fields`**

- `id`
- `template_id`
- `key` (stable machine key)
- `type`
- `admin_label_en`
- `guest_label_pl`
- `guest_label_en` (nullable)
- `required`
- `guest_visible`
- `show_on_card`
- `show_on_detail`
- `filterable`
- `options` (JSONB for select/multi-select option definitions and their translations)
- `sort_order`
- `status` (`active`, `archived`)

**`inventories`**

- `id`
- `template_id`
- `name_pl`
- `name_en` (nullable)
- `description_pl` (nullable)
- `description_en` (nullable)
- `status`
- `sort_order`
- `created_at`, `updated_at`

**`items`**

- `id`
- `inventory_id`
- `name_pl`
- `name_en` (nullable)
- `description_pl` (nullable)
- `description_en` (nullable)
- `custom_values` (JSONB)
- `photo_path` (nullable)
- `quantity` (nullable, non-negative integer)
- `unit` (nullable text)
- `status`
- `sort_order`
- `created_at`, `updated_at`

For translatable custom text/textarea values, store Polish and optional English values under the stable field key. For number and boolean fields, store a language-neutral scalar. For choice fields, store stable option keys and resolve their translated labels through the template definition.

**`invitations`**

- `id`
- `internal_name` (nullable)
- `token_hash` (unique; never store the raw invitation token)
- `expires_at` (timezone-aware timestamp)
- `revoked_at` (nullable)
- `show_aggregate_responses` (boolean)
- `created_at`

**`invitation_inventories`**

- `invitation_id`
- `inventory_id`
- Unique constraint on the pair.

**`guest_identities`**

- `id` (internal UUID)
- `credential_hash` (unique; hash of the persistent browser credential)
- `last_nickname` (nullable)
- `blocked_at` (nullable; when set, the browser identity cannot access any invitation)
- `created_at`, `last_seen_at`

**`invitation_guests`**

- `id`
- `invitation_id`
- `guest_identity_id`
- `nickname` (name used in this invitation)
- `joined_at`, `updated_at`
- Unique constraint on `(invitation_id, guest_identity_id)`.

**`guest_nickname_history`**

- `guest_identity_id`
- `invitation_id` (nullable when the invitation is deleted)
- `nickname`
- `set_at`
- Records nickname choices for administrator review; existing participation names are backfilled during migration.

**`selections`**

- `id`
- `invitation_id`
- `item_id`
- `invitation_guest_id`
- `created_at`
- Unique constraint on `(invitation_id, item_id, invitation_guest_id)`.

**`votes`**

- `id`
- `invitation_id`
- `item_id`
- `invitation_guest_id`
- `value` (`-1` or `+1`)
- `created_at`, `updated_at`
- Unique constraint on `(invitation_id, item_id, invitation_guest_id)`.

Use foreign keys and indexes for the primary relationships and common result queries. Add JSONB indexes only when justified by actual filtering/query patterns; do not blindly index every dynamic attribute.

## 14. API boundaries

The API is illustrative; Codex may group endpoints differently while keeping a clean separation between admin and guest operations.

### 14.1 Admin API

- Authentication: login, logout, current administrator session.
- Templates: list, create, update, archive, field management.
- Inventories: list, create, update, archive.
- Items: list, create, update, archive/restore, reorder, photo upload/remove.
- Invitations: create, list, detail, revoke, delete.
- Results: retrieve invitation results and aggregate summaries.
- Guests: list anonymous browser identities, inspect nickname history, and block or unblock an identity across invitations.

All admin endpoints must require the administrator session.

### 14.2 Guest API

- Resolve invitation and its selected inventories.
- Join invitation/create or retrieve guest participation.
- Update nickname for the current participation.
- Retrieve guest-visible catalogue and filters.
- Create/remove selection.
- Create/change/remove vote.

All guest operations must validate the invitation token, active status, expiration, invitation inventory membership, template interaction mode, guest identity, and relevant limits on the backend.

Guest response endpoints must return only the current guest's individual response state plus permitted aggregate data. They must not serialize other guests' names or individual records.

## 15. Security and privacy requirements

- Protect admin routes and API operations with a single administrator authentication mechanism.
- Store the admin password with a modern password hash such as Argon2id. Never store plaintext passwords.
- Use secure, HttpOnly cookies for administrator sessions and guest browser credentials.
- Use high-entropy, cryptographically random invitation tokens. Store only token hashes in the database.
- Validate invitation expiry/revocation on every guest request.
- Apply rate limiting to admin login and public invitation/guest mutation endpoints.
- Validate all DTOs and custom field values server-side.
- Prevent mass assignment: explicitly allow writable fields for each endpoint.
- Ensure guest API responses never leak other guests' identities or individual selections/votes.
- Use same-origin deployment and appropriate CSRF protections for state-changing authenticated operations.
- Set safe security headers, including a restrictive Content Security Policy where practical and a no-referrer policy for invitation pages.
- Validate uploaded file content and size; generate storage names server-side; do not execute or serve uploaded files as application code.
- Do not use third-party analytics or external image hosts in the MVP.
- Do not log raw invitation tokens, guest credentials, passwords, or sensitive cookie values.

## 16. Docker and self-hosted deployment

The application must be deployable with Docker Compose on the administrator's Proxmox environment.

Initial Compose services:

1. `web`: SvelteKit production server using the official Node adapter.
2. `api`: NestJS production API.
3. `db`: PostgreSQL.

Persistent volumes:

- PostgreSQL data directory.
- Uploaded item photos.

Deployment requirements:

- Provide a complete `docker-compose.yml` and `.env.example`.
- Do not commit secrets, passwords, or real environment files.
- Keep PostgreSQL and the NestJS API off the public internet.
- Expose only the necessary frontend/API route to the reverse proxy. Prefer binding host ports to loopback when the reverse proxy runs on the host.
- Support deployment behind an existing reverse proxy such as Caddy, with TLS terminated by the proxy.
- Include health checks and sensible startup dependencies, but do not assume that container start order means the database is ready.
- Run production containers as non-root users where practical.
- Include database migration commands and a documented upgrade process.
- Document how to back up and restore both the PostgreSQL database and uploaded photos. A database-only backup is incomplete because photo files live in a separate volume.
- Include a persistent application upload directory configurable through environment variables.

Do not add Redis, Elasticsearch, a message broker, Kubernetes, or a separate object-storage service to the initial deployment.

## 17. Testing and acceptance criteria

The MVP is not complete until the following behaviours are covered by automated tests, including integration tests against PostgreSQL for database invariants.

### Templates and inventories

- An administrator can create a template with custom fields and one of the three interaction modes.
- An administrator can create multiple inventories using the same template.
- Item forms are generated from the template definition.
- Polish is required for required translatable content; English remains optional.
- Filters appear only for fields configured as filterable.
- Editing a field label does not lose its stored values.
- Archiving a field/template does not silently delete existing data.

### Invitations

- One invitation can include multiple inventories with different interaction modes.
- A valid link and QR code resolve to the same invitation.
- Expired and revoked invitations reject guest access and mutations.
- Invitation results remain available to the administrator after expiry.
- Guest visibility setting affects aggregate counts only and never exposes other guest identities or individual responses.

### Guest identity

- A first-time browser can join using a nickname.
- The same browser is recognized on a later visit.
- Changing a nickname does not create a new guest identity.
- A guest's participation and nickname are scoped to the invitation.
- A new browser can create a separate anonymous identity.
- An administrator can inspect nickname history for a browser identity; guest endpoints never expose that history.
- Blocking an identity denies access and mutations for already joined invitations and prevents joining future invitations.
- Unblocking restores access to existing participation and permits joining future invitations.
- Existing participation names are backfilled into the history; nickname changes made before the history feature cannot be reconstructed.

### Selection capacity

- An item with `quantity = null` can be selected by multiple guests in the same invitation.
- An item with `quantity = 0` cannot be selected.
- An item with `quantity = 1` can be selected by only one guest in one invitation.
- An item with quantity N can be selected by at most N distinct guests in one invitation.
- Two simultaneous requests competing for the last available slot cannot both succeed.
- Removing a selection releases a slot.
- The same item can independently be selected up to its configured limit in another invitation.
- Selecting an item never decrements the stored inventory quantity.

### Voting

- One guest can submit only one vote per item per invitation.
- A guest can switch from upvote to downvote without consuming another vote slot.
- A guest can remove a vote and regain that slot.
- The configured cap is shared by upvotes and downvotes.
- The cap is applied across multiple inventories using the same template within one invitation.
- Concurrent vote submissions cannot bypass the configured cap.

### Guest UI and localization

- Guest interface selects Polish or American English from browser language.
- A guest can manually change language and the preference persists.
- Missing English content falls back to Polish at the individual field/label level.
- Item cards, optional photos, detail views, and template-driven filters work on mobile and desktop.
- Guests always see their own responses and never see other guests' identities.

### Deployment

- A clean Docker Compose deployment starts successfully with documented environment variables.
- PostgreSQL and photos survive container recreation.
- Documented backup and restore procedures work.
- The project can be built and tested from a clean checkout using documented commands.

## 18. Suggested implementation milestones

Codex should implement the application in vertical, testable milestones rather than generating the entire system in one pass.

1. **Project foundation:** monorepo, NestJS API, SvelteKit web app, PostgreSQL, Drizzle migrations, configuration, linting, tests, and Compose skeleton.
2. **Administrator authentication:** single-admin bootstrap/setup, login/logout, secure sessions, protected admin route structure.
3. **Templates and inventories:** template editor, custom field definitions, inventory management, item CRUD, validation, photos, and filters.
4. **Invitations:** invitation creation, selected inventories, expiry/revocation, secure token handling, URL and QR generation.
5. **Guest identity and catalogue:** nickname flow, persistent anonymous identity, localization, inventory navigation, item cards/details, and filters.
6. **Interactions:** selection capacity with concurrency protection, voting with per-template caps, and guest aggregate visibility.
7. **Admin results and hardening:** result views, privacy tests, rate limits, responsive polish, backups, deployment documentation, and end-to-end tests.

Each milestone should leave the project in a runnable state. Add migrations and tests alongside the features they support.

## 19. Explicit non-goals for the MVP

Do not implement these unless requested later:

- Multiple administrators or household user accounts.
- Guest registration, email verification, or passwords.
- Global stock reservation across different invitations.
- Automatic decrement of stored inventory quantities.
- Guest-visible names or individual response histories of other guests.
- Payments, shopping carts, ordering integrations, or delivery workflows.
- Public discovery of inventories or public user profiles.
- Notifications, email/SMS delivery, or messaging integrations.
- Complex stock movements, purchase history, or accounting.
- Redis, microservices, Kubernetes, or external object storage.

## 20. Instructions for Codex

Treat this document as the product and architecture source of truth. Before implementation:

1. Inspect the repository and any existing `AGENTS.md` instructions.
2. Summarize the architecture and identify any genuine contradictions or missing technical decisions.
3. Propose a milestone plan that maps to Section 18.
4. Preserve the product rules in this specification, especially invitation-scoped selection capacity, nullable quantity semantics, shared vote caps, guest identity privacy, and Polish-first content.

During implementation:

- Do not silently weaken or reinterpret acceptance criteria.
- Prefer simple, maintainable solutions over speculative abstractions.
- Keep business rules in the NestJS backend, never only in the frontend.
- Use PostgreSQL constraints and transactions for invariants wherever possible.
- Use current official documentation for Svelte 5/SvelteKit 3, NestJS, Drizzle, and PostgreSQL. Do not rely on outdated framework patterns just because they appear in older examples.
- Write focused automated tests for each business rule.
- Keep the application runnable at every milestone.
- Do not add dependencies or infrastructure without a concrete need.
- Do not implement features listed as non-goals without explicit approval.

## 21. Technical reference links

Use current official documentation during implementation; framework versions and recommended APIs can change.

- [Svelte 5 release announcement](https://svelte.dev/blog/svelte-5-is-alive)
- [SvelteKit 3 announcement](https://svelte.dev/blog/sveltekit-3-is-here)
- [SvelteKit project types and self-hosting](https://svelte.dev/docs/kit/project-types)
- [SvelteKit adapters](https://svelte.dev/docs/kit/adapters)
- [NestJS documentation](https://docs.nestjs.com/)
- [Drizzle ORM PostgreSQL column types, including JSONB](https://orm.drizzle.team/docs/column-types)
- [Drizzle ORM transactions](https://orm.drizzle.team/docs/transactions)
- [PostgreSQL JSON types](https://www.postgresql.org/docs/current/datatype-json.html)
- [PostgreSQL explicit locking](https://www.postgresql.org/docs/current/explicit-locking.html)
- [Codex project instructions with AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
