import { Run, LINEUP_SIZE, TOTAL_GAMES } from './run';
import { Grade, offenseOf, defenseOf, type Batter } from './cards';

/** 밸런스 튜닝용 봇. 타순은 후보 몇 개 중 기대 득점/실점 비가 가장 좋은 것. */
export function botPlayGame(r: Run, smart: boolean) {
  // 선발: 피로 적고 방어 높은 투수
  let best = -1, bestV = -1;
  r.pitchers.forEach((p, i) => { const v = defenseOf(p) * (1 - 0.15 * p.fatigue) + (p.role === 'SP' ? 5 : 0); if (v > bestV) { bestV = v; best = i; } });
  r.startGame(best);
  if (r.spare) { let worst = 0; r.hand.forEach((b, i) => { if (offenseOf(b) < offenseOf(r.hand[worst])) worst = i; }); if (offenseOf(r.spare) > offenseOf(r.hand[worst])) r.swapSpare(worst); }
  arrange(r, smart ? 60 : 8);
  while (r.phase === 'lineup' || r.phase === 'between') {
    if (r.phase === 'between' && smart) {
      // 2턴 전에 가장 약한 2장 대타
      if (r.turn === 1 && r.subsLeft >= 2 && (r.opp.boss !== 'replay')) {
        for (let k = 0; k < 2; k++) { let worst = 0; r.hand.forEach((b, i) => { if (offenseOf(b) < offenseOf(r.hand[worst])) worst = i; }); r.substitute(worst); }
        arrange(r, 30);
      }
      // 투수가 지쳤으면 교체
      const cur = r.current;
      if (cur && r.gameState.pitchedInnings >= cur.stamina - cur.fatigue) {
        const idx = r.pitchers.findIndex((p) => p.id !== cur.id && p.fatigue === 0);
        if (idx >= 0 && r.canChangePitcher(idx)) r.changePitcher(idx);
      }
      for (const k of ['stealSign', 'shift', 'analyze', 'hitAndRun'] as const) if (r.canCall(k)) r.useCall(k);
    }
    r.playTurn();
  }
}

function arrange(r: Run, tries: number) {
  let bestScore = -Infinity, bestOrder = [...r.hand];
  for (let t = 0; t < tries; t++) {
    if (t > 0) r.rng.shuffle(r.hand);
    const pv = r.preview();
    const score = pv.runs / Math.max(0.05, pv.allowed);
    if (score > bestScore) { bestScore = score; bestOrder = [...r.hand]; }
  }
  r.hand.splice(0, r.hand.length, ...bestOrder);
}

export function botShop(r: Run, smart: boolean) {
  if (!r.shop) return;
  // 투수 먼저 (3명까지), 그다음 코치, 팩, 훈련
  for (let i = 0; i < 2; i++) if (r.pitchers.length < 3 && r.canBuyPitcher(i)) r.buyPitcher(i);
  if (smart) {
    if (r.canBuyCoach()) r.buyCoach();
    if (r.canBuyVoucher() && r.money > 60) r.buyVoucher();
    for (let i = 0; i < 2; i++) if (r.canBuyPitcher(i) && (r.shop.pitchers[i]?.grade ?? 0) >= Grade.Rare) r.buyPitcher(i);
  }
  for (let i = 0; i < 3 && r.canOpenPack(i); i++) {
    if (r.money < r.shop.packs[i].price + 5) break;
    const cards = r.openPack(i);
    let bi = 0; cards.forEach((c, k) => { if (c.grade > cards[bi].grade || (c.grade === cards[bi].grade && offenseOf(c) > offenseOf(cards[bi]))) bi = k; });
    r.pickFromPack(bi);
    // 덱 비대 방지: 가장 약한 ★ 방출
    if (smart && r.deck.length > 22) {
      let w: Batter | null = null; for (const b of r.deck) if (b.grade === Grade.Normal && (!w || offenseOf(b) < offenseOf(w))) w = b;
      if (w && r.canRelease(w)) r.release(w);
    }
  }
  while (smart && r.money >= r.trainPrice + 10) {
    const c = [...r.deck].filter((b) => b.grade < Grade.Unique).sort((a, b) => offenseOf(b) - offenseOf(a))[0];
    if (!c || !r.canTrain(c)) break;
    r.train(c);
  }
}

/** 도달한 경기 번호 (1~24, 우승 뒤 무한은 25+) */
export function botPlayRun(seed: number, smart: boolean, maxGames = TOTAL_GAMES * 2): number {
  const r = new Run(seed);
  for (;;) {
    botPlayGame(r, smart);
    const total = (r.seasonNo - 1) * TOTAL_GAMES + r.totalGame;
    if (r.phase === 'runOver') return total;
    if (r.phase === 'storyCleared') r.continueEndless();
    botShop(r, smart);
    if (total >= maxGames) return total;
    r.nextGame();
  }
}

export function botSummary(runs: number, smart: boolean): string {
  const reached = Array.from({ length: runs }, (_, i) => botPlayRun(i + 1, smart)).sort((a, b) => a - b);
  const hist = new Map<number, number>();
  for (const v of reached) { const s = Math.ceil(v / 3); hist.set(s, (hist.get(s) ?? 0) + 1); }
  const cleared = reached.filter((v) => v > TOTAL_GAMES).length;
  const h = [...hist.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `S${k}:${v}`).join(' ');
  return `runs=${runs} smart=${smart} medianGame=${reached[Math.floor(runs / 2)]} min=${reached[0]} max=${reached[runs - 1]} storyCleared=${cleared} | by series: ${h}`;
}
