import { botSummary } from '../src/core/botsim';
import { OPP } from '../src/core/opponent';
const runs = Number(process.argv[2] ?? 200);
const combos = process.argv[3] ? process.argv.slice(3).map((s) => s.split(',').map(Number)) : [[OPP.base, OPP.growth]];
for (const [base, growth] of combos) {
  OPP.base = base; OPP.growth = growth;
  console.log(`base=${base} growth=${growth}`);
  console.log('  ' + botSummary(runs, false));
  console.log('  ' + botSummary(runs, true));
}
