# Plano — Endurecimento da criptografia e ordem de verificação (`encrypt-enhance`)

> Base: `fix/audit-run`. Complementa `docs/plans/error-on-modals.md` (política
> de hard block × reset e modais de erro). Este documento é só plano; nada foi
> implementado.

## Objetivo

Endurecer o pipeline de backup sem mudar o formato `v2`, a criptografia AES-GCM
nem o KDF dos cofres existentes válidos:

1. Verificar o HMAC **antes** de decriptar/processar `meta` e `fases`.
2. Comparar o HMAC em **tempo constante** via WebCrypto (`crypto.subtle.verify`).
3. Colocar limites rígidos no KDF (`iterations`) e nas validações de envelope,
   rejeitando headers malformados/abusivos antes de qualquer PBKDF2.
4. Manter 100% de compatibilidade de leitura com backups `v2` e legados (sem
   prefixo) e com cofres locais já existentes.
5. Reduzir o custo de arquivo adulterado/hostil de 3 derivações PBKDF2 para no
   máximo 1 antes do bloqueio.

## Decisões fechadas

- **Formato inalterado:** mesmo layout `v2:` + header + segmentos + salt +
  HMAC-SHA256 hex, mesmo pré-imagem do HMAC (`content` sem os 64 hex finais),
  HMAC-SHA-256 mantido (não trocar por SHA-3/BLAKE2/outra lib).
- **Backups legados** (sem prefixo `v2:`) continuam assumindo 600.000 iterações.
- **Sem migração em massa de dados locais.** Cofres válidos em `localStorage`
  não são re-criptografados nem alterados. Exceção única: cofre local com
  `meta.kdfIterations` fora de `[100_000, 2_000_000]` é normalizado para
  `PBKDF2_ITERATIONS` (600k) no próximo desbloqueio bem-sucedido (o vault já é
  re-criptografado nesse caminho) e no export se ainda estiver fora da faixa.
- **Ordem do import:** parse → decriptar **somente** `vault` → obter
  `exportToken` → verificar HMAC → decriptar `meta` e `fases` → inspecionar
  fatal/recuperável → persistir ou resetar/recriar (conforme
  `error-on-modals.md`).
- **KDF:** inteiro em `[100_000, 2_000_000]`; fora disso → hard block de
  formato antes de qualquer PBKDF2. O teto de 2M mitiga DoS em imports novos
  (cofres antigos fora da faixa são normalizados no desbloqueio/export, ver
  abaixo); o custo residual máximo de um arquivo hostil dentro da faixa é 1
  PBKDF2 (para abrir o `vault` e tentar obter o token), inerente ao desenho em
  que o token vive dentro do vault cifrado.
- **HKDF/domain separation** e **Argon2id** ficam explicitamente fora deste
  plano (exigiriam formato novo/migração/dependência); registrar como trabalho
  futuro, não fazer agora.

## Pipeline de importação (novo)

```
parseBackupBundle(value)
  ├─ formato/header/iterações/tamanhos/prefixos/salt/HMAC sintaticamente inválidos → hard block (sem KDF)
  ▼
decryptVaultAsync(vaultCt, password, salt, iterations)      // 1 PBKDF2
  ├─ falhou com OperationError (senha errada/ciphertext corrompido) → backupWrongPassword (hard block)
  ├─ erro de ambiente (crypto/worker/TypeError) → erro inesperado (modal), não senha errada
  ├─ não é objeto ou exportToken ausente/inválido → hard block integridade/token
  ▼
verify HmacSHA256(exportToken, content, hmac)               // crypto.subtle.verify
  ├─ false → backupTampered (hard block; nunca decripta meta/fases, nunca oferece reset)
  ▼
decryptVaultAsync(metaCt, password, metaSaltB64, iterations)   // 2º PBKDF2
decryptVaultAsync(fasesCt, password, metaSaltB64, iterations)  // 3º PBKDF2
  ├─ falhou com OperationError (inclui dataKey trocado) → backupTampered (nunca backupWrongPassword)
  ├─ erro de ambiente → erro inesperado (modal)
  ▼
inspeção (fatal × recuperável × nome inválido) → persistir normal, reset recriando cofre ou hard block
```

Observações:
- `meta`/`fases` só são decriptados depois do HMAC válido; nenhum conteúdo não
  autenticado é parseado/validado antes.
- O HMAC não cobre a chave JSON (`dataKey`); a ligação de `dataKey` vem do
  `metaSalt` derivado dela (`deriveMetaSaltB64`) e do AEAD de `meta`/`fases`.
  Trocar `dataKey` num backup válido faz o vault decriptar e o HMAC passar, mas
  `meta` falha em seguida — isso é hard block de integridade, não senha errada.
- Se `meta`/`fases` falharem na decriptação **após** HMAC válido: falha
  criptográfica esperada (`OperationError`, senha já provada correta) →
  hard block `backupTampered`; erro de ambiente (crypto/worker/TypeError) →
  erro inesperado do import (modal da Parte A). Nunca `backupWrongPassword` e
  nunca oferecer reset.
- Falha ao decriptar o `vault`: `OperationError` (senha errada/ciphertext
  corrompido, que o AEAD não distingue) → `backupWrongPassword`; erro de
  ambiente (crypto indisponível, worker/fallback quebrado, `TypeError`) →
  propaga como erro inesperado do import, sem virar "senha incorreta".
- A ordem salva 2 derivações PBKDF2 em arquivo adulterado (que tem HMAC
  verificado antes de `meta`/`fases`) e mantém 1 derivação em senha errada
  (falha já no vault).
- O restante do fluxo (inspeção fatal × recuperável, `backupResetRequired`,
  `allowReset`, recriação via `createVault`, nome automático, modais) vem de
  `docs/plans/error-on-modals.md`; este plano só antecipa HMAC e reduz o que é
  decriptado antes dele.

## 1. Verificação HMAC em tempo constante

### `src/js/crypto.js`

- Manter `hmacSha256Hex(keyB64, message)` para assinatura no export (HMAC-SHA256
  via `sign`), podendo extrair helper de importação de chave HMAC.
- Adicionar `hmacSha256VerifyHex(keyB64, message, signatureHex)`:
  - valida `signatureHex` como exatamente 64 caracteres hexadecimais
    (`/^[0-9a-f]{64}$/i`); inválido → retorna `false`;
  - converte hex → `Uint8Array` (hex maiúsculo/minúsculo normalizado);
  - `crypto.subtle.importKey('raw', base64ToBytes(keyB64), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])`;
  - `crypto.subtle.verify('HMAC', key, signatureBytes, new TextEncoder().encode(message))`;
  - qualquer exceção de base64/hex/key vira `false` (não vaza erro bruto);
  - retorna boolean.
- Não usar `expected !== hmac` em `importBackup`. A pré-imagem do HMAC continua
  idêntica: `content = value.slice(0, value.length - 64)` (para `v2:` já inclui
  o prefixo/header); assinatura = último segmento de 64 chars.

### `src/js/services-unlock.js`

- `exportBackup` continua usando `hmacSha256Hex`; import usa
  `hmacSha256VerifyHex`.
- Verificar HMAC logo após decriptar o vault e extrair `exportToken`:
  ```js
  const vault = await decryptVaultAsync(vaultCt, password, salt, iterations);
  // checa vault objeto + exportToken string não vazia
  const content = value.slice(0, value.length - 64);
  const validHmac = await hmacSha256VerifyHex(vault.exportToken, content, hmac);
  if (!validHmac) throw unlockError('backupTampered', '...');
  // só então decripta meta e fases
  ```
- Remover a checagem `expected !== hmac` atual e a ordem
  `decrypt meta → vault → fases` / `validate → HMAC`.
- Extrair helper `isExpectedCryptoFailure(err)`: verdadeiro somente para
  falha criptográfica esperada (`err.name === 'OperationError'`, vindo do
  WebCrypto no fallback main-thread ou preservado pelo worker). Usado no import
  (vault vs `meta`/`fases`) e em `attemptCombined`; qualquer outro erro propaga
  como inesperado.

## 2. Endurecimento do envelope (`parseBackupBundle`)

Antes de qualquer KDF, rejeitar com `backupInvalidFormat` (hard block):

- `iterations`: inteiro entre `MIN_KDF_ITERATIONS = 100_000` e
  `MAX_KDF_ITERATIONS = 2_000_000` (novo). Header `v2:` com hex fora da faixa,
  valor 0/negativo impossível, ou não-hex → rejeita. Legado sem prefixo
  continua `PBKDF2_ITERATIONS = 600_000`.
- `salt`: 24 caracteres base64 válidos que decodificam exatamente 16 bytes
  (`base64ToBytes`/comprimento); inválido → rejeita.
- `hmac`: exatamente 64 chars hexadecimais; inválido → rejeita (evita gastar
  KDF para descobrir assinatura malformada).
- Prefixos de tamanho: cada um dos três prefixos deve casar exatamente
  `/^[0-9a-fA-F]{6}$/` e representar inteiro `>= 0`; `parseInt` não pode
  aceitar lixo parcial (ex.: `0001zz` → 1) nem negativo (`-00001` → -1).
- Consumo exato do corpo: depois de ler `vaultCt`, `metaCt`, `fasesCt`, `salt`
  e `hmac`, garantir `pos === body.length` (rejeita lixo/trailing bytes; hoje
  o parser ignora o resto, e o HMAC acabaria falhando só depois de KDF).
- Segmentos não vazios (`vaultCt`, `metaCt`, `fasesCt` com tamanho > 0).
- `read` continua limitando toda leitura ao corpo; manter.

### Export e limite de KDF

- `applyUnlockSuccess`: depois de decriptar com o valor armazenado, se
  `meta.kdfIterations` estiver fora de `[MIN_KDF_ITERATIONS, MAX_KDF_ITERATIONS]`
  (ou ausente/não inteiro), normalizar para `PBKDF2_ITERATIONS` (600k) antes de
  re-criptografar o vault. Um cofre local antigo com `> 2M` paga uma única
  derivação alta no desbloqueio e daí em diante fica na faixa.
- `exportBackup`: sempre usar iterações em `[100_000, 2_000_000]`:
  - se `meta.kdfIterations` for inteiro nessa faixa, usa esse valor no header e
    reutiliza `vaultCt` atual (como hoje);
  - se ausente/inválido/fora da faixa, usa `PBKDF2_ITERATIONS` (600k) no header
    **e re-cifra `sessionVault` com `sessionPassword`/`salt`/600k** para gerar
    `vaultCt` novo (não reutilizar ciphertext cifrado com outra contagem);
  - não há mais erro `exportKdfUnsupported`: o export sempre produz bundle
    importável e nunca gera header que não decripta o vault.
- `importBackup` nunca aceita header > 2M; cofres locais existentes dentro da
  faixa não mudam; cofre > 2M é normalizado no desbloqueio/export conforme
  acima.

## 3. Ordem/duplicidade no código e i18n

- `services-unlock.js`:
  - novo fluxo de `importBackup` com os passos acima, mantendo o restante da
    política de inspeção/reset de `error-on-modals.md`;
  - manter `parseBackupBundle` exportado para testes; manter
    `validateImportedData`/inspeção como camada posterior ao HMAC;
  - erros: `backupInvalidFormat` para envelope/KDF inválido (inclui > 2M),
    `backupWrongPassword` para falha criptográfica esperada ao abrir vault,
    `backupTampered` para HMAC inválido ou falha criptográfica esperada em
    `meta`/`fases` após HMAC válido, `backupTokenMissing` para token
    ausente/inválido; erro de ambiente em qualquer decrypt propaga como
    inesperado (modal da Parte A de `error-on-modals.md`).
- `crypto.js`: `hmacSha256VerifyHex` + helper hex→bytes se necessário;
  `isExpectedCryptoFailure(err)` compartilhado entre import e
  `attemptCombined` (ver `error-on-modals.md`).
- `i18n`: nenhuma chave nova de KDF neste plano (não há
  `exportKdfUnsupported`); demais mensagens existentes podem ser reaproveitadas.
- `worker.js` (obrigatório): protocolo passa a devolver `name` junto com o
  erro (`{ ok: false, name, message }`) e a ponte recria o `Error` preservando
  `.name`. Sem isso o caminho com Worker no navegador perde `OperationError` e
  a classificação esperado × ambiente quebra; `decryptVaultAsync` continua com
  fallback main-thread.

## 4. Testes

### Unitários (`tests/backup.test.js` e/ou novo `tests/encrypt-enhance.test.js`)

- `parseBackupBundle`:
  - aceita 100.000 e 2.000.000; rejeita 99.999 e 2.000.001; rejeita hex
    inválido/header v2 truncado; legado sem prefixo continua 600.000;
  - rejeita HMAC não-hex/63/65 chars, salt inválido/com tamanho errado,
    segmento vazio, trailing bytes após o HMAC, bundle curto;
  - rejeita prefixo de tamanho com hex parcial (`0001zz`) ou negativo
    (`-00001`).
- `hmacSha256VerifyHex`:
  - assinatura válida (gerada por `hmacSha256Hex`) → `true`, hex maiúsculo
    também; mensagem alterada, assinatura alterada, hex inválido, chave
    inválida → `false` sem lançar.
- Ordem do import com spies/stubs:
  - **HMAC inválido** → chama `decryptVaultAsync` 1 vez (só vault), **não**
    decripta `meta`/`fases`, não chama inspeção/validação/reset, não persiste;
    erro `backupTampered`;
  - **senha errada/falha no vault** → 1 chamada, erro `backupWrongPassword`;
  - **erro de ambiente no vault** (ex.: `TypeError`/crypto indisponível) → não
    vira `backupWrongPassword`, propaga como erro inesperado;
  - **HMAC válido + troca de `dataKey`** (vault decripta, HMAC passa, `meta`
    falha) → `backupTampered`, nunca `backupWrongPassword` nem reset;
  - **erro de ambiente ao decriptar `meta`/`fases` após HMAC válido** →
    propaga como inesperado, não `backupTampered`;
  - **token ausente no vault** → 1 chamada, hard block de token, sem HMAC com
    chaves inválidas;
  - **HMAC válido** → decripta vault → verifica HMAC → decripta meta → fases
    (3 chamadas, nesta ordem) → inspeção/persistência normal;
  - **HMAC inválido + histórico/data inválido** → `backupTampered`, nunca
    `backupResetRequired` (garante precedência do hard block);
  - **HMAC válido + histórico/data inválido** → segue para o fluxo de reset de
    `error-on-modals.md` (com `allowReset` confirmado, recria via `createVault`).
- Worker/classificação:
  - worker devolve `name` no erro e a ponte preserva `.name` (testar com stub de
    `Worker` que responde `OperationError` e com fallback main-thread).
- Export e cofre local fora da faixa:
  - roundtrip `exportBackup` → `importBackup` continua válido com HMAC novo;
  - `meta.kdfIterations` ausente/inválido ou fora de `[100k, 2M]` → header
    600k e `vaultCt` re-cifrado com 600k; bundle resultante importa e decripta;
  - cofre local com `meta.kdfIterations > 2.000.000` (ex.: 5M/16M): desbloqueio
    bem-sucedido normaliza `meta.kdfIterations` para 600k e re-cifra o vault;
    próximo desbloqueio já usa 600k; export feito antes disso ainda gera bundle
    válido em 600k;
  - header v2 > 2M continua rejeitado no import, mesmo gerado à mão;
  - header contém as iterações usadas para meta/fases/vault.
- Ajustar stubs existentes de `tests/backup.test.js`: a ordem de retorno de
  `decryptVaultAsync` muda de `[meta, vault, fases]` para
  `[vault, meta, fases]`, a contagem de chamadas nos testes de HMAC inválido
  passa a ser 1, o stub de HMAC passa a usar `hmacSha256VerifyHex` e a
  expectativa de nome padrão passa a ser nome automático com timestamp
  (`error-on-modals.md`).

### Playwright/Chromium (manual)

- Import de backup válido continua funcionando (senha correta, histórico normal).
- `step-log-null.json`/`invalid-date.json` (HMAC válido): chegam ao fluxo de
  reset de `error-on-modals.md`, não a hard block.
- Novo fixture `tampered-*.json` (HMAC alterado): modal de hard block
  “arquivo adulterado/corrompido”, sem oferta de reset, resposta rápida (só 1
  PBKDF2).
- Fixture com header `v2` de iterações > 2M (ex.: `7fffff`) → rejeitado no
  formato antes de qualquer PBKDF2 (resposta imediata).
- Exportar cofre normal e reimportar em outra sessão → OK; cofre local existente
  continua abrindo após reload, inclusive um cofre antigo com
  `kdfIterations > 2M` (normaliza para 600k no desbloqueio e exporta).

## 5. Documentação

- `README.md` e `README.pt-BR.md` seção 7 (backup): documentar que o import
  valida tamanho/faixa de iterações, decripta só o vault, verifica HMAC em
  tempo constante antes de `meta`/`fases` e aplica hard block; formato `v2`
  continua igual e backups existentes seguem válidos.
- `docs/audit-fixtures.md`: incluir expectativa do fixture de HMAC adulterado
  e do oversized KDF, se gerados pelo script.
- `docs/plans/error-on-modals.md`: a seção B1 já reflete a ordem antecipada
  (`decrypt vault → verify HMAC → decrypt meta/fases`) e a regra única de
  export; manter os dois alinhados se a implementação mudar a ordem.

## Critérios de aceite

- `npm test` 100% verde (testes existentes ajustados + novos) e
  `npm run build` ok.
- Nenhum `expected !== hmac` restante no import; HMAC verificado com
  `crypto.subtle.verify`.
- Import de backup adulterado faz no máximo 1 derivação PBKDF2 e não decripta
  `meta`/`fases`.
- Header com `iterations < 100_000` ou `> 2_000_000` (ou envelope malformado,
  incluindo prefixo de tamanho inválido) é rejeitado sem KDF; legado sem prefixo
  continua 600k.
- Export sempre gera header com iterações válidas e `vaultCt` compatíveis
  (reutilizado só quando meta está na faixa; caso contrário re-cifrado em 600k);
  cofre local > 2M é normalizado para 600k no desbloqueio bem-sucedido.
- Backups `v2`/legados gerados antes do plano continuam importáveis; export →
  import roundtrip continua válido.
- Worker preserva `name` dos erros; import e `attemptCombined` distinguem
  `OperationError` de erro de ambiente.
- Nenhuma dependência nova e layout `v2` inalterado.

## Riscos e rollback

- **Compatibilidade do HMAC:** a pré-imagem (`content` sem os 64 hex) e o
  formato da assinatura hex não podem mudar; testes com backup real/legado e
  roundtrip export→import são a rede de segurança.
- **Ordem de decrypt:** se `meta`/`fases` falharem com `OperationError` após
  HMAC válido, o erro precisa ser hard block `backupTampered`; não vazar como
  reset nem como senha errada. Erro de ambiente propaga como inesperado.
- **Cofre local antigo com `kdfIterations > 2M`:** só surge de import antigo
  fora do limite novo. O primeiro desbloqueio ainda paga o PBKDF2 alto
  armazenado (uma vez); depois `applyUnlockSuccess` normaliza para 600k e
  re-cifra o vault. Export feito nesse estado re-cifra o vault em 600k, então
  nunca há cofre sem backup por causa do limite.
- **Custo residual:** arquivo hostil com iterações dentro da faixa ainda custa
  1 PBKDF2 antes do bloqueio (necessário para obter o `exportToken`); o teto 2M
  limita o pior caso para imports novos, mas não cofres antigos já fora da
  faixa antes do primeiro desbloqueio. Um teto menor (ex.: 1M) é ajuste de
  produto, não de segurança.
- Sem alteração em massa de dados locais; rollback é reverter os commits do
  plano (o formato dos backups não muda), lembrando que cofres normalizados no
  desbloqueio já terão `meta.kdfIterations = 600k` e vault re-cifrado.
- HKDF e Argon2id continuam fora do escopo; não trocar HMAC-SHA-256 por outra
  primitiva sem necessidade.
