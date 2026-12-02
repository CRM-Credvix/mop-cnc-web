-- Revoga permissões de escrita do rh@credvix.com no Cadastro DNA.
-- Mantém apenas acesso de leitura às próprias solicitações/eventos.

update public.dna_cadastro_piloto
set solicitante_adicional = null,
    atualizado_em = now()
where chave = 'piloto'
  and solicitante_adicional = (
    select id from auth.users where lower(email) = 'rh@credvix.com' limit 1
  );

alter policy dna_cadastro_conexao_insert
on public.dna_cadastro_conexao_testes
with check (
  solicitante_id = (select auth.uid())
  and lower(coalesce((select auth.jwt()->>'email'), '')) = 'crm@credvix.com'
  and tipo = 'ping'
  and status = 'pendente'
  and etapa = 'aguardando_robo'
  and recebido_em is null
);

alter policy mop_franquias_guard
on public.franquias_mop
using (
  codigo in (select mop_private.lojas_permitidas())
  or (
    ativo = true
    and (select auth.uid()) = '6dd1cbe4-4713-4aa3-9cfb-a8a814f44e6d'::uuid
  )
);

alter policy mop_franquias_select
on public.franquias_mop
using (
  codigo in (select mop_private.lojas_permitidas())
);
