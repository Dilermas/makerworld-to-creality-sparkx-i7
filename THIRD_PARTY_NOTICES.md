# Créditos e avisos de terceiros / Third-Party Notices

## MakerWorld to Snapmaker U1

- **Projeto:** makerworld-to-snapmaker-u1
- **Autores:** Dragon2203, gwmeek
- **Fonte:** https://github.com/Dragon2203/makerworld-to-snapmaker-u1
- **Licença:** MIT (ver `LICENSE`)

Esta extensão descende desse projeto por meio do fork **MakerWorld to
FlashForge C5** (o autor desse fork não está identificado no pacote; o aviso de
direitos dele está em `LICENSE`). Reaproveita, com alterações, a integração com
o MakerWorld (`content.js`, `injected.js`), o download do arquivo convertido
(`background.js`, `u1_output_download.js`, `u1_download_settings.js`), o sistema
de diagnóstico e relatório de erro (`converter.js`, `u1_error_report.js`), a
página de opções e a estrutura do motor de conversão.

O motor foi adaptado para as impressoras Creality (`ck_engine.js`); os dados de
perfil (`assets/ck`) e a ferramenta que os gera (`tools/gerar_perfis.py`) foram
escritos para este projeto.

## bambu-to-snapmaker-u1

- **Projeto:** bambu-to-snapmaker-u1
- **Autor:** thadius83
- **Fonte:** https://github.com/thadius83/bambu-to-snapmaker-u1
- **Licença:** PolyForm Noncommercial License 1.0.0 (ver `LICENSE-POLYFORM`)

> **Required Notice: Copyright thadius83 (https://github.com/thadius83)**

A extensão original contém partes derivadas desse projeto. A ideia de converter
o projeto preservando os ajustes do autor e trocando só o que depende da
máquina vem dessa linha de trabalho. Por respeito à licença, este fork é
distribuído **gratuitamente e sem fins comerciais**.

## Perfis do Creality Print

Os arquivos em `assets/ck` são gerados pelo próprio Creality Print
(Creality), a partir dos perfis de sistema que o acompanham; o fatiador deriva
do Bambu Studio / OrcaSlicer (AGPL-3.0). Eles descrevem configurações de
impressão; nenhum código do fatiador é incluído.

## JSZip

- **Fonte:** https://stuk.github.io/jszip/
- **Licença:** MIT / GPLv3 (dupla; aqui usada sob MIT)

Usada para ler e gravar os arquivos `.3mf` dentro do navegador.

## Marcas

MakerWorld e Bambu Studio são marcas da Bambu Lab. Creality, SPARKX e Creality
Print são marcas da Creality. Anycubic e Kobra são marcas da Anycubic. FlashForge é marca da FlashForge. Snapmaker
é marca da Snapmaker. Este é um projeto da comunidade, sem vínculo com nenhuma
dessas empresas.
