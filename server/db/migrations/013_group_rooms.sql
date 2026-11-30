ALTER TABLE blocks ADD COLUMN kind text NOT NULL DEFAULT 'block' CHECK (kind IN ('block','room','apartment'));
DROP INDEX blocks_active_label;
CREATE UNIQUE INDEX blocks_active_label ON blocks(university_id,dormitory_id,floor_id,kind,label_key)
  NULLS NOT DISTINCT WHERE archived_at IS NULL;

CREATE TABLE group_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), block_id uuid NOT NULL REFERENCES blocks(id),
  label text NOT NULL, label_key text NOT NULL, UNIQUE(id,block_id), UNIQUE(block_id,label_key)
);
ALTER TABLE block_memberships ADD COLUMN room_id uuid,
  ADD FOREIGN KEY (room_id,block_id) REFERENCES group_rooms(id,block_id);
ALTER TABLE tasks ADD COLUMN room_id uuid,
  ADD FOREIGN KEY (room_id,block_id) REFERENCES group_rooms(id,block_id);
CREATE INDEX tasks_room ON tasks(room_id) WHERE room_id IS NOT NULL AND deleted_at IS NULL;

CREATE VIEW task_access AS
SELECT t.id AS task_id,m.user_id,m.id AS membership_id
FROM tasks t JOIN block_memberships m ON m.block_id=t.block_id AND m.left_at IS NULL
JOIN blocks b ON b.id=t.block_id AND b.archived_at IS NULL
WHERE t.room_id IS NULL OR t.room_id=m.room_id;

CREATE OR REPLACE VIEW notification_access AS
SELECT n.* FROM notifications n JOIN task_access a ON a.user_id=n.user_id AND a.task_id=n.resource_id
  JOIN tasks t ON t.id=a.task_id AND t.deleted_at IS NULL WHERE n.resource_type='task'
UNION ALL
SELECT n.* FROM notifications n JOIN residence_access a ON a.user_id=n.user_id JOIN shopping_lists l
  ON n.resource_type='shopping' AND l.id=n.resource_id AND l.block_id=a.block_id
UNION ALL
SELECT n.* FROM notifications n JOIN residence_access a ON a.user_id=n.user_id JOIN expenses e
  ON n.resource_type='expense' AND e.id=n.resource_id AND e.block_id=a.block_id
UNION ALL
SELECT n.* FROM notifications n JOIN chat_access a ON a.user_id=n.user_id AND a.chat_id=n.resource_id
  JOIN messages m ON m.id=n.subject_id AND m.chat_id=a.chat_id AND m.created_at>=a.since AND m.deleted_at IS NULL
  WHERE n.resource_type='chat'
UNION ALL
SELECT n.* FROM notifications n JOIN event_access a ON a.user_id=n.user_id AND a.event_id=n.resource_id WHERE n.resource_type='event'
UNION ALL
SELECT n.* FROM notifications n JOIN block_invitations i ON i.id=n.resource_id AND i.invitee_id=n.user_id
  JOIN blocks b ON b.id=i.block_id AND b.archived_at IS NULL WHERE n.resource_type='invitation' AND i.status='pending' AND i.expires_at>now();
