# Ser v20: backup, ausência, escala do mês, imagem para o WhatsApp e treinamento

Faça no **computador**, nesta ordem. Leva uns 10 minutos.

> **Tradutor do Chrome DESLIGADO** no Supabase e no Apps Script (ícone de tradução na barra de endereço > **Mostrar original**).

## Parte 1: Supabase (3 tabelas novas)
1. Abra **supabase.com/dashboard** e entre no projeto do **Ser** (não no Eixo).
2. No menu da esquerda, clique em **SQL Editor** e em **New query** (ou no **+**).
3. Abra o arquivo **ser-v20.sql**, copie tudo, cole e clique em **Run**.
4. No resultado tem que aparecer `tabelas_do_ser` com o número **17**. Se aparecer erro, pare e me mande um print.

O app continua funcionando normalmente depois desta parte.

## Parte 2: Apps Script (no Gmail do Ser)
5. Abra o projeto do **Apps Script** do Ser e clique em **Codigo.gs**. Apague tudo (Ctrl+A, Delete), cole o novo **Codigo.gs** e clique em **Salvar** (disquete).
6. Na lista de funções (ao lado de **Depurar**), escolha **ativarSupabase** e clique em **Executar**. Tem que aparecer `Tabelas encontradas: 17 de 17`.
7. Escolha **fazerBackup** e clique em **Executar**. Tem que aparecer `Backup pronto na pasta Ser - Backups`.
   Se pedir permissão: **Revisar permissões** > conta do Ser > **Avançado** > **Acessar Ser (não seguro)** > **Permitir**.
8. Clique em **Implantar > Gerenciar implantações**, no lápis, em **Versão** escolha **Nova versão** e clique em **Implantar**.
9. Não precisa rodar o setup.

## Parte 3: o app (GitHub)
Quem publica é o Claude, com a sua autorização. Não mexa no `docs/config.js`. Depois, feche e abra o Ser (ou toque em **Atualizar**).

## Como usar
- **Ausência:** aba **Datas** > **Vou ficar ausente** > primeiro e último dia > **Marcar ausência**. Se a pessoa já estiver escalada nesses dias, o app pergunta se ela quer sair da escala.
- **Mês inteiro:** aba **Escala** > **Escala do mês inteiro** > escolha o mês > **Montar o mês**. Revise, toque em **Ajustar** se quiser mudar algo e, no fim, em **Finalizar ... datas marcadas**. Cada pessoa recebe um aviso só, com todas as datas dela.
- **Imagem:** numa escala finalizada, toque em **Imagem para o WhatsApp** > **Enviar no WhatsApp**. A do mês fica no fim da tela **Escala do mês**.
- **Treinamento:** aba **Mais** > **Equipe** > no nome da pessoa, **Em treinamento** > marque a função. Ela aparece junto com o titular, sem ocupar a vaga. Quando estiver pronta, desmarque.
- **Backup:** sai sozinho toda semana. O ADM vê a última cópia em **Mais > Backup dos dados** e pode tocar em **Fazer backup agora**.

## Regras que o Claude escolheu (fáceis de mudar)
- Cada pessoa marca só a própria ausência; ADM, pastor e líderes veem.
- Quem define treinamento: ADM e líder geral (todas as funções) e líder de área (só a área dele). Um acompanhante por função em cada dia.
- Ficam guardadas as 12 últimas cópias semanais (cerca de 3 meses).
- No rodízio, quem serviu menos nos últimos 6 meses continua tendo a vez, mas quem acabou de entrar não fica mais com quase todas as datas do mês.

## Se precisar recuperar um backup (emergência)
Me chame antes. O caminho é: **Configurações do projeto > Propriedades do script** > criar `RESTAURAR` com o nome exato do arquivo da pasta **Ser - Backups**, e rodar **restaurarBackup** no editor. Antes de trocar os dados, ele guarda uma cópia do que havia.
O backup guarda os dados (escala, membros, avisos...). Fotos, vídeos e áudios continuam nas pastas do Drive e não são duplicados.

## O que foi testado
Servidor simulado nos 4 modos (planilha, duplo, Supabase com backup, só Supabase) com um PostgreSQL de verdade no computador do Claude; o SQL em cima do banco da versão atual; restauração de um backup; telas em iPhone SE, iPhone 13, Pixel 7 e Galaxy S8 simulados no Chromium.
**Não testado:** Google e Supabase reais, iPhone e Android de verdade, o envio da imagem no WhatsApp real.
