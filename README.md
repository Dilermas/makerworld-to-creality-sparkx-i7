# MakerWorld to Creality SPARKX i7

**[Baixar a última versão / Download the latest release](https://github.com/Dilermas/makerworld-to-creality-sparkx-i7/releases/latest)**

Extensão para Chrome (e outros navegadores Chromium) que converte os perfis de
impressão do **MakerWorld** e projetos do **Bambu Studio** em projetos nativos do
**Creality Print** para a **Creality SPARKX i7**.

No MakerWorld aparece um botão **SPARKX i7** logo abaixo dos filtros "Todas as
impressoras" e "Cores de impressão". Ao ligá-lo, o botão de download vira
**Converter para SPARKX i7**. Um clique baixa o arquivo `-SPARKXi7.3mf`, pronto para
abrir no Creality Print.

> Fork da extensão **MakerWorld to FlashForge C5**, que por sua vez é um fork da
> [MakerWorld to Snapmaker U1](https://github.com/Dragon2203/makerworld-to-snapmaker-u1)
> (Dragon2203, gwmeek, thadius83). Gratuito e sem fins comerciais.

## O que a conversão faz

| Parte do projeto | O que acontece |
| --- | --- |
| Peças, pintura de cores, placas, objetos, modificadores, ajustes por objeto | Copiados como estão |
| Impressora | SPARKX i7 (bico 0.2 / 0.4 / 0.6 / 0.8, igual ao do projeto) |
| Perfil de processo | Perfil Standard da SPARKX i7 com a altura de camada mais próxima da do autor |
| Ajustes do autor (qualidade, paredes, preenchimento, suporte, topo/fundo, velocidades, costura…) | Aplicados por cima do perfil da SPARKX i7 |
| Temperaturas, ventoinhas, retração, torre de purga, acelerações | **Ficam de fábrica da SPARKX i7** (são calibrados para a máquina) |
| Filamentos | Cor do autor + perfil Creality do mesmo material (PLA, PLA Silk, PLA Matte, PETG, TPU…) |
| Volumes de purga entre cores | Os do autor |
| Mesa diferente (A1 mini, H2D, H2S…) | Cada placa é levada para a mesa de 260 × 260 mm |
| G-code já fatiado para a Bambu | Removido |

O arquivo gerado tem a mesma estrutura de um projeto salvo pelo próprio
Creality Print, inclusive a lista de ajustes alterados
(`different_settings_to_system`). É ela que faz o fatiador mostrar os ajustes
do autor como alterações em cima do perfil da SPARKX i7.

Tudo roda **no seu navegador**: nenhum arquivo é enviado para servidor nenhum,
não precisa de conta nem de programa extra.

## Instalação

1. Baixe o arquivo `.zip` da [última versão](https://github.com/Dilermas/makerworld-to-creality-sparkx-i7/releases/latest)
   e descompacte num lugar que não vai apagar.
2. No Chrome, abra `chrome://extensions`.
3. Ligue **Modo do desenvolvedor** (canto superior direito).
4. Clique em **Carregar sem compactação** e escolha esta pasta (a que tem o
   `manifest.json`).
5. Fixe o ícone da extensão na barra.

Convive com as extensões do Snapmaker U1, da FlashForge C5 e da Anycubic Kobra X
na mesma página:
ligar o botão de uma desliga o das outras.

## Como usar

### Direto no MakerWorld

1. Entre na sua conta do MakerWorld e abra um modelo.
2. Em **Arquivos de impressão**, clique no botão **SPARKX i7**.
3. Escolha o perfil de impressão que quer converter.
4. Clique em **Converter para SPARKX i7**.
5. O arquivo `nome-do-perfil-SPARKXi7.3mf` vai para a pasta Downloads.
6. Abra no Creality Print, troque os filamentos pelos seus e fatie.

### Arquivo que já está no computador

1. Clique no ícone da extensão.
2. Em **Converter um 3MF que já está no computador**, arraste o `.3mf`.
3. O convertido vai para Downloads e a página mostra o relatório (perfil
   escolhido, filamentos, ajustes do autor aplicados, avisos).

## Avisos que podem aparecer

- **Mais de 4 cores:** um CFS tem 4 entradas.
- **Temperaturas incompatíveis:** o fatiador recusa misturar materiais de
  temperaturas muito diferentes; troque os filamentos pelos que vai usar.
- **Mesa de origem maior que a da SPARKX i7:** confira se as peças cabem.

Sempre confira o projeto no Creality Print antes de imprimir.

## Para quem quer mexer no código

```
manifest.json            extensão (Chrome/Edge/Brave)
content.js, injected.js  integração com o MakerWorld (herdado do U1)
converter.js             etapas, diagnóstico e erros
cx_engine.js             motor de conversão (sem DOM; roda no navegador e no Node)
cx_settings.js           configurações padrão
options.*                página de configurações e conversão local
assets/cx/               o que o Creality Print grava num projeto novo da SPARKX i7
tools/gerar_perfis.py    regenera assets/cx usando o Creality Print instalado
tests/convert.cjs        converte um 3MF pela linha de comando (Node)
```

Converter um arquivo no terminal:

```bash
node tests/convert.cjs "/caminho/modelo.3mf"
```

Quando o Creality Print for atualizado, regenere os perfis:

```bash
python3 tools/gerar_perfis.py
```

Gerado com o Creality Print 7.3.3 (perfis 26.11.25.20). Os projetos convertidos
foram abertos e fatiados no Creality Print; ainda não há teste de impressão numa
SPARKX i7 de verdade.

Licenças: MIT (`LICENSE`) e PolyForm Noncommercial para as partes derivadas
(`LICENSE-POLYFORM`). Veja `THIRD_PARTY_NOTICES.md`.
