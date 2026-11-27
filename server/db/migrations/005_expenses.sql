CREATE TABLE expenses (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), block_id uuid NOT NULL REFERENCES blocks,
 created_by uuid NOT NULL REFERENCES users, source_shopping_item_id uuid UNIQUE,
 source_hash text, current_revision integer NOT NULL DEFAULT 1,
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','voided')),
 version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(source_shopping_item_id,block_id) REFERENCES shopping_items(id,block_id),
 UNIQUE(id,block_id)
);
CREATE TABLE expense_revisions (
 expense_id uuid NOT NULL REFERENCES expenses, revision_no integer NOT NULL, title text NOT NULL,
 amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 1 AND 100000000), currency text NOT NULL DEFAULT 'RUB' CHECK(currency='RUB'),
 category text NOT NULL, expense_date date NOT NULL, payer_id uuid NOT NULL REFERENCES users,
 author_id uuid NOT NULL REFERENCES users, reason text, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(expense_id,revision_no)
);
CREATE TABLE expense_splits (
 expense_id uuid NOT NULL, revision_no integer NOT NULL, user_id uuid NOT NULL REFERENCES users,
 share_minor bigint NOT NULL CHECK(share_minor>=0),
 PRIMARY KEY(expense_id,revision_no,user_id),
 FOREIGN KEY(expense_id,revision_no) REFERENCES expense_revisions
);
CREATE TABLE ledger_entries (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, expense_id uuid NOT NULL, revision_no integer NOT NULL,
 debtor_id uuid NOT NULL REFERENCES users, creditor_id uuid NOT NULL REFERENCES users,
 amount_minor bigint NOT NULL CHECK(amount_minor<>0), kind text NOT NULL,
 actor_id uuid NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(debtor_id<>creditor_id), FOREIGN KEY(expense_id,revision_no) REFERENCES expense_revisions
);
CREATE INDEX ledger_debt ON ledger_entries(expense_id,debtor_id,creditor_id);
CREATE TABLE settlements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), expense_id uuid NOT NULL, block_id uuid NOT NULL,
 debtor_id uuid NOT NULL REFERENCES users, creditor_id uuid NOT NULL REFERENCES users,
 amount_minor bigint NOT NULL CHECK(amount_minor>0), requested_by uuid NOT NULL REFERENCES users,
 decided_by uuid REFERENCES users, status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','rejected','reversed')),
 reason text, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(expense_id,block_id) REFERENCES expenses(id,block_id),
 UNIQUE(id,block_id)
);
CREATE TABLE settlement_reversal_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), settlement_id uuid NOT NULL, block_id uuid NOT NULL,
 requested_by uuid NOT NULL REFERENCES users, decided_by uuid REFERENCES users,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','rejected')), reason text NOT NULL,
 FOREIGN KEY(settlement_id,block_id) REFERENCES settlements(id,block_id)
);
CREATE UNIQUE INDEX reversals_pending ON settlement_reversal_requests(settlement_id) WHERE status='pending';
CREATE TABLE financial_operations (
 actor_id uuid NOT NULL REFERENCES users, operation_id uuid NOT NULL, request_hash text NOT NULL,
 scope text NOT NULL, result_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(actor_id,operation_id)
);
CREATE TABLE financial_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, expense_id uuid NOT NULL REFERENCES expenses,
 actor_id uuid NOT NULL REFERENCES users, action text NOT NULL, reason text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX expenses_block ON expenses(block_id,created_at DESC);
