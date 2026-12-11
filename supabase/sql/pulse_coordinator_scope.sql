begin;
-- The raw PULSE memberships/RLS remain unchanged. Scoped readers never get raw-table access.
create or replace function pulse_private.project_coordinator_rows(p_rows jsonb,p_codes text[],p_start date,p_end date)
returns jsonb language sql stable security invoker set search_path='' as $$
with filtered as (
 select r.value as row, r.ordinality as ord
 from jsonb_array_elements(p_rows) with ordinality r
 where r.value->>0 in ('LOJA','CONSULTOR') and r.value->>1=any(p_codes)
), counts as (
 select count(*) filter(where row->>0='LOJA')::int as stores,
 count(*) filter(where row->>0='CONSULTOR')::int as consultants,
 coalesce(array_agg(row->>1 order by row->>1) filter(where row->>0='LOJA'),array[]::text[]) as observed,
 coalesce(jsonb_agg(row order by ord),'[]'::jsonb) as rows
 from filtered
), totals as (
 select jsonb_agg(coalesce((select sum((f.row->>i)::bigint) from filtered f where f.row->>0='LOJA'),0) order by i) as total
 from generate_series(4,9) i
)
select jsonb_build_object('stores',c.stores,'consultants',c.consultants,'observed',c.observed,'total',t.total,
 'rows',case when c.stores=0 then '[]'::jsonb else jsonb_build_array(
 jsonb_build_array('TOTAL_GERAL','','TOTAL DO ESCOPO','') || t.total || jsonb_build_array(to_char(p_start,'DD/MM/YYYY'),to_char(p_end,'DD/MM/YYYY'),'Soma das lojas autorizadas')) || c.rows end,
 'row_count',case when c.stores=0 then 0 else c.stores+c.consultants+1 end)
from counts c cross join totals t
$$;
revoke all on function pulse_private.project_coordinator_rows(jsonb,text[],date,date) from public,anon,authenticated;

create or replace function pulse_private.coordinator_panel(p_kind text,p_start date,p_end date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 v_uid uuid := auth.uid();
 v_codes text[];
 v_active text;
 v_anchor public.pulse_snapshots%rowtype;
 v_temp public.pulse_temporal_snapshots%rowtype;
 v_projection jsonb;
 v_missing text[];
 v_result jsonb;
begin
 if not exists(select 1 from auth.users u where u.id=v_uid and
   ((u.id='3d07c0ea-a569-4f45-924e-5dd8078404a5' and lower(u.email)='daiellysilva@credvix.com') or
    (u.id='3f1e3152-439d-4845-ab17-1fb097b499f6' and lower(u.email)='marielen@credvix.com') or
    (u.id='6367c9b6-4b74-4549-bd6f-451aaefd9470' and lower(u.email)='mfernanda@credvix.com'))
   and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
   and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())) then
   raise exception using errcode='42501',message='PULSE_ACESSO_NEGADO';
 end if;
 select coalesce(array_agg(distinct c order by c),array[]::text[]) into v_codes from mop_private.lojas_permitidas() c;
 if cardinality(v_codes)=0 then raise exception using errcode='42501',message='PULSE_SEM_LOJAS'; end if;
 if p_kind is null then
   if p_start is not null or p_end is not null then raise exception using errcode='22023',message='PERIODO_INVALIDO'; end if;
   select a.run_id into v_active from public.pulse_active a where a.singleton;
   select s.* into v_anchor from public.pulse_snapshots s where s.run_id=v_active and s.visible;
   if not found then return jsonb_build_object('scope',v_codes,'active',null,'snapshots','[]'::jsonb); end if;
   select coalesce(jsonb_agg(jsonb_build_object('run_id',h.run_id,'published_at',h.published_at,
     'start_date',h.start_date,'end_date',h.end_date,'row_count',q.d->'row_count','store_count',q.d->'stores',
     'consultant_count',q.d->'consultants','rows',q.d->'rows') order by h.published_at desc,h.run_id desc),'[]'::jsonb)
   into v_result from (
     select s.run_id,s.published_at,s.start_date,s.end_date,s.rows from public.pulse_snapshots s
     where s.visible and s.start_date=v_anchor.start_date and s.published_at<=v_anchor.published_at
     order by s.published_at desc,s.run_id desc limit 22
   ) h cross join lateral (select pulse_private.project_coordinator_rows(h.rows,v_codes,h.start_date,h.end_date) as d) q
   where (q.d->>'stores')::int>0;
   if not exists(select 1 from jsonb_array_elements(v_result) e where e->>'run_id'=v_active) then
     return jsonb_build_object('scope',v_codes,'active',null,'snapshots','[]'::jsonb);
   end if;
   return jsonb_build_object('scope',v_codes,'active',v_active,'snapshots',v_result);
 end if;
 if p_kind not in ('DAY','INTERVAL') or p_start is null or p_end is null or p_start>p_end
   or p_end>(now() at time zone 'America/Sao_Paulo')::date or p_end-p_start>30
   or (p_kind='DAY')<>(p_start=p_end) then raise exception using errcode='22023',message='PERIODO_INVALIDO'; end if;
 select t.* into v_temp from public.pulse_temporal_snapshots t
 where t.kind=p_kind and t.start_date=p_start and t.end_date=p_end
 order by t.observed_until desc,t.run_id desc limit 1;
 if not found then return jsonb_build_object('scope',v_codes,'temporal',null); end if;
 v_projection:=pulse_private.project_coordinator_rows(v_temp.payload->'rows',v_codes,p_start,p_end);
 if (v_projection->>'stores')::int=0 then return jsonb_build_object('scope',v_codes,'temporal',null); end if;
 select coalesce(array_agg(c order by c),array[]::text[]) into v_missing from unnest(v_codes) c
 where not (v_projection->'observed' ? c);
 return jsonb_build_object('scope',v_codes,'temporal',jsonb_build_object(
 'run_id',v_temp.run_id,'kind',v_temp.kind,'start_date',v_temp.start_date,'end_date',v_temp.end_date,'observed_until',v_temp.observed_until,
 'payload',jsonb_build_object('run_id',v_temp.run_id,'kind',v_temp.kind,'start_date',v_temp.start_date,'end_date',v_temp.end_date,
 'scope_size',cardinality(v_codes),'schema_version',1,'source','SCREEN_CRAB_DAILY','missing_store_codes',v_missing,
 'observed_store_codes',v_projection->'observed','stores',v_projection->'stores','consultants',v_projection->'consultants',
 'coverage_status',case when cardinality(v_missing)>0 then 'PARTIAL_SCOPE' else 'FULL_SCOPE' end,
 'rows',v_projection->'rows','row_count',v_projection->'row_count','total',v_projection->'total',
 'discrepancies',(select coalesce(jsonb_object_agg(k,true),'{}'::jsonb) from jsonb_object_keys(coalesce(v_temp.payload->'discrepancies','{}'::jsonb)) k where k=any(v_codes) and (v_projection->'observed' ? k))
 )));
end $$;
revoke all on function pulse_private.coordinator_panel(text,date,date) from public,anon,authenticated;
grant execute on function pulse_private.coordinator_panel(text,date,date) to authenticated;
create or replace function public.pulse_coordinator_panel(p_kind text default null,p_start date default null,p_end date default null)
returns jsonb language sql stable security invoker set search_path='' as $$
 select pulse_private.coordinator_panel(p_kind,p_start,p_end)
$$;
revoke all on function public.pulse_coordinator_panel(text,date,date) from public,anon,authenticated;
grant execute on function public.pulse_coordinator_panel(text,date,date) to authenticated;
commit;