import { botSummary } from '../src/core/botsim';
import { OPP } from '../src/core/opponent';
import { CAP } from '../src/core/season';
const runs = Number(process.argv[2] ?? 300);
const combos = process.argv[3] ? process.argv.slice(3).map((s) => s.split(',').map(Number)) : [[OPP.base, OPP.growth, CAP.base, CAP.perSeries]];
for (const [base, growth, capBase, capPer] of combos) {
  OPP.base = base; OPP.growth = growth;
  if (capBase) CAP.base = capBase; if (capPer) CAP.perSeries = capPer;
  console.log(`base=${base} growth=${growth} cap=${CAP.base}+${CAP.perSeries}/series`);
  console.log('  ' + botSummary(runs, false));
  console.log('  ' + botSummary(runs, true));
}
