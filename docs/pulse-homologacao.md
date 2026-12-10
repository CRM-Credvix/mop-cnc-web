# PULSE — homologação visual 0.2

- Rota `esforco.html`, acessível pelo menu Administração do HUB. Terminal em tela ampla, retorno pelo logotipo, tema compartilhado.
- 35 lojas fictícias, 106 consultores fictícios, 12 snapshots sintéticos; nenhum acesso a tabelas de negócio. O código está em repositório público; a checagem de sessão é apenas apresentação, não autorização de dados. A homologação está temporariamente limitada à conta administrativa já usada no HUB.
- Fonte real continua SQLite do SCREEN CRAB PATCH 20. Não foi alterado. Antes da integração real: auditar esquema e tipos das views/tabelas, integridade, identidade de lote, timestamps, competência, comparabilidade e permissões. Não misturar níveis. Não tratar diferenças como eventos pontuais nem razões como conversão confirmada. Supervisor → loja pendente.
- Não criar migrations, não publicar dados reais, não executar merge até revisão e testes. GitHub Pages implanta main; branch de homologação não deve ser publicada manualmente.
- Testes: `python tests/test_hub_ui.py` (mock Supabase, bloqueio de rede externa). Verificações PULSE acrescentadas aos testes existentes. Certificação WCAG integral e usabilidade pendentes.
