# Ser no Supabase: passo a passo

O que muda: os dados do Ser (escala, membros, avisos...) passam da Planilha Google para o Supabase.
O app no celular, o login por e-mail, as notificações e o **envio de arquivos para o Holyrics continuam iguais**
(os arquivos seguem nas mesmas pastas do Google Drive). A planilha continua recebendo tudo como backup até você confirmar.

Faça no **computador** (o editor do Apps Script e o SQL Editor ficam apertados no celular). Leva uns 30 minutos.

> **Chrome Translate DESLIGADO do começo ao fim** (Supabase e Apps Script).
> O tradutor troca palavras dentro do código, do SQL e da chave secreta sem avisar.
> No PC: clique no ícone de tradução na barra de endereço > **Mostrar original** (ou **Nunca traduzir este site**).

Este Codigo.gs já inclui tudo das versões v18 e v19 (repertório e líderes por área).

---

## Parte A: Supabase (no seu login do Supabase, o mesmo do Eixo)

1. Abra **supabase.com/dashboard** e clique em **New project**.
   - **Name:** `Ser`
   - **Database Password:** clique em **Generate a password** e guarde a senha num lugar seguro.
   - **Region:** **South America (São Paulo)**
   - Deixe **Enable Data API** marcado.
   - Clique em **Create new project** e espere uns 2 minutos.
2. No menu da esquerda, clique em **SQL Editor** e depois em **New query** (ou no **+**).
3. Abra o arquivo **ser-supabase.sql**, copie **tudo** e cole no SQL Editor. Clique em **Run**.
   Tem que aparecer **Success. No rows returned**. Se aparecer uma janela avisando de "destructive operation", clique em **Run this query** (o SQL só apaga tabelas e regras do próprio Ser, que começam com `ser_`).
4. No menu da esquerda, clique em **Table Editor**: devem aparecer 17 tabelas começando com `ser_`.
5. Clique em **Connect** (no topo) e copie o **Project URL** (termina em `.supabase.co`). Cole num bloco de notas.
6. Clique na engrenagem **Project Settings** > **API Keys**. Em **Secret keys**, clique no olho para mostrar a chave `sb_secret_...` e copie. Cole no bloco de notas.
   **Essa chave é secreta:** não mande para ninguém, nem no chat, nem no GitHub.

Se algum botão estiver com outro nome, me mande um print.

## Parte B: Apps Script (entre no Gmail do Ser)

7. **Backup do backup:** abra a planilha do Ser > **Arquivo** > **Fazer uma cópia** > nome `Ser backup 17-12-2026` > **Fazer uma cópia**.
8. Abra o projeto do **Apps Script** do Ser. No menu da esquerda, clique na engrenagem **Configurações do projeto**, desça até **Propriedades do script** > **Editar propriedades do script** > **Adicionar propriedade do script**:
   - Propriedade `SUPABASE_URL`, valor: o Project URL do passo 5
   - Propriedade `SUPABASE_KEY`, valor: a chave `sb_secret_...` do passo 6
   - Clique em **Salvar propriedades do script**. (Não apague as outras propriedades que já estão lá.)
9. No menu da esquerda, clique em **Editor** (`< >`), abra **Codigo.gs**, apague tudo (Ctrl+A, Delete) e cole o novo `apps-script/Codigo.gs`. Clique em **Salvar** (disquete).
10. Na barra de cima, na lista de funções (ao lado de **Depurar**), escolha **ativarSupabase** e clique em **Executar**.
    Se pedir permissão: **Revisar permissões** > escolha a conta do Ser > **Avançado** > **Acessar Ser (não seguro)** > **Permitir**.
    No **Registro de execução** tem que aparecer: `Supabase ligado (...). Tabelas encontradas: 17 de 17`.
11. Clique em **Implantar > Gerenciar implantações**, no lápis ✏️, em **Versão** escolha **Nova versão** e clique em **Implantar**.
    Até aqui nada mudou para ninguém: o Ser continua usando só a planilha.
12. Escolha **copiarParaSupabase** e clique em **Executar**. No registro tem que aparecer uma linha ✔ para cada aba e, no fim,
    `Cópia completa e conferida. Modo agora: duplo`. Se aparecer algum ✘, pare e me mande o print.
13. Abra o Ser no celular e confira se a escala e os nomes estão normais.
14. Escolha **usarSupabase** e clique em **Executar**. Tem que aparecer `Pronto: o Ser agora lê do Supabase e grava também na planilha (backup).`
15. Pronto. Abra o Ser de novo e confira. Teste enviar um arquivo ao Holyrics como sempre.

## Nas próximas 2 semanas
- Use o Ser normalmente (pelo menos 2 domingos e 2 quartas).
- Uma vez por semana, rode **conferirSupabase**: tem que aparecer `Tudo igual nas 17 tabelas`.
- Quando estiver tudo certo, me avise. Aí você roda **finalizarSupabase** e a planilha para de receber mudanças (fica guardada, nada é apagado).

## Se algo der errado
- Rode **voltarParaPlanilha**: o Ser volta a usar só a planilha na hora, sem perder nada (se a planilha estava parada, ela recebe antes tudo do Supabase).
- Não precisa publicar nova versão para voltar: é só rodar a função.

## O que foi testado
- O SQL num PostgreSQL 16 local fazendo o papel do Supabase: rodou 2 vezes sem erro; políticas por usuário (membro só vê o que é dele e as escalas publicadas, não muda escala, quem não tem login não vê nada).
- Todos os testes do servidor (v15, v17, v18, v19, avisos, notificações) passando nos 3 modos: só planilha, Supabase com backup e só Supabase, com o banco de verdade respondendo.
- A migração inteira: cópia, conferência, as fases, falha do Supabase no meio (nada fica pela metade), volta para a planilha, e o envio de arquivos ao Holyrics (antes e depois da migração).
- As telas da v19 no Chromium com o servidor usando o Supabase.

Não testado: o Supabase de verdade na internet, o Apps Script de verdade falando com ele, a velocidade real e os seus dados reais (por isso a conferência e as 2 semanas com a planilha de backup).
