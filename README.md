# Atas de reunião de produção

Sistema para conduzir a reunião diária de produção: importa a planilha de OPs, classifica os itens por criticidade, registra planos de ação, presença e pendências, e gera a ata em PDF. Os dados ficam num banco **Postgres (Supabase)**, com login e permissões, em vez de ficarem presos ao navegador de uma máquina.

- Front-end: Vite + JavaScript puro (sem framework).
- Banco, login e regras de acesso: Supabase.
- Publicação: GitHub Pages (um fluxo automático já está pronto em `.github/workflows/deploy.yml`).

## O que o sistema faz

- **Nova ata:** importa a planilha `.xlsx`, mostra os itens por criticidade (crítico, atenção, normal), permite editar plano de ação, responsável, prazo e status de cada OP, registra a chamada e revisa as pendências em aberto antes de salvar a ata.
- **Plano de ação por OP:** o que você escreve fica gravado na OP. Na planilha do dia seguinte, o plano continua lá; só saldo, entrega e demais dados da produção são atualizados.
- **Pendências:** ligadas a uma OP e à ata em que nasceram, com categoria de causa, prioridade, responsável escolhido de uma lista, linha do tempo de atualizações e **histórico de mudanças de prazo com motivo** (uma pendência adiada várias vezes aparece como "replanejada 3x"). Ao concluir, ficam guardadas a data e o autor; para tirar da lista sem perder o histórico, use "Arquivar".
- **Histórico:** todas as atas salvas, com presença, itens e pendências, e exportação em PDF.
- **Equipe e usuários:** cadastro de participantes das reuniões e controle de acesso com três papéis: administrador, editor e leitor.

## Passo a passo para colocar no ar

### 1. Criar o banco no Supabase

1. Crie uma conta em <https://supabase.com> e um projeto novo (guarde a senha do banco; o sistema não usa, mas você pode precisar dela no futuro).
2. No projeto, abra **SQL Editor**, crie uma consulta nova, cole **todo o conteúdo de `supabase/schema.sql`** e execute. Pode executar de novo sem problema; o arquivo é seguro para repetir.
3. Abra **Project Settings → API** e copie a **Project URL** e a chave **anon public**. (A chave anon é pública por natureza; quem protege os dados são as regras de acesso criadas pelo SQL.)

### 2. Criar o primeiro usuário (administrador)

1. Em **Authentication → Users**, use **Add user** e informe e-mail e senha, marcando a opção de confirmar o e-mail automaticamente.
2. O **primeiro usuário criado vira administrador automaticamente**. Todos os seguintes nascem **inativos**: não enxergam nenhum dado até um administrador ativá-los na tela **Equipe** do sistema.
3. Recomendado: em **Authentication**, desative o cadastro público de novos usuários ("Allow new users to sign up"). Mesmo se ficar ligado, quem se cadastra sozinho não vê nada enquanto não for ativado, mas não há motivo para deixar a porta aberta.

(Os nomes dos menus do Supabase mudam de vez em quando; se algo não estiver exatamente onde está escrito, procure pelo nome em inglês.)

### 3. Rodar no seu computador

Precisa do [Node.js](https://nodejs.org) 20 ou mais novo.

```bash
npm install
cp .env.example .env     # no Windows: copy .env.example .env
# edite o .env e cole a URL e a chave anon do passo 1
npm run dev
```

Abra o endereço que aparecer no terminal (normalmente <http://localhost:5173>) e entre com o usuário administrador.

### 4. Publicar no GitHub Pages

1. Crie um repositório no GitHub e envie estes arquivos para a branch `main`.
2. No repositório, vá em **Settings → Pages** e, em **Source**, escolha **GitHub Actions**.
3. Em **Settings → Secrets and variables → Actions → aba Variables**, crie as variáveis `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` com os mesmos valores do `.env`.
4. A cada envio para `main`, o fluxo roda os testes, gera o site e publica. O endereço aparece em **Settings → Pages**.

## Usuários e permissões

| Papel | Pode |
|---|---|
| **Administrador** | Tudo: gerenciar usuários e participantes, importar, editar, excluir atas |
| **Editor** | Importar planilhas, editar planos de ação, atas e pendências, gerenciar participantes |
| **Leitor** | Consultar tudo e exportar PDF; não altera nada |

As permissões são aplicadas **no banco** (regras de acesso por linha), não só na tela: mesmo alguém que mexa no navegador não consegue gravar sem permissão.

Para dar acesso a mais alguém: crie o usuário em **Authentication → Users** do Supabase e, no sistema, abra **Equipe → Usuários** para ativá-lo e escolher o papel.

## A planilha

O sistema procura a linha de cabeçalho nas primeiras 25 linhas e aceita variações de acentuação e maiúsculas. Há um exemplo, com dados fictícios, em `exemplos/planilha-exemplo.xlsx`.

- **Obrigatórias:** Produção (o código da OP), Cliente, Entrega, Produto e Saldo.
- **Opcionais:** Data, Lead, Descrição, Planejado, Realizado, % e Setores.
- **Código da OP:** `OP` + mês (2 dígitos) + ano (2 dígitos) + sequência do mês (3 dígitos). Exemplo: `OP1226049` é a 49ª OP de dezembro de 2026. Linhas com outro formato (totais, rodapés) são ignoradas e listadas na tela de conferência.
- Antes de importar, o sistema mostra uma **tela de conferência**: quantas OPs foram entendidas, quais linhas foram ignoradas, quais colunas foram reconhecidas e quantas OPs da lista atual não vieram na planilha nova.
- **OPs que somem da planilha** (concluídas ou entregues) saem da lista de trabalho, mas **nunca são apagadas**: as atas antigas continuam completas.

## Regras de negócio (ajuste em `src/config.js` e `src/lib/criticidade.js`)

- **Criticidade** é calculada pela entrega em relação à **data da reunião**: entrega na data da reunião ou antes é **crítica**; até 5 dias depois é **atenção**; acima disso é **normal**. O limite de 5 dias está em `DIAS_ATENCAO`.
- **Antecipação pedida pelo cliente** torna o item crítico.
- **Itens sem saldo** (já produzidos) nunca são críticos nem atenção, e ficam ocultos por padrão (há um filtro para mostrá-los). *Esta regra é uma decisão nova em relação ao sistema anterior; confirme se faz sentido para a sua operação.*
- **O que entra na ata salva:** itens com plano de ação **ou** críticos/atenção com saldo. O PDF pode listar só os itens com plano de ação (opção marcada por padrão).
- As datas usam o fuso de São Paulo, não o do computador.

## Estrutura

```text
supabase/schema.sql        banco completo: tabelas, permissões, funções
src/config.js              listas e limites (categorias de causa, dias de atenção...)
src/lib/                   lógica pura e testável (OP, datas, planilha, criticidade, PDF)
src/services/              acesso ao Supabase
src/views/                 telas (ata, pendências, histórico, equipe, login)
tests/                     testes automáticos da lógica
scripts/testar-sql.mjs     testa o banco inteiro num Postgres em memória
exemplos/                  planilha de exemplo
```

## Testes

```bash
npm test            # lógica: OP, datas, planilha (.xlsx real), criticidade, PDF
npm run test:sql    # banco: permissões, importação, ata, pendências (Postgres em memória)
```

## Limitações conhecidas e próximos passos

- **Ata salva não é editável.** Ela é um registro do que foi decidido na reunião. Para corrigir algo, salve uma nova ata; os planos de ação continuam sendo editados normalmente na tela "Nova ata". Se precisar de edição, é uma boa próxima etapa.
- **PDF:** abre a janela de impressão do navegador (escolha "Salvar como PDF"). O navegador precisa permitir pop-ups para o site.
- **Várias pessoas editando ao mesmo tempo:** cada alteração é gravada na hora, e a última a gravar vale. Não há aviso de conflito nem atualização em tempo real; para a equipe pequena e reuniões conduzidas por uma pessoa, costuma bastar.
- **Backup:** confira no Supabase quais backups o seu plano inclui. Se precisar de uma cópia própria, é possível exportar as tabelas pelo painel.
- **Plano gratuito do Supabase:** confira os limites atuais; projetos gratuitos podem ser pausados por falta de uso, o que deixaria o sistema fora do ar até reativá-lo.
- **Alterar prazo de pendência** deve ser feito pelo botão "Alterar prazo" (que exige o motivo). A tela já faz isso; o banco, porém, não impede quem escreva direto na tabela de pular o histórico.
