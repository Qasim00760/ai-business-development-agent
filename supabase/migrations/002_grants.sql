-- Supabase no longer gives the API access to new tables by default.
-- This lets the server (secret key, service_role) read and write the app tables.
-- The browser never talks to the database, so anon and authenticated get nothing.
grant usage on schema public to service_role;
grant select, insert, update, delete on table
  public.campaigns,
  public.leads,
  public.messages,
  public.meetings,
  public.events,
  public.app_state
to service_role;
grant usage, select on all sequences in schema public to service_role;
