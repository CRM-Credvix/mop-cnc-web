
create table public.pulse_temporal_snapshots (
 run_id text primary key check (run_id ~ '^[0-9a-f]{32}$'),
 kind text not null check (kind in ('DAY','INTERVAL')),
 start_date date not null, end_date date not null,
 observed_from timestamptz not null, observed_until timestamptz not null,
 payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
 payload_text text not null, payload jsonb not null,
 received_at timestamptz not null default now(),
 check (end_date-start_date between 0 and 30 and (kind <> 'DAY' or start_date=end_date)),
 check (observed_until>=observed_from and observed_until-observed_from<=interval '1 hour')
);
alter table public.pulse_temporal_snapshots enable row level security;
revoke all on public.pulse_temporal_snapshots from public,anon,authenticated;
grant select on public.pulse_temporal_snapshots to authenticated;
create policy temporal_reader on public.pulse_temporal_snapshots for select to authenticated using ((select pulse_private.may_read()));
create index pulse_temporal_period_idx on public.pulse_temporal_snapshots(kind,start_date,end_date,observed_until desc,run_id desc);
create view public.pulse_temporal_latest with (security_invoker=true) as
 select distinct on (kind,start_date,end_date) run_id,kind,start_date,end_date,observed_from,observed_until,payload_sha256,payload,received_at
 from public.pulse_temporal_snapshots order by kind,start_date,end_date,observed_until desc,run_id desc;
revoke all on public.pulse_temporal_latest from public,anon,authenticated;
grant select on public.pulse_temporal_latest to authenticated;
create function pulse_private.temporal_ingest(p_batches jsonb) returns jsonb
language plpgsql security definer set search_path='' as $fn$
declare
 b jsonb; o jsonb; r jsonb; v jsonb; raw text; h text; uid text; k text;
 a date; z date; first_at timestamptz; last_at timestamptz; row_at timestamptz;
 observed text[]; missing text[]; expected_missing text[]; actual_stores text[]; keys text[]; ident text;
 scope constant text[] := array['50696','51545','51832','53742','53743','53744','53749','53752','53755','53760','53761','53763','53764','53913','54371','54389','54407','54415','54465','54838','55329','55467','55634','55711','56395','56620','56679','56891','56892','56960','56961','57330','57372','57380','57645'];
 allowed constant text[] := array['schema_version','source','kind','run_id','start_date','end_date','observed_from','observed_until','source_csv_sha256','scope_version','scope_size','observed_store_codes','missing_store_codes','coverage_status','total','discrepancies','http_verified','dom_fallback','rows','stores','consultants','row_count'];
 st integer; ct integer; rc integer; tc integer; i integer; n integer; inserted integer:=0; seen text[]:=array[]::text[];
 min_at timestamptz; max_at timestamptz; d jsonb; ds jsonb; s jsonb; delta jsonb; total jsonb; oldhash text;
begin
 if auth.uid() is null or not exists(select 1 from pulse_private.access_members m where m.user_id=auth.uid() and m.can_ingest) then
  raise exception 'temporal writer denied' using errcode='42501';
 end if;
 if jsonb_typeof(p_batches) is distinct from 'array' or jsonb_array_length(p_batches)>8 or octet_length(p_batches::text)>8000000 then raise exception 'invalid batch'; end if;
 for b in select value from jsonb_array_elements(p_batches) loop
  raw:=b->>'payload_text'; h:=b->>'payload_sha256';
  if jsonb_typeof(b) is distinct from 'object' or (b-array['payload_text','payload_sha256'])<>'{}'::jsonb or raw is null or h is null or h !~ '^[0-9a-f]{64}$' or octet_length(raw)>4000000 or encode(sha256(convert_to(raw,'UTF8')),'hex')<>h then raise exception 'invalid payload hash'; end if;
  o:=raw::jsonb;
  if jsonb_typeof(o) is distinct from 'object' or not (o ?& allowed) or (o-allowed)<>'{}'::jsonb then raise exception 'invalid envelope keys'; end if;
  if o->'schema_version' is distinct from '1'::jsonb or o->>'source' is distinct from 'SCREEN_CRAB_DAILY' or o->>'scope_version' is distinct from 'credvix-35-v1' or o->'scope_size' is distinct from '35'::jsonb or coalesce(o->>'source_csv_sha256','') !~ '^[0-9a-f]{64}$' or o->'dom_fallback' is distinct from '0'::jsonb or jsonb_typeof(o->'http_verified') is distinct from 'number' or coalesce(o->>'http_verified','') !~ '^[1-9][0-9]*$' then raise exception 'invalid metadata'; end if;
  uid:=o->>'run_id'; k:=o->>'kind';
  if coalesce(uid,'') !~ '^[0-9a-f]{32}$' or k is null or k not in ('DAY','INTERVAL') or uid=any(seen) then raise exception 'invalid run identity'; end if;
  seen:=array_append(seen,uid);
  if coalesce(o->>'start_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(o->>'end_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(o->>'observed_from','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}-03:00$' or coalesce(o->>'observed_until','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}-03:00$' then raise exception 'invalid period format'; end if;
  a:=(o->>'start_date')::date; z:=(o->>'end_date')::date; first_at:=(o->>'observed_from')::timestamptz; last_at:=(o->>'observed_until')::timestamptz;
  if z-a not between 0 and 30 or (k='DAY' and a<>z) or (first_at at time zone 'America/Sao_Paulo')::date<z or first_at>last_at or last_at-first_at>interval '1 hour' or first_at<'2020-01-01'::timestamptz or last_at>now()+interval '10 minutes' then raise exception 'invalid period'; end if;
  if jsonb_typeof(o->'observed_store_codes') is distinct from 'array' or jsonb_typeof(o->'missing_store_codes') is distinct from 'array' or jsonb_typeof(o->'rows') is distinct from 'array' or jsonb_typeof(o->'total') is distinct from 'array' or jsonb_typeof(o->'discrepancies') is distinct from 'object' then raise exception 'invalid collection shapes'; end if;
  select coalesce(array_agg(x order by x),array[]::text[]) into observed from jsonb_array_elements_text(o->'observed_store_codes') t(x);
  select coalesce(array_agg(x order by x),array[]::text[]) into missing from jsonb_array_elements_text(o->'missing_store_codes') t(x);
  select coalesce(array_agg(x order by x),array[]::text[]) into expected_missing from unnest(scope) t(x) where not (x=any(observed));
  if cardinality(observed)<1 or cardinality(observed)>35 or not (observed <@ scope) or missing is distinct from expected_missing or o->>'coverage_status' is distinct from (case when cardinality(missing)=0 then 'FULL_SCOPE' else 'PARTIAL_SCOPE' end) then raise exception 'invalid scope'; end if;
  st:=0;ct:=0;tc:=0;rc:=0;keys:=array[]::text[];actual_stores:=array[]::text[];min_at:=null;max_at:=null;total:=null;
  if jsonb_array_length(o->'rows')>5000 then raise exception 'too many rows'; end if;
  for r in select value from jsonb_array_elements(o->'rows') loop
   if jsonb_typeof(r) is distinct from 'array' or jsonb_array_length(r)<>13 then raise exception 'invalid row shape'; end if;
   for i in 0..12 loop
    v:=r->i;
    if i between 4 and 9 then
     if jsonb_typeof(v) is distinct from 'number' or (v#>>'{}') !~ '^[0-9]+$' or (v#>>'{}')::numeric>9007199254740991 then raise exception 'invalid metric'; end if;
    elsif jsonb_typeof(v) is distinct from 'string' then raise exception 'invalid row text'; end if;
   end loop;
   if r->>10<>to_char(a,'DD/MM/YYYY') or r->>11<>to_char(z,'DD/MM/YYYY') or r->>12 !~ '^[0-9]{2}/[0-9]{2}/[0-9]{4} [0-9]{2}:[0-9]{2}:[0-9]{2}$' then raise exception 'row period mismatch'; end if;
   row_at:=(substr(r->>12,7,4)||'-'||substr(r->>12,4,2)||'-'||substr(r->>12,1,2)||' '||substr(r->>12,12))::timestamp at time zone 'America/Sao_Paulo';
   min_at:=least(min_at,row_at); max_at:=greatest(max_at,row_at); rc:=rc+1;
   ident:=jsonb_build_array(r->>0,r->>1,lower(regexp_replace(btrim(normalize(r->>3,NFC)),'[[:space:]]+',' ','g')))::text;
   if ident=any(keys) then raise exception 'duplicate row'; end if; keys:=array_append(keys,ident);
   if r->>0='TOTAL_GERAL' and r->>1='' and r->>2='TOTAL GERAL' and r->>3='' then
    tc:=tc+1;total:=jsonb_build_array(r->4,r->5,r->6,r->7,r->8,r->9);
   elsif r->>0='LOJA' and r->>1=any(scope) and btrim(r->>2)<>'' and r->>3='' then
    st:=st+1;actual_stores:=array_append(actual_stores,r->>1);
   elsif r->>0='CONSULTOR' and r->>1=any(scope) and btrim(r->>3)<>'' then ct:=ct+1;
   else raise exception 'invalid hierarchy'; end if;
  end loop;
  select array_agg(x order by x) into actual_stores from unnest(actual_stores) t(x);
  if tc<>1 or actual_stores is distinct from observed or o->'stores' is distinct from to_jsonb(st) or o->'consultants' is distinct from to_jsonb(ct) or o->'row_count' is distinct from to_jsonb(rc) or o->'total' is distinct from total or min_at is distinct from first_at or max_at is distinct from last_at then raise exception 'row counts or observations mismatch'; end if;
  if exists(select 1 from jsonb_array_elements(o->'rows') c where c->>0='CONSULTOR' and not exists(select 1 from jsonb_array_elements(o->'rows') l where l->>0='LOJA' and l->>1=c->>1 and l->>2=c->>2)) then raise exception 'orphan consultant'; end if;
  ds:='{}'::jsonb;
  for s in select value from jsonb_array_elements(o->'rows') where value->>0='LOJA' loop
   delta:='[]'::jsonb;
   for i in 4..9 loop
    select to_jsonb(coalesce(sum((c->>i)::numeric),0)-(s->>i)::numeric) into d from jsonb_array_elements(o->'rows') c where c->>0='CONSULTOR' and c->>1=s->>1;
    delta:=delta||jsonb_build_array(d);
   end loop;
   if delta<>'[0,0,0,0,0,0]'::jsonb then ds:=ds||jsonb_build_object(s->>1,delta); end if;
  end loop;
  if ds is distinct from o->'discrepancies' then raise exception 'invalid discrepancies'; end if;
  insert into public.pulse_temporal_snapshots(run_id,kind,start_date,end_date,observed_from,observed_until,payload_sha256,payload_text,payload) values(uid,k,a,z,first_at,last_at,h,raw,o) on conflict(run_id) do nothing;
  get diagnostics n=row_count; inserted:=inserted+n;
  select payload_sha256 into oldhash from public.pulse_temporal_snapshots where run_id=uid;
  if oldhash is distinct from h then raise exception 'immutable run conflict'; end if;
 end loop;
 return jsonb_build_object('status','TEMPORAL_ACCEPTED','checked',cardinality(seen),'inserted',inserted);
end;
$fn$;
revoke all on function pulse_private.temporal_ingest(jsonb) from public,anon,authenticated;
grant execute on function pulse_private.temporal_ingest(jsonb) to authenticated;
create function public.pulse_temporal_ingest(p_batches jsonb) returns jsonb language sql security invoker set search_path='' as $$ select pulse_private.temporal_ingest(p_batches) $$;
revoke all on function public.pulse_temporal_ingest(jsonb) from public,anon,authenticated;
grant execute on function public.pulse_temporal_ingest(jsonb) to authenticated;
