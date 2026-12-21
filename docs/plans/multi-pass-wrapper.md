# Plano: múltiplos cofres com wrapper de gerenciamento

> Documento de implementação da branch `feat/multi-pass-wrapper`.
> Estado-alvo: vários cofres independentes, cada um com o fluxo atual de fases,
> steps, tentativas, histórico, exportação e importação.

## Objetivo

Hoje o app mantém um único cofre nas chaves fixas `app:meta`,
`app:phases_obf`, `app:salt` e `app:vault`. O objetivo é permitir que a pessoa
tenha várias senhas em treinamento, cada uma com seu próprio cofre, e uma tela
"Meus Cofres" que funciona como wrapper de gerenciamento.

Cada cofre mantém exatamente as mesmas regras do cofre atual:

- Fase 0 em texto puro;
- fases intermediárias ofuscadas;
- senha final nunca persistida;
- PBKDF2 + AES-GCM no vault;
- steps, pool de tentativas, penalidades e desistência;
- histórico e exportação/importação.

## Decisões

- **Sem migração legacy.** As chaves antigas são ignoradas; o projeto está em
  fase de teste e não há dados reais a preservar.
- **Um cofre ativo por vez.** Trocar de cofre rebloqueia o anterior. O pool de
  tentativas e as fases reveladas são por sessão, como o reload atual.
- **Sem senha mestra.** A lista mostra apenas metadados não sensíveis: nome,
  step, data de criação e status de integridade. Cada cofre continua com sua
  própria senha final.
- **Importar adiciona, nunca sobrescreve.** Se o id do backup estiver livre,
  ele é reutilizado; se estiver ocupado, um novo id é gerado.
- **Backup novo carrega o id.** A chave única do JSON passa a ser o id do
  cofre. Backups antigos com chave de data continuam importáveis e recebem um
  id novo.
- **Histórico limitado.** `stepLog` e `successfulUnlockTimestamps` mantêm as
  últimas 500 entradas por cofre para limitar o crescimento no `localStorage`.

## Modelo de dados

Cada cofre usa quatro chaves:

| Chave | Conteúdo | Proteção |
| :--- | :--- | :--- |
| `app:v:<id>:meta` | meta + `name` | texto puro + `integrity` |
| `app:v:<id>:phases_obf` | fases intermediárias | XOR + Base64 |
| `app:v:<id>:salt` | salt do cofre | público |
| `app:v:<id>:vault` | `stepLog`, timestamps, `exportToken` | AES-GCM |

- `<id>`: 16 caracteres hexadecimais gerados com `crypto.getRandomValues`.
- Não existe chave de índice. `listVaultIds()` varre o `localStorage` e deriva
  a lista das quatro chaves. Dados órfãos aparecem como cofre corrompido em vez
  de desaparecerem.
- `activeVaultId` fica somente em memória. Recarregar sempre volta para a lista.
- `name` fica dentro do `meta`: entra no hash de integridade e vai criptografado
  no backup.

## Fluxos

### Criar

Lista → "Novo Cofre" → nome opcional + fases → `createVault(phases, name)`
gera o id e grava as quatro chaves → abre o dashboard bloqueado.

### Abrir

Lista → "Abrir" → `openVault(id)` verifica a integridade, zera
`maxUnlockedPhase` e limpa a sessão → dashboard bloqueado.

### Treinar e desbloquear

O fluxo atual não muda: a entrada é testada primeiro como senha final e, se a
descriptografia falhar, cai no treino de fases. Tudo opera no cofre ativo.

### Voltar

"← Cofres" (na barra do cofre, abaixo do header) rebloqueia o cofre ativo (salva `maxUnlockedPhase = 0`), limpa a
sessão e volta para a lista. Se o save falhar, permanece no dashboard.

### Excluir

Exclui apenas as quatro chaves do id escolhido. Na lista, usa o mesmo modal de
destruição com a Fase 0; se o `meta` estiver ilegível, usa uma confirmação
simples. Nunca toca nos outros cofres.

### Exportar

Exporta o cofre ativo desbloqueado. O JSON tem uma única chave, que passa a ser
o id do cofre:

```json
{ "<id>": "v2:<iterações><vault><meta><fases><salt><hmac>" }
```

O id funciona como segundo salt do `meta`/fases. O `createdAt` continua dentro
do `meta` criptografado.

### Importar

Na lista, pede a senha do backup, valida e grava em `app:v:<id>:*`:

- chave do JSON é um id válido e está livre → reutiliza;
- chave é um id ocupado → gera outro id;
- chave é uma data (backup antigo) → gera um id novo;
- `meta.name` ausente → `"Cofre importado"`;
- `maxUnlockedPhase` sempre zerado.

## Arquivos afetados

- `src/js/storage.js`: chaves por id, `activeVaultId`, listagem, verificação,
  rollback e exclusão por cofre.
- `src/js/services.js`: `createVault(phases, name)`, nome padrão, id e reset do
  pool de tentativas.
- `src/js/services-unlock.js`: exportação com id, importação com resolução de
  id e cap do histórico.
- `src/js/ui-core.js`: tela atual, status de integridade por cofre.
- `src/js/ui-render.js`: renderização da lista e roteamento lista/setup/dashboard.
- `src/js/ui-events.js`: abrir, voltar, criar, importar, excluir e rebloquear.
- `src/js/main.js`: boot na lista e reação a mudanças de outra aba.
- `src/index.html`: seção "Meus Cofres", nome no setup e botão de voltar.
- `src/css/layout.css`, `src/css/components.css`: cards da lista e barra do cofre/header.
- `tests/*`: seeds namespaced, importação com id, isolamento entre cofres e
  escape do nome.
- `README.md`, `codebase_index.md`: documentação da arquitetura e do backup.

## Capacidade

`localStorage` tem cerca de 5 MB por origem na maioria dos navegadores
(Chrome/Edge/Safari; Firefox pode permitir mais). Para 8 a 20 cofres o uso
típico fica na casa de centenas de KB a ~1 MB, bem abaixo do limite. O cap de
500 entradas de histórico mantém o crescimento sob controle.

## Fora de escopo

- Vários cofres desbloqueados ao mesmo tempo.
- Senha mestra para o wrapper.
- Backup único com todos os cofres.
- Renomear cofre depois de criado.
- Deduplicação de importações repetidas.
