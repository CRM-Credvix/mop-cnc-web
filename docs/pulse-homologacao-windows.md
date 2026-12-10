# Homologação visual no Windows
1. Baixe o ZIP da branch feat/pulse-homologacao pelo GitHub. Extraia todos os arquivos em uma pasta separada do robô.
2. Execute ABRIR_PULSE_HOMOLOGACAO.bat (Python 3 já instalado no ambiente do robô). Mantenha a janela do terminal aberta.
3. O navegador abre o HUB local, em 127.0.0.1. Entre com a conta administrativa existente, não com a conta de sincronização. Abra Administração > Inteligência de Esforço. Não realize pedidos em outros módulos durante este teste; o backend configurado é o Supabase real.
4. Confirme as contagens oficiais, o período e a publicação, drill-down e mudança de tema. Não envie nomes de consultores nem senhas em capturas.
5. Feche a aba e encerre o terminal com Ctrl+C. Nenhuma mudança no GitHub Pages é feita por este servidor local.
Se o navegador não abrir, copie a URL impressa no terminal. O servidor usa porta livre e somente loopback, sem acesso pela rede local. O login real depende das condições de rede e Supabase Auth; este lançador não foi executado no Windows definitivo.
