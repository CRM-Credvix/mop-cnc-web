create function pulse_private.temporal_check(p_manifest jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $fn$
declare item jsonb; uid text; h text; stored text; seen text[]:=array[]::text[]; missing text[]:=array[]::text[]; conflicts text[]:=array[]::text[];
begin
 if auth.uid() is null or not exists(select 1 from pulse_private.access_members m where m.user_id=auth.uid() and m.can_ingest) then raise exception 'temporal writer denied' using errcode='42501'; end if;
 if jsonb_typeof(p_manifest) is distinct from 'array' or jsonb_array_length(p_manifest)>500 or octet_length(p_manifest::text)>100000 then raise exception 'invalid manifest'; end if;
 for item in select value from jsonb_array_elements(p_manifest) loop
  uid:=item->>'run_id';h:=item->>'payload_sha256';
  if jsonb_typeof(item) is distinct from 'object' or (item-array['run_id','payload_sha256'])<>'{}'::jsonb or coalesce(uid,'') !~ '^[0-9a-f]{32}$' or coalesce(h,'') !~ '^[0-9a-f]{64}$' or uid=any(seen) then raise exception 'invalid manifest item';end if;
  seen:=array_append(seen,uid);
  select payload_sha256 into stored from public.pulse_temporal_snapshots where run_id=uid;
  if not found then missing:=array_append(missing,uid);elsif stored is distinct from h then conflicts:=array_append(conflicts,uid);end if;
 end loop;
 return jsonb_build_object('status','TEMPORAL_MANIFEST_CHECKED','checked',cardinality(seen),'missing',to_jsonb(missing),'conflicts',to_jsonb(conflicts));
end;
$fn$;
revoke all on function pulse_private.temporal_check(jsonb) from public,anon,authenticated;
grant execute on function pulse_private.temporal_check(jsonb) to authenticated;
create function public.pulse_temporal_check(p_manifest jsonb) returns jsonb language sql stable security invoker set search_path='' as $$select pulse_private.temporal_check(p_manifest)$$;
revoke all on function public.pulse_temporal_check(jsonb) from public,anon,authenticated;
grant execute on function public.pulse_temporal_check(jsonb) to authenticated;