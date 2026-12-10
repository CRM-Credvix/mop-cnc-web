-- PULSE v0.2.1 - isolated homologation candidate, NOT a production migration.
BEGIN;
CREATE SCHEMA pulse_private;
REVOKE ALL ON SCHEMA pulse_private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA pulse_private TO authenticated;
CREATE TABLE pulse_private.access_members (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 can_read boolean NOT NULL DEFAULT false, can_ingest boolean NOT NULL DEFAULT false,
 CHECK (can_read OR can_ingest)
);
CREATE TABLE public.pulse_snapshots (
 run_id text PRIMARY KEY CHECK(run_id ~ '^[0-9a-f]{32}$'),
 published_at timestamptz NOT NULL, collected_at timestamptz NOT NULL,
 start_date date NOT NULL, end_date date NOT NULL,
 row_count integer NOT NULL CHECK(row_count > 0),
 store_count integer NOT NULL CHECK(store_count >= 0),
 consultant_count integer NOT NULL CHECK(consultant_count >= 0),
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 rows jsonb NOT NULL CHECK(jsonb_typeof(rows)='array'),
 visible boolean NOT NULL DEFAULT false,
 CHECK(start_date<=end_date AND collected_at<=published_at),
 CHECK(row_count=1+store_count+consultant_count), CHECK(jsonb_array_length(rows)=row_count)
);
CREATE TABLE pulse_private.source_payloads (
 run_id text PRIMARY KEY REFERENCES public.pulse_snapshots(run_id), payload_text text NOT NULL
);
CREATE TABLE public.pulse_active (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 run_id text NOT NULL REFERENCES public.pulse_snapshots(run_id),
 activated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pulse_snapshot_history_idx ON public.pulse_snapshots(published_at,run_id) WHERE visible;
ALTER TABLE pulse_private.access_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE pulse_private.source_payloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pulse_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pulse_active ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pulse_private.access_members,pulse_private.source_payloads,public.pulse_snapshots,public.pulse_active FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION pulse_private.may_read() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM pulse_private.access_members WHERE user_id=auth.uid() AND can_read)
$$;
REVOKE ALL ON FUNCTION pulse_private.may_read() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION pulse_private.may_read() TO authenticated;
GRANT SELECT ON public.pulse_snapshots,public.pulse_active TO authenticated;
CREATE POLICY pulse_read_snapshots ON public.pulse_snapshots FOR SELECT TO authenticated USING(visible AND (SELECT pulse_private.may_read()));
CREATE POLICY pulse_read_active ON public.pulse_active FOR SELECT TO authenticated USING((SELECT pulse_private.may_read()));
CREATE FUNCTION pulse_private.ingest(p_batches jsonb,p_manifest jsonb,p_active text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b jsonb; p jsonb; r jsonb; h text; rid text; rc integer; sc integer; cc integer; old_pub timestamptz; new_pub timestamptz; stored_hash text; inserted integer:=0; manifest_count integer; active_id text;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM pulse_private.access_members WHERE user_id=auth.uid() AND can_ingest) THEN
  RAISE EXCEPTION 'PULSE writer not authorized' USING ERRCODE='42501';
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(602026,12010);
 IF jsonb_typeof(p_batches) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid batch list'; END IF;
 IF jsonb_array_length(p_batches)>8 OR pg_catalog.octet_length(p_batches::text)>8388608 THEN RAISE EXCEPTION 'Batch too large'; END IF;
 FOR b IN SELECT value FROM pg_catalog.jsonb_array_elements(p_batches) LOOP
  rid:=b->>'run_id'; h:=b->>'sha256';
  IF rid IS NULL OR rid !~ '^[0-9a-f]{32}$' OR h IS NULL OR h !~ '^[0-9a-f]{64}$' OR b->>'payload_text' IS NULL OR h<>pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(b->>'payload_text','UTF8')),'hex') THEN RAISE EXCEPTION 'Invalid identity/hash'; END IF;
  p:=(b->>'payload_text')::jsonb;
  IF p->>'run_id' IS DISTINCT FROM rid OR p->>'status' IS DISTINCT FROM 'OBSERVED_STRUCTURALLY_VALIDATED' OR p->'headers' IS DISTINCT FROM '["TIPO","CÓDIGO LOJA","LOJA","CONSULTOR","ACIONAMENTOS","PROTOCOLOS ACIONADOS","CLIENTES NOVOS","CPC","AGENDAMENTOS","PROPOSTAS DIGITADAS","DATA INICIAL","DATA FINAL","COLETADO EM"]'::jsonb OR jsonb_typeof(p->'rows') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid payload contract'; END IF;
  IF p->>'published_at' IS NULL OR p->>'collected_at' IS NULL OR p->>'start_date' IS NULL OR p->>'end_date' IS NULL OR (p->>'published_at') !~ '(Z|[+-][0-9]{2}:[0-9]{2})$' OR (p->>'collected_at') !~ '(Z|[+-][0-9]{2}:[0-9]{2})$' THEN RAISE EXCEPTION 'Missing metadata'; END IF;
  rc:=jsonb_array_length(p->'rows');
  IF rc>10000 OR rc=0 THEN RAISE EXCEPTION 'Invalid row count'; END IF;
  FOR r IN SELECT value FROM pg_catalog.jsonb_array_elements(p->'rows') LOOP
   IF jsonb_typeof(r) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid row shape'; END IF;
   IF jsonb_array_length(r)<>13 THEN RAISE EXCEPTION 'Invalid row shape'; END IF;
   IF EXISTS(SELECT 1 FROM pg_catalog.unnest(ARRAY[0,1,2,3,10,11,12]) i WHERE jsonb_typeof(r->i) IS DISTINCT FROM 'string') OR EXISTS(SELECT 1 FROM pg_catalog.generate_series(4,9) i WHERE jsonb_typeof(r->i) IS DISTINCT FROM 'number' OR (r->>i) !~ '^[0-9]+$') THEN RAISE EXCEPTION 'Invalid row field'; END IF;
   IF NOT ((r->>0='TOTAL_GERAL' AND r->>1='' AND r->>3='') OR (r->>0='LOJA' AND btrim(r->>1)<>'' AND r->>3='') OR (r->>0='CONSULTOR' AND btrim(r->>1)<>'' AND btrim(r->>3)<>'')) OR btrim(r->>2)='' THEN RAISE EXCEPTION 'Invalid row identity'; END IF;
   IF r->>10<>pg_catalog.to_char((p->>'start_date')::date,'DD/MM/YYYY') OR r->>11<>pg_catalog.to_char((p->>'end_date')::date,'DD/MM/YYYY') OR r->>12 !~ '^[0-9]{2}/[0-9]{2}/[0-9]{4} [0-9]{2}:[0-9]{2}:[0-9]{2}$' THEN RAISE EXCEPTION 'Invalid row period'; END IF;
  END LOOP;
  SELECT count(*) FILTER(WHERE value->>0='LOJA'),count(*) FILTER(WHERE value->>0='CONSULTOR') INTO sc,cc FROM pg_catalog.jsonb_array_elements(p->'rows');
  IF rc<>1+sc+cc OR rc IS DISTINCT FROM (b->>'row_count')::int OR sc IS DISTINCT FROM (b->>'store_count')::int OR cc IS DISTINCT FROM (b->>'consultant_count')::int THEN RAISE EXCEPTION 'Invalid counts'; END IF;
  IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(p->'rows') GROUP BY value->>0,value->>1,pg_catalog.lower(pg_catalog.regexp_replace(btrim(value->>3),'[[:space:]]+',' ','g')) HAVING count(*)>1) THEN RAISE EXCEPTION 'Duplicate identity'; END IF;
  IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(p->'rows') c WHERE c->>0='CONSULTOR' AND NOT EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(p->'rows') s WHERE s->>0='LOJA' AND s->>1=c->>1)) THEN RAISE EXCEPTION 'Missing parent store'; END IF;
  SELECT sha256 INTO stored_hash FROM public.pulse_snapshots WHERE run_id=rid;
  IF FOUND THEN
   IF stored_hash<>h OR NOT EXISTS(SELECT 1 FROM pulse_private.source_payloads WHERE run_id=rid AND payload_text=b->>'payload_text') THEN RAISE EXCEPTION 'Immutable snapshot conflict'; END IF;
  ELSE
   INSERT INTO public.pulse_snapshots(run_id,published_at,collected_at,start_date,end_date,row_count,store_count,consultant_count,sha256,rows) VALUES(rid,(p->>'published_at')::timestamptz,(p->>'collected_at')::timestamptz,(p->>'start_date')::date,(p->>'end_date')::date,rc,sc,cc,h,p->'rows');
   INSERT INTO pulse_private.source_payloads VALUES(rid,b->>'payload_text');
   inserted:=inserted+1;
  END IF;
 END LOOP;
 IF p_active IS NOT NULL THEN
  IF jsonb_typeof(p_manifest) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid manifest'; END IF;
  IF jsonb_array_length(p_manifest)=0 OR jsonb_array_length(p_manifest)>20000 THEN RAISE EXCEPTION 'Invalid manifest'; END IF;
  manifest_count:=jsonb_array_length(p_manifest);
  IF (SELECT count(DISTINCT value->>'run_id') FROM pg_catalog.jsonb_array_elements(p_manifest))<>manifest_count OR EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(p_manifest) m LEFT JOIN public.pulse_snapshots s ON s.run_id=m->>'run_id' AND s.sha256=m->>'sha256' WHERE s.run_id IS NULL) THEN RAISE EXCEPTION 'Manifest incomplete or conflicting'; END IF;
  SELECT s.published_at INTO new_pub FROM public.pulse_snapshots s WHERE s.run_id=p_active AND EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(p_manifest) m WHERE m->>'run_id'=p_active);
  IF NOT FOUND THEN RAISE EXCEPTION 'Active snapshot missing'; END IF;
  SELECT a.run_id,s.published_at INTO active_id,old_pub FROM public.pulse_active a JOIN public.pulse_snapshots s USING(run_id);
  IF old_pub IS NOT NULL AND (new_pub<old_pub OR (new_pub=old_pub AND p_active<>active_id)) THEN RAISE EXCEPTION 'Active snapshot regression'; END IF;
  IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(p_manifest) m JOIN public.pulse_snapshots s ON s.run_id=m->>'run_id' WHERE s.published_at>new_pub) THEN RAISE EXCEPTION 'Manifest contains newer snapshot'; END IF;
  -- Full-history protocol: activation must include every previously visible run.
  IF EXISTS(SELECT 1 FROM public.pulse_snapshots s WHERE s.visible AND NOT EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(p_manifest) m WHERE m->>'run_id'=s.run_id)) THEN RAISE EXCEPTION 'Manifest omits published history'; END IF;
  UPDATE public.pulse_snapshots s SET visible=true WHERE NOT visible AND EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(p_manifest) m WHERE m->>'run_id'=s.run_id);
  INSERT INTO public.pulse_active(singleton,run_id) VALUES(true,p_active) ON CONFLICT(singleton) DO UPDATE SET run_id=excluded.run_id,activated_at=now() WHERE pulse_active.run_id<>excluded.run_id;
 ELSIF p_manifest IS NOT NULL THEN RAISE EXCEPTION 'Manifest requires activation';
 END IF;
 RETURN pg_catalog.jsonb_build_object('inserted',inserted,'active_run_id',p_active);
END $$;
REVOKE ALL ON FUNCTION pulse_private.ingest(jsonb,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION pulse_private.ingest(jsonb,jsonb,text) TO authenticated;
CREATE FUNCTION public.pulse_ingest(p_batches jsonb,p_manifest jsonb DEFAULT NULL,p_active text DEFAULT NULL) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT pulse_private.ingest(p_batches,p_manifest,p_active) $$;
REVOKE ALL ON FUNCTION public.pulse_ingest(jsonb,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.pulse_ingest(jsonb,jsonb,text) TO authenticated;
COMMIT;
