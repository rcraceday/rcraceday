-- When a household end_date moves into the past, enqueue an immediate membership_renewal run for that row.
-- Uses the same Vault secrets as scripts/schedule-nominations-open-cron.sql.
-- After deploy: supabase functions deploy process-nominations-open --no-verify-jwt

create or replace function public.invoke_membership_renewal_for_household(p_membership_id uuid)
returns bigint
language plpgsql
security definer
set search_path = public, extensions, vault
as $$
declare
  request_id bigint;
  project_url text;
  service_role_key text;
  anon_key text;
  cron_secret text;
  gateway_key text;
  headers jsonb;
begin
  if p_membership_id is null then
    return null;
  end if;

  select decrypted_secret into project_url
  from vault.decrypted_secrets
  where name = 'project_url'
  limit 1;

  select trim(decrypted_secret) into service_role_key
  from vault.decrypted_secrets
  where name = 'service_role_key'
  limit 1;

  select trim(decrypted_secret) into anon_key
  from vault.decrypted_secrets
  where name = 'anon_key'
  limit 1;

  select trim(decrypted_secret) into cron_secret
  from vault.decrypted_secrets
  where name = 'cron_secret'
  limit 1;

  gateway_key := coalesce(nullif(service_role_key, ''), nullif(anon_key, ''));

  if project_url is null or gateway_key is null then
    raise warning 'invoke_membership_renewal_for_household: missing project_url or gateway key';
    return null;
  end if;

  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'apikey', gateway_key,
    'Authorization', 'Bearer ' || gateway_key
  );

  if cron_secret is not null and length(cron_secret) > 0 then
    headers := headers || jsonb_build_object('x-cron-secret', cron_secret);
  end if;

  select net.http_post(
    url := rtrim(project_url, '/') || '/functions/v1/process-nominations-open',
    headers := headers,
    body := jsonb_build_object(
      'type', 'membership_renewal',
      'membershipId', p_membership_id::text
    )
  ) into request_id;

  return request_id;
end;
$$;

revoke all on function public.invoke_membership_renewal_for_household(uuid) from public;
grant execute on function public.invoke_membership_renewal_for_household(uuid) to postgres;

create or replace function public.trg_invoke_membership_renewal_on_expire()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.user_id is null then
    return new;
  end if;
  if new.is_life_member is true then
    return new;
  end if;
  if coalesce(new.membership_type, '') = 'non_member' then
    return new;
  end if;
  if new.end_date is null then
    return new;
  end if;
  if new.end_date is not distinct from old.end_date then
    return new;
  end if;
  if new.end_date < current_date then
    perform public.invoke_membership_renewal_for_household(new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists household_memberships_renewal_on_expire on public.household_memberships;
create trigger household_memberships_renewal_on_expire
  after update of end_date on public.household_memberships
  for each row
  execute function public.trg_invoke_membership_renewal_on_expire();