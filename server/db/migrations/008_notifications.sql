CREATE TABLE notification_preferences (
 user_id uuid NOT NULL REFERENCES users,kind text NOT NULL,enabled boolean NOT NULL,PRIMARY KEY(user_id,kind)
);
CREATE TABLE notifications (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users,kind text NOT NULL,resource_type text NOT NULL,resource_id uuid NOT NULL,
 subject_id uuid,created_at timestamptz NOT NULL DEFAULT now(),read_at timestamptz
);
CREATE INDEX notifications_user ON notifications(user_id,id DESC);
-- This delivery record deliberately lives independently of the 30-day inbox.
CREATE TABLE notification_deliveries (
 user_id uuid NOT NULL REFERENCES users,event_key text NOT NULL,kind text NOT NULL,
 PRIMARY KEY(user_id,event_key,kind)
);
CREATE INDEX outbox_unnotified ON outbox_events(occurred_at,id) WHERE notified_at IS NULL;
CREATE VIEW notification_access AS
SELECT n.* FROM notifications n JOIN residence_access a ON a.user_id=n.user_id JOIN tasks t
  ON n.resource_type='task' AND t.id=n.resource_id AND t.block_id=a.block_id AND t.deleted_at IS NULL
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
