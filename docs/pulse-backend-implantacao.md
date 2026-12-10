# Registro de implantação controlada — PULSE v0.2.1
10/12/2026 — projeto mop-cnc-web. Autorização explícita para utilizar o Supabase existente, sem nova instância.
Migration registrada no Supabase: 20261210142811 / pulse_backend_v0_2_1_controlled. A cópia SQL versionada reproduz exatamente o arquivo homologado em PostgreSQL 17 (commit f2e058c722c6eb6dfd00211b72683cce6bc0c792).
Somente objetos novos do PULSE; 21 tabelas públicas preexistentes continuam presentes e com RLS habilitado. Quatro novas tabelas com RLS, funções privilegiadas em schema privado, RPC pública invoker. Sem membros permanentes e sem dados comerciais.
Testes hospedados em transações com rollback: usuário autenticado sem membro não pode ler ou transmitir; anônimo sem grants; publicação sintética, staging invisível, reexecução e ativação aprovadas. Verificação posterior: 0 snapshots, 0 ponteiros, 0 payloads, 0 membros.
Advisors: duas ocorrências INFO novas por RLS sem política nas tabelas privadas, intencionais (deny by default); os WARN anteriores de outro módulo e proteção de senhas persistem, não alterados.
Ainda pendentes: conta dedicada Auth, revisão de permissões nos outros módulos, teste HTTP REST real, autorização de leitores, transmissão real, adaptação do frontend e agendamento. Não executar novamente a migração no projeto que já a registrou. Não mesclar este PR antes da homologação.
