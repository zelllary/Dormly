ALTER TABLE outbox_events ALTER COLUMN block_id DROP NOT NULL;
ALTER TABLE outbox_events ADD COLUMN actor_id uuid REFERENCES users,
  ADD COLUMN recipient_id uuid REFERENCES users,
  ADD COLUMN details jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN notified_at timestamptz;

CREATE TABLE shopping_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  block_id uuid NOT NULL REFERENCES blocks,
  title text NOT NULL,
  created_by uuid NOT NULL REFERENCES users,
  archived_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id,block_id)
);
CREATE TABLE shopping_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id uuid NOT NULL,
  block_id uuid NOT NULL,
  created_by uuid NOT NULL REFERENCES users,
  title text NOT NULL,
  quantity numeric(12,3) NOT NULL CHECK(quantity>0),
  unit text NOT NULL,
  estimated_minor bigint CHECK(estimated_minor>=0),
  assignee_membership_id uuid,
  bought_at timestamptz,
  bought_by uuid REFERENCES users,
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  FOREIGN KEY(list_id,block_id) REFERENCES shopping_lists(id,block_id),
  FOREIGN KEY(assignee_membership_id,block_id) REFERENCES block_memberships(id,block_id),
  UNIQUE(id,block_id)
);
CREATE TABLE shopping_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  list_id uuid NOT NULL REFERENCES shopping_lists,
  item_id uuid REFERENCES shopping_items,
  actor_id uuid NOT NULL REFERENCES users,
  action text NOT NULL,
  before jsonb, after jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shopping_lists_block ON shopping_lists(block_id,created_at,id);
CREATE INDEX shopping_items_list ON shopping_items(list_id,id);
CREATE INDEX shopping_history_list ON shopping_history(list_id,id DESC);
