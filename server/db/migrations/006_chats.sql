CREATE VIEW residence_access AS
SELECT m.user_id,m.id AS epoch,b.id AS block_id,b.floor_id,f.dormitory_id,
       b.affiliation_status='verified' AS affiliated,m.joined_at
FROM block_memberships m JOIN blocks b ON b.id=m.block_id JOIN floors f ON f.id=b.floor_id
WHERE m.left_at IS NULL AND b.archived_at IS NULL;
CREATE TABLE chats (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind text NOT NULL CHECK(kind IN ('direct','block','floor','dormitory')),
 scope_id uuid, low_user_id uuid REFERENCES users, high_user_id uuid REFERENCES users, last_seq bigint NOT NULL DEFAULT 0,
 CHECK((kind='direct' AND scope_id IS NULL AND low_user_id IS NOT NULL AND high_user_id IS NOT NULL AND low_user_id<high_user_id)
    OR (kind<>'direct' AND scope_id IS NOT NULL AND low_user_id IS NULL AND high_user_id IS NULL)),
 UNIQUE(kind,scope_id), UNIQUE(low_user_id,high_user_id)
);
CREATE VIEW chat_access AS
SELECT c.id AS chat_id,a.user_id,a.epoch,
 CASE WHEN c.kind='block' THEN a.joined_at ELSE greatest(a.joined_at,(SELECT max(created_at) FROM audit_log
   WHERE action='block.affiliation.verified' AND entity_id=a.block_id)) END AS since
FROM chats c JOIN residence_access a ON (c.kind='block' AND a.block_id=c.scope_id)
 OR (a.affiliated AND ((c.kind='floor' AND a.floor_id=c.scope_id) OR (c.kind='dormitory' AND a.dormitory_id=c.scope_id)))
UNION ALL
SELECT id,low_user_id,id,'-infinity'::timestamptz FROM chats WHERE kind='direct'
UNION ALL
SELECT id,high_user_id,id,'-infinity'::timestamptz FROM chats WHERE kind='direct';
CREATE TABLE messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), chat_id uuid NOT NULL REFERENCES chats,
 seq bigint NOT NULL, sender_id uuid NOT NULL REFERENCES users, body text NOT NULL,
 client_message_id uuid NOT NULL, request_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz, deleted_at timestamptz, version integer NOT NULL DEFAULT 1,
 UNIQUE(chat_id,seq), UNIQUE(sender_id,client_message_id)
);
CREATE TABLE message_revisions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,message_id uuid NOT NULL REFERENCES messages,
 actor_id uuid NOT NULL REFERENCES users, action text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE chat_read_positions (
 chat_id uuid NOT NULL REFERENCES chats,user_id uuid NOT NULL REFERENCES users,
 epoch uuid NOT NULL, last_read_seq bigint NOT NULL, PRIMARY KEY(chat_id,user_id,epoch)
);
CREATE TABLE user_blocks (
 blocker_id uuid REFERENCES users,blocked_id uuid REFERENCES users,
 PRIMARY KEY(blocker_id,blocked_id),CHECK(blocker_id<>blocked_id)
);
CREATE TABLE reports (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reporter_id uuid NOT NULL REFERENCES users,
 message_id uuid NOT NULL REFERENCES messages, reason text NOT NULL, context jsonb NOT NULL,
 moderator_id uuid REFERENCES users, status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved','dismissed')),
 created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(reporter_id,message_id)
);
CREATE TABLE moderation_actions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,report_id uuid NOT NULL REFERENCES reports,
 moderator_id uuid NOT NULL REFERENCES users,action text NOT NULL,reason text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
