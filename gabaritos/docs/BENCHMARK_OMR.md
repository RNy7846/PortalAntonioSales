# Benchmark da leitura (imagens sintéticas)

Gerado por `npm test` a partir de `testes/py/sintetico.py`: os PDFs reais do app são renderizados,
recebem marcações simuladas (caneta azul/preta, lápis, dupla, fraca, incompleta, rasura, X) e
degradações de captura. Não substitui o teste com fotos reais de celular.

| Condição | Imagens | QR identificado | Falha de alinhamento | Acurácia das aceitas | Revisão em marcas nítidas | Ambíguas enviadas à revisão | Falsos positivos | Falsos negativos | Tempo médio |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| frontal | 6 | 100,0% | 0 | 100,0% | 0,0% | 100,0% | 0,0% | 0,0% | 1676 ms |
| inclinada | 6 | 100,0% | 0 | 100,0% | 0,0% | 100,0% | 0,0% | 0,0% | 1531 ms |
| rotacionada_90 | 2 | 100,0% | 0 | 100,0% | 0,0% | 100,0% | 0,0% | 0,0% | 1711 ms |
| invertida_180 | 2 | 100,0% | 0 | 100,0% | 0,0% | 100,0% | 0,0% | 0,0% | 1994 ms |
| perspectiva_forte | 2 | 100,0% | 0 | 100,0% | 0,0% | 100,0% | 0,0% | 0,0% | 2106 ms |
| baixa_iluminacao | 2 | 100,0% | 0 | 100,0% | 0,0% | 100,0% | 0,0% | 0,0% | 2634 ms |
| sombra | 5 | 100,0% | 0 | 100,0% | 0,0% | 100,0% | 0,0% | 0,0% | 1456 ms |
| amassado | 5 | 100,0% | 0 | 100,0% | 0,0% | 100,0% | 0,0% | 0,0% | 1291 ms |
| amassado_forte | 2 | 50,0% | 0 | 100,0% | 0,0% | 100,0% | 0,0% | 0,0% | 1392 ms |
| desfocada | 2 | 100,0% | 0 | 100,0% | 0,0% | 100,0% | 0,0% | 0,0% | 1192 ms |
| baixa_resolucao | 2 | 100,0% | 0 | 100,0% | 0,0% | 100,0% | 0,0% | 0,0% | 1539 ms |
| ruido_jpeg | 2 | 100,0% | 0 | 100,0% | 0,0% | 100,0% | 0,0% | 0,0% | 1531 ms |
| **Total** | 38 | 97,4% | 0 | 100,0% | 0,0% | 100,0% | 0,0% | 0,0% | 1610 ms |

Tempo medido no Node (uma thread); no navegador a leitura roda em segundo plano (Web Worker).
