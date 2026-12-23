# Reconquista Fácil | Auxiliar RF5.1 para Windows

Este auxiliar confere os ZIPs publicados no site, sem entrar no DNA ou alterar o robô. Não é preciso instalar o programa Tesseract no Windows.

## Como iniciar

1. Extraia o ZIP inteiro em uma pasta gravável, separada da instalação do robô. Abra a pasta que contém `RF5_INICIAR.bat` (no repositório, ela se chama `tools`).
2. Clique duas vezes em `RF5_INICIAR.bat`. Use preferencialmente o Python 3.12 de 64 bits. Na primeira execução, o auxiliar precisa de internet para instalar bibliotecas no ambiente local `.rf5_venv`.
3. Aguarde a mensagem **OCR integrado aprovado.** Essa leitura usa uma imagem de teste e ocorre antes do login. O pacote independente já inclui o modelo de idioma do Tesseract. No repositório, o auxiliar obtém o modelo oficial no primeiro uso e verifica o SHA-256.
4. Arraste a planilha original de promessas para a janela e pressione Enter. A planilha precisa conter a aba Export.
5. Digite a senha da conta administrativa do site apenas no terminal e pressione Enter. A digitação fica invisível. A senha não é salva.
6. Acompanhe os totais de validação, revisão e erros. Deixe a janela aberta para conferir os novos ZIPs do lote. Para encerrar o auxiliar, use Ctrl+C. Ao reiniciar o computador, reabra o auxiliar e autentique-se.

## Funcionamento

- A varredura repete a cada 60 segundos depois que o ciclo anterior termina. Registros já validados são ignorados. Arquivos de outro lote exigem a planilha correspondente.
- O auxiliar calcula a chave do lote com os mesmos dados usados pelo robô e verifica a linha, o final da ADE e a data. Verifica também o SHA-256 do ZIP e exige concordância entre os dados do benefício na imagem, nos termos em PDF e na planilha.
- Se houver dúvida sobre a identidade, o documento fica em revisão sem nome e CPF. Falhas de preparação do OCR interrompem a execução antes da leitura dos ZIPs.
- O OCR integrado usa o PyMuPDF e o arquivo eng.traineddata em memória, sem enviar documentos para serviços externos de reconhecimento. A conexão com o Supabase do site é necessária para login, leitura dos ZIPs e atualização dos metadados.
- O acesso de escrita exige a conta administrativa. A gerência pode usar a página do site normalmente.
- A mensagem do openpyxl sobre a ausência de estilo padrão no arquivo Excel não impede o processamento.

## Diagnóstico e execução manual

Na pasta do iniciador, execute `RF5_INICIAR.bat --testar-ocr` no Prompt de Comando para testar somente o ambiente e o OCR, sem login ou consulta ao site.

Use `.rf5_venv\\Scripts\\python.exe rf5_enriquecer.py "planilha.xlsx"` para uma varredura única. É possível passar mais de uma planilha, usar `--loop` para continuar acompanhando, `--retry-review` para tentar novamente os documentos em revisão, ou `--ocr "caminho do tesseract.exe"` para selecionar um executável externo já instalado.

Se precisar de suporte, informe apenas a mensagem de erro ou os totais. Não envie senha, CPF, imagem ou termos de clientes.
