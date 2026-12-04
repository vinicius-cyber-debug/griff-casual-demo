-- Expose only the Auth information needed to manage people already on this store's team.
-- The view owner reads auth.users. The service role needs no new privilege on Auth.
create schema if not exists griff_private;
revoke all on schema griff_private from public, anon, authenticated;
grant usage on schema griff_private to service_role;

create view griff_private.staff_identities with (security_barrier = true) as
  select s.email, u.id as user_id, u.email_confirmed_at is not null as confirmed
    from public.griff_staff_access s
    join auth.users u on lower(u.email) = s.email;
revoke all on griff_private.staff_identities from public, anon, authenticated, service_role;
grant select on griff_private.staff_identities to service_role;

create function public.griff_manage_staff(
  p_actor_id uuid,
  p_action text,
  p_email text default null,
  p_role text default null,
  p_expected_role text default null
) returns jsonb
language plpgsql volatile security invoker set search_path = pg_catalog, pg_temp
as $$
declare
  actor_email text;
  target_email text := lower(btrim(p_email));
  stored_role text;
  members jsonb;
begin
  if p_action is null or p_action not in ('list','create','role','revoke','invite') then
    raise exception using errcode = '22023', message = 'Ação de equipe inválida.';
  end if;

  -- A change of manager and a change requested by that manager must run in order.
  -- The lock also covers modifications made by the existing operational SQL tools.
  if p_action in ('list','invite') then
    lock table public.griff_staff_access in share mode;
  else
    lock table public.griff_staff_access in share row exclusive mode;
  end if;

  select s.email into actor_email
    from public.griff_staff_access s
    join griff_private.staff_identities i on i.email = s.email
   where i.user_id = p_actor_id and i.confirmed and s.role = 'gerencia'
   for share of s;
  if actor_email is null then
    raise exception using errcode = '42501', message = 'A gestão da equipe exige uma conta de gerência.';
  end if;

  if p_action <> 'list' then
    if target_email is null or target_email = '' then
      raise exception using errcode = '22023', message = 'Informe o e-mail da equipe.';
    end if;
    if p_action = 'create' and (octet_length(target_email) > 254 or
        target_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$') then
      raise exception using errcode = '22023', message = 'Informe um e-mail válido.';
    end if;
    if p_action in ('create','role') and (p_role is null or p_role not in ('gerencia','caixa','estoque')) then
      raise exception using errcode = '22023', message = 'Selecione um perfil da equipe.';
    end if;
    -- Only a different, currently confirmed manager can remove or demote someone.
    -- Thus the last active manager is always protected, including simultaneous requests.
    if p_action in ('role','revoke') and target_email = actor_email then
      raise exception using errcode = '42501', message = 'Outra pessoa da gerência deve alterar seu acesso.';
    end if;

    select s.role into stored_role from public.griff_staff_access s where s.email = target_email;
    if p_action = 'create' then
      if stored_role is not null then
        raise exception using errcode = '23505', message = 'Este e-mail já faz parte da equipe.';
      end if;
      insert into public.griff_staff_access (email,role) values (target_email,p_role);
    else
      if stored_role is null or
         ((p_action in ('role','revoke') or p_expected_role is not null) and
          stored_role is distinct from p_expected_role) then
        raise exception using errcode = '40001', message = 'O acesso mudou. Atualize a equipe antes de continuar.';
      end if;
      if p_action = 'role' then
        update public.griff_staff_access set role = p_role where email = target_email;
      elsif p_action = 'revoke' then
        delete from public.griff_staff_access where email = target_email;
        return jsonb_build_object('email',target_email,'role',stored_role,'status','revoked');
      end if;
    end if;
  end if;

  -- Some Auth providers can share an e-mail; return one membership per address.
  select coalesce(jsonb_agg(to_jsonb(m) order by m.email),'[]'::jsonb) into members
    from (
      select s.email, s.role,
             case when bool_or(i.confirmed) then 'active'
                  when count(i.user_id) > 0 then 'pending'
                  else 'unregistered' end as status
        from public.griff_staff_access s
        left join griff_private.staff_identities i on i.email = s.email
       where p_action = 'list' or s.email = target_email
       group by s.email,s.role
    ) m;
  if p_action = 'list' then
    return jsonb_build_object('members',members);
  end if;
  return members -> 0;
end;
$$;

revoke all on function public.griff_manage_staff(uuid,text,text,text,text) from public, anon, authenticated, service_role;
grant execute on function public.griff_manage_staff(uuid,text,text,text,text) to service_role;
