# Porta-chaves para imprimir

Quatro porta-chaves, cada um no seu projeto do Bambu Studio, com as cores já atribuídas. Todas são de Bambu PLA Basic, e a base conta como uma cor.

| Porta-chaves | Ficheiro | Tamanho | Cores |
| --- | --- | --- | --- |
| O Carro Elétrico | `o-carro-eletrico-bambu.3mf` | 42 x 44 x 3,4 mm | 9 |
| Ohmi | `ohmigo-bambu.3mf` | 43 x 47 x 3,4 mm | 8 |
| Postos PT | `postos-pt-bambu.3mf` | 43 x 49 x 3,4 mm | 7 |
| Pic | `pic-bambu.3mf` | 46 x 46 x 3,4 mm | 6 |

## O que está na pasta

- `3mf/`: os projetos do Bambu Studio. É isto que se imprime.
- `referencia.png`: como cada porta-chaves deve ficar, com o número, o código e o hex de cada cor.
- `cores-hex.csv`: as mesmas cores, para abrir no Excel.
- `svg/`: os desenhos em vetor, à escala real e nas mesmas cores. Servem de consulta.

## O que fazer aos 3MF

Usa só os ficheiros desta pasta. Os anteriores têm os mesmos nomes, mas são maiores e têm outras definições: apaga-os.

1. **Abre o ficheiro** no Bambu Studio, em File > Open Project. Se o arrastares para a janela, escolhe "Open as project". "Import geometry only" deixa a configuração de fora.
2. **Confirma a impressora.** O projeto vem para uma X1 Carbon com bico de 0,4 mm, placa PEI lisa (Smooth PEI, «High Temp Plate» no ficheiro) e o perfil "0.20mm Standard". Se usares outra, muda-a e confirma que as cores ficaram iguais.
3. **Carrega os filamentos** pela ordem das tabelas em baixo. Cada AMS leva 4: com 9 cores são precisos 3. Se usares "Sync info", confirma no fim que cada número continua na cor certa.
4. **Recalcula a purga.** Abre "Purging volumes" e carrega em "Re-calculate". O botão está a laranja porque os valores que vêm no ficheiro são aproximados.
5. **Fatia** com "Slice plate" e compara com `referencia.png`.

## A ter em conta

- **Escala:** imprime a 100 %. As letras são pequenas e não aguentam menos.
- **Letras e pormenores:** assentam em cima. A estrada e os corpos são maciços por baixo deles, e cada pormenor só começa onde a cor de baixo acaba.
- **Camadas:** 0,2 mm. O relevo sobe em degraus de 0,2 mm, e outra altura pode comê-los.
- **Acabamento:** liso em todas as superfícies. O projeto traz o alisamento ligado (Quality > Ironing: «Top surfaces»): confirma que continua ligado e não uses a placa texturada, que marca o verso.
- **Letras legíveis:** o projeto traz «Wall generator: Arachne» (Quality > Wall generator). Não mudes para «Classic»: os «e» pequenos perdem a barra e parecem «c». Depois de fatiar, confirma na pré-visualização que se lê «ocarroeletrico.com».
- **Posição:** face para cima, sem suportes.
- **Definições das letras:** são peças à parte, com nomes que começam por `texto_`, na lista "Objects". Podes dar-lhes definições próprias sem mexer no resto.
- **Várias de uma vez:** copia a peça, cola as que quiseres e carrega na tecla A para as arrumar. As trocas de cor são as mesmas para uma ou para seis, por isso a purga também.
- **"A G-code path goes beyond plate boundaries":** a torre de purga saiu da placa. Arrasta-a para dentro.
- **Falta-te uma cor?** Fala connosco antes de a trocares por outra.

## As cores

### O Carro Elétrico

| N.º | Filamento | Código | Hex | Partes |
| --- | --- | --- | --- | --- |
| 1 | Brown | 10800 | `#9D432C` | base, contorno e interior da boca |
| 2 | Black | 10101 | `#000000` | pupilas, sorriso, pneus, fita do chapéu e pega do microfone |
| 3 | Red | 10200 | `#C12E1F` | braços, espelhos e para-choques |
| 4 | Orange | 10300 | `#FF6A13` | carroçaria, cabina e mãos |
| 5 | Light Gray | 10104 | `#D1D3D5` | para-brisas |
| 6 | Jade White | 10100 | `#FFFFFF` | olhos, matrícula, reflexo do vidro e letras |
| 7 | Pink | 10203 | `#F55A74` | bochechas |
| 8 | Sunflower Yellow | 10402 | `#FEC600` | raio da matrícula e traços da estrada |
| 9 | Blue Grey | 10602 | `#5B6579` | chapéu, estrada e cabeça do microfone |

### Ohmi

| N.º | Filamento | Código | Hex | Partes |
| --- | --- | --- | --- | --- |
| 1 | Mistletoe Green | 10502 | `#3F8E43` | base, contorno e argola |
| 2 | Black | 10101 | `#000000` | olhos, sorriso e cabo |
| 3 | Silver | 10102 | `#A6A9AA` | pinos |
| 4 | Bambu Green | 10501 | `#00AE42` | corpo, braços e mão |
| 5 | Pink | 10203 | `#F55A74` | bochechas |
| 6 | Jade White | 10100 | `#FFFFFF` | brilho dos olhos e letras «ocarroeletrico.com» |
| 7 | Maroon Red | 10205 | `#9D2235` | interior da boca |
| 8 | Sunflower Yellow | 10402 | `#FEC600` | raio e letras «ohmigo.» |

### Postos PT

| N.º | Filamento | Código | Hex | Partes |
| --- | --- | --- | --- | --- |
| 1 | Blue | 10601 | `#0A2989` | base, contorno e argola |
| 2 | Cyan | 10603 | `#0086D6` | corpo |
| 3 | Light Gray | 10104 | `#D1D3D5` | reflexo do corpo |
| 4 | Black | 10101 | `#000000` | olhos e sorriso |
| 5 | Jade White | 10100 | `#FFFFFF` | brilho dos olhos e letras «ocarroeletrico.com» |
| 6 | Maroon Red | 10205 | `#9D2235` | interior da boca |
| 7 | Sunflower Yellow | 10402 | `#FEC600` | raio e letras «postos.» |

### Pic

| N.º | Filamento | Código | Hex | Partes |
| --- | --- | --- | --- | --- |
| 1 | Black | 10101 | `#000000` | base, contorno, argola, cara e centro da lente |
| 2 | Silver | 10102 | `#A6A9AA` | raios do flash e botão |
| 3 | Jade White | 10100 | `#FFFFFF` | flash, olhos, brilho da lente e letras «ocarroeletrico.com» |
| 4 | Sunflower Yellow | 10402 | `#FEC600` | corpo e letras «olhaoposto.» |
| 5 | Beige | 10201 | `#F7E6DE` | bochechas e os dois pontos de baixo |
| 6 | Light Gray | 10104 | `#D1D3D5` | aro da lente |

Para fazer os quatro são precisos 16 filamentos: Jade White (10100), Black (10101), Silver (10102), Light Gray (10104), Red (10200), Beige (10201), Pink (10203), Maroon Red (10205), Orange (10300), Sunflower Yellow (10402), Bambu Green (10501), Mistletoe Green (10502), Blue (10601), Blue Grey (10602), Cyan (10603), Brown (10800).

Os desenhos são a marca dos sites do grupo O Carro Elétrico e servem só para este trabalho.
