// Converte um 3MF pela linha de comando:
//   node tests/convert.cjs entrada.3mf [saida.3mf] [--json]
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const JSZip = require(path.join(root, 'lib', 'jszip.min.js'));
const { convertProject } = require(path.join(root, 'ck_engine.js'));

const opts = {};
const raw = process.argv.slice(2);
for (const [flag, key] of [['--modelo', 'printerModel'], ['--bico', 'nozzle']]) {
  const i = raw.indexOf(flag);
  if (i >= 0) { opts[key] = raw[i + 1]; raw.splice(i, 2); }
}
const args = raw.filter(a => !a.startsWith('--'));
const asJson = process.argv.includes('--json');
if (!args[0]) { console.error('uso: node tests/convert.cjs entrada.3mf [saida.3mf] [--json]'); process.exit(2); }
const input = args[0];
const output = args[1] || input.replace(/\.3mf$/i, '') + '-convertido.3mf';
const loadJson = async rel => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));

convertProject(fs.readFileSync(input), opts, { JSZip, loadJson }).then(({ bytes, report }) => {
  fs.writeFileSync(output, Buffer.from(bytes));
  if (asJson) { console.log(JSON.stringify(report)); return; }
  console.log('origem  :', report.source.printer, '|', report.source.printProfile);
  console.log('destino :', report.target.printer, '|', report.target.process);
  for (const f of report.target.filaments) console.log(`  filamento ${f.slot}: ${f.color}  ${f.from || '-'}  ->  ${f.preset}`);
  console.log('ajustes do autor aplicados:', report.mergedKeys.length);
  for (const m of report.mergedKeys) console.log(`  ${m.key}: ${JSON.stringify(m.from)} -> ${JSON.stringify(m.to)}`);
  console.log('ajustes do autor que ficaram de fábrica (dependem da máquina):', report.blockedKeys.map(b => b.key).join(', ') || '-');
  console.log('ajustes sem equivalente:', report.skippedKeys.map(b => b.key).join(', ') || '-');
  for (const a of report.actions) console.log('ação  :', a);
  for (const w of report.warnings) console.log('aviso :', w);
  console.log('salvo em', output);
}).catch(e => { console.error('ERRO:', e.message); process.exit(1); });
