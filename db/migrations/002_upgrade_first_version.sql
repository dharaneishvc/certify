-- Brings a database made with the first version of 001_schema.sql (before 29 Dec 2026) up to date. Does nothing on a newer one.
do $$ begin
  if to_regtype('member_role') is not null then return; end if;

  create type member_role as enum ('viewer', 'issuer', 'admin');
  alter table membership drop constraint membership_role_check, alter column role type member_role using role::member_role;
  alter table invite drop constraint invite_role_check, alter column role type member_role using role::member_role;

  alter table credential drop column hash, alter column template_id set not null, drop constraint credential_template_id_fkey,
    add constraint credential_template_id_fkey foreign key (template_id) references template on delete restrict;

  alter table email_outbox add column try_after timestamptz not null default now();
  drop index email_outbox_pending;
  create index email_outbox_pending on email_outbox (try_after) where sent_at is null;
  delete from email_outbox where subject ~ '^\d{6} is your '; -- sign-in codes are no longer kept

  drop index organisation_name_trgm, credential_name_trgm, audit_log_at_idx; -- no query could use them
end $$;
