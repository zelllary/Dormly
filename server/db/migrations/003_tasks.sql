CREATE TABLE task_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), block_id uuid NOT NULL REFERENCES blocks(id),
  created_by uuid NOT NULL REFERENCES users(id), title text NOT NULL, category text NOT NULL,
  timezone text NOT NULL, cadence text NOT NULL CHECK (cadence IN ('daily','weekly')),
  every integer NOT NULL CHECK (every BETWEEN 1 AND 52), weekdays integer[] NOT NULL,
  local_time time NOT NULL, start_date date NOT NULL, end_date date,
  active boolean NOT NULL DEFAULT true, version integer NOT NULL DEFAULT 1,
  assignee_memberships uuid[] NOT NULL DEFAULT '{}', UNIQUE(id,block_id)
);
CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), block_id uuid NOT NULL REFERENCES blocks(id),
  created_by uuid NOT NULL REFERENCES users(id), title text NOT NULL,
  category text NOT NULL CHECK (category IN ('cleaning','kitchen','shopping','general')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','done')),
  due_at timestamptz, completed_by uuid REFERENCES users(id), completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1, series_id uuid, occurrence_on date, exception boolean NOT NULL DEFAULT false,
  FOREIGN KEY(series_id,block_id) REFERENCES task_series(id,block_id),
  UNIQUE(series_id,occurrence_on), UNIQUE(id,block_id)
);
CREATE INDEX tasks_block_due ON tasks(block_id,due_at,id) WHERE deleted_at IS NULL;
CREATE TABLE task_assignees (
  task_id uuid NOT NULL, block_id uuid NOT NULL, membership_id uuid NOT NULL,
  PRIMARY KEY(task_id,membership_id),
  FOREIGN KEY(task_id,block_id) REFERENCES tasks(id,block_id),
  FOREIGN KEY(membership_id,block_id) REFERENCES block_memberships(id,block_id)
);
CREATE INDEX task_assignees_member ON task_assignees(membership_id);
CREATE TABLE task_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, task_id uuid NOT NULL REFERENCES tasks(id),
  actor_id uuid REFERENCES users(id), action text NOT NULL, before jsonb, after jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE outbox_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL, block_id uuid NOT NULL REFERENCES blocks(id),
  resource_id uuid NOT NULL, version integer NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);
CREATE INDEX outbox_pending ON outbox_events(occurred_at) WHERE published_at IS NULL;
CREATE TABLE idempotency_records (
  actor_id uuid NOT NULL REFERENCES users(id), scope text NOT NULL, key uuid NOT NULL,
  request_hash text NOT NULL, result jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(actor_id,scope,key)
);
CREATE TABLE local_import_items (
  actor_id uuid NOT NULL REFERENCES users(id), block_id uuid NOT NULL REFERENCES blocks(id),
  source_task_id text NOT NULL, task_id uuid NOT NULL REFERENCES tasks(id),
  PRIMARY KEY(actor_id,block_id,source_task_id)
);
