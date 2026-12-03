-- Existing approved managers keep their access. New staff require an explicit role.
alter table public.griff_admin_emails rename to griff_staff_access;
alter table public.griff_staff_access add column role text not null default 'gerencia'
    check (role in ('gerencia', 'caixa', 'estoque'));
alter table public.griff_staff_access alter column role drop default;
alter table public.griff_staff_access enable row level security;
revoke all on public.griff_staff_access from public, anon, authenticated;
grant select, insert, update, delete on public.griff_staff_access to service_role;

-- Older Edge deployments know only the original allowlist. While migrating or
-- rolling back, those versions must only recognize full-access managers.
create view public.griff_admin_emails with (security_invoker = true) as
    select email, created_at from public.griff_staff_access where role = 'gerencia';
revoke all on public.griff_admin_emails from public, anon, authenticated, service_role;
grant select on public.griff_admin_emails to service_role;
