-- Certify: organisations issue signed certificates; people hold them; anyone verifies them.
-- Plain PostgreSQL 15+. Applied by `npm run db -- migrate` (and by `npm run dev`).

-- People. One account per person; they can sign in with any of their verified emails.
create table person (
  id             bigint generated always as identity primary key,
  name           text not null check (length(name) between 1 and 120),
  handle         text unique check (handle ~ '^[a-z0-9](-?[a-z0-9])*$' and length(handle) between 3 and 40),
  headline       text check (length(headline) <= 160),
  profile_public boolean not null default false,
  platform_admin boolean not null default false,
  created_at     timestamptz not null default now()
);

create table person_email (
  email      text primary key check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254),
  person_id  bigint not null references person on delete cascade,
  is_primary boolean not null default false,
  added_at   timestamptz not null default now()
);
create index on person_email (person_id);
create unique index person_email_one_primary on person_email (person_id) where is_primary;

-- One-time sign-in codes. Only an HMAC of the code is kept. person_id is set when a signed-in person adds an email.
create table login_code (
  id         bigint generated always as identity primary key,
  email      text not null,
  code_hash  text not null,
  person_id  bigint references person on delete cascade,
  attempts   int not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz
);
create index on login_code (email, created_at desc);

-- Sessions live here, so signing out (or "sign out everywhere") ends them at once.
create table session (
  token_hash   text primary key,
  person_id    bigint not null references person on delete cascade,
  via          text not null check (via in ('code', 'sso', 'sample')),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  user_agent   text
);
create index on session (person_id);

-- Rate limits shared by every app server: one row per attempt, deleted after two days.
create table rate_event (
  key text not null,
  at  timestamptz not null default now()
);
create index on rate_event (key, at);

-- Organisations of any kind. A department or club sits under its parent; the parent's admins manage it too.
create table organisation (
  id                 bigint generated always as identity primary key,
  slug               text not null unique check (slug ~ '^[a-z0-9](-?[a-z0-9])*$' and length(slug) between 2 and 60),
  name               text not null check (length(name) between 2 and 160),
  kind               text not null check (kind in ('Company', 'College or university', 'School', 'Department', 'Club or society', 'Training provider', 'Non-profit', 'Government', 'Event', 'Other')),
  parent_id          bigint references organisation on delete restrict check (parent_id <> id),
  description        text check (length(description) <= 2000),
  website            text check (website ~ '^https://[^\s]+$' and length(website) <= 300),
  logo               text check (logo ~ '^data:image/(png|jpeg|webp);base64,' and length(logo) <= 400000),
  domain             text check (domain ~ '^([a-z0-9](-?[a-z0-9])*\.)+[a-z]{2,}$' and length(domain) <= 253),
  domain_token       text,
  domain_verified_at timestamptz,
  domain_checked_at  timestamptz,
  status             text not null default 'active' check (status in ('active', 'closed', 'suspended')),
  status_note        text,
  created_at         timestamptz not null default now(),
  check (domain is not null or domain_verified_at is null)
);
create index on organisation (parent_id);

-- In rising order, so "order by role desc" puts admins first.
create type member_role as enum ('viewer', 'issuer', 'admin');

create table membership (
  org_id      bigint not null references organisation on delete cascade,
  person_id   bigint not null references person on delete cascade,
  role        member_role not null,
  -- Set by the member alone: their name and title may be printed on certificates.
  can_sign    boolean not null default false,
  sign_title  text check (length(sign_title) <= 100),
  added_at    timestamptz not null default now(),
  primary key (org_id, person_id),
  check (not can_sign or sign_title is not null)
);
create index on membership (person_id);

-- An invitation to an email that may not have an account yet. Accepting turns it into a membership.
create table invite (
  org_id     bigint not null references organisation on delete cascade,
  email      text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role       member_role not null,
  invited_by bigint references person on delete set null,
  created_at timestamptz not null default now(),
  primary key (org_id, email)
);
create index on invite (email);

-- Ed25519 signing keys. The private key is encrypted with the server's MASTER_KEY (AES-256-GCM).
-- Retired keys still verify what they signed; a revoked key (leaked) makes everything it signed invalid.
create table org_key (
  id              bigint generated always as identity primary key,
  org_id          bigint not null references organisation on delete cascade,
  public_key      bytea not null check (length(public_key) = 32),
  private_key_enc bytea not null,
  master_fp       text not null,
  status          text not null default 'active' check (status in ('active', 'retired', 'revoked')),
  status_reason   text,
  created_at      timestamptz not null default now(),
  retired_at      timestamptz
);
create unique index org_key_one_active on org_key (org_id) where status = 'active';

create table template (
  id              bigint generated always as identity primary key,
  org_id          bigint not null references organisation on delete cascade,
  name            text not null check (length(name) between 2 and 120),
  title           text not null check (length(title) between 2 and 160),
  body            text not null check (length(body) <= 2000),
  -- [{ "key": "course", "label": "Course", "required": true }]
  fields          jsonb not null default '[]' check (jsonb_typeof(fields) = 'array' and jsonb_array_length(fields) <= 10),
  accent          text not null default '#4338ca' check (accent ~ '^#[0-9a-f]{6}$'),
  validity_months int check (validity_months between 1 and 600),
  archived        boolean not null default false,
  version         int not null default 1,
  updated_at      timestamptz not null default now()
);
create unique index template_name_key on template (org_id, lower(name));

create table template_signatory (
  template_id bigint not null references template on delete cascade,
  org_id      bigint not null,
  person_id   bigint not null,
  position    int not null check (position between 1 and 3),
  primary key (template_id, person_id),
  unique (template_id, position),
  foreign key (org_id, person_id) references membership on delete cascade
);
create index on template_signatory (org_id, person_id);

-- An issued certificate. payload is exactly what was signed (canonical JSON), so editing a template never changes it.
create table credential (
  id             text primary key check (id ~ '^[0-9a-hjkmnp-tv-z]{12}$'),
  org_id         bigint not null references organisation on delete restrict,
  template_id    bigint not null references template on delete restrict,
  key_id         bigint not null references org_key on delete restrict,
  recipient_name text not null check (length(recipient_name) between 1 and 120),
  recipient_email text not null check (recipient_email = lower(recipient_email)),
  email_salt     text not null,
  payload        jsonb not null,
  signature      text not null,
  issued_at      timestamptz not null default now(),
  expires_on     date,
  issued_by      bigint references person on delete set null,
  batch_id       text,
  visibility     text not null default 'link' check (visibility in ('profile', 'link', 'private')),
  revoked_at     timestamptz,
  revoked_reason text check (length(revoked_reason) <= 300),
  revoked_by     bigint references person on delete set null,
  replaced_by    text references credential on delete set null,
  check ((revoked_at is null) = (revoked_reason is null))
);
create index on credential (org_id, issued_at desc);
create index on credential (recipient_email);
create index on credential (template_id);

-- Emails waiting to be sent, and what was sent in the last 30 days. Sign-in codes are never kept here.
create table email_outbox (
  id         bigint generated always as identity primary key,
  to_email   text not null,
  subject    text not null,
  body       text not null,
  created_at timestamptz not null default now(),
  sent_at    timestamptz,
  attempts   int not null default 0,
  try_after  timestamptz not null default now(),
  last_error text
);
create index email_outbox_pending on email_outbox (try_after) where sent_at is null;

create table audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor_id    bigint references person on delete set null,
  actor_email text,
  org_id      bigint references organisation on delete cascade,
  action      text not null,
  entity      text not null,
  entity_id   text,
  before      jsonb,
  after       jsonb
);
create index on audit_log (org_id, at desc);
