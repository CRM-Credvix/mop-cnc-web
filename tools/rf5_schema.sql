-- RF5: estrutura aplicada; sem dados de clientes.\ncreate table public.rf_metadados (
  objeto text primary key check (objeto ~ '^rf_[0-9a-f]{20}_[0-9]{6,7}_[0-9]{3}_[0-9]{4}-[0-9]{2}-[0-9]{2}_[an]_[a-f0-9]{64}[.]zip$'),
  ade text not null check (ade ~ '^[0-9]{1,15}$' and right(lpad(ade,3,'0'),3)=split_part(objeto,'_',4)),
  nome text,
  cpf text,
  situacao text not null default 'pendente' check (situacao in ('pendente','validado','revisao')),
  motivo text check (motivo in ('identidade_validada','aguardando_conferencia','identidade_divergente','documento_inconclusivo','integridade_falhou')),
  atualizado_em timestamptz not null default now(),
  check ((situacao='validado' and nome is not null and length(btrim(nome)) between 3 and 200 and cpf ~ '^[0-9]{11}$' and cpf is not null and motivo='identidade_validada') or (situacao in ('pendente','revisao') and nome is null and cpf is null))
);
alter table public.rf_metadados enable row level security;
revoke all on public.rf_metadados from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.rf_metadados to authenticated;
create policy rf_metadados_leitura on public.rf_metadados for select to authenticated
 using ((select exists(select 1 from public.rf_acessos a where a.usuario=(select auth.uid()) and a.email=lower((select auth.jwt()->>'email')))));
create policy rf_metadados_admin_insert on public.rf_metadados for insert to authenticated
 with check ((select exists(select 1 from public.rf_acessos a where a.usuario=(select auth.uid()) and a.email='crm@credvix.com' and a.email=lower((select auth.jwt()->>'email')) and a.publicar)));
create policy rf_metadados_admin_update on public.rf_metadados for update to authenticated
 using ((select exists(select 1 from public.rf_acessos a where a.usuario=(select auth.uid()) and a.email='crm@credvix.com' and a.email=lower((select auth.jwt()->>'email')) and a.publicar)))
 with check ((select exists(select 1 from public.rf_acessos a where a.usuario=(select auth.uid()) and a.email='crm@credvix.com' and a.email=lower((select auth.jwt()->>'email')) and a.publicar)));
create policy rf_metadados_admin_delete on public.rf_metadados for delete to authenticated
 using ((select exists(select 1 from public.rf_acessos a where a.usuario=(select auth.uid()) and a.email='crm@credvix.com' and a.email=lower((select auth.jwt()->>'email')) and a.publicar)));
comment on table public.rf_metadados is 'RF5: metadados de arquivos privados por nome imutável com SHA-256; identidade apenas após validação.';

alter table public.rf_metadados drop constraint rf_metadados_check, add constraint rf_metadados_ade_suffix check (ade ~ '^[0-9]{1,15}$' and right('000'||ade,3)=split_part(objeto,'_',4)), alter column motivo set not null;
alter table public.rf_metadados add constraint rf_metadados_cpf_dv check (cpf is null or (cpf ~ '^[0-9]{11}$' and cpf<>repeat(left(cpf,1),11) and ((substring(cpf,1,1)::int*10+substring(cpf,2,1)::int*9+substring(cpf,3,1)::int*8+substring(cpf,4,1)::int*7+substring(cpf,5,1)::int*6+substring(cpf,6,1)::int*5+substring(cpf,7,1)::int*4+substring(cpf,8,1)::int*3+substring(cpf,9,1)::int*2)*10%11%10=substring(cpf,10,1)::int) and ((substring(cpf,1,1)::int*11+substring(cpf,2,1)::int*10+substring(cpf,3,1)::int*9+substring(cpf,4,1)::int*8+substring(cpf,5,1)::int*7+substring(cpf,6,1)::int*6+substring(cpf,7,1)::int*5+substring(cpf,8,1)::int*4+substring(cpf,9,1)::int*3+substring(cpf,10,1)::int*2)*10%11%10=substring(cpf,11,1)::int))), add constraint rf_metadados_motivo_estado check ((situacao='validado' and motivo='identidade_validada') or (situacao='pendente' and motivo='aguardando_conferencia') or (situacao='revisao' and motivo in ('identidade_divergente','documento_inconclusivo','integridade_falhou')));
create table public.rf_linhas_referencia (
 lote text not null check (lote ~ '^[0-9a-f]{20}$'),
 linha integer not null check (linha between 2 and 1048576),
 ade text not null check (ade ~ '^[0-9]{1,15}$'),
 data_promessa text not null check (data_promessa ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
 primary key(lote,linha),
 unique(lote,linha,ade,data_promessa)
);
alter table public.rf_linhas_referencia enable row level security;
revoke all on public.rf_linhas_referencia from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.rf_linhas_referencia to authenticated;
create policy rf_referencia_admin on public.rf_linhas_referencia for all to authenticated
 using ((select exists(select 1 from public.rf_acessos a where a.usuario=(select auth.uid()) and a.email='crm@credvix.com' and a.email=lower((select auth.jwt()->>'email')) and a.publicar)))
 with check ((select exists(select 1 from public.rf_acessos a where a.usuario=(select auth.uid()) and a.email='crm@credvix.com' and a.email=lower((select auth.jwt()->>'email')) and a.publicar)));
comment on table public.rf_linhas_referencia is 'RF5: associação linha, ADE e data da planilha com hash exato do lote; acesso administrativo.';

alter table public.rf_metadados add column lote text generated always as (split_part(objeto,'_',2)) stored, add column linha integer generated always as (split_part(objeto,'_',3)::integer) stored, add column data_promessa text generated always as (split_part(objeto,'_',5)) stored; alter table public.rf_metadados add constraint rf_metadados_referencia_fk foreign key (lote,linha,ade,data_promessa) references public.rf_linhas_referencia(lote,linha,ade,data_promessa) on update restrict on delete restrict; create index rf_metadados_referencia_idx on public.rf_metadados(lote,linha,ade,data_promessa);