# MakerWorld to Creality

**[Instalar pela Chrome Web Store / Install from the Chrome Web Store](https://chromewebstore.google.com/detail/aliioehcpkepjdkbmdiebegmkcebfppf)**

Extensão para Chrome (e outros navegadores Chromium) que converte os perfis de
impressão do **MakerWorld** e projetos do **Bambu Studio** em projetos nativos do
**Creality Print** para impressoras **Creality**: **SPARKX i7, K2, K2 Pro, K2 Plus e K2 SE**.

> Esta é a continuação da **MakerWorld to Creality SPARKX i7**: a partir da versão 2.0.0 a mesma
> extensão atende vários modelos da marca. Quem já tinha instalado continua com
> o modelo de antes (SPARKX i7) e só ganha a lista para trocar.

No MakerWorld aparece um botão com o nome da impressora (por exemplo
**Creality K2 Pro ▾**) logo abaixo dos filtros "Todas as impressoras" e "Cores de
impressão". Clique nele, **escolha o seu modelo** na lista, e o botão de download
vira **Converter para Creality K2 Pro**. Um clique baixa o arquivo `-K2Pro.3mf`, pronto
para abrir no Creality Print. A escolha fica salva.

> Derivada da [MakerWorld to Snapmaker U1](https://github.com/Dragon2203/makerworld-to-snapmaker-u1)
> (Dragon2203, gwmeek, thadius83). Gratuito e sem fins comerciais.

## O que a conversão faz

| Parte do projeto | O que acontece |
| --- | --- |
| Peças, pintura de cores, placas, objetos, modificadores, ajustes por objeto | Copiados como estão |
| Texto 3D criado pelo autor no Bambu Studio | Continua igual e abre na ferramenta de texto do Creality Print para editar |
| Impressora | O modelo escolhido, com o mesmo bico do projeto quando o modelo tem esse bico (senão 0.4) |
| Perfil de processo | Perfil Standard do modelo com a altura de camada mais próxima da do autor |
| Ajustes do autor (qualidade, paredes, preenchimento, suporte, topo/fundo, velocidades, costura…) | Aplicados por cima do perfil de fábrica |
| Temperaturas, ventoinhas, retração, torre de purga, acelerações | **Ficam de fábrica do modelo** (são calibrados para a máquina) |
| Filamentos | Cor do autor + perfil do mesmo material (PLA, PLA Silk, PETG, TPU…) |
| Volumes de purga entre cores | Os do autor |
| Mesa diferente (A1 mini, H2D, H2S…) | Cada placa é levada para a mesa do modelo escolhido |
| G-code já fatiado para a Bambu | Removido |

O arquivo gerado tem a mesma estrutura de um projeto salvo pelo próprio
Creality Print, inclusive a lista de ajustes alterados
(`different_settings_to_system`).

Tudo roda **no seu navegador**: nenhum arquivo é enviado para servidor nenhum,
não precisa de conta nem de programa extra.

## Instalação

O jeito mais fácil é pela [Chrome Web Store](https://chromewebstore.google.com/detail/aliioehcpkepjdkbmdiebegmkcebfppf): um clique em
**Usar no Chrome** e as atualizações chegam sozinhas.

Manual (para testar uma versão antes da loja):

1. Baixe o `.zip` da [última versão](https://github.com/Dilermas/makerworld-to-creality-sparkx-i7/releases/latest) e descompacte.
2. No Chrome, abra `chrome://extensions` e ligue **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e escolha a pasta que tem o `manifest.json`.

Convive com as outras extensões "MakerWorld to …" na mesma página: ligar o
botão de uma desliga o das outras.

## Como usar

### Direto no MakerWorld

1. Entre na sua conta do MakerWorld e abra um modelo.
2. Em **Arquivos de impressão**, clique no botão **Creality … ▾** e escolha o
   modelo da sua impressora (só na primeira vez; para trocar, clique de novo).
3. Escolha o perfil de impressão que quer converter.
4. Clique em **Converter para …** (o botão mostra o modelo escolhido).
5. O arquivo convertido vai para a pasta Downloads.
6. Abra no Creality Print, troque os filamentos pelos seus e fatie.

O modelo também pode ser trocado clicando no ícone da extensão na barra do
navegador. Em **Mais opções** ficam o bico, o perfil de impressão e a conversão
de um `.3mf` que já está no computador.

## Avisos que podem aparecer

- **Mais de 4 cores:** um CFS tem 4 entradas.
- **Temperaturas incompatíveis:** o fatiador recusa misturar materiais de
  temperaturas muito diferentes; troque os filamentos pelos que vai usar.
- **Mesa de origem maior que a do modelo:** confira se as peças cabem.
- **Mesa trocada:** alguns filamentos de fábrica não aceitam a mesa padrão do
  modelo; o projeto sai com outra mesa e o relatório avisa.

Sempre confira o projeto no Creality Print antes de imprimir.

## Para quem quer mexer no código

```
manifest.json            extensão (Chrome/Edge/Brave)
content.js, injected.js  integração com o MakerWorld (herdado do U1)
converter.js             etapas, diagnóstico e erros
ck_engine.js             motor de conversão (sem DOM; roda no navegador e no Node)
mw_text.js               texto 3D do Bambu Studio -> texto editável no fatiador
ck_settings.js           configurações padrão e a lista de modelos (CK_BRAND)
options.*, popup.*       configurações, escolha do modelo e conversão local
assets/ck/<família>/     perfis de fábrica de cada família de modelos, no formato de projeto do Creality Print
tools/                   regenera os perfis e os ícones usando o Creality Print instalado
tests/convert.cjs        converte um 3MF pela linha de comando (Node)
```

Converter um arquivo no terminal:

```bash
node tests/convert.cjs "/caminho/modelo.3mf" --modelo "Creality K2 Plus"
```

Quando o Creality Print for atualizado, regenere os perfis:

```bash
python3 tools/gerar_perfis_i7.py     # SPARKX i7
python3 tools/gerar_perfis_k2.py     # K2, K2 Pro, K2 Plus, K2 SE
```

## Testes

Conferida com 83 projetos reais (Bambu A1, A1 mini, P1S, P2S, X1C, X2D, H2C,
H2D e H2S, Anycubic, FlashForge, Creality e Prusa; de 1 a 32 cores; bicos 0.4 e
0.6). Todos converteram para os cinco modelos. Fatiaram no Creality Print:

| Modelo | Fatiaram | Observação |
| --- | --- | --- |
| SPARKX i7 | 79 de 83 | em 2, a torre de purga do autor fica fora da mesa: arraste a torre |
| K2 | 79 de 83 | idem |
| K2 Pro | 81 de 83 | |
| K2 Plus | 81 de 83 | |
| K2 SE | 56 de 83 | 23 têm peças maiores que a mesa de 220 × 215 mm; 2 pela torre |

Os 2 que não fatiam em nenhum modelo têm problema no projeto de origem (largura
de linha pequena demais e uma falha da linha de comando do fatiador).

Na SPARKX i7 o arquivo convertido é idêntico ao da versão 1.0.0 em 82 dos 83
projetos; o que mudou é a correção de um ajuste de suporte em árvore que o
Creality Print recusava. Um projeto de 6 cores e 2 placas convertido para a
K2 Pro foi aberto e salvo de novo pela janela do Creality Print: o arquivo que
ele grava sai igual ao convertido.

Ainda não houve teste de impressão em nenhuma K2; se algo sair estranho, abra
uma issue com o link do modelo.

Perfis gerados com o Creality Print 7.3.3 (perfis 26.11.25.20).

Licenças: MIT (`LICENSE`) e PolyForm Noncommercial para as partes derivadas
(`LICENSE-POLYFORM`). Veja `THIRD_PARTY_NOTICES.md`.
