-- Preserve legacy data while removing unused public access.
do $legacy$ begin
  if to_regclass('public.agendamentos') is not null then
    execute 'alter table public.agendamentos enable row level security';
    execute 'revoke all on table public.agendamentos from anon, authenticated';
  end if;
  if to_regprocedure('public.set_updated_at()') is not null then
    execute 'alter function public.set_updated_at() set search_path = ' || quote_literal('');
  end if;
end $legacy$;
