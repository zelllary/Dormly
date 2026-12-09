CREATE TABLE universities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL,
  city text NOT NULL, UNIQUE(name,city)
);
CREATE TABLE dormitories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), university_id uuid NOT NULL REFERENCES universities(id),
  name text NOT NULL, timezone text NOT NULL, UNIQUE(university_id,name)
);
CREATE TABLE floors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), dormitory_id uuid NOT NULL REFERENCES dormitories(id),
  label text NOT NULL, UNIQUE(dormitory_id,label)
);

CREATE TABLE files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES users(id),
  content bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  university_id uuid REFERENCES universities(id), dormitory_id uuid REFERENCES dormitories(id),
  floor_label text, room_label text, about text NOT NULL DEFAULT '',
  interests text[] NOT NULL DEFAULT '{}', avatar_file_id uuid REFERENCES files(id),
  visibility jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), floor_id uuid NOT NULL REFERENCES floors(id),
  label text NOT NULL, label_key text NOT NULL, created_by uuid NOT NULL REFERENCES users(id),
  affiliation_status text NOT NULL DEFAULT 'pending' CHECK (affiliation_status IN ('pending','verified','rejected')),
  archived_at timestamptz
);
CREATE UNIQUE INDEX blocks_active_label ON blocks(floor_id,label_key) WHERE archived_at IS NULL;

CREATE TABLE block_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), block_id uuid NOT NULL REFERENCES blocks(id),
  user_id uuid NOT NULL REFERENCES users(id), role text NOT NULL CHECK (role IN ('member','admin')),
  joined_at timestamptz NOT NULL DEFAULT now(), left_at timestamptz, UNIQUE(id,block_id)
);
CREATE UNIQUE INDEX one_active_block ON block_memberships(user_id) WHERE left_at IS NULL;
CREATE INDEX active_block_members ON block_memberships(block_id) WHERE left_at IS NULL;

CREATE TABLE block_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), block_id uuid NOT NULL REFERENCES blocks(id),
  inviter_id uuid NOT NULL REFERENCES users(id), invitee_id uuid NOT NULL REFERENCES users(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','revoked','expired')),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days'
);
CREATE UNIQUE INDEX pending_invite ON block_invitations(block_id,invitee_id) WHERE status='pending';

CREATE TABLE block_join_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), block_id uuid NOT NULL REFERENCES blocks(id),
  user_id uuid NOT NULL REFERENCES users(id), status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected')),
  decided_by uuid REFERENCES users(id), decided_at timestamptz
);
CREATE UNIQUE INDEX pending_request ON block_join_requests(block_id,user_id) WHERE status='pending';

CREATE TABLE directory_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requester_id uuid NOT NULL REFERENCES users(id),
  kind text NOT NULL CHECK (kind IN ('university','dormitory','floor')), name text NOT NULL,
  parent_id uuid, city text, timezone text, status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected')),
  decided_by uuid REFERENCES users(id)
);
