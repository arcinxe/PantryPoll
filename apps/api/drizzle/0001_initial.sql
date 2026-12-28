CREATE TABLE IF NOT EXISTS admin_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), username text NOT NULL UNIQUE,
  password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS admin_users_singleton_unique ON admin_users ((true));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS admin_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), admin_user_id uuid NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS admin_sessions_expiry_idx ON admin_sessions(expires_at);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL,
  interaction_mode text NOT NULL CHECK (interaction_mode IN ('browse_only','select','vote')),
  max_votes_per_guest integer CHECK (max_votes_per_guest IS NULL OR max_votes_per_guest >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS template_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), template_id uuid NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  key text NOT NULL, type text NOT NULL CHECK (type IN ('short_text','long_text','number','boolean','single_choice','multiple_choice')),
  admin_label_en text NOT NULL, guest_label_pl text NOT NULL, guest_label_en text,
  required boolean NOT NULL DEFAULT false, guest_visible boolean NOT NULL DEFAULT true,
  show_on_card boolean NOT NULL DEFAULT false, show_on_detail boolean NOT NULL DEFAULT true,
  filterable boolean NOT NULL DEFAULT false, options jsonb NOT NULL DEFAULT '[]'::jsonb,
  sort_order integer NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(template_id, key)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS inventories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), template_id uuid NOT NULL REFERENCES templates(id),
  name_pl text NOT NULL, name_en text, description_pl text, description_en text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  sort_order integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id, template_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS inventories_template_idx ON inventories(template_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), inventory_id uuid NOT NULL REFERENCES inventories(id) ON DELETE CASCADE,
  name_pl text NOT NULL, name_en text, description_pl text, description_en text,
  custom_values jsonb NOT NULL DEFAULT '{}'::jsonb, photo_path text,
  quantity integer CHECK (quantity IS NULL OR quantity >= 0), unit text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  sort_order integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id, inventory_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS items_inventory_order_idx ON items(inventory_id, status, sort_order);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), internal_name text, token text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL, revoked_at timestamptz, show_aggregate_responses boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS invitations_expiry_idx ON invitations(expires_at, revoked_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS invitation_inventories (
  invitation_id uuid NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
  inventory_id uuid NOT NULL REFERENCES inventories(id), PRIMARY KEY(invitation_id, inventory_id)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS guest_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), credential_hash text NOT NULL UNIQUE,
  last_nickname text, created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS invitation_guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invitation_id uuid NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
  guest_identity_id uuid NOT NULL REFERENCES guest_identities(id) ON DELETE CASCADE,
  nickname text NOT NULL, joined_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(invitation_id, guest_identity_id), UNIQUE(id, invitation_id)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS selections (
  invitation_id uuid NOT NULL, inventory_id uuid NOT NULL, item_id uuid NOT NULL, invitation_guest_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(invitation_id, item_id, invitation_guest_id),
  CONSTRAINT selections_invitation_inventory_fk FOREIGN KEY(invitation_id, inventory_id) REFERENCES invitation_inventories(invitation_id, inventory_id) ON DELETE CASCADE,
  CONSTRAINT selections_item_inventory_fk FOREIGN KEY(item_id, inventory_id) REFERENCES items(id, inventory_id) ON DELETE CASCADE,
  CONSTRAINT selections_guest_invitation_fk FOREIGN KEY(invitation_guest_id, invitation_id) REFERENCES invitation_guests(id, invitation_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS selections_item_invitation_idx ON selections(invitation_id, item_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS votes (
  invitation_id uuid NOT NULL, inventory_id uuid NOT NULL, item_id uuid NOT NULL, invitation_guest_id uuid NOT NULL,
  value integer NOT NULL CHECK(value IN (-1, 1)), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(invitation_id, item_id, invitation_guest_id),
  CONSTRAINT votes_invitation_inventory_fk FOREIGN KEY(invitation_id, inventory_id) REFERENCES invitation_inventories(invitation_id, inventory_id) ON DELETE CASCADE,
  CONSTRAINT votes_item_inventory_fk FOREIGN KEY(item_id, inventory_id) REFERENCES items(id, inventory_id) ON DELETE CASCADE,
  CONSTRAINT votes_guest_invitation_fk FOREIGN KEY(invitation_guest_id, invitation_id) REFERENCES invitation_guests(id, invitation_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS votes_template_count_idx ON votes(invitation_id, invitation_guest_id, inventory_id);
--> statement-breakpoint

