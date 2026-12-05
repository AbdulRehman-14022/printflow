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
