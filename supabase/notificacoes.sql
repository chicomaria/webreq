-- Push notifications (applied 2026-12-03 with Francisco's go-ahead).
-- Vault holds the VAPID key pair and the cron secret (values are not in this file); the function "notificar" reads them
-- through notif_segredos(), which only the service role can run. pg_cron calls the function at 17, 18, 22 and 23 UTC;
-- the function only acts at 18:00 and 23:00 Lisbon time, so summer and winter time both work.
create extension if not exists pg_cron;
create extension if not exists pg_net;
-- select vault.create_secret('<VAPID public key>', 'notif_vapid_publica');
-- select vault.create_secret('<VAPID private key>', 'notif_vapid_privada');
-- select vault.create_secret('<random secret>', 'notif_cron');
create or replace function public.notif_segredos() returns jsonb language sql security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(name, decrypted_secret), '{}'::jsonb) from vault.decrypted_secrets where name like 'notif\_%'
$$;
revoke all on function public.notif_segredos() from public, anon, authenticated;
grant execute on function public.notif_segredos() to service_role;
select cron.schedule('notificar-lembretes', '0 17,18,22,23 * * *', $$
  select net.http_post(
    url := 'https://amzvovfwbfxaubotcrot.supabase.co/functions/v1/notificar',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'notif_cron')),
    body := '{"tipo":"lembrete"}'::jsonb)
$$);
