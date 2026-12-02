-- RPC interna usada exclusivamente pela Edge Function cadastro-dna-detalhe.
-- Retorna o payload cifrado somente quando pedido e solicitante coincidem.
-- EXECUTE deve permanecer restrito ao service_role.

create or replace function public.dna_cadastro_detalhe_payload(
  p_solicitacao uuid,
  p_solicitante uuid
)
returns table (
  cifra_base64 text,
  lojas text[],
  perfil text,
  subperfil text,
  status text,
  etapa text,
  motivo_publico text,
  criado_em timestamptz,
  atualizado_em timestamptz
)
language sql
security invoker
set search_path = ''
as $$
  select
    p.cifra_base64,
    s.lojas,
    s.perfil,
    s.subperfil,
    s.status,
    s.etapa,
    s.motivo_publico,
    s.criado_em,
    s.atualizado_em
  from public.dna_cadastro_solicitacoes s
  join dna_cadastro_private.dna_cadastro_payloads p
    on p.solicitacao_id = s.id
  where s.id = p_solicitacao
    and s.solicitante_id = p_solicitante
  limit 1
$$;

revoke all on function public.dna_cadastro_detalhe_payload(uuid,uuid) from public;
revoke all on function public.dna_cadastro_detalhe_payload(uuid,uuid) from anon;
revoke all on function public.dna_cadastro_detalhe_payload(uuid,uuid) from authenticated;
grant execute on function public.dna_cadastro_detalhe_payload(uuid,uuid) to service_role;
