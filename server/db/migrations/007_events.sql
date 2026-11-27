ALTER TABLE files ADD COLUMN purpose text NOT NULL DEFAULT 'avatar' CHECK(purpose IN ('avatar','event-cover'));
CREATE TABLE events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organizer_id uuid NOT NULL REFERENCES users,
 title text NOT NULL,description text NOT NULL,starts_at timestamptz NOT NULL,timezone text NOT NULL,venue text NOT NULL,
 cover_file_id uuid REFERENCES files,capacity integer CHECK(capacity BETWEEN 1 AND 1000),
 visibility text NOT NULL CHECK(visibility IN ('block','floor','dormitory','platform')),scope_id uuid,
 type text NOT NULL,version integer NOT NULL DEFAULT 1,cancelled_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((visibility='platform')=(scope_id IS NULL))
);
CREATE INDEX events_start ON events(starts_at,id);
CREATE VIEW event_access AS
SELECT e.id AS event_id,a.user_id FROM events e JOIN residence_access a ON
 (e.visibility='block' AND e.scope_id=a.block_id) OR
 (a.affiliated AND ((e.visibility='floor' AND e.scope_id=a.floor_id) OR (e.visibility='dormitory' AND e.scope_id=a.dormitory_id)))
UNION ALL
SELECT e.id,u.id FROM events e JOIN users u ON u.email_verified_at IS NOT NULL WHERE e.visibility='platform';
CREATE TABLE event_participants (
 event_id uuid NOT NULL REFERENCES events,user_id uuid NOT NULL REFERENCES users,
 status text NOT NULL CHECK(status IN ('joined','cancelled')),
 joined_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(event_id,user_id)
);
CREATE TABLE event_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,event_id uuid NOT NULL REFERENCES events,
 actor_id uuid NOT NULL REFERENCES users,action text NOT NULL,prior jsonb,after jsonb,reason text,created_at timestamptz NOT NULL DEFAULT now()
);
