export function Summary({ worktrees }) {
  const counts = { working: 0, thinking: 0, waiting: 0, idle: 0 };
  for (const wt of worktrees) {
    if (counts[wt.status] !== undefined) counts[wt.status]++;
  }
  return (
    <div class="summary">
      <div class="summary-item total"><span class="summary-count">{worktrees.length}</span> total</div>
      <div class="summary-item working"><span class="summary-count">{counts.working}</span> working</div>
      <div class="summary-item thinking"><span class="summary-count">{counts.thinking}</span> thinking</div>
      <div class="summary-item waiting"><span class="summary-count">{counts.waiting}</span> waiting</div>
      <div class="summary-item idle"><span class="summary-count">{counts.idle}</span> idle</div>
    </div>
  );
}
