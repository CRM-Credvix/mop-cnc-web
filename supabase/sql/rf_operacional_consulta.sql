-- Reconquista Fácil: disponibilizar consulta para o Operacional,
-- preservando publicação exclusiva do CRM e autenticação Supabase.
-- Idempotente; não concede administração GitHub ou Supabase.
insert into public.rf_acessos(usuario,email,publicar)
select u.id,lower(u.email),false
from auth.users u
where lower(u.email)='operacional@credvix.com'
  and u.email_confirmed_at is not null
  and u.deleted_at is null
  and (u.banned_until is null or u.banned_until <= now())
on conflict (usuario) do update
  set publicar=false;
