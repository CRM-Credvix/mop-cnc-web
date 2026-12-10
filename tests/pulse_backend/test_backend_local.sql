\set ON_ERROR_STOP on
-- Disposable PostgreSQL instance only. Simulated Supabase auth identity.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname IN ('auth','pulse_private')) THEN RAISE EXCEPTION 'Requires isolated disposable PostgreSQL instance'; END IF;
END $$;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated;
\ir backend_proposto.sql
INSERT INTO auth.users VALUES('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002'),('00000000-0000-4000-8000-000000000003');
INSERT INTO pulse_private.access_members VALUES('00000000-0000-4000-8000-000000000001',false,true),('00000000-0000-4000-8000-000000000002',true,false);
CREATE TEMP TABLE fixtures(id integer PRIMARY KEY,b jsonb);
WITH x AS (SELECT i,jsonb_build_object('headers','["TIPO","CÓDIGO LOJA","LOJA","CONSULTOR","ACIONAMENTOS","PROTOCOLOS ACIONADOS","CLIENTES NOVOS","CPC","AGENDAMENTOS","PROPOSTAS DIGITADAS","DATA INICIAL","DATA FINAL","COLETADO EM"]'::jsonb,'run_id',lpad(i::text,32,'0'),'status','OBSERVED_STRUCTURALLY_VALIDATED','start_date','2026-12-01','end_date','2026-12-10','collected_at','2026-12-10T10:0'||i||':00-03:00','published_at','2026-12-10T10:0'||i||':30-03:00','rows',jsonb_build_array(jsonb_build_array('TOTAL_GERAL','','Total','',100*i,80,20,5,3,8,'01/12/2026','10/12/2026','10/12/2026 10:00:00'),jsonb_build_array('LOJA','D001','Loja ficticia','',90*i,80,20,5,3,8,'01/12/2026','10/12/2026','10/12/2026 10:00:00'),jsonb_build_array('CONSULTOR','D001','Loja ficticia','Pessoa ficticia',70*i,60,20,5,3,8,'01/12/2026','10/12/2026','10/12/2026 10:00:00')))::text AS p FROM generate_series(1,3) i)
INSERT INTO fixtures SELECT i,jsonb_build_object('run_id',lpad(i::text,32,'0'),'payload_text',p,'sha256',encode(sha256(convert_to(p,'UTF8')),'hex'),'row_count',3,'store_count',1,'consultant_count',1) FROM x;
GRANT SELECT ON fixtures TO authenticated;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
DO $$ DECLARE b jsonb; m jsonb; ack jsonb; BEGIN
 SELECT jsonb_agg(f.b ORDER BY id) INTO b FROM fixtures f WHERE id<=2;
 SELECT jsonb_agg(jsonb_build_object('run_id',f.b->>'run_id','sha256',f.b->>'sha256') ORDER BY id) INTO m FROM fixtures f WHERE id<=2;
 ack:=public.pulse_ingest(b); IF (ack->>'inserted')::int<>2 THEN RAISE EXCEPTION 'Stage count'; END IF;
 ack:=public.pulse_ingest(b); IF (ack->>'inserted')::int<>0 THEN RAISE EXCEPTION 'Not idempotent'; END IF;
 IF EXISTS(SELECT 1 FROM public.pulse_snapshots) THEN RAISE EXCEPTION 'Writer read leak'; END IF;
 BEGIN PERFORM public.pulse_ingest('[]',m||jsonb_build_array(jsonb_build_object('run_id',repeat('9',32),'sha256',repeat('0',64))),lpad('2',32,'0')); RAISE EXCEPTION 'TEST expected missing manifest rejection' USING ERRCODE='ZX001'; EXCEPTION WHEN SQLSTATE 'ZX001' THEN RAISE; WHEN OTHERS THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.pulse_snapshots) OR EXISTS(SELECT 1 FROM public.pulse_active) THEN RAISE EXCEPTION 'Staged data visible before activation'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
DO $$ DECLARE m jsonb; ack jsonb; b3 jsonb; bad jsonb; p text; BEGIN
 SELECT jsonb_agg(jsonb_build_object('run_id',f.b->>'run_id','sha256',f.b->>'sha256') ORDER BY id) INTO m FROM fixtures f WHERE id<=2;
 ack:=public.pulse_ingest('[]',m,lpad('2',32,'0')); IF ack->>'active_run_id'<>lpad('2',32,'0') THEN RAISE EXCEPTION 'Activation failed'; END IF;
 BEGIN PERFORM public.pulse_ingest('[]',jsonb_build_array(m->0),lpad('1',32,'0')); RAISE EXCEPTION 'TEST expected regression rejection' USING ERRCODE='ZX001'; EXCEPTION WHEN SQLSTATE 'ZX001' THEN RAISE; WHEN OTHERS THEN NULL; END;
 SELECT b INTO b3 FROM fixtures WHERE id=3;
 BEGIN PERFORM public.pulse_ingest(jsonb_build_array(b3,jsonb_set(b3,'{sha256}',to_jsonb(repeat('0',64))))); RAISE EXCEPTION 'TEST expected bad hash rejection' USING ERRCODE='ZX001'; EXCEPTION WHEN SQLSTATE 'ZX001' THEN RAISE; WHEN OTHERS THEN NULL; END;
 ack:=public.pulse_ingest(jsonb_build_array(b3)); IF (ack->>'inserted')::int<>1 THEN RAISE EXCEPTION 'Partial transaction did not roll back'; END IF;
 BEGIN PERFORM public.pulse_ingest('[]',jsonb_build_array(jsonb_build_object('run_id',b3->>'run_id','sha256',b3->>'sha256')),lpad('3',32,'0')); RAISE EXCEPTION 'TEST expected history omission rejection' USING ERRCODE='ZX001'; EXCEPTION WHEN SQLSTATE 'ZX001' THEN RAISE; WHEN OTHERS THEN NULL; END;
 p:=jsonb_set((b3->>'payload_text')::jsonb,'{rows,0,4}','999')::text;
 bad:=b3||jsonb_build_object('payload_text',p,'sha256',encode(sha256(convert_to(p,'UTF8')),'hex'));
 BEGIN PERFORM public.pulse_ingest(jsonb_build_array(bad)); RAISE EXCEPTION 'TEST expected immutable conflict rejection' USING ERRCODE='ZX001'; EXCEPTION WHEN SQLSTATE 'ZX001' THEN RAISE; WHEN OTHERS THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.pulse_snapshots)<>2 OR (SELECT run_id FROM public.pulse_active)<>lpad('2',32,'0') THEN RAISE EXCEPTION 'Reader view mismatch or failed activation moved pointer'; END IF;
 BEGIN PERFORM public.pulse_ingest('[]'); RAISE EXCEPTION 'Reader could ingest'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF has_table_privilege(current_user,'pulse_private.source_payloads','SELECT') OR has_table_privilege(current_user,'public.pulse_snapshots','UPDATE') OR has_table_privilege(current_user,'public.pulse_active','UPDATE') OR has_table_privilege(current_user,'pulse_private.access_members','INSERT') THEN RAISE EXCEPTION 'Unexpected privilege'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.pulse_snapshots) OR EXISTS(SELECT 1 FROM public.pulse_active) THEN RAISE EXCEPTION 'Unapproved user read leak'; END IF;
 BEGIN PERFORM public.pulse_ingest('[]'); RAISE EXCEPTION 'Unapproved user could ingest'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN IF has_function_privilege('anon','public.pulse_ingest(jsonb,jsonb,text)','EXECUTE') OR has_table_privilege('anon','public.pulse_snapshots','SELECT') OR has_function_privilege('service_role','public.pulse_ingest(jsonb,jsonb,text)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected anonymous/service grant'; END IF; END $$;
SELECT 'PASS isolated PostgreSQL: staging, idempotence, atomic activation, rollback, hash conflict, history regression, RLS and grants' AS result;
