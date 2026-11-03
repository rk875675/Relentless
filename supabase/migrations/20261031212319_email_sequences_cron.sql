-- Email sequences: call the sender every 15 minutes, offset from the jobs
-- that run on the hour. While email_sequence_settings.sending_enabled is
-- false the function returns straight away and logs nothing.
-- Reads the Vault secret email_sequences_cron_secret (see Relentless/email/README.md).

select cron.schedule(
  'email-sequences',
  '7,22,37,52 * * * *',
  $cron$
  select net.http_post(
    url := 'https://tnetahaviblrrjixzvbd.supabase.co/functions/v1/email-sequences',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'email_sequences_cron_secret')
    ),
    body := '{"mode":"run"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $cron$
);
