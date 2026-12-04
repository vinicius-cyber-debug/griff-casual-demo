-- Run against a disposable local Supabase database with all migrations applied.
begin;
set local plpgsql.check_asserts = on;

insert into auth.users (id,email,email_confirmed_at) values
  ('cee7bcac-cfbd-43f0-b43a-d9fe57000001','gerente.a@equipe-teste.invalid',now()),
  ('cee7bcac-cfbd-43f0-b43a-d9fe57000002','gerente.b@equipe-teste.invalid',now()),
  ('cee7bcac-cfbd-43f0-b43a-d9fe57000003','pendente@equipe-teste.invalid',null);
insert into public.griff_staff_access(email,role) values ('gerente.a@equipe-teste.invalid','gerencia');

set local role service_role;
do $test$
declare
  a constant uuid := 'cee7bcac-cfbd-43f0-b43a-d9fe57000001';
  b constant uuid := 'cee7bcac-cfbd-43f0-b43a-d9fe57000002';
  pendente constant uuid := 'cee7bcac-cfbd-43f0-b43a-d9fe57000003';
  novo constant text := 'novo@equipe-teste.invalid';
  member jsonb;
begin
  assert not has_function_privilege('anon','public.griff_manage_staff(uuid,text,text,text,text)','execute');
  assert not has_function_privilege('authenticated','public.griff_manage_staff(uuid,text,text,text,text)','execute');
  assert not has_table_privilege('authenticated','public.griff_staff_access','select');
  member := public.griff_manage_staff(a,'create',upper(novo),'estoque');
  assert member = jsonb_build_object('email',novo,'role','estoque','status','unregistered');
  assert public.griff_manage_staff(a,'invite',novo,null,'estoque') = member;
  begin
    perform public.griff_manage_staff(a,'create',novo,'gerencia');
    raise exception 'A duplicate membership must not change the assigned role';
  exception when unique_violation then null;
  end;
  begin
    perform public.griff_manage_staff(a,'role',novo,'gerencia','caixa');
    raise exception 'A stale expected role must conflict';
  exception when serialization_failure then null;
  end;
  assert public.griff_manage_staff(a,'role',novo,'caixa','estoque')->>'role' = 'caixa';
  assert public.griff_manage_staff(a,'create','pendente@equipe-teste.invalid','gerencia')->>'status' = 'pending';
  begin
    perform public.griff_manage_staff(pendente,'list');
    raise exception 'An unconfirmed Auth account must not manage the team';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.griff_manage_staff(a,'revoke','gerente.a@equipe-teste.invalid',null,'gerencia');
    raise exception 'A manager must not remove their own access';
  exception when insufficient_privilege then null;
  end;
  assert public.griff_manage_staff(a,'create','gerente.b@equipe-teste.invalid','gerencia')->>'status' = 'active';
  perform public.griff_manage_staff(b,'role','gerente.a@equipe-teste.invalid','caixa','gerencia');
  begin
    perform public.griff_manage_staff(a,'revoke','gerente.b@equipe-teste.invalid',null,'gerencia');
    raise exception 'A demoted manager must not be able to revoke the remaining manager';
  exception when insufficient_privilege then null;
  end;
  assert public.griff_manage_staff(b,'revoke',novo,null,'caixa')->>'status' = 'revoked';
  assert not exists (select 1 from jsonb_array_elements(public.griff_manage_staff(b,'list')->'members') m
                      where m->>'email' = novo);
end;
$test$;

rollback;
