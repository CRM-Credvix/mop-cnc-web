-- RH: consulta completa do módulo Cadastro de Colaboradores, sem escrita.
-- O RH visualiza solicitações, eventos, testes e comprovantes.
-- Criar/repetir/cancelar cadastro continua bloqueado pelas Edge Functions e pela interface.

alter policy dna_cadastro_ver_proprias
on public.dna_cadastro_solicitacoes
using (
  solicitante_id = (select auth.uid())
  or lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'rh@credvix.com'
);

alter policy dna_cadastro_eventos_ver_proprios
on public.dna_cadastro_eventos
using (
  lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'rh@credvix.com'
  or exists (
    select 1
    from public.dna_cadastro_solicitacoes s
    where s.id = dna_cadastro_eventos.solicitacao_id
      and s.solicitante_id = (select auth.uid())
  )
);

alter policy dna_cadastro_conexao_select
on public.dna_cadastro_conexao_testes
using (
  lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'rh@credvix.com'
  or (
    solicitante_id = (select auth.uid())
    and lower(coalesce(((select auth.jwt()) ->> 'email'), '')) = 'crm@credvix.com'
  )
);

create or replace function public.dna_cadastro_ler_comprovante(
  p_id uuid,
  p_solicitante uuid,
  p_visualizar boolean default false
)
returns table(disponivel boolean, cifra_base64 text, criado_em timestamptz)
language plpgsql
set search_path to ''
as $function$
begin
  if p_id is null or p_solicitante is null then return; end if;

  if not exists(
    select 1
    from public.dna_cadastro_solicitacoes s
    where s.id=p_id
      and s.solicitante_id=p_solicitante
  ) then return; end if;

  if p_visualizar and exists(
    select 1
    from public.dna_cadastro_solicitacoes s
    join dna_cadastro_private.dna_cadastro_comprovantes c
      on c.solicitacao_id=s.id
    where s.id=p_id
      and s.solicitante_id=p_solicitante
      and s.status='ativo'
      and exists(
        select 1
        from dna_cadastro_private.dna_recibo_rc9 r
        where r.id=s.id
          and r.token_hash=c.token_hash
          and r.status='ativo'
      )
  ) then
    insert into public.dna_cadastro_eventos(solicitacao_id,tipo,detalhe_publico)
    values(p_id,'comprovante_visualizado','Comprovante disponibilizado a usuário autenticado e autorizado.');
  end if;

  return query
  select
    (c.solicitacao_id is not null),
    case when p_visualizar then c.cifra_base64 else null::text end,
    c.criado_em
  from public.dna_cadastro_solicitacoes s
  left join dna_cadastro_private.dna_cadastro_comprovantes c
    on c.solicitacao_id=s.id
   and s.status='ativo'
   and exists(
     select 1
     from dna_cadastro_private.dna_recibo_rc9 r
     where r.id=s.id
       and r.token_hash=c.token_hash
       and r.status='ativo'
   )
  where s.id=p_id
    and s.solicitante_id=p_solicitante;
end
$function$;
