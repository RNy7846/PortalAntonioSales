// Copia as regras compartilhadas do site para o final de apps-script/Code.gs:
//   js/calendario.js    -> seção "CALENDÁRIO ESCOLAR AUTOMÁTICO"
//   js/fluxo-provas.js  -> seção "REGRAS DO FLUXO DE PROVAS E PERMISSÕES"
//   js/sync-engine.js   -> seção "MOTOR DE SINCRONIZAÇÃO"
// Uso (na pasta do projeto):  node apps-script/embutir-motor.js
// Rode sempre que alterar um desses arquivos: o modo demonstração e o servidor seguem as mesmas regras.

const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const arquivoGs = path.join(__dirname, 'Code.gs');
const BARRA = '// =====================================================================';
const SECOES = [
  { titulo: 'CALENDÁRIO ESCOLAR AUTOMÁTICO', origem: 'calendario.js' },
  { titulo: 'REGRAS DO FLUXO DE PROVAS E PERMISSÕES', origem: 'fluxo-provas.js' },
  { titulo: 'MOTOR DE SINCRONIZAÇÃO', origem: 'sync-engine.js' },
];

function limpar(codigo) {
  return codigo
    .replace(/^(\/\/[^\n]*\n)+\n?/, '') // comentário de cabeçalho do módulo
    .replace(/^import [^\n]*\n/gm, '')
    .replace(/\nexport \{[\s\S]*?\};\s*$/, '\n') // bloco export do módulo ES
    .trim();
}

let gs = fs.readFileSync(arquivoGs, 'utf8');
// As seções ficam no fim do arquivo: corta a partir da primeira que já existir e reescreve todas.
const posicoes = SECOES.map((s) => gs.indexOf(BARRA + '\n// ' + s.titulo)).filter((i) => i >= 0);
if (!posicoes.length) throw new Error('Nenhuma seção compartilhada encontrada em Code.gs');
const inicio = Math.min(...posicoes);
gs = gs.slice(0, inicio);
SECOES.forEach((s) => {
  const codigo = limpar(fs.readFileSync(path.join(raiz, 'js', s.origem), 'utf8'));
  if (/\?\.|\?\?/.test(codigo.replace(/\/\/[^\n]*|'[^'\n]*'|`[^`]*`|\/[^/\n]+\/[gimsuy]*/g, ''))) {
    throw new Error(s.origem + ' usa ?. ou ??, que devem ser evitados no código compartilhado.');
  }
  gs += `${BARRA}\n// ${s.titulo}\n// Cópia fiel de js/${s.origem} (gerada por apps-script/embutir-motor.js).\n${BARRA}\n\n${codigo}\n\n`;
});
fs.writeFileSync(arquivoGs, gs.trimEnd() + '\n');
console.log('js/calendario.js, js/fluxo-provas.js e js/sync-engine.js copiados para apps-script/Code.gs');
