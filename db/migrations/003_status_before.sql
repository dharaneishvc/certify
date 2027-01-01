-- What an organisation was (active or closed) before the platform suspended it, so restoring puts it back.
alter table organisation add column if not exists status_before text check (status_before in ('active', 'closed'));
