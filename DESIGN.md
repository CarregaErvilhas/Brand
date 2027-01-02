# A linguagem de design

O que um site do grupo tem de ter para parecer do grupo, e o que fica à escolha de cada um. Um site novo segue tudo o que está marcado como regra.

## Regras técnicas

- **Sem build e sem CDN.** HTML, CSS e JavaScript servidos tal como estão, do próprio domínio. Fontes, scripts e imagens vêm da mesma origem, e a CSP é same-origin (`script-src 'self'`). Não há trackers nem scripts de terceiros.
- **Dois idiomas, português primeiro.** O O Carro Elétrico, o Renováveis, o ohmigo, o Voltaria e o olh'o'posto põem a língua no URL: português em `/`, inglês em `/en/`. A língua vem do URL, não do browser, e os botões de idioma (PT/EN) levam à mesma página na outra língua. O Postos PT e o Comparador CEME trocam a língua na própria página. Um site novo põe a língua no URL.
- **Tema claro e escuro.** O `<head>` declara `<meta name="color-scheme" content="light dark">` e o script inicial aplica o tema guardado antes da primeira pintura, para não piscar. Sem nada guardado, a página segue o sistema (`prefers-color-scheme`). O alternador permite escolher claro, escuro ou regressar à preferência do sistema (3 estados), guarda a escolha em `localStorage` (`oce.theme`, `renovaveis.theme`, `ohmigo.theme`, `voltaria.theme`, `ceme.theme`, `nap-theme`, `oop.theme`) e sincroniza separadores através do evento `storage`. Quando há escolha manual, `:root` atualiza explicitamente `color-scheme: light` ou `color-scheme: dark` (alterar apenas o `<meta>` não sobrepõe `color-scheme: light dark` no CSS).
- **Movimento reduzido.** Animações e transições (incluindo `@view-transition { navigation: auto; }` nos sites multi-página) só correm com `prefers-reduced-motion: no-preference`.
- **Instalável só onde se usa.** Os sites em que as pessoas fazem coisas (o Comparador CEME, o Postos PT e o olh'o'posto) são PWA: manifesto, ícones e o botão de instalação no rodapé, com o `install.js` do kit. Cada página traz o markup do botão e do diálogo na sua língua, autoriza `script-src 'self'` na CSP e mantém `[hidden] { display: none !important; }` no CSS global para os blocos ocultos não aparecerem; o script só decide o que mostrar. Em dispositivos Android, os sites podem incluir um bloco `[data-install-android-app]` dentro de `#install-dialog` para destacar primeiro a app nativa (`ocarroeletrico.com/android/` no Postos PT e no Comparador CEME; ambas as apps — O Carro Elétrico e Cabo Solto `#CaçaAosPostos` — no Cabo Solto e no olh'o'posto), mantendo um botão secundário `[data-install-pwa]` (*«Ou instalar apenas este site (PWA)»*) e o fluxo PWA inalterado em iOS e desktop. Nos diálogos modais (`#install-dialog:modal`), usa `overscroll-behavior: contain` e `overflow: hidden; overscroll-behavior: contain` em `#install-dialog::backdrop`; em páginas de entrada ou tarefa ativa pode adiar o banner automático com `data-install-defer` em `#install-bar`, e pôr `[data-install-status]` (`role="status"`) fora do botão `[data-install-copy]` e dentro do diálogo, no antepassado mais próximo do botão entre `[data-install-hint]`, `[data-lang]` e `[data-l]` (o `install.js` procura aí primeiro e ignora elementos dentro de blocos `[hidden]`). Se o botão é partilhado, um único estado no diálogo, fora dos blocos de passos. Os sites de leitura (O Carro Elétrico, Renováveis, Voltaria) não têm botão nem `install.js`: ninguém instala um site que lê (têm, onde existe app dedicada, uma página `/android/` própria). O ohmigo também não: o site é um guia para ligar o MCP ao assistente, e o que se instala é o MCP, não o site.
- **Navegação, marcos e acessibilidade.** Cada página tem um único `<main>`, ligação `.skip` para o conteúdo principal, `<header>` com a marca e os controlos fora de `<nav>`, e `aria-label` distinto em cada `<nav>` (incluindo o `<nav>` do rodapé). Os botões de idioma mostram texto visível (`PT`/`EN`) com `aria-current="page"` (quando a língua vem do URL) ou `aria-pressed` (na própria página) e alvo mínimo de `24×24` px CSS (`44×44` px em ecrãs táteis). Menus móveis e painéis de preferências usam um `<button>` visível com `popovertarget` e um painel à parte com `popover="auto"` (nunca no botão), em vez de `<details>`/`<summary>`. O foco `:focus-visible` é sempre visível (contraste mínimo `3:1`). Mantém-se a autonomia própria de cada site: tipografia e `<select id="theme">` do olh'o'posto e isenção PWA d'O Carro Elétrico, do Renováveis, do Voltaria e do ohmigo. A ortografia AO90 de `VOZ.md` não tem exceções (o Comparador CEME ainda não cumpre esta regra fora da página do grupo).

## Encontrar e ler

Todos os sites têm o que os motores de busca e os assistentes de IA precisam para os encontrar e citar:

- **`llms.txt`** na raiz, no formato de [llmstxt.org](https://llmstxt.org/): o que o site é, as páginas que contam e, onde o site tem, a API ou o MCP. Um `llms-full.txt` com o texto todo onde o conteúdo é de ler (O Carro Elétrico, Renováveis, Postos PT).
- **`sitemap.xml`** com todas as páginas nas duas línguas, `lastmod` e `xhtml:link` (`hreflang` para `pt-PT`, `en` e `x-default`, onde a língua está no URL), e **`robots.txt`** a apontar para ele.
- **IndexNow** depois de cada deploy, com o workflow partilhado do repo `CarregaErvilhas/.github` (ver o README). O olh'o'posto ainda não o tem.
- **Em cada página:**
  - `<html lang>` certo;
  - `<title>` até 60 caracteres e `<meta name="description">` até 160 caracteres;
  - `<link rel="canonical">` (exceto em `404.html`);
  - `hreflang` para pt, en e `x-default` (o pt), onde a língua está no URL;
  - as etiquetas `og:` e `twitter:card`, com uma imagem de pré-visualização própria do site.
- **JSON-LD** com o site (`WebSite`), a página e o grupo como editor: `"publisher": {"@type": "Organization", "name": "O Carro Elétrico", "url": "https://ocarroeletrico.com"}`.
- **Página 404 própria,** na voz do site, com `<meta name="robots" content="noindex">` e sem `<link rel="canonical">`.
- **O conteúdo está no HTML.** O texto lê-se sem JavaScript; o script só acrescenta (o tema, a pesquisa, o mapa).

## Cor

- **Cada site tem uma cor, a da sua mascote** (`colour` no `group.json`). É o acento do site: ligações, botões e destaques.
- **Em tema escuro, o acento fica mais claro** para manter o contraste. Por exemplo, o azul do Voltaria `#2f5bd0` passa a `#8eaaff`, e o destaque do olh'o'posto `#2C4A6B` passa a `#93AAD6`.
- **Os neutros não são cinzentos puros.** Puxam para a cor do site ou para azul-ardósia (o escuro das mascotes é `#0f172a`).
- **Contraste WCAG AA** em texto (`4,5:1` normal, `3:1` grande) e nos limites e estados de controlos (`3:1`, WCAG 1.4.11), nos dois temas. Quando a `colour` da mascote no `group.json` fica abaixo de `4,5:1` sobre fundo claro (como `#0284c7`, `#22c55e` ou `#f2b33d`), ligações e controlos usam um tom mais escuro da mesma cor (ou tinta escura sobre `#f2b33d`) mantendo o contraste exigido.

## Tipografia

- **Nunito** é a fonte do grupo. Vem no kit (`fonts/`, subconjunto latino, com a licença OFL) e é a d'O Carro Elétrico, do Renováveis, do Voltaria, do Postos PT e do Comparador CEME. O ohmigo usa a fonte arredondada do sistema e cai para Nunito (`ui-rounded, "SF Pro Rounded", "Nunito", …`).
- **Um site usa outra fonte.** O olh'o'posto usa Space Grotesk, Inter e JetBrains Mono.
- **Um site novo usa Nunito.**

## A página do grupo

Todos os sites têm uma página "O grupo". É o sítio onde o grupo mais se vê, por isso é igual em todos:

- **Os sites pela ordem do `group.json`,** cada um com a sua mascote ao lado de um balão, alternando os lados. O balão tem o nome, o endereço, a descrição e as ligações "Abrir o site" e "Código no GitHub".
- **A cor de cada entrada** é a `colour` desse site, numa variável `--c`.
- **O site em que estás** aparece no seu lugar, com "Estás aqui" no lugar da ligação.
- **O AmpereArchive não tem ligação para um site** (`private`). Mostra a `note` e "GitHub (privado, por agora)".
- **No topo,** a mascote do próprio site fala na primeira pessoa, com título, texto e balão próprios (ver `VOZ.md`).
- **O rodapé de todas as páginas** tem um `<nav aria-label="…">` com ligação para a página do grupo (incluindo páginas de privacidade, aviso legal e ferramentas secundárias).

O protótipo é a página d'O Carro Elétrico. Cada site desenha-a no seu estilo, mas os textos, a ordem, as mascotes e as cores vêm do kit.

## Promoção cruzada («vizinho»)

Os sites do grupo podem apresentar um vizinho por visita com `vizinho.js` e `vizinho.css` do kit, lendo `group.json` e `grupo/*.svg` da mesma origem (sem scripts de terceiros, sem estilos inline e sem trackers):

- **Um vizinho por visita, sem repetir:** a escolha mantém-se na mesma visita (`sessionStorage`) e roda por todos os outros sites públicos (`url != null`, incluindo o Panoramax e excluindo o AmpereArchive e o site atual) através de uma fila baralhada em `localStorage`, evitando sugerir o site de onde o visitante veio (`document.referrer`).
- **Mascote à espreita em ecrã largo, recolhida em telemóvel:** em desktop entra após um atraso curto ou 25% de scroll com um mini-balão colapsável (que recolhe para a mascote ao fim de 12 s sem foco nem rato); em telemóvel arranca recolhida apenas na mascote circular (`54×54` px), abrindo o balão ao toque. Fechar (`×`) adia por 7 dias.
- **Fallback inline antes do rodapé:** quando `#install-bar` está visível, o ecrã é muito baixo ou a página marca `data-defer`/`data-mode="inline"` (mapas, upload, assistentes), o widget renderiza um mini-balão discreto em linha antes de `<footer>` (ou em `[data-vizinho-slot]`).
- **Páginas excluídas:** omite-se automaticamente em `/grupo/`, páginas legais e páginas com `noindex` (como `404`), respeita `prefers-reduced-motion` e os temas claro/escuro/alto contraste, e acompanha alterações de `<html lang>`.
