ALTER TABLE guest_identities ADD COLUMN blocked_at timestamptz;
--> statement-breakpoint
CREATE TABLE guest_nickname_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_identity_id uuid NOT NULL REFERENCES guest_identities(id) ON DELETE CASCADE,
  invitation_id uuid REFERENCES invitations(id) ON DELETE SET NULL,
  nickname text NOT NULL,
  set_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX guest_nickname_history_identity_set_at_idx ON guest_nickname_history(guest_identity_id, set_at);
--> statement-breakpoint
INSERT INTO guest_nickname_history(guest_identity_id, invitation_id, nickname, set_at)
SELECT guest_identity_id, invitation_id, nickname, updated_at FROM invitation_guests;
