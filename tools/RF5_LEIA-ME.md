# RF5 | Indexação de documentos privados
O código é independente do robô Reconquista Fácil. Não faz chamadas ao DNA, não modifica arquivos de produção e não publica, substitui nem exclui ZIPs.

## Operação
1. Em um computador autorizado, baixe esta branch e extraia o repositório em uma pasta independente.
2. Pré-requisitos: Python 3.12 e Tesseract OCR local. O instalador de dependências usa apenas bibliotecas gratuitas e versões fixadas.
3. Execute `tools/RF5_INICIAR.bat`. Informe o caminho da planilha original e autentique a conta administrativa já autorizada. A senha é digitada no terminal sem eco; não é gravada nem deverá ser enviada por chat. Nenhuma chave privada é necessária.
4. O processo realiza uma primeira varredura e, enquanto a janela permanecer aberta, consulta a cada 60 segundos os ZIPs novos. A sessão é renovada em memória. Ao reiniciar o computador, reabra o auxiliar e autentique novamente.
5. Para uma única varredura, execute `python tools/rf5_enriquecer.py "caminho da planilha.xlsx"`. Para uma lista de lotes, informe várias planilhas. Para tentar novamente documentos em revisão, use `--retry-review`. A conta Gerência não precisa executar o auxiliar.

## Controles
- O lote é reproduzido conforme o algoritmo exato de hash do robô. A linha, data e final da ADE devem corresponder. A ADE completa vem somente da planilha.
- O ZIP é obtido pelo acesso autenticado ao bucket privado e seu SHA-256 deve corresponder ao nome do objeto.
- A imagem é analisada localmente por OCR e a identidade deve coincidir com todos os termos PDF, incluindo CPF válido, benefício e data da promessa.
- Se houver qualquer dúvida, salvam-se apenas ADE e estado de revisão; nome/CPF ficam vazios. A interface continua permitindo baixar o documento.
- A RLS restringe o cadastro e alteração de metadados ao administrador. A Gerência tem somente leitura.
- Os dados reais nunca são colocados em Git, logs ou serviços de OCR externos. O ZIP é manipulado em memória e uma cópia temporária da imagem é removida após OCR.
- As tabelas usam o nome imutável do objeto como identificador: documentos de clientes ou CPFs repetidos são permitidos.
- O SQL de estrutura não contém dados reais. O conteúdo da tabela de referência é cadastrado pelo auxiliar por lote/linha.
- A publicação da interface é independente do auxiliar. A conferência de nomes e CPFs novos depende de o auxiliar estar em execução; uma interrupção não afeta o robô nem os downloads.

## Testes
`python tools/test_rf5_worker.py` (5 testes offline com arquivos sintéticos).
`python tools/test_rf5_ui.py` testa a interface com Chromium/Playwright, sem autenticação real nem dados pessoais.
