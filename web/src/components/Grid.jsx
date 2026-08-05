import { Card } from './Card.jsx';

export function Grid({ worktrees, onHide }) {
  if (worktrees.length === 0) {
    return (
      <div class="grid">
        <div class="empty-state">
          <h2>No worktrees found</h2>
          <p>Create a worktree with the button above.</p>
        </div>
      </div>
    );
  }
  return (
    <div class="grid">
      {worktrees.map((wt) => (
        <Card key={wt.name} wt={wt} onHide={onHide} />
      ))}
    </div>
  );
}
