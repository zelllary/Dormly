ALTER TABLE task_series ADD COLUMN room_id uuid,
  ADD FOREIGN KEY (room_id,block_id) REFERENCES group_rooms(id,block_id),
  ADD UNIQUE(id,block_id,room_id);
ALTER TABLE tasks ADD FOREIGN KEY(series_id,block_id,room_id) REFERENCES task_series(id,block_id,room_id);
ALTER TABLE shopping_lists ADD COLUMN room_id uuid,
  ADD FOREIGN KEY (room_id,block_id) REFERENCES group_rooms(id,block_id);
ALTER TABLE expenses ADD COLUMN room_id uuid,
  ADD FOREIGN KEY (room_id,block_id) REFERENCES group_rooms(id,block_id);

ALTER TABLE block_memberships ADD COLUMN room_epoch uuid, ADD COLUMN room_joined_at timestamptz;
UPDATE block_memberships SET room_epoch=gen_random_uuid(),room_joined_at=clock_timestamp() WHERE room_id IS NOT NULL;
ALTER TABLE block_memberships ADD CHECK (
  (room_id IS NULL AND room_epoch IS NULL AND room_joined_at IS NULL) OR
  (room_id IS NOT NULL AND room_epoch IS NOT NULL AND room_joined_at IS NOT NULL)
);
ALTER TABLE chats DROP CONSTRAINT chats_kind_check,
  ADD CHECK(kind IN ('direct','block','room','floor','dormitory')),
  ADD COLUMN room_id uuid GENERATED ALWAYS AS (CASE WHEN kind='room' THEN scope_id END) STORED REFERENCES group_rooms(id);

CREATE VIEW residential_scope_access AS
SELECT a.user_id,a.epoch AS membership_id,a.block_id,NULL::uuid AS room_id,a.epoch,a.joined_at AS since FROM residence_access a
UNION ALL
SELECT a.user_id,a.epoch,a.block_id,m.room_id,m.room_epoch,m.room_joined_at
FROM residence_access a JOIN block_memberships m ON m.id=a.epoch WHERE m.room_id IS NOT NULL;

CREATE OR REPLACE VIEW task_access AS
SELECT t.id AS task_id,a.user_id,a.membership_id FROM tasks t
JOIN residential_scope_access a ON a.block_id=t.block_id AND a.room_id IS NOT DISTINCT FROM t.room_id;
CREATE VIEW shopping_access AS
SELECT l.id AS list_id,a.user_id FROM shopping_lists l
JOIN residential_scope_access a ON a.block_id=l.block_id AND a.room_id IS NOT DISTINCT FROM l.room_id;
CREATE VIEW expense_access AS
SELECT e.id AS expense_id,a.user_id FROM expenses e
JOIN residential_scope_access a ON a.block_id=e.block_id AND a.room_id IS NOT DISTINCT FROM e.room_id;

CREATE OR REPLACE VIEW chat_access AS
SELECT c.id AS chat_id,a.user_id,a.epoch,
 CASE WHEN c.kind='block' THEN a.joined_at ELSE greatest(a.joined_at,(SELECT max(created_at) FROM audit_log
   WHERE action='block.affiliation.verified' AND entity_id=a.block_id)) END AS since
FROM chats c JOIN residence_access a ON (c.kind='block' AND a.block_id=c.scope_id)
 OR (a.affiliated AND ((c.kind='floor' AND a.floor_id=c.scope_id) OR (c.kind='dormitory' AND a.dormitory_id=c.scope_id)))
UNION ALL
SELECT c.id,a.user_id,a.epoch,a.since FROM chats c JOIN residential_scope_access a ON c.room_id=a.room_id
UNION ALL
SELECT id,low_user_id,id,'-infinity'::timestamptz FROM chats WHERE kind='direct'
UNION ALL
SELECT id,high_user_id,id,'-infinity'::timestamptz FROM chats WHERE kind='direct';

CREATE OR REPLACE VIEW notification_access AS
SELECT n.* FROM notifications n JOIN task_access a ON a.user_id=n.user_id AND a.task_id=n.resource_id
  JOIN tasks t ON t.id=a.task_id AND t.deleted_at IS NULL WHERE n.resource_type='task'
UNION ALL
SELECT n.* FROM notifications n JOIN shopping_access a ON a.user_id=n.user_id AND a.list_id=n.resource_id WHERE n.resource_type='shopping'
UNION ALL
SELECT n.* FROM notifications n JOIN expense_access a ON a.user_id=n.user_id AND a.expense_id=n.resource_id WHERE n.resource_type='expense'
UNION ALL
SELECT n.* FROM notifications n JOIN chat_access a ON a.user_id=n.user_id AND a.chat_id=n.resource_id
  JOIN messages m ON m.id=n.subject_id AND m.chat_id=a.chat_id AND m.created_at>=a.since AND m.deleted_at IS NULL
  WHERE n.resource_type='chat'
UNION ALL
SELECT n.* FROM notifications n JOIN event_access a ON a.user_id=n.user_id AND a.event_id=n.resource_id WHERE n.resource_type='event'
UNION ALL
SELECT n.* FROM notifications n JOIN block_invitations i ON i.id=n.resource_id AND i.invitee_id=n.user_id
  JOIN blocks b ON b.id=i.block_id AND b.archived_at IS NULL WHERE n.resource_type='invitation' AND i.status='pending' AND i.expires_at>now();

CREATE INDEX ledger_debtor ON ledger_entries(debtor_id,expense_id);
CREATE INDEX ledger_creditor ON ledger_entries(creditor_id,expense_id);
