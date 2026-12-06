create table if not exists print_requests (
  id uuid primary key,
  customer_id text not null,
  product text not null check (product in ('Custom boxes','Paper bags')),
  quantity integer not null check (quantity between 1 and 1000000),
  purpose text not null,
  dimensions text not null,
  material text not null,
  printing text not null,
  deadline date,
  created_at timestamptz not null default now()
);
create table if not exists quotes (
  id uuid primary key,
  request_id uuid not null references print_requests(id),
  staff_id text not null,
  price_pkr integer not null check (price_pkr > 0),
  terms text not null,
  expires_on date not null,
  revision integer not null,
  created_at timestamptz not null default now(),
  unique (request_id, revision)
);
create table if not exists orders (
  id uuid primary key,
  request_id uuid not null unique references print_requests(id),
  quote_id uuid not null unique references quotes(id),
  status text not null check (status in ('Confirmed','In production','Ready','Completed')),
  created_at timestamptz not null default now()
);
create table if not exists order_events (
  id uuid primary key,
  order_id uuid not null references orders(id),
  actor_id text not null,
  status text not null check (status in ('Confirmed','In production','Ready','Completed')),
  created_at timestamptz not null default now()
);
alter table print_requests enable row level security;
alter table quotes enable row level security;
alter table orders enable row level security;
alter table order_events enable row level security;
create table if not exists artwork (
  id uuid primary key,
  request_id uuid not null references print_requests(id),
  mime text not null,
  object_path text not null unique,
  local_data bytea,
  created_at timestamptz not null default now()
);
alter table artwork enable row level security;
create table if not exists staff_notes (
  id uuid primary key,
  request_id uuid not null references print_requests(id),
  author_id text not null,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists staff_notes_request_at on staff_notes (request_id, created_at);
alter table staff_notes enable row level security;

create table if not exists intake_drafts (
  customer_id text primary key,
  messages jsonb not null default '[]',
  brief jsonb not null default '{}',
  revision integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table intake_drafts enable row level security;

create table if not exists request_conversations (
  request_id uuid primary key references print_requests(id),
  intake_messages jsonb not null default '[]'
);
alter table request_conversations enable row level security;

create table if not exists request_messages (
  id uuid primary key,
  request_id uuid not null references print_requests(id),
  author_role text not null check (author_role in ('customer','staff')),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists request_messages_order on request_messages (request_id, created_at, id);
alter table request_messages enable row level security;

alter table artwork add column if not exists kind text not null default 'customer' check (kind in ('customer','proof'));
create table if not exists proof_reviews (
  artwork_id uuid primary key references artwork(id),
  customer_id text not null,
  decision text not null check (decision in ('approved','changes_requested')),
  comment text not null default '',
  created_at timestamptz not null default now()
);
alter table proof_reviews enable row level security;

create table if not exists quote_notifications (
  quote_id uuid primary key references quotes(id),
  status text not null check (status in ('sending','sent','failed')),
  updated_at timestamptz not null default now()
);
alter table quote_notifications enable row level security;

create table if not exists whatsapp_messages (
  provider_id text primary key,
  phone text not null,
  body text not null,
  direction text not null check (direction in ('inbound','outbound')),
  created_at timestamptz not null default now()
);
create index if not exists whatsapp_messages_phone_at on whatsapp_messages (phone, created_at);
alter table whatsapp_messages enable row level security;

create table if not exists shop_rates (
  product text primary key check (product in ('Custom boxes','Paper bags')),
  unit_paisa integer not null check (unit_paisa between 1 and 10000000),
  setup_pkr integer not null check (setup_pkr between 0 and 10000000),
  minimum_quantity integer not null check (minimum_quantity between 1 and 1000000),
  updated_at timestamptz not null default now()
);
alter table shop_rates enable row level security;

create table if not exists ai_usage (
  customer_id text primary key,
  window_start timestamptz not null,
  count integer not null check (count between 1 and 4)
);
alter table ai_usage enable row level security;
