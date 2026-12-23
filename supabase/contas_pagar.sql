-- Faturas por pagar (faturas/index.html). Só as contas cujo e-mail está em contas_donos, e confirmado, leem.
-- Ninguém escreve pela API: o botão Pago usa a função contas_marcar_pago; a rotina diária escreve com a chave de serviço.
-- O e-mail do dono NÃO fica neste ficheiro (o repositório é público): insere-se à mão em contas_donos.
create table if not exists public.contas_pagar (id text primary key, data jsonb not null, atualizado timestamptz not null default now());
create table if not exists public.contas_meta  (id text primary key, data jsonb not null, atualizado timestamptz not null default now());
create table if not exists public.contas_donos (email text primary key);

alter table public.contas_pagar enable row level security;  alter table public.contas_pagar force row level security;
alter table public.contas_meta  enable row level security;  alter table public.contas_meta  force row level security;
alter table public.contas_donos enable row level security;  alter table public.contas_donos force row level security;

revoke all on public.contas_pagar, public.contas_meta, public.contas_donos from anon, authenticated, public;
grant select on public.contas_pagar, public.contas_meta to authenticated;

create or replace function public.contas_e_dono() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u join public.contas_donos d on lower(d.email) = lower(u.email)
                 where u.id = auth.uid() and u.email_confirmed_at is not null);
$$;
revoke all on function public.contas_e_dono() from public, anon;
grant execute on function public.contas_e_dono() to authenticated;

drop policy if exists "so dono le" on public.contas_pagar;
create policy "so dono le" on public.contas_pagar for select to authenticated using (public.contas_e_dono());
drop policy if exists "so dono le" on public.contas_meta;
create policy "so dono le" on public.contas_meta for select to authenticated using (public.contas_e_dono());

create or replace function public.contas_marcar_pago(p_id text, p_pago boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  if not public.contas_e_dono() then raise exception 'sem acesso' using errcode = '42501'; end if;
  update public.contas_pagar set
    data = case when p_pago
      then (data || jsonb_build_object('estado','pago','pagoEm', to_char(now() at time zone 'Europe/Lisbon','YYYY-MM-DD"T"HH24:MI:SS'),'pagoPor','botao','etiquetaGmail',false)) - 'desmarcado'
      else data || jsonb_build_object('estado','aberto','pagoEm',null,'pagoPor',null,'etiquetaGmail',false,'desmarcado',true) end,
    atualizado = now()
  where id = p_id
  returning data into r;
  if r is null then raise exception 'fatura não encontrada'; end if;
  return r;
end $$;
revoke all on function public.contas_marcar_pago(text, boolean) from public, anon;
grant execute on function public.contas_marcar_pago(text, boolean) to authenticated;
